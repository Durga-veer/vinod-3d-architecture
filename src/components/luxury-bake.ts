import type * as T from "three";

/**
 * Baked lighting for LuxuryScene: bounce light (indirect diffuse) and ambient occlusion,
 * computed offline in Blender (Cycles) and stored in a shared lightmap atlas.
 *
 * - `exportForBake` (dev only, `?bake-export`): exports the finished villa's bakeable
 *   surfaces (meshes tagged `userData.bake`, named bk0…), with their true average albedo,
 *   plus every glowing surface and point light as light sources, to a local receiver.
 * - Blender (scripts outside the app) adds a second, non-overlapping UV set, bakes, and
 *   writes /models/villa_bake.glb (the same meshes with `uv1`), /models/villa_bake.json
 *   (fingerprints and the lightmap's encoding scale) and two maps in /textures.
 * - `applyBake` swaps each matching mesh's geometry for the baked one and gives its
 *   material a lightmap + AO map on channel 1. A mesh whose size or position no longer
 *   matches the fingerprint (the villa changed since the bake) simply stays unbaked.
 */

type Three = typeof import("three");
type Fingerprint = { s: [number, number, number]; x: number; z: number };
export type BakeMeta = {
  meshes: Record<string, Fingerprint>;
  lightmap: string;
  ao: string;
  /** lightmap texels are (value / scale) ^ (1/2.2): decode with sRGB and multiply by this */
  scale: number;
};

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** A mesh's fingerprint: its local geometry size, and its x/z (the build story only animates y). */
const fingerprint = (THREE: Three, m: T.Mesh): Fingerprint => {
  m.geometry.computeBoundingBox();
  const s = m.geometry.boundingBox!.getSize(new THREE.Vector3());
  return { s: [r4(s.x), r4(s.y), r4(s.z)], x: r4(m.position.x), z: r4(m.position.z) };
};

/** Mean colour of a texture × the material colour, in linear terms (what light bounces off). */
const albedoOf = (THREE: Three, mat: T.MeshStandardMaterial) => {
  const c = mat.color.clone();
  const img = mat.map?.image as CanvasImageSource | undefined;
  if (img) {
    const cv = document.createElement("canvas");
    cv.width = cv.height = 32;
    const g = cv.getContext("2d")!;
    g.drawImage(img, 0, 0, 32, 32);
    const d = g.getImageData(0, 0, 32, 32).data;
    const lin = (v: number) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    };
    let r = 0,
      gg = 0,
      b = 0;
    for (let i = 0; i < d.length; i += 4) {
      r += lin(d[i]!);
      gg += lin(d[i + 1]!);
      b += lin(d[i + 2]!);
    }
    const n = d.length / 4;
    c.multiply(new THREE.Color().setRGB(r / n, gg / n, b / n));
  }
  // physically plausible albedo: nothing reflects more than ~90%
  return new THREE.Color(Math.min(c.r, 0.9), Math.min(c.g, 0.9), Math.min(c.b, 0.9));
};

export async function exportForBake(
  THREE: Three,
  scene: T.Scene,
  o: {
    /** materials that glow, and their light colour × strength */
    emitters: Map<T.Material, { color: T.Color; strength: number }>;
    /** opaque extra shapes that block and bounce light (proxies for instanced or model geometry) */
    occluders: { box: [number, number, number, number, number, number]; color: T.Color }[];
    lights: T.PointLight[];
    endpoint: string;
  },
) {
  const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
  scene.updateMatrixWorld(true);
  const out = new THREE.Scene();
  const meshes: Record<string, Fingerprint> = {};
  const bakeMats = new Map<T.Material, T.Material>();
  const emitMats = new Map<T.Material, T.Material>();
  const add = (src: T.Mesh, mat: T.Material, name: string) => {
    const m = new THREE.Mesh(src.geometry, mat);
    m.name = name;
    src.matrixWorld.decompose(m.position, m.quaternion, m.scale);
    out.add(m);
  };
  let e = 0;
  scene.traverse((obj) => {
    const m = obj as T.Mesh;
    if (!m.isMesh || (m as T.InstancedMesh).isInstancedMesh || !m.visible) return;
    const src = m.material as T.Material;
    if (m.userData["bake"]) {
      let mat = bakeMats.get(src);
      if (!mat) {
        mat = new THREE.MeshStandardMaterial({
          name: src.name || "finish",
          color: albedoOf(THREE, src as T.MeshStandardMaterial),
          roughness: 1,
        });
        bakeMats.set(src, mat);
      }
      add(m, mat, m.name);
      meshes[m.name] = fingerprint(THREE, m);
    } else if (o.emitters.has(src)) {
      let mat = emitMats.get(src);
      if (!mat) {
        const em = o.emitters.get(src)!;
        mat = new THREE.MeshStandardMaterial({
          color: 0x000000,
          emissive: em.color,
          emissiveIntensity: em.strength,
        });
        emitMats.set(src, mat);
      }
      add(m, mat, `em${e++}`);
    }
  });
  o.occluders.forEach(({ box: [x0, x1, y0, y1, z0, z1], color }, i) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0),
      new THREE.MeshStandardMaterial({ color, roughness: 1 }),
    );
    m.name = `oc${i}`;
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    out.add(m);
  });
  for (const l of o.lights) {
    if (l.intensity <= 0) continue;
    const c = new THREE.PointLight(l.color, l.intensity, l.distance, 2);
    l.getWorldPosition(c.position);
    out.add(c);
  }
  const glb = (await new GLTFExporter().parseAsync(out, { binary: true })) as ArrayBuffer;
  await fetch(`${o.endpoint}/villa_export.glb`, { method: "POST", body: glb });
  await fetch(`${o.endpoint}/villa_export.json`, {
    method: "POST",
    body: JSON.stringify({ meshes }),
  });
  return { meshes: Object.keys(meshes).length, emitters: e, bytes: glb.byteLength };
}

export async function applyBake(
  THREE: Three,
  scene: T.Scene,
  gltf: { loadAsync: (url: string) => Promise<{ scene: T.Object3D }> },
  textures: T.TextureLoader,
  /** resolves once the PBR textures are on the materials, so the baked variants inherit them */
  materialsReady: Promise<unknown>,
) {
  const meta = (await fetch("/models/villa_bake.json")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)) as BakeMeta | null;
  if (!meta) return null;
  const [g, light, ao] = await Promise.all([
    gltf.loadAsync("/models/villa_bake.glb"),
    textures.loadAsync(meta.lightmap),
    textures.loadAsync(meta.ao),
    materialsReady,
  ]);
  for (const t of [light, ao]) {
    t.channel = 1;
    t.flipY = false; // glTF UV convention, as Blender wrote it
    t.needsUpdate = true;
  }
  light.colorSpace = THREE.SRGBColorSpace; // the encoding's gamma decodes as sRGB
  ao.colorSpace = THREE.NoColorSpace;
  const baked = new Map<string, T.Mesh>();
  g.scene.traverse((o) => {
    if ((o as T.Mesh).isMesh) baked.set(o.name, o as T.Mesh);
  });
  const variants = new Map<T.Material, T.MeshStandardMaterial>();
  let applied = 0,
    skipped = 0;
  const near = (a: number, b: number) => Math.abs(a - b) < 0.02;
  scene.traverse((o) => {
    const m = o as T.Mesh;
    if (!m.userData["bake"]) return;
    const b = baked.get(m.name),
      f = meta.meshes[m.name];
    const now = fingerprint(THREE, m);
    // both the live mesh and the baked geometry must match what was baked (a baked file
    // with transformed/quantized positions would fail the size check and be skipped)
    const bakedSize = b?.geometry.getAttribute("uv1") ? fingerprint(THREE, b).s : null;
    const ok =
      b &&
      f &&
      bakedSize &&
      near(now.x, f.x) &&
      near(now.z, f.z) &&
      now.s.every((v, i) => near(v, f.s[i]!)) &&
      bakedSize.every((v, i) => near(v, f.s[i]!));
    if (!ok) return void skipped++;
    m.geometry = b.geometry;
    const src = m.material as T.MeshStandardMaterial;
    let v = variants.get(src);
    if (!v) {
      v = src.clone();
      v.lightMap = light;
      v.aoMap = ao;
      v.lightMapIntensity = 0;
      v.aoMapIntensity = 0;
      // three.js applies an aoMap to indirect light only; these rooms are lit mostly by
      // direct lamp light, so let the baked AO soften direct light in corners too (partly:
      // real lamps still reach into corners, just less)
      v.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace(
          "#include <aomap_fragment>",
          `#include <aomap_fragment>
          #ifdef USE_AOMAP
            reflectedLight.directDiffuse *= mix(1.0, ambientOcclusion, 0.55);
            reflectedLight.directSpecular *= mix(1.0, ambientOcclusion, 0.55);
          #endif`,
        );
      };
      v.customProgramCacheKey = () => "baked-ao-direct";
      variants.set(src, v);
    }
    m.material = v;
    applied++;
  });
  // `variants` maps each live material to its baked copy, so colour changes made to the live
  // material (the build story paints raw plaster white) can be mirrored onto the copy
  return {
    mats: [...variants.values()],
    variants,
    scale: meta.scale,
    applied,
    skipped,
    light,
    ao,
  };
}
