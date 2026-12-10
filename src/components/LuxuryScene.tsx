import { useEffect, useRef } from "react";
import type * as T from "three";
import { ambienceMix } from "@/lib/ambience";

/**
 * Homepage backdrop: a lakefront villa in the city at night, built as you scroll the way a
 * real site builds it. The story opens on a single brick in a spotlight, which settles on the
 * first pallet delivered. Then the plot is marked out in lime, footings and plinth beams are
 * poured, steel cages rise for the columns and are boxed in plywood and cast; each slab is
 * propped, decked, steel-fixed and poured; the walls go up in fired brick and AAC block; then
 * plaster, paint, timber cladding and glass. A tower crane, scaffolding and floodlights work
 * the site and leave before the lights come on, the garden grows and the camera pulls back.
 * Around it: a street grid of lit towers, traffic and a lakefront promenade.
 * Procedural geometry, photo-scanned PBR textures and a real night-sky HDRI from
 * /public/textures (Poly Haven, CC0). three.js loads lazily; the canvas is decorative
 * (aria-hidden).
 *
 * Desktop: mirror reflections, ambient occlusion and bloom (AO drops out on slow GPUs).
 * Phones: lighter reflections, no AO, a smaller city. Reduced motion: no animation loop,
 * renders on scroll. Dev only: `?story=0.4` pins the story at that progress.
 */

// camera path keyframes over story progress 0..1 (metres; the villa faces +z, the lake)
const PATH: { pos: [number, number, number]; look: [number, number, number] }[] = [
  { pos: [6, 5.2, 28], look: [-3, 3.7, -3] }, // the brick up front, the blueprint villa behind
  { pos: [9, 8, 22], look: [-1.5, 1.2, -4] }, // footings, then the first columns cast
  { pos: [16, 9, 31], look: [0, 3.2, -3] }, // the first slab poured, the crane working
  { pos: [-6, 21, 28], look: [0, 2.5, -4] }, // aerial: the roof slab steel-fixed and cast
  { pos: [1, 5, 17], look: [-9.4, 3.8, -4] }, // the brick wall climbing
  { pos: [-21, 3.6, 12], look: [-4, 2.4, -1] }, // pool side: finished, lights come on
  { pos: [7.5, 1.9, 17.5], look: [0, 3.6, -3] }, // the jetty, garden growing
  { pos: [0, 7.5, 40], look: [0, 3.6, -3] }, // the finished villa, wide
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

export default function LuxuryScene({ reduced }: { reduced: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const turnHint = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};

    Promise.all([
      import("three"),
      import("three/examples/jsm/objects/Reflector.js"),
      import("three/examples/jsm/loaders/RGBELoader.js"),
      import("three/examples/jsm/postprocessing/EffectComposer.js"),
      import("three/examples/jsm/postprocessing/RenderPass.js"),
      import("three/examples/jsm/postprocessing/GTAOPass.js"),
      import("three/examples/jsm/postprocessing/UnrealBloomPass.js"),
      import("three/examples/jsm/postprocessing/OutputPass.js"),
      import("three/examples/jsm/geometries/RoundedBoxGeometry.js"),
      import("three/examples/jsm/loaders/GLTFLoader.js"),
      import("three/examples/jsm/libs/meshopt_decoder.module.js"),
      import("three/examples/jsm/postprocessing/ShaderPass.js"),
    ]).then(
      ([
        THREE,
        { Reflector },
        { RGBELoader },
        { EffectComposer },
        { RenderPass },
        { GTAOPass },
        { UnrealBloomPass },
        { OutputPass },
        { RoundedBoxGeometry },
        { GLTFLoader },
        { MeshoptDecoder },
        { ShaderPass },
      ]) => {
        const el = host.current;
        if (disposed || !el) return;
        seed = 11;

        let renderer: T.WebGLRenderer;
        try {
          renderer = new THREE.WebGLRenderer({
            antialias: true,
            powerPreference: "high-performance",
          });
        } catch {
          return; // no WebGL: the page simply keeps its dark background
        }
        const mobile = window.innerWidth < 768;
        const nav = navigator as Navigator & { deviceMemory?: number };
        const lowPower =
          mobile && ((nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 3);
        const size = () => ({ w: window.innerWidth, h: window.innerHeight });
        const s0 = size();
        renderer.setPixelRatio(
          Math.min(window.devicePixelRatio, lowPower ? 1 : mobile ? 1.25 : 1.3),
        );
        renderer.setSize(s0.w, s0.h);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.9;
        renderer.shadowMap.enabled = !lowPower;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        el.appendChild(renderer.domElement);
        renderer.domElement.style.opacity = "0";
        renderer.domElement.style.transition = "opacity 1.6s ease";

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x05080d);
        scene.fog = new THREE.FogExp2(0x04070c, 0.006);
        const camera = new THREE.PerspectiveCamera(mobile ? 52 : 36, s0.w / s0.h, 0.3, 1200);

        // Every asset (textures, sky, models) loads through one manager, which reports progress
        // to the page's intro screen (IntroLoader) as window events: "lux:progress" {loaded,
        // total} and "lux:ready". The scene renders with fallbacks meanwhile; nothing waits.
        const manager = new THREE.LoadingManager();
        const emit = (type: string, detail?: object) =>
          window.dispatchEvent(new CustomEvent(type, { detail }));
        manager.onProgress = (_url, loaded, total) => emit("lux:progress", { loaded, total });
        manager.onLoad = () => emit("lux:ready");
        manager.onError = () => {}; // a failed asset keeps its fallback; progress still completes
        // one animation clock shared by every patched shader (wind, fire, pool, particles)
        const uTime = { value: 0 };
        const fireOn = { value: 0 }; // the fireplace is lit with the rest of the villa's lights

        // ---------- materials (plain colours first, photo textures swap in when loaded) ----------
        const std = (o: T.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
        const M = {
          plaster: std({ color: 0xeeeae2, roughness: 0.85 }),
          stone: std({ color: 0x8b8378, roughness: 0.8 }),
          wood: std({ color: 0x7a5236, roughness: 0.6 }),
          deck: std({ color: 0x6b4a32, roughness: 0.65 }),
          travertine: std({ color: 0xd9cdb8, roughness: 0.7 }),
          lawn: std({ color: 0x24361c, roughness: 1 }),
          hedge: std({ color: 0x1c2e17, roughness: 0.95 }),
          dark: std({ color: 0x15171a, metalness: 0.6, roughness: 0.4 }),
          steel: std({ color: 0x2a2d31, metalness: 0.85, roughness: 0.3 }),
          sofa: std({ color: 0xcfc3ae, roughness: 0.9 }),
          oak: std({ color: 0x8a6440, roughness: 0.5 }),
          glass: new THREE.MeshPhysicalMaterial({
            color: 0x1a2630,
            roughness: 0.04,
            metalness: 0,
            transparent: true,
            opacity: 0.22,
            envMapIntensity: 1.6,
            depthWrite: false,
          }),
          led: std({ color: 0x111111, emissive: 0xffd2a0, emissiveIntensity: 5 }),
          lamp: std({ color: 0x111111, emissive: 0xffc98a, emissiveIntensity: 7 }),
          poolWater: std({
            color: 0x0a6f8f,
            emissive: 0x14b8e6,
            emissiveIntensity: 1.1,
            roughness: 0.08,
            transparent: true,
            opacity: 0.92,
          }),
        };
        // Colours the build animates: walls and slabs are raw cement until they're painted;
        // the plot is bare earth until the lawn goes in. These hold each finish's own tint
        // (the PBR loader updates them once the photo textures arrive).
        const plasterTint = M.plaster.color.clone();
        const lawnTint = M.lawn.color.clone();
        const soilTint = new THREE.Color(0x2f241a);
        // Surfaces that get baked light (Blender: bounce light + ambient occlusion, see
        // luxury-bake.ts): the architecture's opaque finishes. Each qualifying block is named
        // bk0, bk1, … in creation order when it's made, which the bake data is keyed by.
        const BAKE = new Set<T.Material>([M.plaster, M.stone, M.wood, M.deck, M.travertine, M.oak]);
        let bakeN = 0;

        // the pool's light ripples: moving caustics modulate the water's glow
        M.poolWater.onBeforeCompile = (sh) => {
          sh.uniforms["uTime"] = uTime;
          sh.vertexShader = sh.vertexShader
            .replace("#include <common>", "#include <common>\nvarying vec3 vWp;")
            .replace(
              "#include <begin_vertex>",
              "#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.0)).xyz;",
            );
          sh.fragmentShader = sh.fragmentShader
            .replace(
              "#include <common>",
              "#include <common>\nuniform float uTime;\nvarying vec3 vWp;",
            )
            .replace(
              "#include <emissivemap_fragment>",
              `#include <emissivemap_fragment>
              vec2 cp = vWp.xz * 1.6;
              float c1 = sin(cp.x * 3.1 + uTime * 0.9 + sin(cp.y * 2.3 + uTime * 1.3));
              float c2 = sin(cp.y * 3.7 - uTime * 0.7 + sin(cp.x * 1.9 - uTime * 1.1));
              float caustic = pow(1.0 - abs(c1 * c2), 6.0);
              totalEmissiveRadiance *= 0.72 + 0.9 * caustic;`,
            );
        };
        M.poolWater.customProgramCacheKey = () => "pool-caustics";

        // interior "rooms" behind the glass: a warm wall with soft pools of lamplight
        const roomTex = (() => {
          const c = document.createElement("canvas");
          c.width = 512;
          c.height = 256;
          const g = c.getContext("2d")!;
          const bg = g.createLinearGradient(0, 0, 0, 256);
          bg.addColorStop(0, "#3a2414");
          bg.addColorStop(1, "#7a4a24");
          g.fillStyle = bg;
          g.fillRect(0, 0, 512, 256);
          for (let i = 0; i < 6; i++) {
            const x = 40 + i * 86 + rnd() * 20;
            const r = g.createRadialGradient(x, 40, 4, x, 90, 130);
            r.addColorStop(0, "rgba(255,214,160,0.95)");
            r.addColorStop(1, "rgba(255,170,90,0)");
            g.fillStyle = r;
            g.fillRect(0, 0, 512, 256);
          }
          const t = new THREE.CanvasTexture(c);
          t.colorSpace = THREE.SRGBColorSpace;
          return t;
        })();
        const roomMat = new THREE.MeshBasicMaterial({ map: roomTex, color: 0xffffff, fog: false });
        roomMat.color.setScalar(1.6); // HDR: a little of it blooms

        // ---------- geometry helpers ----------
        /** Box with UVs scaled so `tile` metres = one texture repeat on every face. */
        const boxGeo = (w: number, h: number, d: number, tile = 2) => {
          const g = new THREE.BoxGeometry(w, h, d);
          const uv = g.attributes["uv"] as T.BufferAttribute;
          const dims = [
            [d, h],
            [d, h],
            [w, d],
            [w, d],
            [w, h],
            [w, h],
          ];
          for (let f = 0; f < 6; f++)
            for (let k = 0; k < 4; k++) {
              const i = f * 4 + k;
              uv.setXY(i, (uv.getX(i) * dims[f]![0]!) / tile, (uv.getY(i) * dims[f]![1]!) / tile);
            }
          return g;
        };
        const geos: T.BufferGeometry[] = [];

        // ---------- build story: each piece knows when (story progress 0..1) it arrives ----------
        // rise: grows up from its base · drop: lowers into place from above · grow: scales up
        // Site equipment and temporary works also leave again (c..d): the arrival in reverse.
        type Kind = "rise" | "drop" | "grow";
        type Piece = {
          o: T.Object3D;
          kind: Kind;
          a: number;
          b: number;
          c: number;
          d: number;
          y: number;
          h: number;
        };
        const pieces: Piece[] = [];
        let phase: { t0: number; t1: number; kind: Kind; items: Piece[] } | null = null;
        const beginPhase = (t0: number, t1: number, kind: Kind) => {
          phase = { t0, t1, kind, items: [] };
        };
        /** Stagger the phase's pieces so they arrive one after another across its window. */
        const endPhase = () => {
          if (!phase) return;
          const { t0, t1, items } = phase;
          const span = t1 - t0,
            n = items.length;
          const dur = Math.min(span, Math.max(span * 0.3, (span / Math.max(1, n)) * 4));
          items.forEach((it, i) => {
            it.a = t0 + (span - dur) * (n > 1 ? i / (n - 1) : 0);
            it.b = it.a + dur;
          });
          phase = null;
        };
        const track = (o: T.Object3D, h: number) => {
          if (!phase) return;
          const it: Piece = { o, kind: phase.kind, a: 0, b: 1, c: 2, d: 2.01, y: o.position.y, h };
          pieces.push(it);
          phase.items.push(it);
        };
        /** Every piece tracked since index `from` leaves again over story progress c..d. */
        const leave = (from: number, c: number, d: number) => {
          for (let i = from; i < pieces.length; i++) Object.assign(pieces[i]!, { c, d });
        };
        /** Axis-aligned box from min/max corners. */
        const block = (
          mat: T.Material,
          x0: number,
          x1: number,
          y0: number,
          y1: number,
          z0: number,
          z1: number,
          tile = 2,
          shadow = true,
          parent: T.Object3D = scene,
        ) => {
          const g = boxGeo(x1 - x0, y1 - y0, z1 - z0, tile);
          geos.push(g);
          const m = new THREE.Mesh(g, mat);
          m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
          m.castShadow = shadow;
          m.receiveShadow = true;
          parent.add(m);
          track(m, y1 - y0);
          // bakeable: an architectural finish, big enough to matter, not the 68 m waterline
          const w = x1 - x0,
            h = y1 - y0,
            d = z1 - z0;
          if (
            BAKE.has(mat) &&
            parent === scene &&
            2 * (w * h + w * d + h * d) > 1 &&
            Math.max(w, d) < 40
          ) {
            m.name = `bk${bakeN++}`;
            m.userData["bake"] = true;
          }
          return m;
        };

        // ---------- lake (mirror with ripples) ----------
        const rippleShader = {
          name: "LakeReflector",
          uniforms: {
            color: { value: null },
            tDiffuse: { value: null },
            textureMatrix: { value: null },
            time: { value: 0 },
          },
          vertexShader: /* glsl */ `
            uniform mat4 textureMatrix;
            varying vec4 vUv;
            varying vec3 vWorld;
            void main() {
              vUv = textureMatrix * vec4(position, 1.0);
              vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }`,
          fragmentShader: /* glsl */ `
            uniform vec3 color;
            uniform sampler2D tDiffuse;
            uniform float time;
            varying vec4 vUv;
            varying vec3 vWorld;
            void main() {
              vec2 p = vWorld.xz;
              vec2 d = vec2(
                sin(p.x * 0.9 + time * 0.7) + 0.6 * sin(p.y * 1.7 - time * 0.9) + 0.3 * sin((p.x + p.y) * 3.1 + time * 1.3),
                cos(p.y * 1.1 + time * 0.6) + 0.5 * sin(p.x * 2.3 + time * 1.1) + 0.3 * cos((p.x - p.y) * 2.7 - time)
              ) * 0.0022;
              vec4 uv = vUv;
              uv.xy += d * uv.w;
              vec3 refl = texture2DProj(tDiffuse, uv).rgb;
              // deep water: dark tint, slightly brighter toward the horizon
              float far = clamp(length(vWorld - cameraPosition) / 260.0, 0.0, 1.0);
              vec3 col = refl * color * (0.75 + 0.25 * far) + vec3(0.004, 0.008, 0.012);
              gl_FragColor = vec4(col, 1.0);
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
            }`,
        };
        // the lake lies in front of the plot (+z); the city's land covers everything behind
        const lakeGeo = new THREE.PlaneGeometry(1600, 340).translate(0, -175, 0);
        geos.push(lakeGeo);
        const rs = mobile ? 0.3 : 0.45; // reflection resolution: ripples soften it anyway
        const lake = new Reflector(lakeGeo, {
          textureWidth: Math.round(s0.w * rs * renderer.getPixelRatio()),
          textureHeight: Math.round(s0.h * rs * renderer.getPixelRatio()),
          color: 0x6f7e88,
          clipBias: 0.003,
          shader: rippleShader,
          multisample: 0,
        });
        lake.rotation.x = -Math.PI / 2;
        lake.position.y = 0;
        scene.add(lake);
        const lakeTime = (lake.material as T.ShaderMaterial).uniforms["time"]!;

        // ---------- site: lawn plateau, stone edge, travertine terrace ----------
        const G = 0.55; // ground level above the water
        block(M.stone, -34, 34, -0.6, G - 0.05, 5.6, 6.2, 1.6); // retaining wall at the waterline
        block(M.lawn, -34, 34, -0.6, G - 0.02, -40, 5.6, 4, false);
        beginPhase(0.72, 0.77, "rise"); // the terrace is paved once the site is cleared
        block(M.travertine, -14, 13, G - 0.02, G + 0.06, -12, 5.6, 1.2); // terrace
        endPhase();
        block(M.travertine, -14.5, 13.5, G - 0.6, G + 0.07, 5.55, 6.3, 1.2); // coping on the wall

        // raised pool on the terrace: thin stone rim around glowing water
        const PT = G + 0.5; // rim top
        beginPhase(0.74, 0.8, "rise");
        block(M.travertine, -12.6, -2, G + 0.06, PT, 1.2, 1.4, 1); // back rim
        block(M.travertine, -12.6, -2, G + 0.06, PT, 4.6, 4.8, 1); // front rim
        block(M.travertine, -12.6, -12.4, G + 0.06, PT, 1.4, 4.6, 1);
        block(M.travertine, -2.2, -2, G + 0.06, PT, 1.4, 4.6, 1);
        const pool = block(M.poolWater, -12.4, -2.2, G + 0.06, PT - 0.06, 1.4, 4.6, 2, false);
        pool.receiveShadow = false;
        endPhase();

        // teak jetty with lamps
        beginPhase(0.76, 0.83, "rise");
        block(M.deck, 4.8, 7.2, 0.32, 0.45, 6.2, 18, 1.5);
        for (let z = 7.5; z <= 17.5; z += 2.5)
          for (const x of [4.95, 7.05])
            block(M.dark, x - 0.08, x + 0.08, -0.6, 0.32, z - 0.08, z + 0.08, 1);
        for (const z of [9, 13, 17.4])
          for (const x of [4.95, 7.05]) {
            block(M.dark, x - 0.05, x + 0.05, 0.45, 1.25, z - 0.05, z + 0.05, 1, false);
            block(M.lamp, x - 0.07, x + 0.07, 1.25, 1.33, z - 0.07, z + 0.07, 1, false);
          }
        endPhase();

        // ---------- the villa ----------
        const GF = G + 0.06; // finished floor
        const S1 = GF + 3.5; // first-floor slab underside
        const FF = S1 + 0.38;
        const RF = FF + 3.2; // roof slab underside
        /**
         * Floor-to-ceiling glazing facing +z (or -x/+x) with thin dark mullions. By default a
         * lit "room" plane and furniture silhouettes sit behind it (rooms the camera never
         * enters); `room: false` leaves the glass clear for a modelled interior, and
         * `furnish: false` keeps the lit room and pendants but leaves the furniture to models.
         */
        const glazing = (
          axis: "z" | "x",
          a0: number,
          a1: number,
          y0: number,
          y1: number,
          at: number,
          dir: 1 | -1,
          bay = 2.4,
          room = true,
          furnish = room,
        ) => {
          const len = a1 - a0;
          const n = Math.max(1, Math.round(len / bay));
          const pane = new THREE.PlaneGeometry(len, y1 - y0);
          const roomGeo = new THREE.PlaneGeometry(len, y1 - y0);
          geos.push(pane, roomGeo);
          const g = new THREE.Mesh(pane, M.glass);
          const r = new THREE.Mesh(roomGeo, roomMat);
          r.visible = room;
          const depth = 3.2;
          if (axis === "z") {
            g.position.set((a0 + a1) / 2, (y0 + y1) / 2, at);
            r.position.set((a0 + a1) / 2, (y0 + y1) / 2, at - dir * depth);
            if (dir < 0) {
              g.rotation.y = Math.PI;
              r.rotation.y = Math.PI;
            }
          } else {
            g.position.set(at, (y0 + y1) / 2, (a0 + a1) / 2);
            r.position.set(at - dir * depth, (y0 + y1) / 2, (a0 + a1) / 2);
            g.rotation.y = r.rotation.y = (dir * Math.PI) / 2;
          }
          scene.add(g);
          if (room) {
            scene.add(r);
            track(r, y1 - y0);
          }
          track(g, y1 - y0);
          for (let i = 0; i <= n; i++) {
            const a = a0 + (len * i) / n;
            if (axis === "z") block(M.dark, a - 0.04, a + 0.04, y0, y1, at - 0.06, at + 0.06, 1);
            else block(M.dark, at - 0.06, at + 0.06, y0, y1, a - 0.04, a + 0.04, 1);
          }
          // furniture silhouettes and a pendant per bay, between the glass and the lit wall
          for (let i = 0; i < (room ? n : 0); i++) {
            const a = a0 + (len * (i + 0.5)) / n;
            const off = dir * (depth * 0.55);
            const place = (m: T.Mesh) => {
              if (axis === "z") m.position.set(a, m.position.y, at - off);
              else m.position.set(at - off, m.position.y, a);
              scene.add(m);
              track(m, 0.5);
            };
            if (!furnish) {
              // pendants only
            } else if (i % 2 === 0) {
              const s = new THREE.Mesh(boxGeo(1.8, 0.45, 0.8), M.sofa);
              s.position.y = y0 + 0.22;
              if (axis === "x") s.rotation.y = Math.PI / 2;
              place(s);
            } else {
              const t = new THREE.Mesh(boxGeo(1.2, 0.06, 0.7), M.oak);
              t.position.y = y0 + 0.74;
              if (axis === "x") t.rotation.y = Math.PI / 2;
              place(t);
            }
            const pend = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.18, 16), M.lamp);
            geos.push(pend.geometry);
            pend.position.y = y1 - 0.7;
            place(pend);
          }
        };

        // Brick feature wall (left), built course by course once the frame is cast. The story's
        // opening shot is one brick, which multiplies into the first pallet on site and
        // settles on top of it; the mason takes from that stack. Running bond, two bricks
        // deep, one instanced draw.
        const WALL = { x0: -10.1, x1: -9.4, z0: -10, z1: 0.4, y0: GF, y1: RF + 0.35 };
        const BL = 0.69, // brick length, height and width (a brick scaled up 3x)
          BH = 0.225,
          BW = 0.33,
          MORTAR = 0.018;
        const rows = Math.floor((WALL.y1 - WALL.y0) / BH);
        type Brick = {
          pos: T.Vector3;
          scl: T.Vector3;
          src: T.Vector3;
          rot: T.Quaternion;
          a: number;
          b: number;
        };
        const bricks: Brick[] = [];
        for (let r = 0; r < rows; r++) {
          const y = WALL.y0 + (r + 0.5) * BH;
          for (let z = WALL.z0 - (r % 2 ? BL / 2 : 0); z < WALL.z1; z += BL) {
            const za = Math.max(z, WALL.z0),
              zb = Math.min(z + BL, WALL.z1);
            if (zb - za < 0.15) continue;
            for (const x of [WALL.x0 + BW / 2 + 0.01, WALL.x1 - BW / 2 - 0.01])
              bricks.push({
                pos: new THREE.Vector3(x, y, (za + zb) / 2),
                scl: new THREE.Vector3(BW - MORTAR, BH - MORTAR, zb - za - MORTAR),
                src: new THREE.Vector3(),
                rot: new THREE.Quaternion(),
                a: 0,
                b: 0,
              });
          }
        }
        const brickMat = std({ color: 0xffffff, roughness: 0.88 });
        // bevelled edges catch highlights like real fired clay (unit box, scaled per brick);
        // phones get a single-step bevel: a third of the triangles across ~1,100 bricks
        const brickGeo = new RoundedBoxGeometry(1, 1, 1, mobile ? 1 : 2, 0.12);
        geos.push(brickGeo);
        const wall = new THREE.InstancedMesh(brickGeo, brickMat, bricks.length);
        wall.castShadow = wall.receiveShadow = true;
        // the hero brick floats in front of the plot under a spotlight, then settles on the
        // brick stack (a pallet, 7 x 2 bricks a layer, 6 layers) in the gap left for it
        const HERO = new THREE.Vector3(4.9, 4.4, 21.4); // in the foreground of the opening shot
        const STACK = new THREE.Vector3(-6, G, 4.4); // pallet centre, on the ground
        const PAL_H = 0.14;
        // top layer, middle of the seven columns, back row
        const HERO_REST = new THREE.Vector3(STACK.x, G + PAL_H + 5.5 * BH, STACK.z + BL / 2);
        const bc = new THREE.Color();
        bricks.forEach((k, i) => {
          const row = Math.round((k.pos.y - WALL.y0) / BH - 0.5);
          // courses climb from bottom to top between story 0.36 and 0.54, taken off the stack
          k.a = 0.36 + 0.18 * (row / rows) + rnd() * 0.012;
          k.b = k.a + 0.028;
          k.src.set(
            STACK.x + (rnd() - 0.5) * 2.2,
            G + 1.4 + rnd() * 1.4,
            STACK.z + (rnd() - 0.5) * 1.2,
          );
          k.rot.setFromEuler(new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6));
          // fired clay: every brick a slightly different terracotta
          bc.setHSL(0.035 + rnd() * 0.025, 0.55 + rnd() * 0.15, 0.3 + rnd() * 0.12);
          wall.setColorAt(i, bc);
        });
        // matrices are animated from story progress, so bounds computed up front are wrong
        wall.frustumCulled = false;
        scene.add(wall);
        // fired clay up close: sand grain, dark iron spots, pale lime specks, fire-flash
        // blotches and small pits, painted once into a colour map and a bump-derived normal
        // map (own seeded random, so the scene's other random layouts stay as they were)
        const clay = (() => {
          const N = 512;
          let seed = 7;
          const r = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
          const col = new Float32Array(N * N),
            hgt = new Float32Array(N * N);
          // smooth, non-repeating value noise (tiles across the texture edge)
          const noise = (cells: number) => {
            const g = Array.from({ length: cells * cells }, r);
            const at = (x: number, y: number) =>
              g[((y + cells) % cells) * cells + ((x + cells) % cells)]!;
            return (x: number, y: number) => {
              const fx = (x / N) * cells,
                fy = (y / N) * cells;
              const x0 = Math.floor(fx),
                y0 = Math.floor(fy);
              const tx = fx - x0,
                ty = fy - y0;
              const sx = tx * tx * (3 - 2 * tx),
                sy = ty * ty * (3 - 2 * ty);
              const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
              const bot = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
              return top + (bot - top) * sy - 0.5;
            };
          };
          const n3 = noise(3),
            n7 = noise(7),
            n17 = noise(17),
            n41 = noise(41),
            n97 = noise(97);
          for (let y = 0; y < N; y++)
            for (let x = 0; x < N; x++) {
              const i = y * N + x;
              // kiln mottling at a few scales, then fine sand grain
              col[i] =
                0.9 + n3(x, y) * 0.16 + n7(x, y) * 0.1 + n17(x, y) * 0.05 + (r() - 0.5) * 0.05;
              hgt[i] = n41(x, y) * 0.5 + n97(x, y) * 0.45 + (r() - 0.5) * 0.25;
            }
          const dab = (n: number, rad: number, dc: number, dh: number) => {
            for (let k = 0; k < n; k++) {
              const cx = r() * N,
                cy = r() * N,
                rr = rad * (0.4 + r());
              for (let y = Math.floor(cy - rr); y <= cy + rr; y++)
                for (let x = Math.floor(cx - rr); x <= cx + rr; x++) {
                  const d = Math.hypot(x - cx, y - cy) / rr;
                  if (d > 1) continue;
                  const i = ((y + N) % N) * N + ((x + N) % N),
                    f = 1 - d * d;
                  col[i]! += dc * f;
                  hgt[i]! += dh * f;
                }
            }
          };
          dab(160, 1.3, -0.22, -0.5); // iron spots
          dab(90, 1.1, 0.14, 0.2); // lime and sand specks
          dab(70, 3, -0.04, -1.4); // shallow pits
          dab(70, 26, -0.09, 0); // fire flash: darker, purplish patches from the kiln
          dab(30, 40, 0.06, 0); // and paler, under-fired ones
          const img = (fill: (i: number, d: Uint8ClampedArray, o: number) => void) => {
            const c = document.createElement("canvas");
            c.width = c.height = N;
            const g = c.getContext("2d")!;
            const im = g.createImageData(N, N);
            for (let i = 0; i < N * N; i++) {
              fill(i, im.data, i * 4);
              im.data[i * 4 + 3] = 255;
            }
            g.putImageData(im, 0, 0);
            return c;
          };
          // detail map: neutral around white, so each brick's own clay colour shows through
          const map = new THREE.CanvasTexture(
            img((i, d, o) => {
              const v = Math.max(0, Math.min(1, col[i]!));
              d[o] = 255 * v;
              d[o + 1] = 255 * Math.pow(v, 1.12);
              d[o + 2] = 255 * Math.pow(v, 1.3);
            }),
          );
          map.colorSpace = THREE.SRGBColorSpace;
          const at = (x: number, y: number) => hgt[((y + N) % N) * N + ((x + N) % N)]!;
          const normalMap = new THREE.CanvasTexture(
            img((i, d, o) => {
              const x = i % N,
                y = (i / N) | 0;
              const dx = (at(x + 1, y) - at(x - 1, y)) * 1.4,
                dy = (at(x, y + 1) - at(x, y - 1)) * 1.4;
              const l = Math.hypot(dx, dy, 1);
              d[o] = 128 + (-dx / l) * 127;
              d[o + 1] = 128 + (dy / l) * 127;
              d[o + 2] = 128 + (1 / l) * 127;
            }),
          );
          for (const t of [map, normalMap]) {
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.anisotropy = 4;
          }
          return { map, normalMap };
        })();
        brickMat.map = clay.map;
        brickMat.normalMap = clay.normalMap;
        brickMat.normalScale.set(0.6, 0.6);
        const heroMat = std({
          color: 0x8c3d26,
          roughness: 0.9,
          map: clay.map,
          normalMap: clay.normalMap,
          normalScale: new THREE.Vector2(1.6, 1.6),
        });
        const heroBrick = new THREE.Mesh(new RoundedBoxGeometry(BW, BH, BL, 4, 0.025), heroMat);
        geos.push(heroBrick.geometry);
        heroBrick.castShadow = true;
        scene.add(heroBrick);

        // ground floor: glass living pavilion with a sliding door bay (the camera walks in
        // through it), timber-clad box (right), back wall with the study window. These are
        // the finishes: glass installed, timber cladding fixed and plaster laid over the
        // block walls (see "the building site" for the frame and masonry underneath).
        beginPhase(0.6, 0.67, "rise");
        const DOOR = { x0: -2.7, x1: -0.47 };
        glazing("z", -9.4, DOOR.x0, GF, S1, 0, 1, 2.4, false);
        glazing("z", DOOR.x1, 4, GF, S1, 0, 1, 2.4, false);
        block(M.dark, DOOR.x0 - 0.04, DOOR.x1 + 0.04, S1 - 0.08, S1, -0.06, 0.06, 1); // door head
        endPhase();
        beginPhase(0.57, 0.63, "rise");
        block(M.wood, 4, 9.5, GF, S1, -10, 0, 1.2);
        endPhase();
        beginPhase(0.545, 0.6, "rise");
        const WIN = { x0: -3.4, x1: 1.4, y0: GF + 0.9, y1: S1 - 0.5 };
        block(M.plaster, -9.4, WIN.x0, GF, S1, -10.2, -9.8, 2);
        block(M.plaster, WIN.x1, 9.5, GF, S1, -10.2, -9.8, 2);
        block(M.plaster, WIN.x0, WIN.x1, GF, WIN.y0, -10.2, -9.8, 2);
        block(M.plaster, WIN.x0, WIN.x1, WIN.y1, S1, -10.2, -9.8, 2);
        endPhase();
        // the sliding door: one glass leaf in a thin black frame, outside the fixed panes
        const door = new THREE.Group();
        {
          const w = DOOR.x1 - DOOR.x0,
            h = S1 - 0.08 - GF;
          const leaf = new THREE.Mesh(new THREE.PlaneGeometry(w, h), M.glass);
          geos.push(leaf.geometry);
          door.add(leaf);
          for (const [x0, x1, y0, y1] of [
            [-w / 2, -w / 2 + 0.06, -h / 2, h / 2],
            [w / 2 - 0.06, w / 2, -h / 2, h / 2],
            [-w / 2, w / 2, -h / 2, -h / 2 + 0.06],
            [-w / 2, w / 2, h / 2 - 0.06, h / 2],
            [-w / 2 + 0.06, -w / 2 + 0.1, -0.15, 0.15], // pull handle
          ] as const)
            block(M.dark, x0, x1, y0, y1, -0.02, 0.02, 1, false, door);
          door.position.set((DOOR.x0 + DOOR.x1) / 2, GF + h / 2, 0.1);
          scene.add(door);
          beginPhase(0.64, 0.68, "rise");
          track(door, h);
          endPhase();
        }

        // ---------- the interior (ground floor), after the sample video's walk-through ----------
        // entry and living under a timber ceiling with dark beams, a floating stair on the brick
        // wall, kitchen and dining, a black-framed glass partition, then the study and its laptop
        const beamMat = std({ color: 0x2a1d14, roughness: 0.7 });
        const shelfMat = std({ color: 0x1c1a18, roughness: 0.55 });
        BAKE.add(beamMat).add(shelfMat);
        const rugMat = std({ color: 0x8f8678, roughness: 1 });
        const alu = std({ color: 0xc4c7cb, metalness: 0.85, roughness: 0.32 });
        const fireMat = std({ color: 0x111111, emissive: 0xff8a3a, emissiveIntensity: 0 });
        // a desk-lamp shade glows softly; the villa-wide lamp material would flare at this range
        const lampShade = std({ color: 0xf2e6d2, emissive: 0xffc98a, emissiveIntensity: 1.6 });
        const leather = std({ color: 0x3b2a1f, roughness: 0.55 });
        const interiorMats: T.Material[] = [
          beamMat,
          shelfMat,
          rugMat,
          alu,
          fireMat,
          lampShade,
          leather,
        ];
        const rbox = (w: number, h: number, d: number, r = 0.06) => {
          const g = new RoundedBoxGeometry(w, h, d, 3, r);
          geos.push(g);
          return g;
        };
        const soft = (geo: T.BufferGeometry, mat: T.Material, x: number, y: number, z: number) => {
          const m = new THREE.Mesh(geo, mat);
          m.position.set(x, y, z);
          m.castShadow = m.receiveShadow = true;
          scene.add(m);
          track(m, 0.6);
          return m;
        };
        // Real models (Poly Haven, CC0; /public/models, meshopt + WebP) replace placeholder
        // shapes once loaded. The placeholder stays as the anchor, so the model keeps its place
        // in the build animation; it just stops drawing itself and carries the model. If a
        // model fails to load, the simple shape remains.
        type Swap = {
          host: T.Mesh;
          model: string;
          rotY: number;
          floorY: number; // world height the model's base sits on
          scale: number;
          restY: number;
          also: T.Mesh[]; // further placeholder parts to hide
        };
        const swaps: Swap[] = [];
        const hiddenMat = new THREE.MeshBasicMaterial({ visible: false });
        const swap = (
          host: T.Mesh,
          model: string,
          o: { rotY?: number; floorY?: number; scale?: number; also?: T.Mesh[] } = {},
        ) => {
          swaps.push({
            host,
            model,
            rotY: o.rotY ?? 0,
            floorY: o.floorY ?? GF,
            scale: o.scale ?? 1,
            restY: host.position.y,
            also: o.also ?? [],
          });
          return host;
        };
        /** An invisible anchor for a model with no placeholder shape. */
        const spot = (x: number, y: number, z: number) =>
          soft(rbox(0.3, 0.3, 0.3, 0.02), hiddenMat, x, y, z);
        beginPhase(0.62, 0.7, "rise");
        // shell: oak floor, timber ceiling, beams, an LED cove along the back wall
        const floorMesh = block(M.deck, -9.4, 4, GF - 0.005, GF + 0.015, -9.8, 0, 1.4, false);
        block(M.wood, -9.4, 4, S1 - 0.06, S1 - 0.01, -9.8, 0, 1.2, false);
        for (let x = -8.4; x <= 3.4; x += 1.9)
          block(beamMat, x - 0.11, x + 0.11, S1 - 0.38, S1 - 0.06, -9.8, 0, 1);
        block(M.led, -9.3, 3.9, S1 - 0.12, S1 - 0.09, -9.72, -9.64, 1, false);
        // floating oak stair rising along the brick wall
        for (let i = 0; i < 14; i++) {
          const y = GF + 0.25 * (i + 1),
            z = -0.9 - i * 0.33;
          block(M.oak, -9.38, -8.3, y - 0.07, y, z - 0.31, z, 1);
        }
        // living: rug, sofa facing the lake, coffee table, floor lamp; fireplace on the timber wall
        block(rugMat, -7.6, -3.6, GF + 0.015, GF + 0.03, -3.4, -0.9, 1, false);
        const sofaBack = soft(rbox(3, 0.5, 0.22), M.sofa, -5.6, GF + 0.62, -3.5);
        swap(soft(rbox(3, 0.42, 0.95), M.sofa, -5.6, GF + 0.21, -3.05), "sofa_03", {
          also: [sofaBack],
        });
        swap(soft(rbox(0.95, 0.42, 1.6), M.sofa, -7.6, GF + 0.21, -2.2), "modern_arm_chair_01", {
          rotY: Math.PI / 2,
        });
        swap(
          soft(rbox(1.3, 0.32, 0.7, 0.03), M.oak, -5.4, GF + 0.16, -1.8),
          "modern_coffee_table_01",
        );
        swap(spot(3.25, GF + 0.15, -0.35), "potted_plant_02");
        block(M.dark, -8.05, -7.97, GF, GF + 1.5, -1.3, -1.22, 1);
        soft(new THREE.CylinderGeometry(0.18, 0.22, 0.3, 20), M.lamp, -8.01, GF + 1.62, -1.26);
        block(M.dark, 3.55, 3.99, GF, GF + 2.7, -3.3, -0.7, 1); // fireplace surround
        block(fireMat, 3.52, 3.56, GF + 0.42, GF + 0.78, -2.7, -1.3, 1, false);
        // live flames in the fireplace opening: two layers of rising, flickering noise
        const flameMat = new THREE.ShaderMaterial({
          uniforms: { uTime, uOn: fireOn },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: /* glsl */ `
            uniform float uTime, uOn;
            varying vec2 vUv;
            float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            float n(vec2 p) {
              vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
              return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
            }
            void main() {
              vec2 uv = vUv;
              float t = uTime;
              float q = n(vec2(uv.x * 7.0, uv.y * 3.0 - t * 2.4)) * 0.6
                + n(vec2(uv.x * 15.0 + 3.0, uv.y * 6.0 - t * 3.8)) * 0.4;
              // tongues: strong at the base, licking upward, ragged at the tips
              float body = (1.0 - uv.y) * (0.75 + 0.5 * q) - uv.y * 0.35;
              float edge = smoothstep(0.0, 0.06, uv.x) * smoothstep(1.0, 0.94, uv.x);
              float f = smoothstep(0.18, 0.75, body) * edge;
              vec3 col = mix(vec3(1.0, 0.28, 0.04), vec3(1.0, 0.82, 0.42), smoothstep(0.4, 1.0, f));
              gl_FragColor = vec4(col * f * 2.6 * uOn, f * uOn);
            }`,
        });
        interiorMats.push(flameMat);
        for (const [x, w] of [
          [3.515, 1.36],
          [3.505, 1.2],
        ] as const) {
          const flame = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.36), flameMat);
          geos.push(flame.geometry);
          flame.position.set(x, GF + 0.6, -2);
          flame.rotation.y = -Math.PI / 2; // facing into the room
          scene.add(flame);
          track(flame, 0.36);
        }
        for (const z of [-2.6, -1.3])
          swap(soft(rbox(0.85, 0.7, 0.85), M.sofa, 1.9, GF + 0.35, z), "modern_arm_chair_01", {
            rotY: Math.PI / 2,
          });
        // kitchen island with stools and pendants; dining table under a chandelier
        block(M.dark, -6.4, -3.7, GF, GF + 0.86, -5.2, -4.25, 1);
        block(M.travertine, -6.5, -3.6, GF + 0.86, GF + 0.92, -5.3, -4.1, 1);
        for (const x of [-5.9, -5.05, -4.2]) {
          const leg = block(M.dark, x - 0.025, x + 0.025, GF, GF + 0.63, -3.775, -3.725, 1);
          swap(
            soft(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 18), M.oak, x, GF + 0.66, -3.75),
            "bar_chair_round_01",
            {
              rotY: Math.PI,
              also: [leg],
            },
          );
          soft(new THREE.CylinderGeometry(0.12, 0.16, 0.2, 16), M.lamp, x, S1 - 1.15, -4.72);
        }
        swap(spot(-5.05, GF + 1.07, -4.7), "ceramic_vase_01", { floorY: GF + 0.92 });
        block(M.oak, 0.2, 3.1, GF + 0.72, GF + 0.77, -5.4, -4.2, 1);
        block(M.dark, 0.5, 2.8, GF, GF + 0.72, -4.85, -4.75, 1);
        for (const x of [0.75, 1.65, 2.55])
          for (const z of [-5.75, -3.85])
            swap(soft(rbox(0.5, 0.85, 0.5, 0.05), M.sofa, x, GF + 0.42, z), "dining_chair_02", {
              rotY: z < -4.8 ? 0 : Math.PI,
            });
        swap(spot(1.65, GF + 0.92, -4.8), "potted_plant_04", { floorY: GF + 0.77, scale: 0.8 });
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          soft(
            new THREE.SphereGeometry(0.09, 14, 10),
            M.lamp,
            1.65 + Math.cos(a) * 0.45,
            S1 - 1.05 - (i % 3) * 0.12,
            -4.8 + Math.sin(a) * 0.3,
          );
        }
        // the study's black-framed glass partition, with an opening the camera passes through
        const PZ = -6.3;
        for (const [x0, x1] of [
          [-9.4, -2.5],
          [0.1, 4],
        ] as const) {
          const pane = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, S1 - 0.38 - GF), M.glass);
          geos.push(pane.geometry);
          pane.position.set((x0 + x1) / 2, (GF + S1 - 0.38) / 2, PZ);
          scene.add(pane);
          track(pane, S1 - 0.38 - GF);
          for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / Math.round((x1 - x0) / 1.15))
            block(M.dark, x - 0.025, x + 0.025, GF, S1 - 0.38, PZ - 0.025, PZ + 0.025, 1);
          block(M.dark, x0, x1, GF + 2.2, GF + 2.24, PZ - 0.025, PZ + 0.025, 1);
        }
        block(M.dark, -2.5, 0.1, S1 - 0.42, S1 - 0.38, PZ - 0.03, PZ + 0.03, 1);
        // the study: shelves either side of the window, desk, lamp, books
        const books: [number, number, number, number][] = []; // x, y, z, height
        for (const [x0, x1] of [
          [-7.6, -3.75],
          [1.75, 3.95],
        ] as const) {
          // open shelving: thin back and sides, so the books read
          block(shelfMat, x0, x1, GF, S1 - 0.4, -9.8, -9.74, 1);
          block(shelfMat, x0, x0 + 0.05, GF, S1 - 0.4, -9.8, -9.36, 1);
          block(shelfMat, x1 - 0.05, x1, GF, S1 - 0.4, -9.8, -9.36, 1);
          block(shelfMat, x0, x1, S1 - 0.45, S1 - 0.4, -9.8, -9.36, 1);
          for (let k = 0; k < 5; k++) {
            const y = GF + 0.35 + k * 0.62;
            block(shelfMat, x0, x1, y, y + 0.04, -9.42, -9.36, 1);
            for (let x = x0 + 0.08; x < x1 - 0.1; x += 0.07 + rnd() * 0.05)
              if (rnd() > 0.18) books.push([x, y + 0.04, -9.55, 0.28 + rnd() * 0.16]);
          }
        }
        block(M.oak, -2.7, 0.5, GF + 0.74, GF + 0.78, -9.3, -8.55, 1);
        block(shelfMat, -2.6, -2.52, GF, GF + 0.74, -9.25, -8.6, 1);
        block(shelfMat, 0.32, 0.4, GF, GF + 0.74, -9.25, -8.6, 1);
        // chair behind the desk
        swap(
          soft(rbox(0.55, 0.9, 0.55, 0.06), leather, -1.1, GF + 0.45, -9.55),
          "modern_arm_chair_01",
        );
        swap(spot(-3.2, GF + 0.15, -9.15), "potted_plant_02");
        swap(spot(-2.9, GF + 0.15, -5.85), "potted_plant_02", { rotY: 2 });
        swap(spot(-0.45, GF + 0.93, -9.1), "ceramic_vase_01", { floorY: GF + 0.78, scale: 0.8 });
        soft(new THREE.CylinderGeometry(0.06, 0.09, 0.32, 14), M.dark, 0.05, GF + 0.94, -8.95);
        soft(new THREE.CylinderGeometry(0.15, 0.2, 0.22, 20), lampShade, 0.05, GF + 1.21, -8.95);
        for (let k = 0; k < 4; k++)
          block(shelfMat, -2.4, -1.95, GF + 0.78 + k * 0.045, GF + 0.82 + k * 0.045, -9.1, -8.8, 1);
        // the window behind the desk, looking out to the uplit garden and the hills
        const winPane = new THREE.Mesh(
          new THREE.PlaneGeometry(WIN.x1 - WIN.x0, WIN.y1 - WIN.y0),
          M.glass,
        );
        geos.push(winPane.geometry);
        winPane.position.set((WIN.x0 + WIN.x1) / 2, (WIN.y0 + WIN.y1) / 2, -10);
        scene.add(winPane);
        track(winPane, WIN.y1 - WIN.y0);
        for (const x of [WIN.x0, (WIN.x0 + WIN.x1) / 2, WIN.x1])
          block(M.dark, x - 0.03, x + 0.03, WIN.y0, WIN.y1, -10.05, -9.95, 1);
        block(M.dark, WIN.x0, WIN.x1, WIN.y0 - 0.03, WIN.y0 + 0.03, -10.05, -9.9, 1);
        // a framed abstract on the timber wall by the dining table
        const artTex = (() => {
          const c = document.createElement("canvas");
          c.width = 256;
          c.height = 320;
          const g = c.getContext("2d")!;
          g.fillStyle = "#efe8dc";
          g.fillRect(0, 0, 256, 320);
          g.fillStyle = "#b25a34";
          g.beginPath();
          g.arc(110, 140, 70, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = "#1f2a33";
          g.fillRect(140, 60, 70, 200);
          g.fillStyle = "#c89d66";
          g.fillRect(40, 230, 150, 18);
          const t = new THREE.CanvasTexture(c);
          t.colorSpace = THREE.SRGBColorSpace;
          return t;
        })();
        const artMat = std({ map: artTex, roughness: 0.9 });
        interiorMats.push(artMat);
        const art = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.4), artMat);
        geos.push(art.geometry);
        art.position.set(3.53, GF + 1.75, -4.8);
        art.rotation.y = -Math.PI / 2;
        scene.add(art);
        track(art, 1.4);
        block(M.dark, 3.54, 3.58, GF + 1.0, GF + 2.5, -5.4, -4.2, 1, false);
        endPhase();
        // ---------- someone lives here: the TV on, curtains moving, coffee steaming ----------
        beginPhase(0.64, 0.7, "rise");
        // a TV above the fireplace, playing softly: drifting colour fields, the odd scene cut
        block(M.dark, 3.49, 3.55, GF + 1.45, GF + 2.2, -2.67, -1.33, 1);
        const tvMat = new THREE.ShaderMaterial({
          uniforms: { uTime, uOn: fireOn },
          vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: /* glsl */ `
            uniform float uTime, uOn;
            varying vec2 vUv;
            void main() {
              float scene = floor(uTime / 7.0);
              float t = uTime * 0.25;
              vec2 p = vUv * vec2(1.8, 1.0);
              vec3 a = 0.5 + 0.5 * cos(6.28 * (vec3(0.0, 0.33, 0.67) + scene * 0.37));
              vec3 b = 0.5 + 0.5 * cos(6.28 * (vec3(0.1, 0.2, 0.3) + scene * 0.61 + 0.5));
              float m = 0.5 + 0.5 * sin(p.x * 3.0 + t * 2.0 + sin(p.y * 4.0 - t));
              vec3 c = mix(a, b, m) * (0.55 + 0.45 * smoothstep(0.0, 0.6, vUv.y));
              // brief brightness jump at each cut, like a new shot
              float cut = 1.0 + 0.35 * exp(-mod(uTime, 7.0) * 3.0);
              gl_FragColor = vec4(c * 0.7 * cut * uOn + vec3(0.01), 1.0);
            }`,
        });
        interiorMats.push(tvMat);
        const tv = new THREE.Mesh(new THREE.PlaneGeometry(1.26, 0.69), tvMat);
        geos.push(tv.geometry);
        tv.position.set(3.485, GF + 1.825, -2);
        tv.rotation.y = -Math.PI / 2;
        scene.add(tv);
        track(tv, 0.69);
        // sheer linen curtains at both ends of the living-room glass, drifting gently
        const curtainH = S1 - 0.1 - GF;
        const curtainMat = std({
          color: 0xf3ede2,
          roughness: 1,
          transparent: true,
          opacity: 0.7,
          side: THREE.DoubleSide,
        });
        curtainMat.onBeforeCompile = (sh) => {
          sh.uniforms["uTime"] = uTime;
          sh.vertexShader = sh.vertexShader
            .replace("#include <common>", "#include <common>\nuniform float uTime;")
            .replace(
              "#include <begin_vertex>",
              `#include <begin_vertex>
              float low = 0.5 - position.y / ${curtainH.toFixed(3)};
              transformed.z += sin(position.x * 24.0) * 0.035
                + sin(uTime * 0.7 + position.y * 1.6 + position.x * 4.0) * 0.025 * (0.3 + low);`,
            );
        };
        curtainMat.customProgramCacheKey = () => "curtain";
        interiorMats.push(curtainMat);
        for (const x of [-8.85, 3.5]) {
          const c = new THREE.Mesh(new THREE.PlaneGeometry(0.85, curtainH, 24, 20), curtainMat);
          geos.push(c.geometry);
          c.position.set(x, GF + 0.02 + curtainH / 2, -0.16);
          scene.add(c);
          track(c, curtainH);
        }
        // a coffee cup on the island, steaming
        soft(new THREE.CylinderGeometry(0.045, 0.038, 0.09, 20), M.plaster, -4.4, GF + 0.965, -4.6);
        endPhase();
        const steam = (() => {
          const n = 36;
          const pos = new Float32Array(n * 3),
            seed = new Float32Array(n);
          for (let i = 0; i < n; i++) {
            pos[i * 3] = -4.4;
            pos[i * 3 + 1] = GF + 1.01;
            pos[i * 3 + 2] = -4.6;
            seed[i] = rnd();
          }
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
          g.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
          g.boundingSphere = new THREE.Sphere(new THREE.Vector3(-4.4, GF + 1.2, -4.6), 0.6);
          geos.push(g);
          const on = { value: 0 };
          const mat = new THREE.ShaderMaterial({
            uniforms: { uTime, uOn: on, uScale: { value: 400 } },
            transparent: true,
            depthWrite: false,
            vertexShader: /* glsl */ `
              uniform float uTime, uScale;
              attribute float seed;
              varying float vA;
              void main() {
                float h = fract(uTime * 0.16 + seed);
                vec3 p = position + vec3(
                  sin(uTime * 1.3 + seed * 20.0 + h * 5.0) * 0.035 * h,
                  h * 0.34,
                  cos(uTime * 1.1 + seed * 13.0 + h * 4.0) * 0.035 * h);
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = (0.03 + 0.07 * h) * uScale / -mv.z;
                vA = smoothstep(0.0, 0.15, h) * pow(1.0 - h, 1.6);
              }`,
            fragmentShader: /* glsl */ `
              uniform float uOn;
              varying float vA;
              void main() {
                float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)) * vA * 0.16 * uOn;
                gl_FragColor = vec4(vec3(1.0, 0.95, 0.88), a);
              }`,
          });
          interiorMats.push(mat);
          scene.add(new THREE.Points(g, mat));
          return { on, scale: mat.uniforms["uScale"]! };
        })();

        // books: one instanced draw, every spine a different muted colour
        const bookGeo = new THREE.BoxGeometry(1, 1, 1);
        geos.push(bookGeo);
        const bookMat = std({ color: 0xffffff, roughness: 0.8 });
        interiorMats.push(bookMat);
        const bookMesh = new THREE.InstancedMesh(bookGeo, bookMat, books.length);
        const bookM = new THREE.Matrix4();
        books.forEach(([x, y, z, h], i) => {
          bookM.compose(
            new THREE.Vector3(x, y + h / 2, z),
            new THREE.Quaternion(),
            new THREE.Vector3(0.05, h, 0.24),
          );
          bookMesh.setMatrixAt(i, bookM);
          bookMesh.setColorAt(
            i,
            bc.setHSL(rnd() < 0.5 ? 0.07 : 0.58, 0.15 + rnd() * 0.25, 0.25 + rnd() * 0.4),
          );
        });
        scene.add(bookMesh);
        beginPhase(0.64, 0.7, "rise"); // shelved with the rest of the interior
        track(bookMesh, 1);
        endPhase();

        // the laptop on the desk: aluminium base and lid, its screen showing the contact page
        const screenTex = (() => {
          const c = document.createElement("canvas");
          c.width = 1024;
          c.height = 640;
          const t = new THREE.CanvasTexture(c);
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = renderer.capabilities.getMaxAnisotropy();
          const draw = () => {
            const g = c.getContext("2d")!;
            const disp = '"Fraunces", Georgia, serif',
              sans = '"Manrope", system-ui, sans-serif';
            g.fillStyle = "#12161a";
            g.fillRect(0, 0, 1024, 640);
            g.fillStyle = "#c89d66";
            g.font = `600 22px ${disp}`;
            g.fillText("Vinod Constructions", 56, 62);
            g.fillStyle = "#b5b0a8";
            g.font = `500 15px ${sans}`;
            g.fillText("SERVICES    PROJECTS    ESTIMATE    CONTACT", 560, 62);
            g.fillStyle = "#c89d66";
            g.font = `600 15px ${sans}`;
            g.fillText("HANDOVER", 56, 150);
            g.fillStyle = "#f4f1ec";
            g.font = `500 60px ${disp}`;
            g.fillText("Start your", 56, 226);
            g.fillText("project", 56, 292);
            g.fillStyle = "#b5b0a8";
            g.font = `400 19px ${sans}`;
            g.fillText("Tell us what you're planning and", 56, 344);
            g.fillText("we'll reply with an estimate.", 56, 372);
            const pill = (x: number, y: number, w: number, label: string, fill: boolean) => {
              g.beginPath();
              g.roundRect(x, y, w, 54, 10);
              if (fill) {
                const gr = g.createLinearGradient(x, y, x + w, y + 54);
                gr.addColorStop(0, "#c89d66");
                gr.addColorStop(1, "#a87b44");
                g.fillStyle = gr;
                g.fill();
              } else {
                g.strokeStyle = "#3a414a";
                g.lineWidth = 2;
                g.stroke();
              }
              g.fillStyle = fill ? "#12161a" : "#f4f1ec";
              g.font = `600 18px ${sans}`;
              g.fillText(label, x + 22, y + 34);
            };
            pill(56, 412, 190, "WhatsApp us", true);
            pill(262, 412, 170, "Call us", false);
            // the quote form, right
            g.fillStyle = "#1b2026";
            g.beginPath();
            g.roundRect(540, 120, 430, 440, 18);
            g.fill();
            g.strokeStyle = "rgba(200,157,102,0.25)";
            g.lineWidth = 2;
            g.stroke();
            const fields = ["Your name", "Phone", "Project type", "Tell us about it"];
            fields.forEach((f, i) => {
              g.fillStyle = "#12161a";
              g.beginPath();
              g.roundRect(572, 150 + i * 78, 366, i === 3 ? 96 : 56, 8);
              g.fill();
              g.fillStyle = "#6f6a63";
              g.font = `400 17px ${sans}`;
              g.fillText(f, 592, 184 + i * 78);
            });
            pill(572, 478 + 18, 366, "Request a quote", true);
            t.needsUpdate = true;
          };
          draw();
          document.fonts?.ready.then(() => !disposed && draw()).catch(() => {});
          return t;
        })();
        const SCREEN_W = 0.33,
          SCREEN_H = 0.206;
        const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, fog: false });
        // just under the bloom threshold: the screen text stays crisp instead of hazing over
        screenMat.color.setScalar(0.78);
        interiorMats.push(screenMat);
        // a real laptop, modelled at true size (a 15-inch class machine): an anodised
        // aluminium unibody, a recessed keyboard of individual keycaps, a glass trackpad, a
        // hinge, and a lid with a glossy black glass front, thin bezels and a camera
        const laptop = new THREE.Group();
        const lid = new THREE.Group();
        {
          const body = std({ color: 0xb9bcc0, metalness: 0.9, roughness: 0.38 });
          const well = std({ color: 0x8e9196, metalness: 0.85, roughness: 0.5 });
          const pad = std({ color: 0xbfc2c6, metalness: 0.45, roughness: 0.4 });
          const keyMat = std({ color: 0x19191b, roughness: 0.62 });
          const glassFront = new THREE.MeshPhysicalMaterial({
            color: 0x030304,
            roughness: 0.06,
            clearcoat: 1,
            clearcoatRoughness: 0.04,
          });
          const hingeMat = std({ color: 0x2a2b2e, metalness: 0.6, roughness: 0.45 });
          interiorMats.push(body, well, pad, keyMat, glassFront, hingeMat);
          const add = (
            parent: T.Object3D,
            geo: T.BufferGeometry,
            mat: T.Material,
            x: number,
            y: number,
            z: number,
          ) => {
            const m = new THREE.Mesh(geo, mat);
            m.position.set(x, y, z);
            m.castShadow = m.receiveShadow = true;
            geos.push(geo);
            parent.add(m);
            return m;
          };
          // the unibody base, its keyboard well and trackpad set a fraction into the top
          add(laptop, rbox(0.355, 0.0155, 0.245, 0.007), body, 0, 0.0078, 0);
          add(laptop, rbox(0.3, 0.002, 0.118, 0.002), well, 0, 0.0148, -0.052);
          add(laptop, rbox(0.14, 0.0012, 0.086, 0.004), pad, 0, 0.0153, 0.068);
          // keycaps: one instanced draw. Rows in key units (a function row, four letter
          // rows and a bottom row with the space bar and inverted-T arrows)
          const rows: number[][] = [
            Array(14).fill(14.5 / 14),
            [...Array(13).fill(1), 1.5],
            [1.5, ...Array(12).fill(1), 1],
            [1.75, ...Array(11).fill(1), 1.75],
            [2.25, ...Array(10).fill(1), 2.25],
            [1, 1, 1, 1.25, 5, 1.25, 1, 1, 1, 1],
          ];
          const U = 0.29 / 14.5,
            GAP = 0.0032;
          const caps: [number, number, number, number][] = []; // x, z, w, d
          let z = -0.106;
          rows.forEach((row, ri) => {
            const d = ri === 0 ? U * 0.55 : U;
            let x = -0.145;
            row.forEach((w) => {
              caps.push([x + (w * U) / 2, z + d / 2, w * U - GAP, d - GAP]);
              x += w * U;
            });
            z += d;
          });
          const capGeo = rbox(1, 1, 1, 0.12);
          geos.push(capGeo);
          const keys = new THREE.InstancedMesh(capGeo, keyMat, caps.length);
          const km = new THREE.Matrix4();
          caps.forEach(([x, cz, w, d], i) =>
            keys.setMatrixAt(
              i,
              km.compose(
                new THREE.Vector3(x, 0.0161, cz),
                new THREE.Quaternion(),
                new THREE.Vector3(w, 0.0018, d),
              ),
            ),
          );
          keys.receiveShadow = true;
          laptop.add(keys);
          // hinge along the back edge
          const hinge = add(
            laptop,
            new THREE.CylinderGeometry(0.0055, 0.0055, 0.27, 16),
            hingeMat,
            0,
            0.0155,
            -0.1185,
          );
          hinge.rotation.z = Math.PI / 2;
          // the lid: aluminium back, glass front, the display set into the glass
          lid.position.set(0, 0.016, -0.12);
          lid.rotation.x = -0.24; // tilted back
          add(lid, rbox(0.355, 0.236, 0.0055, 0.007), body, 0, 0.118, -0.0035);
          const front = add(
            lid,
            new THREE.PlaneGeometry(0.349, 0.23),
            glassFront,
            0,
            0.118,
            -0.0006,
          );
          front.castShadow = false;
          const display = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), screenMat);
          display.position.set(0, 0.122, -0.0002);
          display.name = "display";
          geos.push(display.geometry);
          lid.add(display);
          // the camera, a dark lens with a faint glint, centred in the top bezel
          const cam = add(lid, new THREE.CircleGeometry(0.0016, 16), keyMat, 0, 0.229, -0.0003);
          cam.castShadow = false;
          laptop.add(lid);
          // the screen's own light on the keys and the desk in front of it
          const glow = new THREE.PointLight(0xdfe8ff, 0.03, 0.5, 2);
          glow.position.set(0, 0.12, 0.06);
          lid.add(glow);
        }
        laptop.position.set(-1.1, GF + 0.78, -8.9);
        scene.add(laptop);
        beginPhase(0.69, 0.71, "grow");
        track(laptop, 0.25);
        endPhase();
        const display = lid.getObjectByName("display")!;

        // first-floor slab: long white cantilever with an LED line under its front edge.
        // Cast in place: the concrete fills the propped, steel-fixed deck from below.
        beginPhase(0.252, 0.29, "rise");
        block(M.plaster, -13, 12.5, S1, FF, -11, 2.6, 2);
        endPhase();
        beginPhase(0.62, 0.66, "rise");
        block(M.led, -12.9, 12.4, S1 - 0.03, S1, 2.48, 2.56, 1, false);
        endPhase();

        // first floor: offset glass box with timber fins, shifted right over the terrace.
        // Timber cladding over block walls, then the glass, then the fins.
        beginPhase(0.58, 0.63, "rise");
        block(M.wood, -9.4, -5, FF, RF, -9, 1.2, 1.2);
        endPhase();
        beginPhase(0.6, 0.67, "rise");
        glazing("z", -5, 11.5, FF, RF, 1.2, 1, 2.1, true, false);
        endPhase();
        beginPhase(0.55, 0.6, "rise");
        block(M.plaster, -5, 11.5, FF, RF, -9.2, -8.8, 2);
        endPhase();
        beginPhase(0.6, 0.67, "rise");
        glazing("x", -8.8, 1.2, FF, RF, 11.5, 1, 2.4, true, false); // glass right end, toward the jetty
        endPhase();
        beginPhase(0.62, 0.68, "rise");
        for (let x = -4.6; x <= 11.2; x += 0.55)
          block(M.wood, x - 0.05, x + 0.05, FF, RF, 1.35, 1.65, 1);
        endPhase();

        // roof: thin white plate overhanging all round, LED line on its edge (cast like the
        // first slab, on props standing on the first floor)
        beginPhase(0.4, 0.44, "rise");
        block(M.plaster, -10, 13.6, RF, RF + 0.35, -10.5, 3, 2);
        endPhase();
        beginPhase(0.62, 0.66, "rise");
        block(M.led, -9.9, 13.5, RF - 0.03, RF, 2.88, 2.96, 1, false);
        block(M.led, 13.48, 13.56, RF - 0.03, RF, -10.4, 2.9, 1, false);
        endPhase();

        // balcony glass balustrade with a steel handrail, on the slab's front and left edges;
        // recessed downlights in the slab and roof overhangs
        beginPhase(0.63, 0.68, "rise");
        const glassRail = (axis: "x" | "z", a0: number, a1: number, at: number) => {
          const len = a1 - a0;
          const pane = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.02), M.glass);
          geos.push(pane.geometry);
          if (axis === "z") pane.position.set((a0 + a1) / 2, FF + 0.51, at);
          else {
            pane.position.set(at, FF + 0.51, (a0 + a1) / 2);
            pane.rotation.y = Math.PI / 2;
          }
          scene.add(pane);
          track(pane, 1.02);
          if (axis === "z") block(M.steel, a0, a1, FF + 1.02, FF + 1.07, at - 0.03, at + 0.03, 1);
          else block(M.steel, at - 0.03, at + 0.03, FF + 1.02, FF + 1.07, a0, a1, 1);
        };
        glassRail("z", -12.85, 12.35, 2.5);
        glassRail("x", -10.85, 2.5, -12.85);
        const downlight = (x: number, y: number, z: number) =>
          block(M.lamp, x - 0.07, x + 0.07, y - 0.012, y - 0.002, z - 0.07, z + 0.07, 1, false);
        for (let x = -12.2; x <= 12; x += 1.75) downlight(x, S1, 1.75);
        for (let x = -9.4; x <= 13; x += 1.75) downlight(x, RF, 2.35);
        endPhase();

        // a step from the terrace coping down to the jetty, and a low planter wall
        beginPhase(0.74, 0.79, "rise");
        block(M.travertine, 4.6, 7.4, 0.32, 0.53, 6.3, 6.75, 1);
        block(M.stone, 9, 13, G, G + 0.5, 3.6, 4.4, 1.2);
        block(M.hedge, 9.1, 12.9, G + 0.5, G + 0.95, 3.7, 4.3, 1, true);
        endPhase();

        // terrace living: two sun loungers facing the lake, a side table, big planters
        beginPhase(0.8, 0.86, "grow");
        const lounger = (x: number, z: number) => {
          const l = new THREE.Group();
          const part = (
            geo: T.BufferGeometry,
            mat: T.Material,
            px: number,
            py: number,
            pz: number,
            rx = 0,
          ) => {
            const m = new THREE.Mesh(geo, mat);
            m.position.set(px, py, pz);
            m.rotation.x = rx;
            m.castShadow = m.receiveShadow = true;
            l.add(m);
          };
          part(rbox(0.72, 0.08, 2, 0.03), M.dark, 0, 0.3, 0); // frame
          const legGeo = rbox(0.05, 0.28, 0.05, 0.01);
          for (const lx of [-0.3, 0.3])
            for (const lz of [-0.85, 0.85]) part(legGeo, M.dark, lx, 0.14, lz); // legs
          part(rbox(0.66, 0.09, 1.35, 0.04), M.sofa, 0, 0.39, 0.3); // seat cushion
          part(rbox(0.66, 0.09, 0.72, 0.04), M.sofa, 0, 0.62, -0.62, -0.62); // raised back
          l.position.set(x, G + 0.06, z);
          scene.add(l);
          track(l, 0.7);
        };
        lounger(0.45, 3.3);
        lounger(1.95, 3.3);
        block(M.oak, 1.0, 1.4, G + 0.06, G + 0.5, 2.3, 2.7, 1); // side table
        endPhase();
        beginPhase(0.8, 0.86, "rise");
        swap(spot(-13.45, G + 0.21, 0.6), "potted_plant_02", { floorY: G + 0.06, scale: 1.6 });
        swap(spot(12.55, G + 0.21, 2.1), "potted_plant_02", {
          floorY: G + 0.06,
          scale: 1.6,
          rotY: 1.2,
        });
        swap(spot(-2.9, G + 0.21, 4.95), "potted_plant_04", { floorY: G + 0.06, scale: 1.4 });
        endPhase();

        // path lights along the terrace edge
        beginPhase(0.8, 0.87, "rise");
        const bollards: [number, number][] = [];
        for (let x = -13; x <= 12; x += 3.2) bollards.push([x, 5.25]);
        for (const [x, z] of bollards) {
          block(M.dark, x - 0.07, x + 0.07, G, G + 0.55, z - 0.07, z + 0.07, 1, false);
          block(M.lamp, x - 0.075, x + 0.075, G + 0.47, G + 0.53, z - 0.075, z + 0.075, 1, false);
        }
        endPhase();

        // ---------- trees: sculpted canopies lit from below, plus a line of cypresses ----------
        const foliage = std({ color: 0x243a1f, roughness: 0.9 });
        /**
         * Plants come alive: a wind sway that grows with height (with slow gusts), and for
         * trees the warm uplight glow on the canopy's underside. Each variant gets its own
         * program cache key, since three.js would otherwise key them by the patch's source.
         */
        const nature = (mat: T.Material, amp: number, glow: boolean) => {
          mat.onBeforeCompile = (sh) => {
            sh.uniforms["uTime"] = uTime;
            sh.vertexShader = sh.vertexShader
              .replace(
                "#include <common>",
                "#include <common>\nuniform float uTime;\nvarying float vH;",
              )
              .replace(
                "#include <begin_vertex>",
                `#include <begin_vertex>
                vec4 wpos = modelMatrix * vec4(position, 1.0);
                vH = wpos.y;
                float hh = max(0.0, wpos.y - 0.8);
                float gust = 0.55 + 0.45 * sin(uTime * 0.31 + wpos.x * 0.05);
                transformed.x += (sin(uTime * 1.3 + wpos.x * 0.4 + wpos.z * 0.3) * 0.7
                  + sin(uTime * 2.9 + wpos.z * 1.3) * 0.3) * ${amp.toFixed(4)} * hh * gust;
                transformed.z += sin(uTime * 1.1 + wpos.x * 0.5) * ${(amp * 0.6).toFixed(4)} * hh * gust;`,
              );
            if (glow)
              sh.fragmentShader = sh.fragmentShader
                .replace("#include <common>", "#include <common>\nvarying float vH;")
                .replace(
                  "#include <emissivemap_fragment>",
                  "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.7, 0.38) * 0.2 * (1.0 - smoothstep(1.5, 6.5, vH));",
                );
          };
          mat.customProgramCacheKey = () => `nature-${amp}-${glow}`;
          mat.needsUpdate = true;
        };
        nature(foliage, 0.02, true);
        // code-made trees are the fallback; the real tree model replaces each one once loaded
        const trees: { t: T.Group; s: number; rot: number }[] = [];
        const trunkMat = std({ color: 0x2b2018, roughness: 1 });
        const blob = (r: number) => {
          const g = new THREE.IcosahedronGeometry(r, 2);
          const p = g.attributes["position"] as T.BufferAttribute;
          for (let i = 0; i < p.count; i++) {
            const k = 0.82 + rnd() * 0.32;
            p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k);
          }
          g.computeVertexNormals();
          geos.push(g);
          return g;
        };
        const tree = (x: number, z: number, s = 1) => {
          const t = new THREE.Group();
          const trunkG = new THREE.CylinderGeometry(0.12 * s, 0.2 * s, 3.2 * s, 8);
          geos.push(trunkG);
          const trunk = new THREE.Mesh(trunkG, trunkMat);
          trunk.position.y = 1.6 * s;
          trunk.castShadow = true;
          t.add(trunk);
          for (let i = 0; i < 6; i++) {
            const m = new THREE.Mesh(blob((1.1 + rnd() * 0.8) * s), foliage);
            const a = rnd() * Math.PI * 2,
              rr = rnd() * 1.4 * s;
            m.position.set(Math.cos(a) * rr, (3.4 + rnd() * 1.6) * s, Math.sin(a) * rr);
            m.castShadow = true;
            m.receiveShadow = true;
            t.add(m);
          }
          t.position.set(x, G, z);
          scene.add(t);
          track(t, 1);
          trees.push({ t, s, rot: rnd() * Math.PI * 2 });
          // the uplight itself: a small glowing disc at the trunk
          block(M.lamp, x - 0.12, x + 0.12, G, G + 0.05, z + 0.4, z + 0.64, 1, false);
        };
        beginPhase(0.8, 0.93, "grow");
        tree(-17, 2, 1.15);
        tree(-22, -6, 1.3);
        tree(17.5, -3.5, 1.05);
        tree(20, -8, 1.25);
        tree(-15, -16, 1.4);
        tree(9, -17, 1.5);
        tree(-3, -19, 1.2);
        tree(26, 3, 1);
        tree(-28, 1, 1.1);
        endPhase();
        const cypress = (x: number, z: number) => {
          const g = new THREE.CapsuleGeometry(0.55, 4.2, 4, 10);
          geos.push(g);
          const m = new THREE.Mesh(g, foliage);
          m.position.set(x, G + 2.7, z);
          m.castShadow = true;
          scene.add(m);
          track(m, 5.3);
        };
        beginPhase(0.82, 0.92, "rise");
        for (let z = -9; z <= 3; z += 2.4) cypress(-25.5, z);
        for (let z = -9; z <= 3; z += 2.4) cypress(23.5, z);
        endPhase();
        // hedges framing the lawn, with real shrub beds in front and at the terrace corners
        beginPhase(0.78, 0.86, "rise");
        block(M.hedge, -24, -15, G, G + 1.1, -0.6, 0.6, 1);
        block(M.hedge, 15, 22, G, G + 1.1, -0.6, 0.6, 1);
        const shrubAt = (x: number, z: number, model: string, rotY = 0) =>
          swap(block(hiddenMat, x - 0.2, x + 0.2, G, G + 0.4, z - 0.2, z + 0.2, 1, false), model, {
            floorY: G - 0.02,
            rotY,
          });
        shrubAt(-19.5, 1.7, "shrub_02");
        shrubAt(18.5, 1.7, "shrub_02", Math.PI);
        shrubAt(-14.9, 4.5, "shrub_04", 0.6);
        shrubAt(13.9, 4.7, "shrub_04", 2.1);
        shrubAt(-26.5, 4.6, "shrub_04", 4);
        shrubAt(24.6, 4.6, "shrub_04", 1.3);
        endPhase();

        // ---------- the building site: how the villa is actually built ----------
        // The frame, masonry and temporary works under the finishes above, each timed on the
        // story: lime marking → footings → plinth beams and plinth → column cages, plywood
        // shuttering, concrete → slab props, deck, steel mat, pour (floor by floor) → brick
        // and AAC block walls → plaster, paint, cladding and glass. Small repeated parts are
        // instanced (one draw per material) and move together with the story.
        const site = {
          concrete: std({ color: 0x8e8d89, roughness: 0.92 }),
          rebar: std({ color: 0x6a3b25, metalness: 0.6, roughness: 0.55 }),
          ply: std({ color: 0xa8743e, roughness: 0.75 }),
          prop: std({ color: 0x35659a, metalness: 0.55, roughness: 0.4 }),
          tube: std({ color: 0xa3a9ae, metalness: 0.85, roughness: 0.35 }),
          plank: std({ color: 0x86663f, roughness: 0.85 }),
          paint: std({ color: 0xe8a317, metalness: 0.35, roughness: 0.5 }), // crane yellow
          lime: std({ color: 0xf4f1e8, roughness: 1 }),
          block: std({ color: 0xffffff, roughness: 0.95 }), // AAC; each block its own grey
          sand: std({ color: 0x9c7f55, roughness: 1 }),
          cabin: std({ color: 0x31516e, metalness: 0.3, roughness: 0.6 }),
          flood: std({ color: 0x111111, emissive: 0xeef3ff, emissiveIntensity: 0 }),
          red: new THREE.MeshBasicMaterial({
            color: new THREE.Color(0xff2a1a).multiplyScalar(4),
            fog: false,
          }),
          office: new THREE.MeshBasicMaterial({
            color: new THREE.Color(0xffc98a).multiplyScalar(1.4),
          }),
        };
        type TI = {
          p: T.Vector3; // final centre
          s: T.Vector3; // size
          r: T.Quaternion;
          a: number; // arrives over a..b
          b: number;
          c: number; // leaves over c..d
          d: number;
          mode: 0 | 1 | 2; // grows from its base (a bar: from its start) · scales up · flies in
          src?: T.Vector3;
          spin?: T.Quaternion;
        };
        const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
        const Q0 = new THREE.Quaternion();
        const UP = V(0, 1, 0);
        const unit = new THREE.BoxGeometry(1, 1, 1);
        geos.push(unit);
        /** Box from min/max corners, arriving over story a..b and leaving over c..d. */
        const tbox = (
          x0: number,
          x1: number,
          y0: number,
          y1: number,
          z0: number,
          z1: number,
          a: number,
          b: number,
          c = 2,
          d = 2.01,
          mode: 0 | 1 = 0,
        ): TI => ({
          p: V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
          s: V(x1 - x0, y1 - y0, z1 - z0),
          r: Q0,
          a,
          b,
          c,
          d,
          mode,
        });
        /** A square bar between two points; it grows out from `from`. */
        const tbar = (
          from: T.Vector3,
          to: T.Vector3,
          th: number,
          a: number,
          b: number,
          c = 2,
          d = 2.01,
        ): TI => {
          const dir = to.clone().sub(from);
          const len = dir.length();
          return {
            p: from.clone().add(to).multiplyScalar(0.5),
            s: V(th, len, th),
            r: new THREE.Quaternion().setFromUnitVectors(UP, dir.divideScalar(len)),
            a,
            b,
            c,
            d,
            mode: 0,
          };
        };
        const timedSets: { mesh: T.InstancedMesh; items: TI[] }[] = [];
        const timed = (
          geo: T.BufferGeometry,
          mat: T.Material,
          items: TI[],
          shadow = false,
          color?: (i: number) => T.Color,
        ) => {
          const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
          mesh.count = items.length;
          mesh.castShadow = shadow;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false; // the matrices move with the story
          if (color) items.forEach((_, i) => mesh.setColorAt(i, color(i)));
          scene.add(mesh);
          timedSets.push({ mesh, items });
          return mesh;
        };
        const parts = {
          conc: [] as TI[],
          rebar: [] as TI[],
          ties: [] as TI[],
          ply: [] as TI[],
          props: [] as TI[],
          timber: [] as TI[],
          lime: [] as TI[],
          tube: [] as TI[],
          plank: [] as TI[],
          block: [] as TI[],
        };
        const C4: [number, number][] = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ];
        // the column grid: every column ends up inside a wall, except the two at the open end
        // of the cantilever, which stay on show
        const GF_COLS: [number, number][] = [
          [-9.75, -9.6], // in the brick wall
          [-9.75, -4.8],
          [-9.75, 0.15],
          [-3.6, -10], // in the back wall, either side of the study window
          [1.6, -10],
          [4.2, -9.8], // in the timber-clad block
          [4.2, -5],
          [4.2, -0.2],
          [9.3, -9.8],
          [9.3, -0.2],
          [11.2, -9], // under the cantilever's open end, later clad in stone
          [11.2, 0.9],
        ];
        const FF_COLS: [number, number][] = [
          [-9.75, -9.6],
          [-9.75, -4.8],
          [-9.75, 0.15],
          [-5.2, -8.6],
          [0.5, -9],
          [6, -9],
          [11.2, -9],
          [11.2, 0.9],
        ];

        // 1. the plot marked out in lime: footprint and column grid lines
        const limeLines: [number, number, number, number][] = [
          [-10.7, -10.7, 12, -10.7],
          [12, -10.7, 12, 1.6],
          [12, 1.6, -10.7, 1.6],
          [-10.7, 1.6, -10.7, -10.7],
          ...[-9.75, -3.6, 1.6, 4.2, 9.3, 11.2].map((x): [number, number, number, number] => [
            x,
            -11.4,
            x,
            2.3,
          ]),
          ...[-10, -4.8, -0.2, 0.9].map((z): [number, number, number, number] => [
            -11.4,
            z,
            12.7,
            z,
          ]),
        ];
        limeLines.forEach(([x0, z0, x1, z1], i) => {
          const a = 0.012 + (0.03 * i) / limeLines.length;
          parts.lime.push(
            tbar(V(x0, G - 0.02, z0), V(x1, G - 0.02, z1), 0.06, a, a + 0.008, 0.09, 0.1),
          );
        });

        // 2. footings (backfilled once cast), plinth beams on the grid lines, the plinth
        GF_COLS.forEach(([x, z], i) => {
          const a = 0.035 + (0.035 * i) / GF_COLS.length;
          parts.conc.push(
            tbox(x - 0.7, x + 0.7, G - 0.2, G + 0.22, z - 0.7, z + 0.7, a, a + 0.01, 0.098, 0.11),
          );
        });
        const plinthBeams: [number, number, number, number][] = [
          [-9.75, -9.6, -9.75, 0.15],
          [-9.75, -10, 9.3, -10],
          [4.2, -9.8, 4.2, -0.2],
          [9.3, -9.8, 9.3, -0.2],
          [-9.75, -0.05, 9.3, -0.05],
          [9.3, -9.4, 11.2, -9.4],
          [9.3, 0.35, 11.2, 0.35],
          [11.2, -9, 11.2, 0.9],
        ];
        plinthBeams.forEach(([x0, z0, x1, z1], i) => {
          const a = 0.07 + (0.02 * i) / plinthBeams.length;
          parts.conc.push(
            tbox(x0 - 0.15, x1 + 0.15, G - 0.1, GF - 0.012, z0 - 0.15, z1 + 0.15, a, a + 0.008),
          );
        });
        parts.conc.push(tbox(-10.1, 9.5, G - 0.02, GF - 0.014, -10.2, 0.4, 0.095, 0.115));

        // 3. columns: a steel cage (lapping past the floor above), plywood shuttering, the
        // pour (the concrete column itself is a villa block, hidden in its box), then struck
        const tieGeo = new THREE.TorusGeometry(0.19, 0.009, 4, 4)
          .rotateZ(Math.PI / 4)
          .rotateX(Math.PI / 2);
        geos.push(tieGeo);
        const column = (
          x: number,
          z: number,
          y0: number,
          y1: number,
          lap: number,
          t: number, // cage starts
          shutter: number, // shuttering in place by
          strip: number, // shuttering struck from
          gone: number, // lapping bars cast into the next floor by
        ) => {
          for (const [sx, sz] of C4)
            parts.rebar.push(
              tbar(
                V(x + sx * 0.13, y0, z + sz * 0.13),
                V(x + sx * 0.13, y1 + lap, z + sz * 0.13),
                0.028,
                t,
                t + 0.012,
                gone,
                gone + 0.005,
              ),
            );
          for (let y = y0 + 0.15; y < y1 - 0.05; y += 0.2) {
            const a = t + 0.004 + 0.012 * ((y - y0) / (y1 - y0));
            parts.ties.push({
              p: V(x, y, z),
              s: V(1, 1, 1),
              r: Q0,
              a,
              b: a + 0.003,
              c: strip,
              d: strip + 0.004,
              mode: 1,
            });
          }
          parts.ply.push(
            tbox(
              x - 0.27,
              x + 0.27,
              y0,
              y1 - 0.02,
              z - 0.27,
              z + 0.27,
              shutter - 0.012,
              shutter,
              strip,
              strip + 0.012,
            ),
          );
        };
        GF_COLS.forEach(([x, z], i) => {
          const o = i / GF_COLS.length;
          column(
            x,
            z,
            G + 0.1,
            S1,
            0.7,
            0.103 + 0.012 * o,
            0.146 + 0.008 * o,
            0.162 + 0.01 * o,
            0.33,
          );
        });
        beginPhase(0.15, 0.158, "rise");
        for (const [x, z] of GF_COLS)
          block(M.plaster, x - 0.2, x + 0.2, G, S1, z - 0.2, z + 0.2, 1.2);
        endPhase();
        FF_COLS.forEach(([x, z], i) => {
          const o = i / FF_COLS.length;
          column(x, z, FF, RF, 0.3, 0.29 + 0.01 * o, 0.318 + 0.003 * o, 0.334 + 0.008 * o, 0.44);
        });
        beginPhase(0.322, 0.33, "rise");
        for (const [x, z] of FF_COLS)
          block(M.plaster, x - 0.2, x + 0.2, FF, RF, z - 0.2, z + 0.2, 1.2);
        endPhase();

        // 4. slabs: props on a 1.5 m grid with timber bearers, a plywood deck laid sheet by
        // sheet, a steel mat both ways at 300 mm, the pour, and later the props struck
        type Rect = [number, number, number, number]; // x0 x1 z0 z1
        const around = (cols: [number, number][]): Rect[] =>
          cols.map(([x, z]) => [x - 0.45, x + 0.45, z - 0.45, z + 0.45]);
        const formwork = (
          slab: Rect,
          propArea: Rect,
          base: number, // floor the props stand on
          S: number, // the slab's soffit
          clear: Rect[], // keep props out of walls and columns
          t: number, // props start
          pour: number, // the steel disappears into the concrete
          strip: number, // props and deck struck
        ) => {
          const [px0, px1, pz0, pz1] = propArea;
          const nx = Math.round((px1 - px0 - 0.8) / 1.5),
            nz = Math.round((pz1 - pz0 - 0.8) / 1.5);
          for (let j = 0; j <= nz; j++) {
            const z = pz0 + 0.4 + ((pz1 - pz0 - 0.8) * j) / nz;
            const row = t + 0.022 * (j / nz);
            for (let i = 0; i <= nx; i++) {
              const x = px0 + 0.4 + ((px1 - px0 - 0.8) * i) / nx;
              if (clear.some(([a, b, c, d]) => x > a && x < b && z > c && z < d)) continue;
              const k = strip + 0.02 * (i / nx);
              parts.props.push(
                tbox(
                  x - 0.03,
                  x + 0.03,
                  base,
                  S - 0.16,
                  z - 0.03,
                  z + 0.03,
                  row,
                  row + 0.006,
                  k,
                  k + 0.008,
                ),
              );
            }
            parts.timber.push(
              tbox(
                px0 + 0.05,
                px1 - 0.05,
                S - 0.16,
                S - 0.04,
                z - 0.05,
                z + 0.05,
                row + 0.004,
                row + 0.01,
                strip + 0.012,
                strip + 0.02,
              ),
            );
          }
          const [x0, x1, z0, z1] = slab;
          const deck = t + 0.026;
          for (let z = z0; z < z1 - 0.01; z += 1.22)
            for (let x = x0; x < x1 - 0.01; x += 2.44) {
              const a = deck + 0.016 * ((z - z0) / (z1 - z0)) + 0.004 * ((x - x0) / (x1 - x0));
              parts.ply.push(
                tbox(
                  x + 0.005,
                  Math.min(x + 2.44, x1) - 0.005,
                  S - 0.04,
                  S - 0.004,
                  z + 0.005,
                  Math.min(z + 1.22, z1) - 0.005,
                  a,
                  a + 0.003,
                  strip + 0.008,
                  strip + 0.016,
                  1,
                ),
              );
            }
          const steel = deck + 0.022;
          for (let z = z0 + 0.15; z < z1 - 0.1; z += 0.3) {
            const a = steel + 0.012 * ((z - z0) / (z1 - z0));
            parts.rebar.push(
              tbar(
                V(x0 + 0.05, S + 0.05, z),
                V(x1 - 0.05, S + 0.05, z),
                0.022,
                a,
                a + 0.006,
                pour,
                pour + 0.004,
              ),
            );
          }
          for (let x = x0 + 0.15; x < x1 - 0.1; x += 0.3) {
            const a = steel + 0.012 + 0.012 * ((x - x0) / (x1 - x0));
            parts.rebar.push(
              tbar(
                V(x, S + 0.075, z0 + 0.05),
                V(x, S + 0.075, z1 - 0.05),
                0.022,
                a,
                a + 0.006,
                pour,
                pour + 0.004,
              ),
            );
          }
        };
        // walls go in while the lower props are still up: keep the props clear of them
        const GF_WALLS: Rect[] = [
          [-9.6, 9.7, -10.45, -9.55], // back wall
          [-10.35, -9.15, -10.2, 0.6], // brick wall
          [3.75, 4.45, -10.2, 0.2], // the timber-clad block's walls
          [9.05, 9.75, -10.2, 0.2],
          [3.8, 9.7, -0.45, 0.25],
        ];
        const FF_WALLS: Rect[] = [
          [-5.2, 11.7, -9.45, -8.55],
          [-10.35, -4.75, -10.2, 1.45], // brick wall and the timber-clad box
        ];
        formwork(
          [-13, 12.5, -11, 2.6],
          [-13, 12.5, -11, 2.6],
          G,
          S1,
          [...around(GF_COLS), ...GF_WALLS],
          0.18,
          0.29,
          0.405,
        );
        formwork(
          [-10, 13.6, -10.5, 3],
          [-10, 12.3, -10.5, 2.4],
          FF,
          RF,
          [...around(FF_COLS), ...FF_WALLS],
          0.335,
          0.44,
          0.5,
        );

        // 5. scaffolding along the front and the pool side, a lift at a time as the frame
        // rises, struck from the top down before the glass goes in
        const LIFT: [number, number][] = [
          [0.118, 0.14],
          [0.15, 0.172],
          [0.288, 0.308],
          [0.314, 0.334],
          [0.338, 0.354],
        ];
        const scaffold = (
          axis: "x" | "z",
          a0: number,
          a1: number,
          inner: number,
          outer: number,
          bay: number,
        ) => {
          const n = Math.round((a1 - a0) / bay);
          const at = (u: number, w: number, y: number) => (axis === "x" ? V(u, y, w) : V(w, y, u));
          const [w0, w1] = inner < outer ? [inner, outer] : [outer, inner];
          LIFT.forEach(([a, b], L) => {
            const top = L === LIFT.length - 1; // guard rails only
            const y0 = G + 2 * L,
              y1 = top ? G + 9.2 : y0 + 2;
            const c = 0.585 + (LIFT.length - 1 - L) * 0.012,
              d = c + 0.012;
            for (let i = 0; i <= n; i++) {
              const u = a0 + ((a1 - a0) * i) / n;
              const ai = a + (b - a - 0.01) * (i / n);
              for (const w of [inner, outer])
                parts.tube.push(tbar(at(u, w, y0), at(u, w, y1), 0.05, ai, ai + 0.006, c, d));
              if (top) continue;
              parts.tube.push(
                tbar(at(u, inner, y1), at(u, outer, y1), 0.045, ai + 0.004, ai + 0.008, c, d),
              );
              if (i < n && i % 2 === 0) {
                const u1 = a0 + ((a1 - a0) * (i + 1)) / n;
                parts.tube.push(
                  tbar(at(u, outer, y0), at(u1, outer, y1), 0.04, ai + 0.004, ai + 0.009, c, d),
                );
              }
            }
            const rail = (w: number, y: number, th: number) =>
              parts.tube.push(tbar(at(a0, w, y), at(a1, w, y), th, b - 0.008, b, c, d));
            rail(outer, y0 + 1, 0.04);
            if (top) rail(outer, y1, 0.04);
            else {
              rail(inner, y1, 0.05);
              rail(outer, y1, 0.05);
              parts.plank.push(
                axis === "x"
                  ? tbox(a0, a1, y1 + 0.03, y1 + 0.08, w0 - 0.05, w1 + 0.05, b - 0.006, b, c, d)
                  : tbox(w0 - 0.05, w1 + 0.05, y1 + 0.03, y1 + 0.08, a0, a1, b - 0.006, b, c, d),
              );
            }
          });
        };
        scaffold("x", -14.5, 13.9, 3.4, 4.5, 2);
        scaffold("z", -11.3, 3.4, -13.4, -14.5, 2.45);

        // 6. masonry: AAC blocks (600 x 200 mm) laid course by course in the walls that get
        // plastered or clad; each wall's blocks go once its finish covers them
        const blockCol: T.Color[] = [];
        const blockWall = (
          axis: "x" | "z",
          a0: number,
          a1: number,
          at: number,
          y0: number,
          y1: number,
          t0: number,
          t1: number,
          gone: number,
          cols: number[],
          hole?: Rect, // along0 along1 y0 y1
        ) => {
          const L = 0.6,
            H = 0.2;
          const rows = Math.floor((y1 - y0) / H);
          for (let r = 0; r < rows; r++) {
            const y = y0 + (r + 0.5) * H;
            for (let u = a0 - (r % 2 ? L / 2 : 0); u < a1 - 0.05; u += L) {
              const ua = Math.max(u, a0),
                ub = Math.min(u + L, a1);
              const m = (ua + ub) / 2;
              if (ub - ua < 0.12 || cols.some((c) => Math.abs(m - c) < 0.35)) continue;
              if (hole && m > hole[0] && m < hole[1] && y > hole[2] && y < hole[3]) continue;
              const a = t0 + (t1 - t0 - 0.008) * (r / rows) + rnd() * 0.004;
              parts.block.push(
                axis === "x"
                  ? tbox(
                      ua + 0.006,
                      ub - 0.006,
                      y - 0.094,
                      y + 0.094,
                      at - 0.1,
                      at + 0.1,
                      a,
                      a + 0.005,
                      gone,
                      gone + 0.004,
                      1,
                    )
                  : tbox(
                      at - 0.1,
                      at + 0.1,
                      y - 0.094,
                      y + 0.094,
                      ua + 0.006,
                      ub - 0.006,
                      a,
                      a + 0.005,
                      gone,
                      gone + 0.004,
                      1,
                    ),
              );
              blockCol.push(new THREE.Color().setHSL(0.09, 0.05, 0.6 + rnd() * 0.1));
            }
          }
        };
        blockWall(
          "x",
          -9.4,
          9.5,
          -10,
          GF,
          S1,
          0.38,
          0.46,
          0.6,
          [-3.6, 1.6, 4.2, 9.3],
          [-3.4, 1.4, GF + 0.9, S1 - 0.5],
        );
        blockWall("x", 4, 9.5, -0.1, GF, S1, 0.39, 0.47, 0.63, [4.2, 9.3]);
        blockWall("z", -10, 0, 9.4, GF, S1, 0.39, 0.47, 0.63, [-9.8, -0.2]);
        blockWall("z", -10, 0, 4.1, GF, S1, 0.39, 0.47, 0.63, [-9.8, -5, -0.2]);
        blockWall("x", -5, 11.5, -9, FF, RF, 0.44, 0.52, 0.6, [-5.2, 0.5, 6, 11.2]);
        blockWall("x", -9.4, -5, 1.1, FF, RF, 0.45, 0.52, 0.63, []);
        blockWall("z", -9, 1.2, -5.1, FF, RF, 0.45, 0.52, 0.63, [-8.6]);

        // 7. the first delivery: a pallet of bricks the hero brick multiplies into
        const stack: TI[] = [];
        const stackCol: T.Color[] = [];
        for (let l = 0; l < 6; l++)
          for (let k = 0; k < 7; k++)
            for (let r = 0; r < 2; r++) {
              if (l === 5 && k === 3 && r === 1) continue; // the hero brick's own place
              const a = 0.012 + 0.045 * ((l * 14 + k * 2 + r) / 84);
              const c = 0.36 + 0.15 * ((5 - l) / 6) + rnd() * 0.01; // taken top layer first
              stack.push({
                p: V(STACK.x + (k - 3) * BW, G + PAL_H + (l + 0.5) * BH, STACK.z + (r - 0.5) * BL),
                s: V(BW - 0.012, BH - 0.012, BL - 0.012),
                r: Q0,
                a,
                b: a + 0.01,
                c,
                d: c + 0.006,
                mode: 2,
                src: HERO.clone().add(
                  V((rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.6),
                ),
                spin: new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6),
                ),
              });
              stackCol.push(
                new THREE.Color().setHSL(
                  0.035 + rnd() * 0.025,
                  0.55 + rnd() * 0.15,
                  0.3 + rnd() * 0.12,
                ),
              );
            }
        parts.plank.push(
          tbox(
            STACK.x - 1.25,
            STACK.x + 1.25,
            G,
            G + PAL_H,
            STACK.z - 0.75,
            STACK.z + 0.75,
            -1,
            -0.99,
            0.52,
            0.53,
          ),
        );

        timed(unit, site.concrete, parts.conc, true);
        timed(unit, site.rebar, parts.rebar);
        timed(tieGeo, site.rebar, parts.ties);
        timed(unit, site.ply, parts.ply, true);
        timed(unit, site.prop, parts.props);
        timed(unit, site.plank, parts.timber);
        timed(unit, site.lime, parts.lime);
        timed(unit, site.tube, parts.tube);
        timed(unit, site.plank, parts.plank, true);
        timed(unit, site.block, parts.block, true, (i) => blockCol[i]!);
        timed(brickGeo, brickMat, stack, true, (i) => stackCol[i]!);

        // 8. the tower crane: lattice mast, a slewing jib with trolley and hook, counterweights.
        // It works the site (a slow swing, the trolley running, the hook lifting whatever the
        // stage needs), parks, and is jacked down and taken away before the finishing is done.
        const CR = { x: 12, z: -16 },
          MH = G + 15, // slewing ring
          JL = 32, // jib
          CJ = 10; // counter-jib
        const crane = new THREE.Group(),
          craneMast = new THREE.Group(),
          craneTop = new THREE.Group();
        crane.position.set(CR.x, 0, CR.z);
        craneTop.position.y = MH;
        crane.add(craneMast, craneTop);
        scene.add(crane);
        const craneLattice: T.InstancedMesh[] = [];
        const lattice = (parent: T.Object3D, bars: [T.Vector3, T.Vector3, number][]) => {
          const m = new THREE.InstancedMesh(unit, site.paint, bars.length);
          const mm = new THREE.Matrix4();
          bars.forEach(([a, b, th], i) => {
            const it = tbar(a, b, th, 0, 1);
            m.setMatrixAt(i, mm.compose(it.p, it.r, it.s));
          });
          m.computeBoundingSphere();
          parent.add(m);
          craneLattice.push(m);
        };
        const part = (
          parent: T.Object3D,
          mat: T.Material,
          w: number,
          h: number,
          d: number,
          x: number,
          y: number,
          z: number,
        ) => {
          const m = new THREE.Mesh(unit, mat);
          m.scale.set(w, h, d);
          m.position.set(x, y, z);
          parent.add(m);
          return m;
        };
        {
          const mast: [T.Vector3, T.Vector3, number][] = [];
          const W = 0.8;
          for (let y = G + 0.9; y < MH - 0.05; y += 2) {
            const y1 = Math.min(MH, y + 2);
            for (let k = 0; k < 4; k++) {
              const [ax, az] = C4[k]!,
                [bx, bz] = C4[(k + 1) % 4]!;
              mast.push([V(ax * W, y, az * W), V(ax * W, y1, az * W), 0.12]); // chord
              mast.push([V(ax * W, y1, az * W), V(bx * W, y1, bz * W), 0.07]); // horizontal
              mast.push([V(ax * W, y, az * W), V(bx * W, y1, bz * W), 0.06]); // diagonal
            }
          }
          lattice(craneMast, mast);
          part(craneMast, site.concrete, 4, 1, 4, 0, G + 0.4, 0); // the base
          const top: [T.Vector3, T.Vector3, number][] = [];
          for (const [sx, sz] of C4) top.push([V(sx * 0.8, 0.6, sz * 0.8), V(0, 6, 0), 0.1]); // apex
          const ty = (x: number) => 1.7 - 0.7 * ((x - 0.8) / (JL - 0.8)); // top chord tapers
          for (const z of [-0.55, 0.55]) top.push([V(0.8, 0.6, z), V(JL, 0.6, z), 0.1]);
          top.push([V(0.8, ty(0.8), 0), V(JL, ty(JL), 0), 0.1]);
          for (let x = 0.8; x < JL - 0.1; x += 2) {
            const x1 = Math.min(JL, x + 2);
            for (const z of [-0.55, 0.55]) {
              top.push([V(x, 0.6, z), V(x + 1, ty(x + 1), 0), 0.05]);
              top.push([V(x + 1, ty(x + 1), 0), V(x1, 0.6, z), 0.05]);
            }
            top.push([V(x1, 0.6, -0.55), V(x1, 0.6, 0.55), 0.05]);
          }
          for (const z of [-0.65, 0.65]) top.push([V(-0.8, 0.6, z), V(-CJ, 0.6, z), 0.1]);
          for (let x = -0.8; x > -CJ + 0.5; x -= 1.6)
            top.push([V(x, 0.6, -0.65), V(x - 1.6, 0.6, 0.65), 0.05]);
          top.push([V(0, 6, 0), V(20, ty(20), 0), 0.035]); // pendant ties
          top.push([V(0, 6, 0), V(-CJ + 0.5, 0.7, 0), 0.035]);
          lattice(craneTop, top);
          part(craneTop, site.paint, 2.2, 0.6, 2.2, 0, 0.3, 0); // slewing ring
          part(craneTop, site.paint, 1.5, 1.7, 1.5, 1, 1.35, -1.45); // operator's cab
          part(craneTop, site.office, 1.2, 0.7, 0.02, 1, 1.7, -0.69); // its lit window
          part(craneTop, M.dark, 1.3, 0.9, 1.2, -5, 1.05, 0); // hoist winch
          for (const x of [-8.6, -9.3, -10])
            part(craneTop, site.concrete, 0.62, 2.2, 1.6, x, -0.3, 0);
          part(craneTop, site.flood, 0.6, 0.1, 0.4, 12, 0.35, 0); // floodlight under the jib
        }
        const trolley = part(craneTop, M.dark, 1.1, 0.35, 1.2, 15, 0.3, 0);
        const cable = part(craneTop, M.steel, 0.03, 1, 0.03, 15, 0, 0);
        const hook = new THREE.Group();
        craneTop.add(hook);
        part(hook, site.paint, 0.5, 0.6, 0.35, 0, 0.3, 0);
        part(hook, M.dark, 0.08, 0.35, 0.08, 0, -0.15, 0);
        // what it's lifting follows the work: column steel, a concrete skip, a pallet of blocks
        const loadSteel = new THREE.Group(),
          loadSkip = new THREE.Group(),
          loadBlocks = new THREE.Group();
        hook.add(loadSteel, loadSkip, loadBlocks);
        for (let i = 0; i < 7; i++)
          part(loadSteel, site.rebar, 0.03, 0.03, 6, (i - 3) * 0.06, -0.6 - (i % 2) * 0.05, 0);
        part(loadSkip, M.steel, 1, 1.1, 1, 0, -1, 0);
        part(loadBlocks, site.plank, 1.2, 0.12, 1, 0, -1.2, 0);
        part(loadBlocks, site.block, 1.1, 0.8, 0.9, 0, -0.75, 0);
        const craneLights = [V(0, 6.15, 0), V(JL, 1.15, 0), V(-CJ, 1.05, 0)].map((p) =>
          part(craneTop, site.red, 0.22, 0.22, 0.22, p.x, p.y, p.z),
        );
        const craneTick = (qe: number, t: number) => {
          const gone = ease(win(qe, 0.6, 0.67)); // jacked down and taken away
          crane.visible = gone < 0.98;
          if (!crane.visible) return;
          const park = ease(win(qe, 0.56, 0.6)); // jib swung clear of the house first
          const work = -2.55 + 0.45 * Math.sin(t * 0.11) + 0.2 * Math.sin(t * 0.29 + 1);
          craneTop.rotation.y = lerp(work, 0, park);
          const tx = lerp(15 + 6 * Math.sin(t * 0.19), 4, park);
          const hy = lerp(-4.5 + 2 * Math.sin(t * 0.23 + 2), -1.6, park); // always above the roof
          trolley.position.x = tx;
          hook.position.set(tx, hy, 0);
          cable.position.set(tx, (0.2 + hy + 0.6) / 2, 0);
          cable.scale.y = Math.max(0.01, 0.2 - hy - 0.6);
          loadSteel.visible = qe < 0.3;
          loadSkip.visible = qe >= 0.3 && qe < 0.45;
          loadBlocks.visible = qe >= 0.45 && park < 0.5;
          craneMast.scale.y = 1 - gone * 0.95;
          craneTop.position.y = MH - gone * (MH + 4);
          const blink = t % 1.5 < 0.7;
          for (const l of craneLights) l.visible = blink;
        };

        // 9. floodlight masts, the site office and the project board, a sand heap: here from
        // the first night, cleared away for the landscaping
        const siteFrom = pieces.length;
        beginPhase(-0.02, -0.01, "rise");
        const mast = (x: number, z: number, tx: number, tz: number) => {
          block(M.dark, x - 0.09, x + 0.09, G, G + 9, z - 0.09, z + 0.09, 1, false);
          const head = new THREE.Group();
          head.position.set(x, G + 9.2, z);
          head.lookAt(tx, 2.5, tz);
          for (const dx of [-0.32, 0.32]) part(head, site.flood, 0.55, 0.38, 0.12, dx, 0, 0);
          part(head, M.dark, 1.3, 0.06, 0.06, 0, 0, -0.1);
          scene.add(head);
          track(head, 0.4);
        };
        mast(10.6, 5.2, -2, -4);
        mast(-14.5, 5, 0, -4);
        block(site.cabin, -24, -18, G, G + 2.6, -10.2, -7.8, 2);
        const officeWin = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.9), site.office);
        officeWin.position.set(-21.6, G + 1.5, -7.79);
        scene.add(officeWin);
        track(officeWin, 0.9);
        block(M.dark, -19.6, -18.7, G, G + 2.1, -7.83, -7.78, 1, false); // door
        block(site.flood, -19.35, -18.95, G + 2.25, G + 2.33, -7.8, -7.7, 1, false); // its lamp
        const signTex = (() => {
          const c = document.createElement("canvas");
          c.width = 1024;
          c.height = 512;
          const t = new THREE.CanvasTexture(c);
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = renderer.capabilities.getMaxAnisotropy();
          const draw = () => {
            const g = c.getContext("2d")!;
            g.fillStyle = "#12161a";
            g.fillRect(0, 0, 1024, 512);
            g.strokeStyle = "#c89d66";
            g.lineWidth = 10;
            g.strokeRect(26, 26, 972, 460);
            g.textAlign = "center";
            g.fillStyle = "#c89d66";
            g.font = '600 92px "Fraunces", Georgia, serif';
            g.fillText("Vinod Constructions", 512, 210);
            g.fillStyle = "#f4f1ec";
            g.font = '600 36px "Manrope", system-ui, sans-serif';
            g.fillText("PRIVATE RESIDENCE  ·  WORK IN PROGRESS", 512, 300);
            g.fillStyle = "#b5b0a8";
            g.font = '500 32px "Manrope", system-ui, sans-serif';
            g.fillText("Hyderabad  ·  Telangana", 512, 380);
            t.needsUpdate = true;
          };
          draw();
          document.fonts?.ready.then(() => !disposed && draw()).catch(() => {});
          return t;
        })();
        const signMat = new THREE.MeshBasicMaterial({ map: signTex });
        signMat.color.setScalar(0.8); // lit by its lamp, but under the bloom threshold
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.6), signMat);
        sign.position.set(7.5, G + 2.15, 5.02);
        scene.add(sign);
        track(sign, 1.6);
        block(M.dark, 5.85, 9.15, G + 1.3, G + 3, 4.95, 5.0, 1, false); // backing board
        for (const x of [6.1, 8.9])
          block(M.dark, x - 0.05, x + 0.05, G, G + 3, 4.88, 4.95, 1, false);
        block(site.flood, 6.6, 8.4, G + 3.02, G + 3.08, 5.0, 5.12, 1, false); // its lamp
        soft(new THREE.ConeGeometry(1.7, 1, 24), site.sand, -17.5, G + 0.5, 2.8);
        endPhase();
        leave(siteFrom, 0.7, 0.75);

        // ---------- the villa, more complete: stone piers, a lived-in upper floor, a boundary ----------
        // the two columns left on show under the cantilever's open end, clad in stone
        beginPhase(0.58, 0.62, "rise");
        for (const z of [-9, 0.9])
          block(M.stone, 11.2 - 0.27, 11.2 + 0.27, G, S1, z - 0.27, z + 0.27, 1.2);
        endPhase();
        // upstairs, behind the glass and fins: an oak floor and a warm cove light along the
        // glazing, then a bedroom and a lounge furnished with the same real models as below
        beginPhase(0.63, 0.68, "rise");
        block(M.oak, -5, 11.45, FF, FF + 0.02, -8.8, 1.15, 1.4, false);
        block(M.led, -4.9, 11.3, RF - 0.1, RF - 0.07, 0.93, 1.03, 1, false);
        endPhase();
        beginPhase(0.64, 0.7, "rise");
        const duvet = std({ color: 0x5f6b73, roughness: 1 });
        interiorMats.push(duvet);
        soft(rbox(2.6, 1.15, 0.1, 0.03), leather, -2, FF + 0.62, -1.88); // headboard
        soft(rbox(2, 0.3, 2.15, 0.04), M.oak, -2, FF + 0.15, -0.75); // bed
        soft(rbox(1.92, 0.22, 2.06, 0.08), M.sofa, -2, FF + 0.41, -0.75); // mattress
        soft(rbox(2.02, 0.08, 1.35, 0.04), duvet, -2, FF + 0.55, -0.25); // throw
        for (const x of [-2.48, -1.52])
          soft(rbox(0.72, 0.16, 0.4, 0.07), M.sofa, x, FF + 0.6, -1.55);
        for (const x of [-3.6, -0.4]) {
          soft(rbox(0.5, 0.5, 0.42, 0.03), M.oak, x, FF + 0.25, -1.62); // bedside table
          soft(new THREE.CylinderGeometry(0.11, 0.15, 0.24, 18), lampShade, x, FF + 0.74, -1.62);
        }
        swap(spot(1.2, FF + 0.35, -1.1), "modern_arm_chair_01", { floorY: FF, rotY: -0.5 });
        swap(spot(2.5, FF + 0.15, -1.55), "potted_plant_04", { floorY: FF, scale: 1.2 });
        swap(spot(6.3, FF + 0.21, -1.45), "sofa_03", { floorY: FF });
        swap(spot(6.3, FF + 0.16, -0.3), "modern_coffee_table_01", { floorY: FF });
        swap(spot(4.45, FF + 0.35, -0.55), "modern_arm_chair_01", {
          floorY: FF,
          rotY: Math.PI / 2,
        });
        swap(spot(7.95, FF + 0.15, -1.55), "potted_plant_02", { floorY: FF });
        endPhase();
        // a boundary wall round the plot (stone base, rendered top, wall lights), a paved drive
        // from the gate at the back to the covered porch under the cantilever
        beginPhase(0.74, 0.8, "rise");
        for (const [x0, x1] of [
          [-34.3, -33.9],
          [33.9, 34.3],
        ] as const) {
          block(M.stone, x0, x1, G, G + 0.7, -40.3, 4.8, 1.2);
          block(M.plaster, x0, x1, G + 0.7, G + 2.05, -40.3, 4.8, 2);
        }
        for (const [x0, x1] of [
          [-34.3, 9.8],
          [14.2, 34.3],
        ] as const) {
          block(M.stone, x0, x1, G, G + 0.7, -40.3, -39.9, 1.2);
          block(M.plaster, x0, x1, G + 0.7, G + 2.05, -40.3, -39.9, 2);
        }
        block(M.travertine, 10.2, 13.8, G - 0.02, G + 0.045, -39.9, -11, 1.2); // the drive
        endPhase();
        beginPhase(0.78, 0.84, "rise");
        for (let z = -37; z <= 3; z += 6)
          for (const x of [-33.85, 33.85])
            block(M.lamp, x - 0.05, x + 0.05, G + 1.5, G + 1.62, z - 0.1, z + 0.1, 1, false);
        for (let x = 10; x < 14.1; x += 0.22)
          block(M.dark, x - 0.05, x + 0.05, G, G + 1.9, -40.2, -40, 1, false); // the gate
        endPhase();

        // ---------- signs of life: a plane crossing the sky ----------
        const glowMat = (c: number, k: number) => {
          const m = new THREE.MeshBasicMaterial({ color: c, fog: false });
          m.color.multiplyScalar(k); // HDR, so it blooms
          return m;
        };
        const red = glowMat(0xff2a2a, 3);
        const plane = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), red);
        geos.push(plane.geometry);
        scene.add(plane);
        const life = (t: number) => {
          plane.position.set(((t * 9) % 900) - 450, 95, -320);
          plane.visible = t % 1.4 < 0.12; // a short blink every 1.4 s
          // the night sky turns, slowly
          scene.backgroundRotation.y = t * 0.0025;
        };

        // ---------- fireflies in the garden, dust motes in the warm indoor light ----------
        // Each particle drifts and pulses in the vertex shader (no CPU work per frame).
        const pScale = { value: 400 }; // pixels per metre at 1 m, set from the camera each frame
        const motes = (
          n: number,
          box: [number, number, number, number, number, number], // x0 x1 y0 y1 z0 z1
          o: { size: number; color: [number, number, number]; drift: number; blink: number },
        ) => {
          const pos = new Float32Array(n * 3),
            seed = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) {
            pos[i * 3] = lerp(box[0], box[1], rnd());
            pos[i * 3 + 1] = lerp(box[2], box[3], rnd());
            pos[i * 3 + 2] = lerp(box[4], box[5], rnd());
            seed[i * 3] = 0.2 + rnd() * 0.6;
            seed[i * 3 + 1] = rnd() * 6.28;
            seed[i * 3 + 2] = o.drift * (0.4 + rnd() * 0.6);
          }
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
          g.setAttribute("seed", new THREE.BufferAttribute(seed, 3));
          geos.push(g);
          const on = { value: 0 };
          const mat = new THREE.ShaderMaterial({
            uniforms: {
              uTime,
              uScale: pScale,
              uOn: on,
              uSize: { value: o.size },
              uBlink: { value: o.blink },
              uColor: { value: new THREE.Color(...o.color) },
            },
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */ `
              uniform float uTime, uScale, uSize, uBlink;
              attribute vec3 seed;
              varying float vA;
              void main() {
                float t = uTime * seed.x;
                vec3 p = position + vec3(sin(t + seed.y), sin(t * 0.7 + seed.y * 1.7) * 0.6, cos(t * 0.8 + seed.y)) * seed.z;
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = max(1.0, uSize * uScale / -mv.z);
                // blink: fireflies flash on and off; dust just shimmers gently
                float b = 0.5 + 0.5 * sin(uTime * (0.8 + seed.x * 2.0) + seed.y * 3.0);
                vA = mix(0.55 + 0.45 * b, pow(b, 6.0), uBlink);
              }`,
            fragmentShader: /* glsl */ `
              uniform vec3 uColor;
              uniform float uOn;
              varying float vA;
              void main() {
                float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
                gl_FragColor = vec4(uColor * a * vA * uOn, a * vA * uOn);
              }`,
          });
          lifeMats2.push(mat);
          const pts = new THREE.Points(g, mat);
          scene.add(pts);
          return on;
        };
        const lifeMats2: T.Material[] = [];
        const firefliesOn = motes(mobile ? 40 : 70, [-30, 30, G + 0.4, G + 2.6, -24, 5], {
          size: 0.07,
          color: [2.2, 3, 0.9],
          drift: 0.9,
          blink: 1,
        });
        const dustOn = motes(mobile ? 140 : 260, [-9.2, 3.8, GF + 0.2, S1 - 0.45, -9.6, -0.3], {
          size: 0.012,
          color: [1.6, 1.25, 0.85],
          drift: 0.35,
          blink: 0,
        });

        // ---------- the city around the lakefront plot ----------
        // A street grid behind and beside the villa: blocks of lit apartment and office towers
        // (one instanced draw; windows, shopfronts and crowns are drawn in the shader), road
        // and lamp-pool glow on the ground, streetlights and traffic as GPU-animated points, a
        // promenade along the water either side of the plot, and the warm glow a city throws
        // on its night sky. Distance fades into a warm haze rather than into black.
        const cityMats: T.Material[] = [];
        const cityInst: T.InstancedMesh[] = [];
        const uHaze = { value: new THREE.Color(0.016, 0.013, 0.012) };
        const hazeChunk = /* glsl */ `
          float hzD = length(vCityW - cameraPosition);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, (1.0 - exp(-hzD * 0.0042)) * 0.86);`;
        const cityVert = (sh: { vertexShader: string }) => {
          sh.vertexShader = sh.vertexShader
            .replace("#include <common>", "#include <common>\nvarying vec3 vCityW;")
            .replace(
              "#include <begin_vertex>",
              `#include <begin_vertex>
              #ifdef USE_INSTANCING
                vCityW = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
              #else
                vCityW = (modelMatrix * vec4(position, 1.0)).xyz;
              #endif`,
            );
        };
        const XR = (k: number) => 40 + 48 * k; // streets running back from the lake, at ±x
        const ZR = (k: number) => -50 - 44 * k; // cross streets
        const KX = mobile ? 6 : 10,
          KZ = mobile ? 6 : 10;
        type Bld = [x: number, z: number, w: number, d: number, h: number, office: number];
        const blds: Bld[] = [];
        // two downtown clusters far back: towers climb toward them
        const cbd = (x: number, z: number) =>
          130 * Math.exp(-(((x + 90) / 160) ** 2) - ((z + 420) / 110) ** 2) +
          100 * Math.exp(-(((x - 230) / 120) ** 2) - ((z + 340) / 90) ** 2);
        /** Lots along a block, one building each, set back by a random amount. */
        const fill = (x0: number, x1: number, z0: number, z1: number, hMax: number) => {
          for (let x = x0; x < x1 - 8;) {
            const lw = Math.min(x1 - x, 12 + rnd() * 16);
            const w = lw * (0.62 + rnd() * 0.28),
              d = (z1 - z0) * (0.42 + rnd() * 0.5);
            const cx = x + lw / 2,
              cz = z0 + d / 2 + rnd() * (z1 - z0 - d);
            const c = cbd(cx, cz);
            const h = Math.min(
              hMax,
              (9 + rnd() * 24 + c * (0.35 + rnd() * 0.65)) * (rnd() < 0.07 ? 1.7 : 1),
            );
            blds.push([cx, cz, w, d, h, rnd() < 0.3 + Math.min(0.5, c / 140) ? 1 : 0]);
            x += lw;
          }
        };
        const strips: [number, number][] = [[-XR(0), XR(0)]];
        for (let k = 0; k < KX; k++) strips.push([XR(k), XR(k + 1)], [-XR(k + 1), -XR(k)]);
        for (const [xa, xb] of strips) {
          const central = xa === -XR(0);
          const beside = Math.abs(xa) === XR(0) || Math.abs(xb) === XR(0);
          // the lakefront row beside the plot (the plot itself has the water to itself)
          if (!central) fill(xa + 6, xb - 6, ZR(0) + 6, -8, beside ? 22 : 40);
          for (let j = 0; j < KZ; j++) {
            const behindVilla = central && j === 0; // low-rise, so the villa keeps the skyline
            if (!behindVilla && rnd() < 0.06) continue; // a park
            fill(xa + 6, xb - 6, ZR(j + 1) + 6, ZR(j) - 6, behindVilla ? 13 : 400);
          }
        }
        // the far shore across the lake: seen in the reflections and when looking around
        for (let x = -560; x < 560;) {
          const w = 10 + rnd() * 16;
          blds.push([
            x + w / 2,
            342 + rnd() * 110,
            w,
            10 + rnd() * 14,
            10 + rnd() * 40 + 70 * Math.exp(-(((x - 60) / 170) ** 2)) * rnd(),
            rnd() < 0.4 ? 1 : 0,
          ]);
          x += w + 3 + rnd() * 12;
        }

        const towerGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
        geos.push(towerGeo);
        const towerMat = std({ color: 0xffffff, roughness: 0.6, metalness: 0.3 });
        towerMat.fog = false;
        towerMat.onBeforeCompile = (sh) => {
          sh.uniforms["uTime"] = uTime;
          sh.uniforms["uHaze"] = uHaze;
          cityVert(sh);
          sh.vertexShader = sh.vertexShader
            .replace(
              "#include <common>",
              `#include <common>
              attribute vec4 aB;
              varying vec3 vLp;
              varying vec3 vON;
              varying vec4 vB;
              varying float vTall;`,
            )
            .replace(
              "#include <begin_vertex>",
              `#include <begin_vertex>
              vec3 tsc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
              vLp = position * tsc;
              vON = normal;
              vB = aB;
              vTall = tsc.y;`,
            );
          sh.fragmentShader = sh.fragmentShader
            .replace(
              "#include <common>",
              `#include <common>
              uniform float uTime;
              uniform vec3 uHaze;
              varying vec3 vCityW;
              varying vec3 vLp;
              varying vec3 vON;
              varying vec4 vB; // seed, office, share of windows lit, lit crown
              varying float vTall;
              float cH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
            )
            .replace(
              "#include <emissivemap_fragment>",
              `#include <emissivemap_fragment>
              {
                float side = 1.0 - step(0.5, abs(vON.y));
                float off = vB.y;
                float along = abs(vON.x) > 0.5 ? vLp.z : vLp.x;
                // window grid in metres: homes have smaller windows and lower floors than offices
                vec2 cs = vec2(mix(1.8, 2.7, off), mix(3.1, 3.8, off));
                vec2 g = vec2(along + vB.x * 37.0, vLp.y - 4.4) / cs;
                vec2 cell = floor(g), f = fract(g), fw = fwidth(g);
                vec2 lo = vec2(mix(0.17, 0.05, off), 0.24), hi = vec2(1.0 - lo.x, mix(0.84, 0.93, off));
                vec2 m2 = smoothstep(lo - fw, lo + fw, f) * (1.0 - smoothstep(hi - fw, hi + fw, f));
                float rows = step(0.0, g.y) * step(vLp.y, vTall - 1.4);
                float mask = m2.x * m2.y * side * rows;
                float hs = cH(cell + vB.x * 91.3 + vON.xz * 17.0);
                float lit = step(hs, vB.z);
                // now and then someone switches a light on or off
                lit = abs(lit - step(0.993, cH(cell * 1.7 + floor(uTime * 0.05 + hs * 9.0))));
                float pick = cH(cell + 3.7);
                vec3 wc = pick < 0.5 ? vec3(1.0, 0.66, 0.36) : pick < 0.82 ? vec3(1.0, 0.84, 0.6) : vec3(0.7, 0.82, 1.0);
                wc = mix(wc, vec3(0.8, 0.9, 1.0), off * 0.55);
                vec3 glow = wc * (0.55 + 0.9 * cH(cell + 9.1)) * lit * mask;
                // far away the grid is finer than a pixel: show its average glow (no shimmer)
                float far = smoothstep(0.3, 0.7, max(fw.x, fw.y));
                vec3 avg = mix(vec3(1.0, 0.76, 0.5), vec3(0.82, 0.9, 1.0), off) * vB.z * 0.28 * side * rows;
                glow = mix(glow, avg, far);
                diffuseColor.rgb *= 1.0 - 0.6 * mask * (1.0 - far);
                // street level: some shopfronts and lobbies still lit (not a continuous band)
                float sh = cH(vec2(floor((along + vB.x * 50.0) / 5.0), vB.x));
                float shop = side * step(0.5, vLp.y) * step(vLp.y, 3.4) * step(0.45, sh) * sh;
                // some towers wear a lit crown
                float crown = vB.w * side * smoothstep(vTall - 2.8, vTall - 2.6, vLp.y)
                  * (1.0 - smoothstep(vTall - 1.0, vTall - 0.8, vLp.y));
                totalEmissiveRadiance += glow * 0.9 + shop * vec3(1.0, 0.72, 0.42) * 0.4
                  + crown * mix(vec3(1.0, 0.78, 0.45), vec3(0.6, 0.85, 1.0), off) * 1.3;
              }`,
            )
            .replace("#include <fog_fragment>", hazeChunk);
        };
        towerMat.customProgramCacheKey = () => "city-towers";
        cityMats.push(towerMat);
        const towers = new THREE.InstancedMesh(towerGeo, towerMat, blds.length);
        const bAttr = new Float32Array(blds.length * 4);
        {
          const m = new THREE.Matrix4(),
            c = new THREE.Color(),
            pos = new THREE.Vector3(),
            scl = new THREE.Vector3(),
            q = new THREE.Quaternion();
          blds.forEach(([x, z, w, d, h, office], i) => {
            towers.setMatrixAt(i, m.compose(pos.set(x, G - 0.05, z), q, scl.set(w, h, d)));
            towers.setColorAt(
              i,
              c.setHSL(office ? 0.58 : 0.07, office ? 0.15 : 0.1, 0.06 + rnd() * 0.08),
            );
            bAttr.set(
              [
                rnd(),
                office,
                office ? 0.25 + rnd() * 0.3 : 0.3 + rnd() * 0.3,
                h > 55 && rnd() < 0.6 ? 1 : 0,
              ],
              i * 4,
            );
          });
        }
        towerGeo.setAttribute("aB", new THREE.InstancedBufferAttribute(bAttr, 4));
        towers.computeBoundingSphere();
        scene.add(towers);
        cityInst.push(towers);

        // the ground: dark asphalt and earth, streets a shade darker, pools of lamplight along
        // them, and the lit promenade by the water
        const groundMat = std({ color: 0x0f1114, roughness: 0.9 });
        groundMat.fog = false;
        groundMat.onBeforeCompile = (sh) => {
          sh.uniforms["uHaze"] = uHaze;
          cityVert(sh);
          sh.fragmentShader = sh.fragmentShader
            .replace(
              "#include <common>",
              "#include <common>\nuniform vec3 uHaze;\nvarying vec3 vCityW;",
            )
            .replace(
              "#include <emissivemap_fragment>",
              `#include <emissivemap_fragment>
              {
                vec2 p = vCityW.xz;
                float ax = abs(p.x);
                float plot = step(ax, 36.0) * step(-46.0, p.y); // the villa's own grounds
                float dz = abs(mod(p.y + 72.0, 44.0) - 22.0); // to the nearest cross street
                float dx = abs(mod(ax - 16.0, 48.0) - 24.0); // to the nearest street running back
                float zs = step(p.y, -28.0), xs = step(16.0, ax) * step(p.y, 0.0);
                float road = max(zs * (1.0 - smoothstep(4.5, 5.5, dz)), xs * (1.0 - smoothstep(4.5, 5.5, dx)));
                float lampZ = exp(-pow(mod(p.x, 24.0) - 12.0, 2.0) / 30.0);
                float lampX = exp(-pow(mod(p.y, 24.0) - 12.0, 2.0) / 30.0);
                float pool = zs * exp(-dz * dz / 40.0) * (0.3 + 0.7 * lampZ)
                  + xs * exp(-dx * dx / 40.0) * (0.3 + 0.7 * lampX);
                float prom = step(36.0, ax) * step(-4.0, p.y) * step(p.y, 5.7);
                float promLamp = exp(-pow(mod(p.x, 14.0) - 7.0, 2.0) / 5.0) * exp(-pow(p.y - 4.4, 2.0) / 6.0);
                diffuseColor.rgb *= mix(1.0, 0.55, road) * mix(1.0, 2.2, prom);
                totalEmissiveRadiance += (vec3(1.0, 0.62, 0.3) * pool * 0.1
                  + vec3(1.0, 0.82, 0.58) * promLamp * 0.35 * prom) * (1.0 - plot);
              }`,
            )
            .replace("#include <fog_fragment>", hazeChunk);
        };
        groundMat.customProgramCacheKey = () => "city-ground";
        cityMats.push(groundMat);
        for (const g of [
          new THREE.PlaneGeometry(1700, 900)
            .rotateX(-Math.PI / 2)
            .translate(0, G - 0.04, 5.6 - 450),
          new THREE.PlaneGeometry(1700, 420).rotateX(-Math.PI / 2).translate(0, G - 0.04, 540),
        ]) {
          geos.push(g);
          const m = new THREE.Mesh(g, groundMat);
          m.receiveShadow = true;
          scene.add(m);
        }

        // the lakefront either side of the plot: embankment, coping, railing, lamp posts
        for (const [x0, x1] of [
          [-850, -34],
          [34, 850],
        ] as const) {
          block(M.stone, x0, x1, -0.6, G - 0.05, 5.6, 6.2, 1.6, false);
          block(M.travertine, x0, x1, G - 0.6, G + 0.07, 5.55, 6.3, 1.2, false);
          for (const y of [G + 0.55, G + 1.05])
            block(M.steel, x0, x1, y, y + 0.04, 5.9, 5.94, 1, false);
        }
        const cityLamp = new THREE.MeshBasicMaterial({ color: 0xffd9a8, fog: false });
        cityLamp.color.multiplyScalar(1.8);
        cityMats.push(cityLamp);
        {
          const post: T.Matrix4[] = [],
            pole: T.Matrix4[] = [],
            head: T.Matrix4[] = [];
          const mk = (x: number, y: number, z: number, w: number, h: number, d: number) =>
            new THREE.Matrix4().compose(V(x, y, z), Q0, V(w, h, d));
          for (const s of [-1, 1]) {
            for (let x = 36; x < 320; x += 2.5)
              post.push(mk(s * x, G + 0.55, 5.92, 0.05, 1.1, 0.05));
            for (let x = 49; x < 820; x += 14) {
              pole.push(mk(s * x, G + 2.1, 4.4, 0.1, 4.2, 0.1));
              head.push(mk(s * x, G + 4.25, 4.4, 0.42, 0.1, 0.42));
            }
          }
          for (const [mat, list] of [
            [M.steel, post],
            [M.dark, pole],
            [cityLamp, head],
          ] as const) {
            const m = new THREE.InstancedMesh(unit, mat, list.length);
            list.forEach((x, i) => m.setMatrixAt(i, x));
            m.computeBoundingSphere();
            scene.add(m);
            cityInst.push(m);
          }
        }

        // streetlights, promenade lamp halos and aviation lights: soft points, sized in
        // metres but never under a pixel and a half, dimmer through the haze
        const lp: number[] = [],
          lc: number[] = [],
          ls: number[] = [];
        type RGB = [number, number, number];
        const SODIUM: RGB = [2.4, 1.25, 0.45],
          LED: RGB = [2.1, 2.2, 2.4];
        const pt = (x: number, y: number, z: number, c: RGB, s: number, blink = 0) => {
          lp.push(x, y, z);
          lc.push(c[0], c[1], c[2], blink);
          ls.push(s);
        };
        for (let j = 0; j <= KZ; j++)
          for (let x = 12 - 24 * Math.ceil(XR(KX) / 24); x <= XR(KX); x += 24)
            for (const o of [-5.5, 5.5]) pt(x, G + 7, ZR(j) + o, j % 2 ? LED : SODIUM, 0.6);
        for (let k = 0; k <= KX; k++)
          for (const s of [-1, 1])
            for (let z = -12; z >= ZR(KZ); z -= 24)
              for (const o of [-5.5, 5.5]) pt(s * XR(k) + o, G + 7, z, k % 2 ? SODIUM : LED, 0.6);
        for (const s of [-1, 1])
          for (let x = 49; x < 820; x += 14) pt(s * x, G + 4.15, 4.4, [2.6, 2.0, 1.3], 0.7);
        for (let x = -560; x < 560; x += 18) pt(x, G + 4, 336, SODIUM, 0.7); // far-shore road
        for (const [x, z, , , h] of blds) if (h > 60) pt(x, G + h + 0.6, z, [4, 0.25, 0.15], 1, 1);
        const pointMat = new THREE.ShaderMaterial({
          uniforms: { uTime, uScale: pScale },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          vertexShader: /* glsl */ `
            uniform float uTime, uScale;
            attribute vec4 aC;
            attribute float aS;
            varying vec3 vC;
            void main() {
              vec4 mv = modelViewMatrix * vec4(position, 1.0);
              gl_Position = projectionMatrix * mv;
              float d = -mv.z;
              gl_PointSize = clamp(aS * 0.8 * uScale / d, 1.5, 14.0);
              float blink = aC.w > 0.5 ? step(0.5, fract(uTime * 0.55 + position.x * 0.0131)) : 1.0;
              vC = aC.rgb * 0.6 * blink * mix(1.0, 0.3, 1.0 - exp(-d * 0.0035));
            }`,
          fragmentShader: /* glsl */ `
            varying vec3 vC;
            void main() {
              float a = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));
              gl_FragColor = vec4(vC * a, a);
            }`,
        });
        cityMats.push(pointMat);
        {
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
          g.setAttribute("aC", new THREE.Float32BufferAttribute(lc, 4));
          g.setAttribute("aS", new THREE.Float32BufferAttribute(ls, 1));
          geos.push(g);
          const pts = new THREE.Points(g, pointMat);
          pts.frustumCulled = false;
          scene.add(pts);
        }
        // traffic: headlights toward you, taillights away, moved along the streets on the GPU
        const cp: number[] = [],
          cdir: number[] = [],
          cmove: number[] = [],
          ccol: number[] = [];
        const HEAD: RGB = [2.6, 2.4, 2.1],
          TAIL: RGB = [2.6, 0.22, 0.1];
        const lane = (x0: number, z0: number, dx: number, dz: number, len: number, c: RGB) => {
          const n = Math.max(1, Math.round(len / 42));
          for (let i = 0; i < n; i++) {
            cp.push(x0, G + 0.75, z0);
            cdir.push(dx, 0, dz);
            cmove.push(len, 8 + rnd() * 7, rnd() * len);
            ccol.push(...c);
          }
        };
        for (let j = 0; j < Math.min(KZ, 6); j++) {
          const len = 2 * XR(KX);
          lane(-XR(KX), ZR(j) - 1.6, 1, 0, len, HEAD);
          lane(XR(KX), ZR(j) + 1.6, -1, 0, len, TAIL);
        }
        for (let k = 0; k < Math.min(KX, 5); k++)
          for (const s of [-1, 1]) {
            lane(s * XR(k) - 1.6, ZR(KZ), 0, 1, -ZR(KZ), HEAD);
            lane(s * XR(k) + 1.6, 0, 0, -1, -ZR(KZ), TAIL);
          }
        const carMat = new THREE.ShaderMaterial({
          uniforms: { uTime, uScale: pScale },
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          vertexShader: /* glsl */ `
            uniform float uTime, uScale;
            attribute vec3 aDir;
            attribute vec3 aMove; // route length, speed, start offset
            attribute vec3 aCol;
            varying vec3 vC;
            void main() {
              vec3 p = position + aDir * mod(aMove.z + uTime * aMove.y, aMove.x);
              vec4 mv = modelViewMatrix * vec4(p, 1.0);
              gl_Position = projectionMatrix * mv;
              float d = -mv.z;
              gl_PointSize = clamp(0.45 * uScale / d, 1.4, 10.0);
              vC = aCol * 0.7 * mix(1.0, 0.3, 1.0 - exp(-d * 0.0035));
            }`,
          fragmentShader: /* glsl */ `
            varying vec3 vC;
            void main() {
              float a = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));
              gl_FragColor = vec4(vC * a, a);
            }`,
        });
        cityMats.push(carMat);
        {
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.Float32BufferAttribute(cp, 3));
          g.setAttribute("aDir", new THREE.Float32BufferAttribute(cdir, 3));
          g.setAttribute("aMove", new THREE.Float32BufferAttribute(cmove, 3));
          g.setAttribute("aCol", new THREE.Float32BufferAttribute(ccol, 3));
          geos.push(g);
          const cars = new THREE.Points(g, carMat);
          cars.frustumCulled = false;
          scene.add(cars);
        }
        // the city's glow on the low sky, warmest over the city side
        const domeMat = new THREE.ShaderMaterial({
          uniforms: { uGlow: { value: new THREE.Color(0.075, 0.04, 0.02) } },
          side: THREE.BackSide,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          vertexShader: /* glsl */ `
            varying vec3 vW;
            void main() {
              vW = (modelMatrix * vec4(position, 1.0)).xyz;
              gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
            }`,
          fragmentShader: /* glsl */ `
            uniform vec3 uGlow;
            varying vec3 vW;
            void main() {
              float h = clamp((vW.y + 10.0) / 300.0, 0.0, 1.0);
              float toCity = 0.45 + 0.55 * smoothstep(0.2, -0.8, normalize(vW.xz).y);
              gl_FragColor = vec4(uGlow * pow(1.0 - h, 4.0) * toCity, 1.0);
            }`,
        });
        cityMats.push(domeMat);
        {
          const g = new THREE.CylinderGeometry(980, 980, 320, 48, 1, true).translate(0, 150, 0);
          geos.push(g);
          scene.add(new THREE.Mesh(g, domeMat));
        }

        // ---------- light ----------
        const moon = new THREE.DirectionalLight(0x9fb6ff, 0.9);
        moon.position.set(-40, 60, 30);
        moon.target.position.set(0, 0, -3);
        moon.castShadow = !lowPower;
        moon.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
        Object.assign(moon.shadow.camera, {
          left: -32,
          right: 32,
          top: 26,
          bottom: -26,
          near: 10,
          far: 160,
        });
        moon.shadow.bias = -0.0004;
        moon.shadow.normalBias = 0.03;
        scene.add(moon, moon.target);
        scene.add(new THREE.HemisphereLight(0x2a3d5c, 0x0b0d10, 0.35));
        // the villa's own lights switch on near the end of the story
        const villaLights: [T.Light, number][] = [];
        const warm = (x: number, y: number, z: number, i: number, d = 14) => {
          const l = new THREE.PointLight(0xffb873, i, d, 1.8);
          l.position.set(x, y, z);
          scene.add(l);
          villaLights.push([l, i]);
          return l;
        };
        // story lighting: a tight warm spot on the hero brick, then the site floodlights on
        // their two masts, cool and bright, for the night shift (no shadows: they cost little)
        const heroSpot = new THREE.SpotLight(0xffe0c2, 5, 0, 0.14, 0.75, 0);
        heroSpot.position.copy(HERO).add(new THREE.Vector3(-5, 6.7, 3)); // from the side, so the brick shows its form
        heroSpot.target.position.copy(HERO);
        // a cool rim light from behind, as in a product shot: it traces the brick's edges and
        // lifts it off the dark plot
        const heroRim = new THREE.SpotLight(0xbcd4ff, 3, 0, 0.22, 0.9, 0);
        heroRim.position.copy(HERO).add(new THREE.Vector3(-2.6, 2.1, -3.9));
        heroRim.target.position.copy(HERO);
        scene.add(heroRim, heroRim.target);
        const workLight = new THREE.SpotLight(0xe8efff, 0, 0, 0.62, 0.75, 0);
        workLight.position.set(10.6, G + 9.2, 5.2);
        workLight.target.position.set(-2, 2.5, -4);
        const workLight2 = new THREE.SpotLight(0xe8efff, 0, 0, 0.62, 0.75, 0);
        workLight2.position.set(-14.5, G + 9.2, 5);
        workLight2.target.position.set(0, 2.5, -4);
        scene.add(heroSpot, heroSpot.target, workLight, workLight.target);
        scene.add(workLight2, workLight2.target);
        warm(-3, GF + 2.6, -1.4, 26); // living pavilion spill onto the terrace
        warm(5, FF + 2.4, -0.6, 20); // upstairs
        warm(6, 1.6, 15, 6, 9); // jetty end
        warm(1.65, S1 - 1.2, -4.8, 8, 6); // dining chandelier
        warm(-5, S1 - 1.4, -4.7, 6, 5); // kitchen pendants
        warm(0.05, GF + 1.15, -8.85, 3.5, 3.5); // study desk lamp
        warm(-17, G + 1.4, 2.4, 7, 8); // tree uplights spill
        warm(17.5, G + 1.4, -3.1, 7, 8);
        const poolLight = new THREE.PointLight(0x3fd4ff, 9, 10, 1.6);
        poolLight.position.set(-7.3, G + 0.9, 3);
        scene.add(poolLight);
        // the fire's light on the room: warm, low, never quite still
        const fireLight = new THREE.PointLight(0xff8a3a, 0, 6.5, 2);
        fireLight.position.set(3.1, GF + 0.7, -2);
        scene.add(fireLight);
        const firePos = new THREE.Vector3(3.4, GF + 0.6, -2);

        // ---------- night sky HDRI: background, reflections, moonlit ambience ----------
        const pmrem = new THREE.PMREMGenerator(renderer);
        let envRT: T.WebGLRenderTarget | null = null;
        let skyTex: T.DataTexture | null = null;
        new RGBELoader(manager)
          .loadAsync("/textures/night_1k.hdr")
          .then((hdr) => {
            if (disposed) return void hdr.dispose();
            hdr.mapping = THREE.EquirectangularReflectionMapping;
            skyTex = hdr;
            envRT = pmrem.fromEquirectangular(hdr);
            scene.environment = envRT.texture;
            scene.environmentIntensity = 0.4;
            scene.background = hdr;
            scene.backgroundIntensity = 0.32; // deep night: keep the sky dark so the lights carry the image
            if (reduced) render();
          })
          .catch(() => {}); // keep the plain night colour

        // ---------- photo-scanned PBR textures (Poly Haven, CC0) ----------
        const realTex: T.Texture[] = [];
        const loader = new THREE.TextureLoader(manager);
        const load = (url: string, srgb: boolean) =>
          loader.loadAsync(url).then((t) => {
            if (disposed) {
              t.dispose();
              throw new Error("disposed");
            }
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            t.anisotropy = renderer.capabilities.getMaxAnisotropy();
            realTex.push(t);
            return t;
          });
        // [file prefix, material, normal strength, linear colour multiplier]
        // multipliers bring each scan to the intended finish (the plaster scan is ~3x darker
        // and yellower than crisp white render; the paver scan becomes warm travertine)
        const PBR: [string, keyof typeof M, number, [number, number, number]][] = [
          ["plaster", "plaster", 0.5, [3.2, 3.25, 3.4]],
          ["stone", "stone", 1.1, [1, 1, 1]],
          ["wood", "wood", 0.8, [1.15, 1, 0.9]],
          ["deck", "deck", 0.8, [1, 1, 1]],
          ["paver", "travertine", 0.7, [3.1, 2.75, 2.3]],
          ["grass", "lawn", 0.8, [0.22, 0.42, 0.2]],
        ];
        const pbrJobs: Promise<unknown>[] = [];
        for (const [name, key, ns, tint] of PBR)
          pbrJobs.push(
            Promise.all([
              load(`/textures/${name}_diff.webp`, true),
              load(`/textures/${name}_nor.webp`, false),
              load(`/textures/${name}_rough.webp`, false),
            ])
              .then(([map, normalMap, roughnessMap]) => {
                const m = M[key] as T.MeshStandardMaterial;
                m.map = map;
                m.normalMap = normalMap;
                m.normalScale.set(ns, ns);
                m.roughnessMap = roughnessMap;
                m.roughness = 1;
                m.color.setRGB(...tint);
                // the plaster scan's fine grain doubles as fired-clay texture on the bricks, and
                // (darker, cooler) as raw concrete and AAC block; until it's painted the plaster
                // itself is raw cement render (the build animates from plasterTint)
                if (name === "plaster") {
                  for (const b of [brickMat, heroMat, site.block]) {
                    b.normalMap = normalMap;
                    b.normalScale.set(1.4, 1.4);
                    b.needsUpdate = true;
                  }
                  site.concrete.map = map;
                  site.concrete.normalMap = normalMap;
                  site.concrete.color.setRGB(1.05, 1.06, 1.1);
                  site.concrete.needsUpdate = true;
                  plasterTint.copy(m.color);
                }
                if (name === "grass") {
                  lawnTint.copy(m.color);
                  soilTint.setRGB(0.6, 0.38, 0.22); // the same scan as bare, dry earth
                }
                lastQ = -1; // re-apply the build's colours
                // indoors the same oak is sealed and polished: it catches the lamps and the fire
                if (name === "deck") {
                  const polished = m.clone();
                  polished.roughness = 0.42;
                  polished.envMapIntensity = 1.3;
                  floorMesh.material = polished;
                  interiorMats.push(polished);
                }
                m.needsUpdate = true;
                if (reduced) render();
              })
              .catch(() => {}),
          ); // offline: plain colours remain

        // ---------- real 3D models: furniture, plants, shrubs and trees ----------
        const gltf = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
        const modelMats = new Set<T.Material>();
        const models = new Map<string, Promise<T.Object3D>>();
        const loadModel = (name: string) => {
          let pr = models.get(name);
          if (!pr) {
            pr = gltf.loadAsync(`/models/${name}.glb`).then((g) => {
              g.scene.traverse((o) => {
                const m = o as T.Mesh;
                if (!m.isMesh) return;
                // phones skip the models in the shadow pass: the plant pots alone are ~37k
                // triangles each, and their shadows mostly fall indoors, under the slabs
                m.castShadow = !mobile;
                m.receiveShadow = true;
                for (const mat of [m.material].flat()) modelMats.add(mat);
              });
              return g.scene;
            });
            models.set(name, pr);
          }
          return pr;
        };
        const fitBox = new THREE.Box3();
        for (const sw of swaps)
          loadModel(sw.model)
            .then((src) => {
              if (disposed) return;
              const m = src.clone(true);
              m.rotation.y = sw.rotY;
              m.scale.setScalar(sw.scale);
              m.updateMatrixWorld(true);
              fitBox.setFromObject(m);
              // centre it on the anchor and sit its base on the given floor height
              m.position.set(
                -(fitBox.min.x + fitBox.max.x) / 2,
                sw.floorY - sw.restY - fitBox.min.y,
                -(fitBox.min.z + fitBox.max.z) / 2,
              );
              sw.host.add(m);
              sw.host.material = hiddenMat;
              for (const a of sw.also) a.material = hiddenMat;
              // garden shrubs sway a little in the breeze (indoor plants stay still)
              if (sw.model.startsWith("shrub"))
                m.traverse((o) => {
                  const mat = (o as T.Mesh).material as T.Material | undefined;
                  if (mat && !mat.customProgramCacheKey().startsWith("nature"))
                    nature(mat, 0.03, false);
                });
              if (reduced) render();
            })
            .catch(() => {}); // keep the placeholder shape
        loadModel("island_tree_02")
          .then((src) => {
            if (disposed) return;
            src.traverse((o) => {
              // trees receive light but cast no moon shadow: those fell on dark lawn, and
              // skipping them saves a full extra pass over the heaviest geometry
              o.castShadow = false;
              const mat = (o as T.Mesh).material as T.MeshStandardMaterial | undefined;
              if (!mat) return;
              // the same wind and warm uplight as the fallback canopies
              nature(mat, 0.012, true);
              mat.transparent = false; // leaves are modelled, not alpha cards
            });
            for (const { t, s, rot } of trees) {
              for (const c of t.children) c.visible = false;
              const m = src.clone(true);
              m.scale.setScalar(1.7 * s);
              m.rotation.y = rot;
              t.add(m);
            }
            if (reduced) render();
          })
          .catch(() => {}); // keep the code-made trees

        // ---------- baked light (Blender): bounce light + ambient occlusion ----------
        let bake: {
          mats: T.MeshStandardMaterial[];
          variants: Map<T.Material, T.MeshStandardMaterial>;
          scale: number;
        } | null = null;
        const skipBake = import.meta.env.DEV && location.search.includes("nobake"); // A/B in dev
        void import("./luxury-bake")
          .then(({ applyBake }) =>
            skipBake ? null : applyBake(THREE, scene, gltf, loader, Promise.allSettled(pbrJobs)),
          )
          .then((r) => {
            if (disposed || !r) return;
            bake = r;
            lastQ = -1; // the baked copies take the build's current colours
            if (import.meta.env.DEV)
              console.info(`[bake] lightmaps on ${r.applied} surfaces, ${r.skipped} skipped`);
            if (reduced) render();
          })
          .catch((e: unknown) => {
            // no bake files: real-time lighting only
            if (import.meta.env.DEV) console.warn("[bake] not applied:", e);
          });
        // dev only: `?bake-export` exposes window.__luxBakeExport() to send the finished
        // villa to the local bake pipeline (see luxury-bake.ts)
        if (import.meta.env.DEV && new URLSearchParams(location.search).has("bake-export"))
          (window as unknown as { __luxBakeExport: () => Promise<unknown> }).__luxBakeExport =
            async () => {
              const { exportForBake } = await import("./luxury-bake");
              const c = (hex: number) => new THREE.Color(hex);
              return exportForBake(THREE, scene, {
                emitters: new Map<T.Material, { color: T.Color; strength: number }>([
                  [M.led, { color: c(0xffd2a0), strength: 5 }],
                  [M.lamp, { color: c(0xffc98a), strength: 7 }],
                  [lampShade, { color: c(0xffc98a), strength: 1.6 }],
                  [roomMat, { color: c(0xffb070), strength: 1.2 }],
                  [M.poolWater, { color: c(0x14b8e6), strength: 1.1 }],
                  [fireMat, { color: c(0xff8a3a), strength: 4 }],
                ]),
                // the brick wall is instanced: a solid proxy stands in for it
                occluders: [
                  {
                    box: [WALL.x0, WALL.x1, WALL.y0, WALL.y1, WALL.z0, WALL.z1],
                    color: new THREE.Color(0.32, 0.11, 0.06),
                  },
                ],
                lights: [...villaLights.map(([l]) => l as T.PointLight), poolLight, fireLight],
                endpoint: "http://127.0.0.1:8765",
              });
            };

        // ---------- post-processing ----------
        let composer: InstanceType<typeof EffectComposer> | null = null;
        let bloom: InstanceType<typeof UnrealBloomPass> | null = null;
        let aoPass: InstanceType<typeof GTAOPass> | null = null;
        let grade: InstanceType<typeof ShaderPass> | null = null;
        let dof: InstanceType<typeof ShaderPass> | null = null;
        if (!lowPower) {
          composer = new EffectComposer(renderer);
          composer.addPass(new RenderPass(scene, camera));
          if (!mobile) {
            // soft contact shadow where walls meet slabs, under eaves, around furniture
            const ao = new GTAOPass(scene, camera, s0.w, s0.h);
            ao.updateGtaoMaterial({
              radius: 0.6,
              distanceExponent: 1.6,
              thickness: 1,
              scale: 1,
              samples: 8,
            });
            ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2 });
            ao.blendIntensity = 0.8;
            composer.addPass(ao);
            aoPass = ao;
            // depth of field, as a real lens focused on what the shot is about: reuses the
            // depth the AO pass already renders (no extra scene pass). A gather blur whose
            // radius is each pixel's circle of confusion; sharp foreground pixels are kept
            // out of a blurred background so edges stay clean.
            dof = new ShaderPass({
              uniforms: {
                tDiffuse: { value: null },
                tDepth: { value: ao.depthTexture },
                near: { value: 0.3 },
                far: { value: 1200 },
                focus: { value: 10 },
                strength: { value: 0 },
                maxPx: { value: 9 },
                res: { value: new THREE.Vector2(s0.w, s0.h) },
              },
              vertexShader: /* glsl */ `
                varying vec2 vUv;
                void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
              fragmentShader: /* glsl */ `
                #include <packing>
                uniform sampler2D tDiffuse, tDepth;
                uniform float near, far, focus, strength, maxPx;
                uniform vec2 res;
                varying vec2 vUv;
                float dist(vec2 uv) {
                  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, near, far);
                }
                float coc(float z) {
                  return clamp(abs(z - focus) / max(z, 0.01) * strength, 0.0, 1.0) * maxPx;
                }
                void main() {
                  vec4 c0 = texture2D(tDiffuse, vUv);
                  float z0 = dist(vUv);
                  float r = coc(z0);
                  if (r < 0.5) { gl_FragColor = c0; return; }
                  vec3 sum = c0.rgb;
                  float wsum = 1.0;
                  for (int i = 1; i < 28; i++) {
                    float fi = float(i);
                    float a = fi * 2.39996; // golden angle: an even disc of taps
                    vec2 o = vec2(cos(a), sin(a)) * sqrt(fi / 28.0) * r / res;
                    float zs = dist(vUv + o);
                    // nearer, sharper pixels don't smear into the blur behind them
                    float w = zs >= z0 - 0.3 ? 1.0 : clamp(coc(zs) / r, 0.0, 1.0);
                    sum += texture2D(tDiffuse, vUv + o).rgb * w;
                    wsum += w;
                  }
                  gl_FragColor = vec4(sum / wsum, c0.a);
                }`,
            });
            composer.addPass(dof);
          }
          // tight and only on the brightest highlights: lights glow without fogging the frame
          bloom = new UnrealBloomPass(new THREE.Vector2(s0.w, s0.h), 0.5, 0.28, 0.9);
          composer.addPass(bloom);
          composer.addPass(new OutputPass());
          // Film grade, on the final sRGB image: a soft vignette, fine animated grain, warm
          // highlights over slightly cool shadows and a gentle contrast curve. One cheap pass.
          grade = new ShaderPass({
            uniforms: {
              tDiffuse: { value: null },
              time: { value: 0 },
              aspect: { value: s0.w / s0.h },
              grain: { value: mobile ? 0.03 : 0.04 },
            },
            vertexShader: /* glsl */ `
              varying vec2 vUv;
              void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
            fragmentShader: /* glsl */ `
              uniform sampler2D tDiffuse;
              uniform float time, aspect, grain;
              varying vec2 vUv;
              float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
              void main() {
                vec3 c = texture2D(tDiffuse, vUv).rgb;
                float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
                // split tone: cool, deep shadows; warm, golden highlights
                c = mix(c * vec3(0.94, 0.98, 1.05), c * vec3(1.05, 1.0, 0.92), smoothstep(0.25, 0.75, l));
                // gentle S-curve
                c = mix(c, c * c * (3.0 - 2.0 * c), 0.18);
                // vignette
                vec2 q = (vUv - 0.5) * vec2(aspect, 1.0);
                c *= mix(1.0, 0.72, smoothstep(0.45, 1.15, length(q)));
                // grain, strongest in the mid-tones like real film
                float n = hash(vUv * vec2(1920.0, 1080.0) + fract(time * 7.13) * 100.0) - 0.5;
                c += n * grain * (1.0 - abs(l - 0.5) * 1.4);
                gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
              }`,
          });
          composer.addPass(grade);
        }

        // ---------- camera path ----------
        const posCurve = new THREE.CatmullRomCurve3(
          PATH.map((k) => new THREE.Vector3(...k.pos)),
          false,
          "centripetal",
        );
        const lookCurve = new THREE.CatmullRomCurve3(
          PATH.map((k) => new THREE.Vector3(...k.look)),
          false,
          "centripetal",
        );
        const camPos = new THREE.Vector3(),
          look = new THREE.Vector3(),
          right = new THREE.Vector3();

        let target = 0,
          p = 0,
          mx = 0,
          my = 0,
          tmx = 0,
          tmy = 0;
        let lastActivity = performance.now();
        // look around: once scrolling pauses, the mouse turns your head (fine pointers only;
        // on touch screens a finger is busy scrolling)
        let lastScrollAt = 0,
          lookAmt = 0;
        const finePointer = window.matchMedia("(pointer: fine)").matches;
        // drag to turn the finished villa (mouse and pen, at the handover shot): the camera
        // swings around it while the button is held, and eases back once you scroll on
        let orbit = 0,
          orbitTarget = 0,
          dragX: number | null = null,
          turnable = 0;
        const DRAG_SKIP =
          "a,button,input,textarea,select,label,[role=dialog],.interlude,header,nav";
        const onDown = (e: PointerEvent) => {
          if (turnable < 0.5 || e.pointerType === "touch" || e.button !== 0) return;
          if ((e.target as Element | null)?.closest?.(DRAG_SKIP)) return;
          dragX = e.clientX;
          document.documentElement.style.cursor = "grabbing";
          e.preventDefault(); // no text selection while turning
        };
        const onDrag = (e: PointerEvent) => {
          if (dragX === null) return;
          orbitTarget = Math.max(-1.25, Math.min(1.25, orbitTarget + (e.clientX - dragX) * -0.006));
          dragX = e.clientX;
          lastActivity = performance.now();
        };
        const onUp = () => {
          if (dragX === null) return;
          dragX = null;
          document.documentElement.style.cursor = "";
        };
        if (finePointer && !reduced) {
          window.addEventListener("pointerdown", onDown);
          window.addEventListener("pointermove", onDrag, { passive: true });
          window.addEventListener("pointerup", onUp);
        }
        const lookDir = new THREE.Vector3(),
          lookRight = new THREE.Vector3();
        // Story progress is pinned to the page, not spread evenly over it: an element with
        // `data-stage-p="0.4"` holds progress 0.4 at the moment its centre crosses the
        // viewport centre. The story starts once the hero photo is ~45% scrolled away, and
        // reaches 1 (laptop screen filling the view) as the #quote section enters the bottom.
        // Anchors are measured on layout change only (getBoundingClientRect per scroll forces
        // layout); without any (a test page) progress falls back to the whole page.
        // The opening descent has its own progress, `u`, read from the scroll through the
        // #sky section (0 at the page top, 1 once the sky has scrolled by); `p` stays 0 until
        // the hero below it is ~45% scrolled away. Without a sky section, u is always 1.
        let pts: [number, number][] = [];
        let skyY0 = 0,
          skyY1 = 0,
          uTarget = 1,
          u = 1;
        const measure = () => {
          const vh = window.innerHeight,
            sy = window.scrollY;
          const sky = document.getElementById("sky");
          skyY0 = sky ? sky.offsetTop : 0;
          skyY1 = sky ? sky.offsetTop + sky.offsetHeight - vh : 0;
          const portal = document.getElementById("portal");
          const heroTop = portal ? portal.getBoundingClientRect().top + sy : 0;
          const heroH = portal?.offsetHeight ?? 0;
          const next: [number, number][] = [[heroTop + vh / 2 + heroH * 0.45, 0]];
          document.querySelectorAll<HTMLElement>("[data-stage-p]").forEach((n) => {
            const r = n.getBoundingClientRect();
            next.push([r.top + sy + r.height / 2, Number(n.dataset["stageP"])]);
          });
          const quote = document.getElementById("quote");
          next.push(
            quote
              ? [quote.getBoundingClientRect().top + sy - vh / 2, 1]
              : [document.documentElement.scrollHeight - vh / 2, 1],
          );
          pts = next.sort((a, b) => a[0] - b[0]);
        };
        let readScroll = () => {
          lastActivity = performance.now();
          uTarget = skyY1 > skyY0 ? clamp01((window.scrollY - skyY0) / (skyY1 - skyY0)) : 1;
          const y = window.scrollY + window.innerHeight / 2;
          if (!pts.length || y <= pts[0]![0]) return void (target = 0);
          for (let i = 1; i < pts.length; i++)
            if (y <= pts[i]![0]) {
              const [y0, p0] = pts[i - 1]!,
                [y1, p1] = pts[i]!;
              target = clamp01(p0 + ((p1 - p0) * (y - y0)) / Math.max(1, y1 - y0));
              return;
            }
          target = 1;
        };
        // dev only: ?story=0.4 pins the story at that progress, to look at one build stage
        const pin = import.meta.env.DEV
          ? Number(new URLSearchParams(location.search).get("story") ?? NaN)
          : NaN;
        if (!Number.isNaN(pin)) {
          const read = readScroll;
          readScroll = () => {
            read();
            target = clamp01(pin);
          };
        }
        measure();
        readScroll();
        p = target;
        u = uTarget;

        // ---------- the opening's gold blueprint ----------
        // A line drawing of the finished villa stands on the empty plot at the start, traced
        // on as the page opens. It belongs to the opening only: it bows out as soon as the
        // visitor scrolls, gone before stage 02, so it never hides the real construction.
        const bpPos: number[] = [],
          bpArrive: number[] = [];
        const bpC = Array.from({ length: 8 }, () => new THREE.Vector3());
        // corners are numbered by bits (x 1, y 2, z 4); edges join corners one bit apart
        const BOX_EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];
        const outline = (m: T.Matrix4, a: number, b: number) => {
          bpC.forEach((c, i) =>
            c.set(i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5).applyMatrix4(m),
          );
          for (const e of BOX_EDGES) {
            const c = bpC[e]!;
            bpPos.push(c.x, c.y, c.z);
            bpArrive.push(e & 2 ? b : a);
          }
        };
        {
          const m = new THREE.Matrix4(),
            box = new THREE.Box3(),
            size = new THREE.Vector3(),
            mid = new THREE.Vector3();
          // only what stays (site kit leaves again) and arrives before the drawing fades
          const keeps = (a: number, c: number) => c > 1.5 && a < 0.7;
          // architecture only, so the drawing reads clean: columns (tall), and walls, slabs,
          // beams and glazing (long and broad). Stair treads, shelves, furniture and small
          // fittings are left out.
          const major = (s: T.Vector3) => {
            const [d0, d1, d2] = [s.x, s.y, s.z].sort((a, b) => a - b) as [number, number, number];
            return d0 >= 0 && d2 >= 2.5 && (d1 >= 1.2 || (s.y >= 2.6 && d1 >= 0.2));
          };
          // the structure: plinth, beams and slabs
          for (const it of parts.conc)
            if (keeps(it.a, it.c) && major(it.s)) outline(m.compose(it.p, it.r, it.s), it.a, it.b);
          // the brick wall as one box, climbing course by course
          outline(
            m.compose(
              mid.set((WALL.x0 + WALL.x1) / 2, (WALL.y0 + WALL.y1) / 2, (WALL.z0 + WALL.z1) / 2),
              new THREE.Quaternion(),
              size.set(WALL.x1 - WALL.x0, WALL.y1 - WALL.y0, WALL.z1 - WALL.z0),
            ),
            0.36,
            0.54,
          );
          // the finishes: walls, glazing, roof, terrace (big boxes only, no small fittings)
          scene.updateMatrixWorld(true);
          for (const it of pieces) {
            const o = it.o as T.Mesh;
            if (!o.isMesh || !keeps(it.a, it.c)) continue;
            o.geometry.computeBoundingBox();
            box.copy(o.geometry.boundingBox!).applyMatrix4(o.matrixWorld);
            box.getSize(size);
            if (!major(size)) continue;
            outline(m.compose(box.getCenter(mid), new THREE.Quaternion(), size), it.a, it.b);
          }
        }
        const bpGeo = new THREE.BufferGeometry();
        bpGeo.setAttribute("position", new THREE.Float32BufferAttribute(bpPos, 3));
        bpGeo.setAttribute("aArrive", new THREE.Float32BufferAttribute(bpArrive, 1));
        {
          // trace order: from the ground up, sweeping across from the left
          bpGeo.computeBoundingBox();
          const { min, max } = bpGeo.boundingBox!;
          const order = new Float32Array(bpPos.length / 3);
          for (let i = 0; i < order.length; i++) {
            const nx = (bpPos[i * 3]! - min.x) / (max.x - min.x || 1);
            const ny = (bpPos[i * 3 + 1]! - min.y) / (max.y - min.y || 1);
            order[i] = 0.9 * (0.7 * ny + 0.3 * nx);
          }
          bpGeo.setAttribute("aOrder", new THREE.BufferAttribute(order, 1));
        }
        const bpMat = new THREE.ShaderMaterial({
          uniforms: { uReveal: { value: reduced ? 1.2 : 0 }, uQ: { value: 0 }, uTime },
          vertexShader: /* glsl */ `
            attribute float aArrive;
            attribute float aOrder;
            varying float vArrive;
            varying float vOrder;
            varying vec3 vW;
            void main() {
              vArrive = aArrive;
              vOrder = aOrder;
              vec4 w = modelMatrix * vec4(position, 1.0);
              vW = w.xyz;
              gl_Position = projectionMatrix * viewMatrix * w;
            }`,
          fragmentShader: /* glsl */ `
            uniform float uReveal;
            uniform float uQ;
            uniform float uTime;
            varying float vArrive;
            varying float vOrder;
            varying vec3 vW;
            void main() {
              // drawn on in order, a bright pen tip leading the line
              float on = smoothstep(vOrder, vOrder + 0.03, uReveal);
              float tip = on * (1.0 - smoothstep(0.0, 0.1, uReveal - vOrder));
              // pieces already built never show; the whole drawing bows out as scrolling starts
              float fill = 1.0 - smoothstep(vArrive - 0.004, vArrive + 0.02, uQ);
              float fade = 1.0 - smoothstep(0.006, 0.035, uQ);
              // a slow glint travelling over the drawing
              float glint = pow(0.5 + 0.5 * sin(vW.x * 0.28 + vW.y * 0.55 + vW.z * 0.18 - uTime * 1.3), 14.0);
              vec3 gold = vec3(1.0, 0.7, 0.36);
              gl_FragColor = vec4(gold * (0.6 + 1.1 * glint + 2.2 * tip), on * fill * fade * 0.8);
            }`,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const blueprint = new THREE.LineSegments(bpGeo, bpMat);
        blueprint.frustumCulled = false;
        blueprint.renderOrder = 5;
        scene.add(blueprint);

        // ---------- the opening's night clouds ----------
        // A deck of soft cloud puffs high over the city, seen only during the descent: cool
        // moonlit grey on top, warm from the city's glow underneath. One procedural texture,
        // one instanced draw of camera-facing quads; its own PRNG so the scene's stays put.
        let cs = 7;
        const crnd = () => ((cs = (cs * 16807) % 2147483647) - 1) / 2147483646;
        const cloudTex = (() => {
          const N = 256,
            c = document.createElement("canvas");
          c.width = c.height = N;
          const g = c.getContext("2d")!;
          const img = g.createImageData(N, N);
          // value noise, a few octaves (fbm), wrapped so octaves tile cleanly
          const grid = (n: number) => Array.from({ length: n * n }, crnd);
          const octaves = [4, 8, 16, 32].map((n) => ({ n, v: grid(n) }));
          const at = (o: { n: number; v: number[] }, x: number, y: number) => {
            const fx = x * o.n,
              fy = y * o.n;
            const x0 = Math.floor(fx),
              y0 = Math.floor(fy);
            const tx = fx - x0,
              ty = fy - y0;
            const sx = tx * tx * (3 - 2 * tx),
              sy = ty * ty * (3 - 2 * ty);
            const v = (i: number, j: number) => o.v[((j + o.n) % o.n) * o.n + ((i + o.n) % o.n)]!;
            return lerp(
              lerp(v(x0, y0), v(x0 + 1, y0), sx),
              lerp(v(x0, y0 + 1), v(x0 + 1, y0 + 1), sx),
              sy,
            );
          };
          for (let y = 0; y < N; y++)
            for (let x = 0; x < N; x++) {
              const u0 = x / N,
                v0 = y / N;
              let f = 0,
                amp = 0.5;
              for (const o of octaves) {
                f += at(o, u0, v0) * amp;
                amp *= 0.5;
              }
              const r = Math.hypot(u0 - 0.5, v0 - 0.5) * 2;
              const fall = Math.max(0, 1 - r * r);
              const a = clamp01((f * fall * 1.7 - 0.28) / 0.5);
              const i = (y * N + x) * 4;
              const shade = Math.round(150 + 105 * clamp01(f * 1.4 - 0.2));
              img.data[i] = img.data[i + 1] = img.data[i + 2] = shade;
              img.data[i + 3] = Math.round(255 * a * a * (3 - 2 * a));
            }
          g.putImageData(img, 0, 0);
          return new THREE.CanvasTexture(c);
        })();
        const cloudN = mobile ? 44 : 96; // the last ones ring the horizon, hiding the city's far edge
        const cloudOff = new Float32Array(cloudN * 3),
          cloudSize = new Float32Array(cloudN),
          cloudSeed = new Float32Array(cloudN);
        for (let i = 0; i < cloudN; i++) {
          // a few puffs right on the descent's line, so the camera flies through them
          const onPath = i < 10,
            ring = i >= cloudN - 18;
          const ang = -Math.PI * 0.95 + crnd() * Math.PI * 0.9, // the far side, ahead of the camera
            rad = 520 + crnd() * 260;
          cloudOff.set(
            onPath
              ? [40 + (crnd() - 0.5) * 120, 185 + crnd() * 60, 200 + (crnd() - 0.5) * 140]
              : ring
                ? [Math.cos(ang) * rad, 150 + crnd() * 90, Math.sin(ang) * rad]
                : [-460 + crnd() * 920, 170 + crnd() * 85, -320 + crnd() * 700],
            i * 3,
          );
          cloudSize[i] = onPath ? 70 + crnd() * 60 : ring ? 300 + crnd() * 160 : 100 + crnd() * 130;
          cloudSeed[i] = crnd();
        }
        const cloudGeo = new THREE.InstancedBufferGeometry();
        cloudGeo.copy(new THREE.PlaneGeometry(1, 1) as unknown as T.InstancedBufferGeometry);
        cloudGeo.instanceCount = cloudN;
        cloudGeo.setAttribute("aOff", new THREE.InstancedBufferAttribute(cloudOff, 3));
        cloudGeo.setAttribute("aSize", new THREE.InstancedBufferAttribute(cloudSize, 1));
        cloudGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(cloudSeed, 1));
        const cloudMat = new THREE.ShaderMaterial({
          uniforms: { uMap: { value: cloudTex }, uTime, uFade: { value: 1 } },
          vertexShader: /* glsl */ `
            attribute vec3 aOff;
            attribute float aSize;
            attribute float aSeed;
            uniform float uTime;
            varying vec2 vUv;
            varying float vDepth;
            varying float vSeed;
            void main() {
              vec3 c = aOff + vec3(uTime * (0.8 + aSeed), 0.0, 0.0); // a slow drift
              vec4 mv = viewMatrix * vec4(c, 1.0);
              mv.xy += position.xy * aSize * vec2(1.0, 0.55); // wider than tall
              vDepth = -mv.z;
              vSeed = aSeed;
              // each puff turned by its seed so the one texture never repeats visibly
              float a = aSeed * 6.2831;
              vUv = mat2(cos(a), -sin(a), sin(a), cos(a)) * (uv - 0.5) + 0.5;
              gl_Position = projectionMatrix * mv;
            }`,
          fragmentShader: /* glsl */ `
            uniform sampler2D uMap;
            uniform float uFade;
            varying vec2 vUv;
            varying float vDepth;
            varying float vSeed;
            void main() {
              vec4 tx = texture2D(uMap, vUv);
              // underside warm from the city, top cool from the moon (by the puff's own uv)
              float up = smoothstep(0.15, 0.85, vUv.y);
              vec3 below = vec3(0.26, 0.17, 0.12);
              vec3 above = vec3(0.15, 0.17, 0.22);
              vec3 col = mix(below, above, up) * (0.55 + 0.6 * tx.r);
              // dissolve as the camera passes through, thin out far away
              float near = smoothstep(6.0, 60.0, vDepth);
              float far = 1.0 - smoothstep(950.0, 1190.0, vDepth);
              gl_FragColor = vec4(col, tx.a * near * far * uFade * (0.75 + 0.25 * vSeed));
            }`,
          transparent: true,
          depthWrite: false,
        });
        const clouds = new THREE.Mesh(cloudGeo, cloudMat);
        clouds.frustumCulled = false;
        clouds.renderOrder = 6;
        scene.add(clouds);

        // ---------- build animation, driven by story progress q ----------
        const ease = (x: number) => 1 - Math.pow(1 - x, 3);
        const win = (q: number, a: number, b: number) => clamp01((q - a) / (b - a));
        const bm = new THREE.Matrix4(),
          bp = new THREE.Vector3(),
          bs = new THREE.Vector3(),
          bq = new THREE.Quaternion(),
          ident = new THREE.Quaternion(),
          zero = new THREE.Matrix4().makeScale(0, 0, 0);
        let lastQ = -1;
        const tp = new THREE.Vector3(),
          tq = new THREE.Quaternion(),
          ts = new THREE.Vector3(),
          tOff = new THREE.Vector3();
        const build = (q: number, t: number) => {
          // the hero brick: floats and turns slowly in its spotlight, then settles into its
          // place on top of the pallet; it's the first brick taken when the wall starts
          const land = ease(win(q, 0.03, 0.075));
          heroBrick.visible = q < 0.36;
          if (heroBrick.visible) {
            heroBrick.position.lerpVectors(HERO, HERO_REST, land);
            heroBrick.position.y +=
              Math.sin(t * 0.9) * 0.06 * (1 - land) + Math.sin(land * Math.PI) * 0.4;
            heroBrick.rotation.set(0.25 * (1 - land), t * 0.35 * (1 - land), 0.12 * (1 - land));
          }
          heroSpot.intensity = 5 * (1 - win(q, 0.05, 0.12));
          heroRim.intensity = 3 * (1 - win(q, 0.03, 0.08));
          // the site works at night under floodlights, until the villa's own lights take over
          const work = win(q, 0.02, 0.08) * (1 - win(q, 0.66, 0.74));
          workLight.intensity = 1.7 * work;
          workLight2.intensity = 1.1 * work;
          site.flood.emissiveIntensity = 3 * work;

          if (Math.abs(q - lastQ) < 1e-5) return; // nothing else moves while scroll is still
          lastQ = q;

          // the site's instanced parts: steel, shuttering, props, scaffold, blocks, the stack
          for (const { mesh, items } of timedSets) {
            let any = false;
            for (let i = 0; i < items.length; i++) {
              const it = items[i]!;
              const k = ease(win(q, it.a, it.b)) * (1 - ease(win(q, it.c, it.d)));
              if (k <= 0.001) {
                mesh.setMatrixAt(i, zero);
                continue;
              }
              any = true;
              if (it.mode === 0) {
                // grows out of its base, along its own length
                ts.copy(it.s);
                ts.y *= k;
                tOff.set(0, (-it.s.y * (1 - k)) / 2, 0).applyQuaternion(it.r);
                bm.compose(tp.copy(it.p).add(tOff), it.r, ts);
              } else if (it.mode === 1) {
                bm.compose(it.p, it.r, ts.copy(it.s).multiplyScalar(k));
              } else {
                // flies in on an arc, tumbling, like the wall's bricks; shrinks away on leaving
                const f = ease(win(q, it.a, it.b));
                tp.lerpVectors(it.src!, it.p, f);
                tp.y += Math.sin(f * Math.PI) * 0.8;
                tq.slerpQuaternions(it.spin!, it.r, f);
                ts.copy(it.s).multiplyScalar((0.5 + 0.5 * f) * (1 - ease(win(q, it.c, it.d))));
                bm.compose(tp, tq, ts);
              }
              mesh.setMatrixAt(i, bm);
            }
            mesh.visible = any;
            mesh.instanceMatrix.needsUpdate = true;
          }

          // raw cement render until it's painted; bare earth until the lawn goes in
          M.plaster.color.copy(plasterTint).multiplyScalar(0.34 + 0.66 * ease(win(q, 0.56, 0.64)));
          M.lawn.color.copy(soilTint).lerp(lawnTint, ease(win(q, 0.72, 0.8)));
          if (bake)
            for (const [src, v] of bake.variants)
              v.color.copy((src as T.MeshStandardMaterial).color);

          // bricks: each flies from around the hero brick into its slot, course by course
          let dirty = false;
          for (let i = 0; i < bricks.length; i++) {
            const k = bricks[i]!;
            const s = ease(win(q, k.a, k.b));
            if (s <= 0) bm.copy(zero);
            else if (s >= 1) bm.compose(k.pos, ident, k.scl);
            else {
              bp.lerpVectors(k.src, k.pos, s);
              bp.y += Math.sin(s * Math.PI) * 1.2;
              bq.slerpQuaternions(k.rot, ident, s);
              bs.copy(k.scl).multiplyScalar(0.5 + 0.5 * s);
              bm.compose(bp, bq, bs);
            }
            wall.setMatrixAt(i, bm);
            dirty = true;
          }
          if (dirty) wall.instanceMatrix.needsUpdate = true;

          // the rest of the villa: rise, drop or grow into place (and site kit leaves again)
          for (const it of pieces) {
            const s = ease(win(q, it.a, it.b)) * (1 - ease(win(q, it.c, it.d)));
            const o = it.o;
            o.visible = s > 0.001;
            if (!o.visible) continue;
            if (it.kind === "rise") {
              o.scale.y = s;
              o.position.y = it.y - (it.h * (1 - s)) / 2;
            } else if (it.kind === "drop") {
              o.position.y = it.y + (1 - s) * 9;
            } else o.scale.setScalar(s);
          }

          // lights on: LED lines first, then the rooms, garden and jetty, then the pool
          const led = win(q, 0.66, 0.72),
            on = win(q, 0.68, 0.78),
            poolOn = win(q, 0.8, 0.86);
          M.led.emissiveIntensity = 3.4 * led;
          M.lamp.emissiveIntensity = 5.5 * on;
          roomMat.color.setScalar(0.03 + 1.57 * on);
          M.poolWater.emissiveIntensity = 1.1 * poolOn;
          for (const [l, i] of villaLights) l.intensity = i * on;
          poolLight.intensity = 9 * poolOn;
        };

        // ---------- act two: walk in, through the house, to the laptop ----------
        // Story timing: the exterior build plays over q 0–EXT (evaluated as q/EXT), the walk
        // through the interior over EXT–ZOOM, then the zoom into the laptop screen to 1.
        const EXT = 0.78,
          ZOOM = 0.94;
        const inPath: { pos: [number, number, number]; look: [number, number, number] }[] = [
          PATH[PATH.length - 1]!, // the finished villa, wide (where act one ends)
          { pos: [-1.6, GF + 1.7, 7.2], look: [-1.6, GF + 1.5, -2] }, // at the sliding door
          { pos: [-1.6, GF + 1.65, -0.9], look: [-5.5, GF + 1.3, -3.5] }, // inside: stair, living
          { pos: [-1.3, GF + 1.6, -3.9], look: [-1, GF + 1.3, -9.5] }, // kitchen and dining
          { pos: [-1.15, GF + 1.45, -6.6], look: [-1.1, GF + 1, -9.6] }, // through the partition
          { pos: [-1.1, GF + 1.12, -8.05], look: [-1.1, GF + 0.9, -9] }, // the desk and laptop
        ];
        const inPos = new THREE.CatmullRomCurve3(
          inPath.map((k) => new THREE.Vector3(...k.pos)),
          false,
          "centripetal",
        );
        const inLook = new THREE.CatmullRomCurve3(
          inPath.map((k) => new THREE.Vector3(...k.look)),
          false,
          "centripetal",
        );
        const held = (curveLen: number, s: number) => {
          // ease in and out of each keyframe so the camera "holds" at every shot
          const seg = s * (curveLen - 1);
          const i = Math.min(curveLen - 2, Math.floor(seg));
          const f = seg - i;
          return (i + f * f * (3 - 2 * f)) / (curveLen - 1);
        };
        const screenC = new THREE.Vector3(),
          screenN = new THREE.Vector3(),
          zoomFrom = new THREE.Vector3(),
          zoomLook = new THREE.Vector3();
        const baseFov = camera.fov;
        // the opening descent, over the scroll through #sky: above the clouds high over the
        // lake, through the cloud deck, out over the lit city, a low glide in across the
        // water, ending exactly on the story's first shot (the brick and the blueprint)
        const skyPath: { pos: [number, number, number]; look: [number, number, number] }[] = [
          // phones (tall, wider lens) look steeper down so the far edge of the ground stays out of shot
          { pos: [70, 340, 300], look: mobile ? [-10, 0, -120] : [-15, 40, -170] },
          { pos: [40, 215, 190], look: [-10, 40, -160] },
          { pos: [20, 105, 115], look: [-3, 6, -10] },
          { pos: [12, 24, 52], look: [-3, 3.4, -3] },
          PATH[0]!,
        ];
        const skyPos = new THREE.CatmullRomCurve3(
          skyPath.map((k) => new THREE.Vector3(...k.pos)),
          false,
          "centripetal",
        );
        const skyLook = new THREE.CatmullRomCurve3(
          skyPath.map((k) => new THREE.Vector3(...k.look)),
          false,
          "centripetal",
        );
        // the blueprint traces on once the descent arrives at the plot
        let revealAt = -1;
        const baseFog = (scene.fog as T.FogExp2).density;
        let fadeArmed = false;
        setTimeout(() => {
          // the 1.6 s intro fade is done; later fades (into the contact form) follow the scroll
          renderer.domElement.style.transition = "opacity 0.2s linear";
          fadeArmed = true;
        }, 2000);

        const clock = new THREE.Clock();
        // The story follows the scroll on the clock, not per frame: a slow frame used to slow
        // the follow (the build looked stuck), then the backlog played out in a rush. It eases
        // in at a steady rate and never moves faster than STORY_SPEED, however hard the scroll.
        const FOLLOW = 3.7; // per second (the old 0.06 per frame at 60 fps)
        const STORY_SPEED = 0.28; // most story progress per second
        let prevNow = 0;
        const follow = (from: number, to: number, dt: number) => {
          const step = (to - from) * (1 - Math.exp(-FOLLOW * dt));
          const max = STORY_SPEED * dt;
          return from + Math.max(-max, Math.min(max, step));
        };
        const render = () => {
          const t = reduced ? 0 : clock.getElapsedTime();
          const now = performance.now();
          // after a pause (idle, hidden tab) treat the gap as one normal frame
          const dt = prevNow ? Math.min(0.05, (now - prevNow) / 1000) : 1 / 60;
          prevNow = now;
          p = reduced ? target : follow(p, target, dt);
          u = reduced ? uTarget : follow(u, uTarget, dt);
          mx += (tmx - mx) * (reduced ? 0 : 0.04);
          my += (tmy - my) * (reduced ? 0 : 0.04);
          lakeTime.value = t;
          if (grade) grade.uniforms["time"]!.value = t;
          uTime.value = t;
          if (!reduced) life(t);
          build(Math.min(1, p / EXT), t);
          const qNow = Math.min(1, p / EXT);
          bpMat.uniforms["uQ"]!.value = qNow;
          blueprint.visible = qNow < 0.035;
          clouds.visible = u < 0.75;
          cloudMat.uniforms["uFade"]!.value = 1 - win(u, 0.55, 0.75);
          if (revealAt < 0 && u > 0.9) revealAt = performance.now();
          if (!reduced)
            bpMat.uniforms["uReveal"]!.value =
              revealAt < 0 ? 0 : Math.min(1.2, ((performance.now() - revealAt) / 2600) * 1.2);
          if (revealAt > 0 && performance.now() - revealAt < 2800) lastActivity = performance.now();
          // thinner air above the city: the fog lifts with the camera
          (scene.fog as T.FogExp2).density = lerp(
            baseFog,
            baseFog * 0.25,
            clamp01((camera.position.y - 25) / 120),
          );
          craneTick(Math.min(1, p / EXT), t);
          door.position.x =
            (DOOR.x0 + DOOR.x1) / 2 + ease(win(p, 0.79, 0.82)) * (DOOR.x1 - DOOR.x0 - 0.05);
          // the fire is lit with the villa's lights, and flickers
          fireOn.value = win(Math.min(1, p / EXT), 0.68, 0.78);
          const flicker =
            0.75 + 0.15 * Math.sin(t * 13.1) * Math.sin(t * 7.3) + 0.1 * Math.sin(t * 23.7 + 1.3);
          fireMat.emissiveIntensity = 4 * fireOn.value * flicker;
          fireLight.intensity = 3.2 * fireOn.value * flicker;
          // fireflies once the garden has grown; dust motes once the lights are on
          firefliesOn.value = win(Math.min(1, p / EXT), 0.88, 0.97) * (1 - win(p, 0.84, 0.88));
          dustOn.value = fireOn.value * (0.35 + 0.65 * win(p, 0.8, 0.84));
          pScale.value =
            (size().h * renderer.getPixelRatio()) /
            2 /
            Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
          steam.on.value = fireOn.value;
          steam.scale.value = pScale.value;
          // indoors: no lake reflection to render once the camera faces the back of the house
          lake.visible = p < 0.86;
          const outdoors = 1 - win(p, 0.76, 0.8); // mouse lean, drift, pull-back fade out
          const fov = lerp(baseFov, camera.aspect < 1 ? 72 : 55, ease(win(p, 0.79, 0.84)));
          const near = p > 0.8 ? 0.02 : 0.3;
          if (fov !== camera.fov || near !== camera.near) {
            camera.fov = fov;
            camera.near = near;
            camera.updateProjectionMatrix();
          }

          if (u < 0.9999) {
            // the opening descent (p is still 0 here: the story starts below the sky)
            skyPos.getPoint(u, camPos);
            skyLook.getPoint(u, look);
          } else if (p <= EXT) {
            const s = held(PATH.length, p / EXT);
            posCurve.getPoint(s, camPos);
            lookCurve.getPoint(s, look);
          } else {
            const s = held(inPath.length, Math.min(1, (p - EXT) / (ZOOM - EXT)));
            inPos.getPoint(s, camPos);
            inLook.getPoint(s, look);
          }
          const landed = win(u, 0.75, 1); // the descent's last stretch, near the ground
          // the handover shot can be turned by dragging; the turn fades out either side of it
          turnable = win(p, 0.7, 0.73) * (1 - win(p, 0.775, 0.79));
          if (turnable === 0) orbitTarget = 0;
          orbit += (orbitTarget - orbit) * 0.08;
          if (Math.abs(orbit) > 1e-4)
            camPos
              .sub(look)
              .applyAxisAngle(camera.up, orbit * turnable)
              .add(look);
          if (turnHint.current)
            turnHint.current.style.opacity = String(finePointer && !reduced ? turnable : 0);
          // portrait screens see less width: pull back so the villa still fits (outdoors only)
          if (camera.aspect < 1 && outdoors > 0)
            camPos
              .sub(look)
              .multiplyScalar(lerp(1, Math.min(2.2, 1 / camera.aspect) * 0.95, outdoors * landed))
              .add(look);
          right.subVectors(camPos, look).cross(camera.up).normalize();
          camPos.addScaledVector(right, (mx * 1.6 + Math.sin(t * 0.11) * 0.5) * outdoors);
          camPos.y = Math.max(0.9, camPos.y + (-my * 0.8 + Math.sin(t * 0.15) * 0.15) * outdoors);
          // a person holding the camera: constant slight breathing, and indoors a gentle step
          // rhythm while you scroll (walking); both settle for the zoom into the laptop
          const hand = 1 - win(p, ZOOM, 0.97);
          camPos.x += (Math.sin(t * 0.9) * 0.6 + Math.sin(t * 2.3 + 1.7) * 0.25) * 0.018 * hand;
          camPos.y += (Math.sin(t * 1.1 + 1) * 0.6 + Math.sin(t * 2.9) * 0.2) * 0.014 * hand;
          const walking = Math.min(1, Math.abs(target - p) * 60) * (1 - outdoors) * hand;
          camPos.y += Math.sin(t * 7.2) * 0.022 * walking;
          camPos.x += Math.sin(t * 3.6) * 0.012 * walking;
          // look around while paused: yaw up to ~26°, pitch up to ~13°, easing in and out
          const idle = !reduced && finePointer && performance.now() - lastScrollAt > 1100;
          lookAmt += ((idle ? 1 : 0) - lookAmt) * 0.05;
          if (lookAmt > 0.001) {
            lookDir.subVectors(look, camPos);
            const dist = lookDir.length();
            lookDir.applyAxisAngle(camera.up, -mx * 0.9 * lookAmt * hand);
            lookRight.crossVectors(lookDir, camera.up).normalize();
            lookDir.applyAxisAngle(lookRight, -my * 0.45 * lookAmt * hand);
            look.copy(camPos).addScaledVector(lookDir.normalize(), dist);
          }

          // the zoom: along the screen's facing direction to the distance at which it covers
          // the whole viewport, then hand the view to the page (the contact form arrives next)
          if (p > ZOOM) {
            display.getWorldPosition(screenC);
            display.getWorldDirection(screenN);
            const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
            // landscape: the screen covers the whole view; portrait: it spans the full width
            // (covering would crop the wide screen to its middle), the page dark above and below
            const fitH = SCREEN_H / 2 / tan,
              fitW = SCREEN_W / 2 / (tan * camera.aspect);
            const d = camera.aspect < 1 ? fitW * 1.02 : 0.97 * Math.min(fitH, fitW);
            const z = ease(win(p, ZOOM, 1));
            zoomFrom.copy(camPos);
            zoomLook.copy(look);
            camPos.lerpVectors(zoomFrom, screenC.clone().addScaledVector(screenN, d), z);
            look.lerpVectors(zoomLook, screenC, z);
          }
          camera.position.copy(camPos);
          camera.lookAt(look);
          // the lens: focused on what the shot looks at. Shallow on the hero brick (a
          // product shot), a light touch on the wide build shots, closer again inside, and
          // pin-sharp for the zoom into the laptop screen
          if (dof?.enabled) {
            const du = dof.uniforms;
            // the opening focuses on the brick in front of the blueprint, then on the shot
            du["focus"]!.value = lerp(
              camPos.distanceTo(heroBrick.position),
              camPos.distanceTo(look),
              ease(win(p, 0.01, 0.06)),
            );
            du["near"]!.value = camera.near;
            du["far"]!.value = camera.far;
            du["strength"]!.value =
              (lerp(1.15, 0.45, ease(win(p, 0.02, 0.08))) +
                0.5 * win(p, 0.8, 0.84) -
                0.95 * win(p, 0.9, ZOOM)) *
              landed; // crisp clouds and city on the way down
            renderer.getDrawingBufferSize(du["res"]!.value as T.Vector2);
          }
          // feed the ambient sound: indoors past the door, louder fire as you pass it,
          // silence as the contact form arrives
          ambienceMix.indoor = win(p, 0.81, 0.835);
          const fireD = camPos.distanceTo(firePos);
          ambienceMix.fire = fireOn.value * ambienceMix.indoor * (1 - clamp01((fireD - 1.5) / 7));
          ambienceMix.duck = win(p, 0.95, 0.99);
          ambienceMix.walking = walking;
          ambienceMix.door = ease(win(p, 0.79, 0.82));
          camera.rotateZ(
            (Math.sin(t * 0.7) * 0.0035 + Math.sin(t * 3.6) * 0.0025 * walking) * hand,
          );

          // wide screens: hold the villa right of centre while the hero text is up
          const { w, h } = size();
          const heroUp = (1 - clamp01(p / 0.08)) * landed;
          const shift = w >= 1024 ? 0.14 * heroUp : 0;
          // portrait phones: lift the opening shot into the clear space above the hero text
          const lift = w < h ? 0.24 * heroUp : 0;
          if (shift > 0.001 || lift > 0.001) camera.setViewOffset(w, h, -w * shift, h * lift, w, h);
          else if (camera.view?.enabled) camera.clearViewOffset();

          // last moment: the canvas fades to the page's own background as the form arrives
          if (fadeArmed) renderer.domElement.style.opacity = String(1 - win(p, 0.975, 0.998));

          // baked light: bounce arrives with the villa's lights, AO once the structure is up
          // (both baked for the finished, lit villa). The lightmap is gamma-encoded per
          // BakeMeta; π converts Cycles' diffuse light pass to three's irradiance.
          if (bake) {
            const qe = Math.min(1, p / EXT);
            // ×2.5 over the physical value: the real-time lamps are stronger than Blender's
            // versions of them, and the bounce should hold its own next to them
            const li = bake.scale * Math.PI * 2.5 * win(qe, 0.68, 0.78);
            const ai = 0.9 * win(qe, 0.58, 0.66);
            for (const m of bake.mats) {
              m.lightMapIntensity = li;
              m.aoMapIntensity = ai;
            }
          }

          if (composer) composer.render();
          else renderer.render(scene, camera);
          atEnd = p > 0.999;
        };
        let atEnd = false;

        // drop to 30 fps (15 on phones) once scroll and pointer have settled
        const IDLE_AFTER = 2500,
          IDLE_FRAME = mobile ? 1000 / 15 : 1000 / 30;
        let raf = 0,
          lastFrame = 0;
        // Adaptive quality: while the camera is moving, sample frame times (after a warm-up for
        // shader compiles). A GPU that can't hold ~45 fps first loses ambient occlusion, then
        // drops to 1x pixels. Reflections and bloom, the look itself, always stay.
        const samples: number[] = [];
        let warmup = 30,
          step = 0;
        const adapt = (dt: number) => {
          if (step > 1 || dt > 200) return; // done, or the tab was in the background
          if (warmup > 0) return void warmup--;
          samples.push(dt);
          if (samples.length < 90) return;
          const median = samples.sort((a, b) => a - b)[45]!;
          samples.length = 0;
          if (median < 22) return void (step = 2); // fast enough: stop measuring
          if (step === 0 && aoPass) {
            aoPass.enabled = false;
            if (dof) dof.enabled = false; // it reads the AO pass's depth
          } else {
            renderer.setPixelRatio(1);
            const { w, h } = size();
            renderer.setSize(w, h);
            composer?.setSize(w, h);
            step = 1;
          }
          step++;
          warmup = 20;
        };
        const loop = (now: number) => {
          raf = requestAnimationFrame(loop);
          // hidden tab, or parked on the contact form / footer where the canvas has faded out
          if (document.hidden || (atEnd && target > 0.999)) return;
          const settled =
            Math.abs(target - p) < 1e-4 &&
            Math.abs(uTarget - u) < 1e-4 &&
            Math.abs(tmx - mx) < 1e-3 &&
            Math.abs(tmy - my) < 1e-3 &&
            now - lastActivity > IDLE_AFTER;
          if (settled && now - lastFrame < IDLE_FRAME) return;
          if (!settled && lastFrame) adapt(now - lastFrame);
          lastFrame = now;
          render();
        };
        const onScroll = () => {
          lastScrollAt = performance.now();
          readScroll();
          if (reduced) render();
        };
        const onMove = (e: PointerEvent) => {
          lastActivity = performance.now();
          tmx = e.clientX / window.innerWidth - 0.5;
          tmy = e.clientY / window.innerHeight - 0.5;
        };
        const onResize = () => {
          const { w, h } = size();
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          composer?.setSize(w, h);
          if (grade) grade.uniforms["aspect"]!.value = w / h;
          lake
            .getRenderTarget()
            .setSize(
              Math.round(w * rs * renderer.getPixelRatio()),
              Math.round(h * rs * renderer.getPixelRatio()),
            );
          measure();
          readScroll();
          if (reduced) render();
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("pointermove", onMove, { passive: true });
        window.addEventListener("resize", onResize);
        // page height changes as sections and images load
        const ro = new ResizeObserver(() => {
          measure();
          readScroll();
        });
        ro.observe(document.body);

        render();
        requestAnimationFrame(() => (renderer.domElement.style.opacity = "1"));
        // the 3D opening is live: the page's photo fallback for the hero steps aside
        document.documentElement.classList.add("lux-live");
        emit("lux:live");
        if (!reduced) raf = requestAnimationFrame(loop);

        cleanup = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          window.removeEventListener("scroll", onScroll);
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("resize", onResize);
          window.removeEventListener("pointerdown", onDown);
          window.removeEventListener("pointermove", onDrag);
          window.removeEventListener("pointerup", onUp);
          document.documentElement.style.cursor = "";
          document.documentElement.classList.remove("lux-live");
          bpMat.dispose();
          cloudMat.dispose();
          cloudTex.dispose();
          geos.forEach((g) => g.dispose());
          scene.traverse((o) => (o as T.Mesh).geometry?.dispose());
          Object.values(M).forEach((m) => m.dispose());
          [foliage, trunkMat, roomMat, brickMat, heroMat, ...interiorMats].forEach((m) =>
            m.dispose(),
          );
          [artTex, screenTex].forEach((t) => t.dispose());
          hiddenMat.dispose();
          modelMats.forEach((m) => {
            for (const v of Object.values(m))
              if ((v as T.Texture)?.isTexture) (v as T.Texture).dispose();
            m.dispose();
          });
          wall.dispose();
          bookMesh.dispose();
          lifeMats2.forEach((m) => m.dispose());
          red.dispose();
          Object.values(site).forEach((m) => m.dispose());
          [...cityMats, signMat].forEach((m) => m.dispose());
          [...timedSets.map((s) => s.mesh), ...craneLattice, ...cityInst].forEach((m) =>
            m.dispose(),
          );
          signTex.dispose();
          roomTex.dispose();
          realTex.forEach((t) => t.dispose());
          lake.dispose();
          skyTex?.dispose();
          envRT?.dispose();
          pmrem.dispose();
          composer?.passes.forEach((pass) => pass.dispose());
          composer?.dispose();
          renderer.dispose();
          renderer.domElement.remove();
        };
      },
    );

    return () => {
      disposed = true;
      cleanup();
    };
  }, [reduced]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0">
      <div ref={host} className="absolute inset-0" />
      <div className="scene-vignette absolute inset-0" />
      <div
        ref={turnHint}
        className="absolute bottom-24 left-1/2 -translate-x-1/2 rounded-full border border-foreground/20 bg-background/40 px-4 py-1.5 text-[11px] uppercase tracking-[0.3em] text-foreground/80 opacity-0 backdrop-blur transition-opacity"
      >
        ← Drag to turn →
      </div>
    </div>
  );
}
