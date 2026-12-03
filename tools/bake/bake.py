# Blender headless bake for the homepage villa (LuxuryScene).
# usage: blender --background --factory-startup --python bake.py -- <in.glb> <out_dir> <size> <samples>
#
# 1. imports the exported villa (bakeable meshes bk*, emitters em*, occluders oc*, lights)
# 2. gives the bk* meshes a shared, non-overlapping "Lightmap" UV set (one atlas)
# 3. bakes INDIRECT diffuse light (bounce) and ambient occlusion into that atlas (Cycles)
# 4. denoises the bounce bake, gamma-encodes both maps to 8-bit PNG
# 5. exports the bk* meshes (with both UV sets) and writes bake.json (the encoding scale)
import bpy
import sys
import os
import json
import time
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1 :]
glb_in, out_dir, SIZE, SAMPLES = argv[0], argv[1], int(argv[2]), int(argv[3])
os.makedirs(out_dir, exist_ok=True)
t0 = time.time()


def log(*a):
    print(f"[bake {time.time() - t0:6.1f}s]", *a, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb_in)
scene = bpy.context.scene
view = bpy.context.view_layer

bake_objs = [o for o in scene.objects if o.type == "MESH" and o.name.startswith("bk")]
lights = [o for o in scene.objects if o.type == "LIGHT"]
log(f"{len(bake_objs)} bake meshes, {len(lights)} lights, {len(scene.objects)} objects")

# ---------- render settings: Cycles on the CPU, a black world (night; the HDRI sky stays
# real-time in three.js, so only the villa's own lights bounce) ----------
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = SAMPLES
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 4
scene.cycles.use_denoising = False
world = bpy.data.worlds.new("night")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[1].default_value = 0.0
world.light_settings.distance = 1.2  # AO bake reach (metres)
scene.world = world

# ---------- lightmap UVs: one shared atlas for every bk* mesh ----------
for o in bake_objs:
    me = o.data
    if len(me.uv_layers) == 0:
        me.uv_layers.new(name="UVMap")
    lm = me.uv_layers.new(name="Lightmap")
    me.uv_layers.active = lm
bpy.ops.object.select_all(action="DESELECT")
for o in bake_objs:
    o.select_set(True)
view.objects.active = bake_objs[0]
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
# glTF arrives triangulated; whole quads pack into the atlas far more cleanly
bpy.ops.mesh.tris_convert_to_quads()
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.lightmap_pack(
    PREF_CONTEXT="ALL_FACES", PREF_PACK_IN_ONE=True, PREF_NEW_UVLAYER=False, PREF_BOX_DIV=24, PREF_MARGIN_DIV=0.3
)
bpy.ops.object.mode_set(mode="OBJECT")
log("lightmap UVs packed")


# ---------- bake targets: an image node made active in every material of the bk* meshes ----------
def target(img):
    mats = {s.material for o in bake_objs for s in o.material_slots if s.material}
    for m in mats:
        m.use_nodes = True
        nt = m.node_tree
        n = nt.nodes.get("BAKE_TARGET") or nt.nodes.new("ShaderNodeTexImage")
        n.name = "BAKE_TARGET"
        n.image = img
        for other in nt.nodes:
            other.select = False
        n.select = True
        nt.nodes.active = n


bounce = bpy.data.images.new("bounce", SIZE, SIZE, float_buffer=True, alpha=False)
target(bounce)
scene.render.bake.margin = 6
scene.render.bake.use_clear = True
log(f"baking bounce light at {SIZE}px, {SAMPLES} samples…")
bpy.ops.object.bake(type="DIFFUSE", pass_filter={"INDIRECT"}, margin=6, use_clear=True)
log("bounce baked")

ao = bpy.data.images.new("ao", SIZE, SIZE, float_buffer=True, alpha=False)
target(ao)
scene.cycles.samples = max(64, SAMPLES // 2)
log("baking ambient occlusion…")
bpy.ops.object.bake(type="AO", margin=6, use_clear=True)
log("AO baked")


# ---------- denoise the bounce bake (compositor: Image -> Denoise -> Composite) ----------
def denoise(img, path):
    scene.render.engine = "BLENDER_WORKBENCH"  # the compositor needs a render; keep it cheap
    if not scene.camera:
        cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
        scene.collection.objects.link(cam)
        scene.camera = cam
    scene.render.resolution_x = scene.render.resolution_y = SIZE
    scene.render.resolution_percentage = 100
    scene.use_nodes = True
    nt = scene.node_tree
    nt.nodes.clear()
    src = nt.nodes.new("CompositorNodeImage")
    src.image = img
    dn = nt.nodes.new("CompositorNodeDenoise")
    dn.use_hdr = True
    out = nt.nodes.new("CompositorNodeComposite")
    nt.links.new(src.outputs["Image"], dn.inputs["Image"])
    nt.links.new(dn.outputs["Image"], out.inputs["Image"])
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return bpy.data.images.load(path)


bounce.filepath_raw = os.path.join(out_dir, "bounce_raw.exr")
bounce.file_format = "OPEN_EXR"
bounce.save()
try:
    clean = denoise(bounce, os.path.join(out_dir, "bounce_denoised.exr"))
    log("bounce denoised")
except Exception as e:  # keep going with the raw bake if the compositor path fails
    log("denoise failed, using raw bake:", e)
    clean = bounce


# ---------- encode to 8-bit: lightmap = (v / scale) ^ (1/2.2), AO as is ----------
def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(-1, 4)


def save_png(rgb, name):
    img = bpy.data.images.new(name, SIZE, SIZE, alpha=False)
    a = np.ones((SIZE * SIZE, 4), dtype=np.float32)
    a[:, :3] = np.clip(rgb, 0, 1)
    img.pixels.foreach_set(a.ravel())
    img.filepath_raw = os.path.join(out_dir, name + ".png")
    img.file_format = "PNG"
    img.save()


b = pixels(clean)[:, :3]
lit = b.max(axis=1)
scale = float(np.percentile(lit[lit > 1e-6], 99.7)) if np.any(lit > 1e-6) else 1.0
save_png(np.power(np.clip(b / scale, 0, 1), 1 / 2.2), "villa_bounce")
a_ = pixels(ao)[:, :3]
save_png(a_, "villa_ao")
log(f"maps written (bounce scale {scale:.5f}, mean {float(b.mean()):.5f})")

# ---------- export the bk* meshes with both UV sets ----------
bpy.ops.object.select_all(action="DESELECT")
for o in bake_objs:
    o.select_set(True)
view.objects.active = bake_objs[0]
bpy.ops.export_scene.gltf(
    filepath=os.path.join(out_dir, "villa_bake.glb"),
    export_format="GLB",
    use_selection=True,
    export_materials="NONE",
    export_texcoords=True,
    export_normals=True,
    export_lights=False,
    export_yup=True,
)
with open(os.path.join(out_dir, "bake.json"), "w") as f:
    json.dump({"scale": scale, "size": SIZE, "samples": SAMPLES}, f)
log("done")
