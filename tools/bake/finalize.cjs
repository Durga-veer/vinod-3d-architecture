// usage: node finalize.cjs <toolDir> <exportJson> <bakeDir> <publicDir>
// Turns a Blender bake into the site's files: WebP maps, a meshopt-compressed GLB with the
// lightmap UVs, and villa_bake.json (fingerprints + encoding scale) for applyBake().
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
const [toolDir, exportJson, bakeDir, pub] = process.argv.slice(2);
const sharp = require(path.join(toolDir, "node_modules", "sharp"));
const gt = path.join(toolDir, "node_modules", "@gltf-transform", "cli", "bin", "cli.js");

(async () => {
  const exp = JSON.parse(fs.readFileSync(exportJson, "utf8"));
  const bake = JSON.parse(fs.readFileSync(path.join(bakeDir, "bake.json"), "utf8"));
  const tex = path.join(pub, "textures"),
    mod = path.join(pub, "models");
  await sharp(path.join(bakeDir, "villa_bounce.png"))
    .webp({ quality: 88, effort: 6 })
    .toFile(path.join(tex, "villa_bounce.webp"));
  await sharp(path.join(bakeDir, "villa_ao.png"))
    .greyscale()
    .webp({ quality: 85, effort: 6 })
    .toFile(path.join(tex, "villa_ao.webp"));
  // No meshopt here: its quantization moves a dequantize scale into each node's transform,
  // and applyBake() takes only the geometry. Just strip unused data (~130 KB, gzipped by the host).
  execFileSync(
    process.execPath,
    [gt, "prune", path.join(bakeDir, "villa_bake.glb"), path.join(mod, "villa_bake.glb")],
    { stdio: "inherit" },
  );
  const meta = {
    meshes: exp.meshes,
    lightmap: "/textures/villa_bounce.webp",
    ao: "/textures/villa_ao.webp",
    scale: bake.scale,
    size: bake.size,
    samples: bake.samples,
  };
  fs.writeFileSync(path.join(mod, "villa_bake.json"), JSON.stringify(meta));
  for (const f of [
    path.join(tex, "villa_bounce.webp"),
    path.join(tex, "villa_ao.webp"),
    path.join(mod, "villa_bake.glb"),
    path.join(mod, "villa_bake.json"),
  ])
    console.log(path.basename(f), Math.round(fs.statSync(f).size / 1024), "KB");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
