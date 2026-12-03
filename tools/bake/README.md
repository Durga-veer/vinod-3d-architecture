# Baked lighting for the homepage villa

The homepage 3D scene (`src/components/LuxuryScene.tsx`) uses lighting pre-calculated in
Blender: **bounce light** (indirect diffuse) and **ambient occlusion**, stored in one shared
lightmap atlas. The runtime side is `src/components/luxury-bake.ts`. These scripts produce
the files it loads:

| File                                | What it is                                                     |
| ----------------------------------- | -------------------------------------------------------------- |
| `public/models/villa_bake.glb`      | the baked surfaces (`bk0`…) with a second UV set for the atlas |
| `public/models/villa_bake.json`     | per-surface fingerprints and the lightmap's encoding scale     |
| `public/textures/villa_bounce.webp` | bounce light, gamma-encoded                                    |
| `public/textures/villa_ao.webp`     | ambient occlusion                                              |

Each surface is checked against its fingerprint (size and position) at load. If the villa
changes and a surface no longer matches, it simply stays unbaked, so an old bake never shows
wrong light. **Re-bake after changing the villa's architecture.**

## Re-baking

Needs: Blender 4.5 LTS (portable zip from blender.org is fine), Node, and a folder with
`npm i @gltf-transform/cli@4.5.1` (which brings `sharp`).

1. Start the local receiver (writes the export into `<bakeDir>`):
   `node tools/bake/receiver.cjs <bakeDir> 8765`
2. Run the dev server and open the scene with `?bake-export` (any page rendering
   `LuxuryScene`), scroll until the villa is finished and lit, then in the browser console:
   `await window.__luxBakeExport()`
   This writes `villa_export.glb` and `villa_export.json` into `<bakeDir>`.
3. Bake (2048 px, 128 samples took about 25 minutes on a 12-thread laptop CPU):
   `blender --background --factory-startup --python tools/bake/bake.py -- <bakeDir>/villa_export.glb <bakeDir>/out 2048 128`
4. Install into the site:
   `node tools/bake/finalize.cjs <gltfToolDir> <bakeDir>/villa_export.json <bakeDir>/out public`

In dev, add `?nobake` to compare with real-time lighting only.
