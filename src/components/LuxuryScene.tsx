import { useEffect, useRef } from "react";
import type * as T from "three";
import { ambienceMix } from "@/lib/ambience";

/**
 * Homepage backdrop: a luxury villa on a lake at night, built as you scroll. The story opens
 * on a single brick in a spotlight; it multiplies into a brick feature wall, the floors and
 * glass rise, the roof lands, the lights come on, the garden grows, and the camera pulls back
 * to the finished villa. Procedural geometry, photo-scanned PBR textures and a real
 * night-sky HDRI from /public/textures (Poly Haven, CC0). three.js loads lazily; the canvas
 * is decorative (aria-hidden).
 *
 * Desktop: mirror reflections, ambient occlusion and bloom (AO drops out on slow GPUs).
 * Phones: lighter reflections, no AO. Reduced motion: no animation loop, renders on scroll.
 */

// camera path keyframes over story progress 0..1 (metres; the villa faces +z, the lake)
const PATH: { pos: [number, number, number]; look: [number, number, number] }[] = [
  { pos: [-4.3, 2.75, 8.6], look: [-6, 2.3, 6] }, // the hero brick, close
  { pos: [1, 5, 17], look: [-9.4, 3.8, -4] }, // the brick wall climbing
  { pos: [16, 9, 31], look: [0, 3.5, -3] }, // floors and roof arriving
  { pos: [-6, 21, 28], look: [0, 1.5, -4] }, // aerial as it completes
  { pos: [-21, 3.6, 12], look: [-4, 2.4, -1] }, // pool side: lights come on
  { pos: [7.5, 1.9, 17.5], look: [0, 3.6, -3] }, // the jetty, garden growing
  { pos: [0, 7.5, 40], look: [0, 3.6, -3] }, // the finished villa, wide
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

export default function LuxuryScene({ reduced }: { reduced: boolean }) {
  const host = useRef<HTMLDivElement>(null);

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
          city: new THREE.MeshBasicMaterial({ color: 0xffc58a, fog: false }),
          hill: std({ color: 0x0b1015, roughness: 1 }),
        };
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
        type Kind = "rise" | "drop" | "grow";
        type Piece = { o: T.Object3D; kind: Kind; a: number; b: number; y: number; h: number };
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
          const it: Piece = { o, kind: phase.kind, a: 0, b: 1, y: o.position.y, h };
          pieces.push(it);
          phase.items.push(it);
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
        const lakeGeo = new THREE.PlaneGeometry(900, 900);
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
        block(M.travertine, -14, 13, G - 0.02, G + 0.06, -12, 5.6, 1.2); // terrace
        block(M.travertine, -14.5, 13.5, G - 0.6, G + 0.07, 5.55, 6.3, 1.2); // coping on the wall

        // raised pool on the terrace: thin stone rim around glowing water
        const PT = G + 0.5; // rim top
        beginPhase(0.56, 0.63, "rise");
        block(M.travertine, -12.6, -2, G + 0.06, PT, 1.2, 1.4, 1); // back rim
        block(M.travertine, -12.6, -2, G + 0.06, PT, 4.6, 4.8, 1); // front rim
        block(M.travertine, -12.6, -12.4, G + 0.06, PT, 1.4, 4.6, 1);
        block(M.travertine, -2.2, -2, G + 0.06, PT, 1.4, 4.6, 1);
        const pool = block(M.poolWater, -12.4, -2.2, G + 0.06, PT - 0.06, 1.4, 4.6, 2, false);
        pool.receiveShadow = false;
        endPhase();

        // teak jetty with lamps
        beginPhase(0.58, 0.67, "rise");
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
         * enters); `room: false` leaves the glass clear for a modelled interior.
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
            if (i % 2 === 0) {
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

        // Brick feature wall (left), built course by course from the hero brick: the story's
        // opening shot is one brick, which multiplies into this wall. Running bond, two
        // bricks deep, one instanced draw.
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
        // bevelled edges catch highlights like real fired clay (unit box, scaled per brick)
        const brickGeo = new RoundedBoxGeometry(1, 1, 1, 2, 0.12);
        geos.push(brickGeo);
        const wall = new THREE.InstancedMesh(brickGeo, brickMat, bricks.length);
        wall.castShadow = wall.receiveShadow = true;
        // the hero brick floats in front of the wall's foot, under a spotlight
        const HERO = new THREE.Vector3(-6, 2.3, 6);
        const bc = new THREE.Color();
        bricks.forEach((k, i) => {
          const row = Math.round((k.pos.y - WALL.y0) / BH - 0.5);
          // courses climb from bottom to top between story 0.09 and 0.27
          k.a = 0.09 + 0.18 * (row / rows) + rnd() * 0.012;
          k.b = k.a + 0.028;
          k.src
            .copy(HERO)
            .add(new THREE.Vector3((rnd() - 0.5) * 3, rnd() * 2.5, (rnd() - 0.5) * 3));
          k.rot.setFromEuler(new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6));
          // fired clay: every brick a slightly different terracotta
          bc.setHSL(0.035 + rnd() * 0.025, 0.55 + rnd() * 0.15, 0.3 + rnd() * 0.12);
          wall.setColorAt(i, bc);
        });
        // the first brick is the hero brick itself, landing: no flight of its own
        const b0 = bricks[0]!;
        b0.src.copy(b0.pos);
        b0.a = 0.094;
        b0.b = 0.096;
        // matrices are animated from story progress, so bounds computed up front are wrong
        wall.frustumCulled = false;
        scene.add(wall);
        const heroMat = std({ color: 0xb25a34, roughness: 0.8 });
        const heroBrick = new THREE.Mesh(new RoundedBoxGeometry(BW, BH, BL, 3, 0.03), heroMat);
        geos.push(heroBrick.geometry);
        heroBrick.castShadow = true;
        scene.add(heroBrick);

        // ground floor: glass living pavilion with a sliding door bay (the camera walks in
        // through it), timber-clad box (right), back wall with the study window
        beginPhase(0.25, 0.36, "rise");
        const DOOR = { x0: -2.7, x1: -0.47 };
        glazing("z", -9.4, DOOR.x0, GF, S1, 0, 1, 2.4, false);
        glazing("z", DOOR.x1, 4, GF, S1, 0, 1, 2.4, false);
        block(M.dark, DOOR.x0 - 0.04, DOOR.x1 + 0.04, S1 - 0.08, S1, -0.06, 0.06, 1); // door head
        block(M.wood, 4, 9.5, GF, S1, -10, 0, 1.2);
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
          beginPhase(0.3, 0.36, "rise");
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
        beginPhase(0.3, 0.37, "rise");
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
        beginPhase(0.3, 0.37, "rise");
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
        track(bookMesh, 1);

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
            g.fillText("07 · HANDOVER", 56, 150);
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
        const screenMat = new THREE.MeshBasicMaterial({ map: screenTex, fog: false });
        // just under the bloom threshold: the screen text stays crisp instead of hazing over
        screenMat.color.setScalar(0.78);
        interiorMats.push(screenMat);
        const laptop = new THREE.Group();
        const lid = new THREE.Group();
        {
          const base = new THREE.Mesh(rbox(0.36, 0.016, 0.25, 0.006), alu);
          base.position.y = 0.008;
          base.castShadow = true;
          laptop.add(base);
          lid.position.set(0, 0.016, -0.12);
          lid.rotation.x = -0.24; // tilted back
          const shell = new THREE.Mesh(rbox(0.36, 0.236, 0.008, 0.004), alu);
          shell.position.set(0, 0.118, -0.005);
          shell.castShadow = true;
          const bezel = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.228), M.dark);
          bezel.position.set(0, 0.118, -0.0005);
          const display = new THREE.Mesh(new THREE.PlaneGeometry(0.33, 0.206), screenMat);
          display.position.set(0, 0.12, 0.0002);
          display.name = "display";
          geos.push(bezel.geometry, display.geometry);
          lid.add(shell, bezel, display);
          laptop.add(lid);
        }
        laptop.position.set(-1.1, GF + 0.78, -8.9);
        scene.add(laptop);
        beginPhase(0.36, 0.38, "grow");
        track(laptop, 0.25);
        endPhase();
        const display = lid.getObjectByName("display")!;
        const SCREEN_W = 0.33,
          SCREEN_H = 0.206;

        // first-floor slab: long white cantilever with an LED line under its front edge
        beginPhase(0.35, 0.41, "drop");
        block(M.plaster, -13, 12.5, S1, FF, -11, 2.6, 2);
        block(M.led, -12.9, 12.4, S1 - 0.03, S1, 2.48, 2.56, 1, false);
        endPhase();

        // first floor: offset glass box with timber fins, shifted right over the terrace
        beginPhase(0.4, 0.5, "rise");
        block(M.wood, -9.4, -5, FF, RF, -9, 1.2, 1.2);
        glazing("z", -5, 11.5, FF, RF, 1.2, 1, 2.1);
        block(M.plaster, -5, 11.5, FF, RF, -9.2, -8.8, 2);
        glazing("x", -8.8, 1.2, FF, RF, 11.5, 1); // glass right end, toward the jetty
        for (let x = -4.6; x <= 11.2; x += 0.55)
          block(M.wood, x - 0.05, x + 0.05, FF, RF, 1.35, 1.65, 1);
        endPhase();

        // roof: thin white plate overhanging all round, LED line on its edge
        beginPhase(0.49, 0.55, "drop");
        block(M.plaster, -10, 13.6, RF, RF + 0.35, -10.5, 3, 2);
        block(M.led, -9.9, 13.5, RF - 0.03, RF, 2.88, 2.96, 1, false);
        block(M.led, 13.48, 13.56, RF - 0.03, RF, -10.4, 2.9, 1, false);
        endPhase();

        // balcony glass balustrade with a steel handrail, on the slab's front and left edges;
        // recessed downlights in the slab and roof overhangs
        beginPhase(0.53, 0.58, "rise");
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
        beginPhase(0.55, 0.6, "rise");
        block(M.travertine, 4.6, 7.4, 0.32, 0.53, 6.3, 6.75, 1);
        block(M.stone, 9, 13, G, G + 0.5, 3.6, 4.4, 1.2);
        block(M.hedge, 9.1, 12.9, G + 0.5, G + 0.95, 3.7, 4.3, 1, true);
        endPhase();

        // terrace living: two sun loungers facing the lake, a side table, big planters
        beginPhase(0.6, 0.67, "grow");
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
        beginPhase(0.62, 0.68, "rise");
        swap(spot(-13.45, G + 0.21, 0.6), "potted_plant_02", { floorY: G + 0.06, scale: 1.6 });
        swap(spot(12.55, G + 0.21, 2.1), "potted_plant_02", {
          floorY: G + 0.06,
          scale: 1.6,
          rotY: 1.2,
        });
        swap(spot(-2.9, G + 0.21, 4.95), "potted_plant_04", { floorY: G + 0.06, scale: 1.4 });
        endPhase();

        // path lights along the terrace edge
        beginPhase(0.62, 0.7, "rise");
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
        beginPhase(0.66, 0.82, "grow");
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
        beginPhase(0.68, 0.8, "rise");
        for (let z = -9; z <= 3; z += 2.4) cypress(-25.5, z);
        for (let z = -9; z <= 3; z += 2.4) cypress(23.5, z);
        endPhase();
        // hedges framing the lawn, with real shrub beds in front and at the terrace corners
        beginPhase(0.64, 0.72, "rise");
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

        // ---------- far shore: hills and distant city lights ----------
        const hillGeo = new THREE.PlaneGeometry(900, 60, 120, 6);
        const hp = hillGeo.attributes["position"] as T.BufferAttribute;
        for (let i = 0; i < hp.count; i++) {
          const x = hp.getX(i),
            y = hp.getY(i);
          const top =
            8 + 9 * Math.sin(x * 0.018) + 5 * Math.sin(x * 0.051 + 1.3) + 2 * Math.sin(x * 0.13);
          hp.setY(i, y > 0 ? top : y);
        }
        hillGeo.computeVertexNormals();
        geos.push(hillGeo);
        const hills = new THREE.Mesh(hillGeo, M.hill);
        hills.position.set(0, 0, -170);
        scene.add(hills);
        const behind = hills.clone();
        behind.position.set(0, 0, 260);
        behind.rotation.y = Math.PI;
        scene.add(behind);
        // city lights scattered along both far shores (one instanced draw)
        const dotGeo = new THREE.PlaneGeometry(0.5, 0.5);
        geos.push(dotGeo);
        const N = mobile ? 500 : 1100;
        const dots = new THREE.InstancedMesh(dotGeo, M.city, N);
        const dm = new THREE.Matrix4();
        const dc = new THREE.Color();
        const dPos = new THREE.Vector3(),
          dScl = new THREE.Vector3();
        const faceIn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
        const faceOut = new THREE.Quaternion();
        for (let i = 0; i < N; i++) {
          const far = i < N * 0.65; // far shore ahead; the rest on the shore behind the camera
          dPos.set(
            (rnd() - 0.5) * 520,
            0.6 + Math.pow(rnd(), 2.5) * (far ? 10 : 6),
            far ? -160 + rnd() * 8 : 252 - rnd() * 8,
          );
          dScl.set(1 + rnd(), 1 + rnd(), 1);
          dm.compose(dPos, far ? faceOut : faceIn, dScl);
          dots.setMatrixAt(i, dm);
          dc.setHSL(0.08 + rnd() * 0.05, 0.6, 0.55 + rnd() * 0.35).multiplyScalar(
            1.5 + rnd() * 2.5,
          );
          dots.setColorAt(i, rnd() < 0.12 ? dc.setRGB(2, 2.3, 2.8) : dc);
        }
        scene.add(dots);

        // ---------- signs of life: a boat, traffic on the far shore, a plane ----------
        const glowMat = (c: number, k: number) => {
          const m = new THREE.MeshBasicMaterial({ color: c, fog: false });
          m.color.multiplyScalar(k); // HDR, so it blooms
          return m;
        };
        const lifeMats = [
          glowMat(0xffd2a0, 2.5), // boat windows
          glowMat(0xff2a2a, 3), // port / plane
          glowMat(0x2aff6a, 3), // starboard
          glowMat(0xffffff, 3.5), // mast / headlights
          glowMat(0xff3b2e, 2.2), // taillights
        ] as const;
        const [winGlow, red, green, white, tail] = lifeMats;
        const boat = new THREE.Group();
        {
          const hull = new THREE.Mesh(rbox(7, 0.9, 2.2, 0.35), M.dark);
          hull.position.y = 0.2;
          const cabin = new THREE.Mesh(rbox(3, 1.1, 1.7, 0.12), M.plaster);
          cabin.position.set(-0.6, 1.1, 0);
          const strip = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.28, 1.74), winGlow);
          strip.position.set(-0.6, 1.2, 0);
          const mast = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), white);
          mast.position.set(-0.6, 2.4, 0);
          const port = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), red);
          port.position.set(1.6, 0.75, 1.1);
          const stbd = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), green);
          stbd.position.set(1.6, 0.75, -1.1);
          for (const m of [strip, mast, port, stbd]) geos.push(m.geometry);
          boat.add(hull, cabin, strip, mast, port, stbd);
          scene.add(boat);
        }
        // traffic: headlights one way, taillights the other, along the far-shore road
        const CARS = mobile ? 14 : 24;
        const carGeo = new THREE.PlaneGeometry(0.7, 0.35);
        geos.push(carGeo);
        const heads = new THREE.InstancedMesh(carGeo, white, CARS);
        const tails = new THREE.InstancedMesh(carGeo, tail, CARS);
        heads.frustumCulled = tails.frustumCulled = false;
        const carSeed: [number, number][] = Array.from({ length: CARS * 2 }, () => [
          rnd() * 520,
          7 + rnd() * 6,
        ]);
        scene.add(heads, tails);
        // a plane crossing the sky, blinking
        const plane = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), red);
        geos.push(plane.geometry);
        scene.add(plane);
        const carM = new THREE.Matrix4();
        const life = (t: number) => {
          // the boat crosses behind the villa every few minutes, bobbing on the water
          const bx = ((t * 2.2) % 420) - 210;
          boat.position.set(bx, 0.05 + Math.sin(t * 0.8) * 0.06, -88);
          boat.rotation.set(Math.sin(t * 0.6) * 0.02, 0, Math.sin(t * 0.9) * 0.025);
          for (let i = 0; i < CARS; i++) {
            const [o, v] = carSeed[i]!;
            carM.makeTranslation(((o + t * v) % 520) - 260, 1.1, -149);
            heads.setMatrixAt(i, carM);
            const [o2, v2] = carSeed[CARS + i]!;
            carM.makeTranslation(260 - ((o2 + t * v2) % 520), 1.1, -149.6);
            tails.setMatrixAt(i, carM);
          }
          heads.instanceMatrix.needsUpdate = tails.instanceMatrix.needsUpdate = true;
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
        // story lighting: a tight warm spot on the hero brick, then a soft "work light" on
        // the rising building (no shadows, so they cost little)
        const heroSpot = new THREE.SpotLight(0xffd3a1, 5, 0, 0.14, 0.75, 0);
        heroSpot.position.set(-11, 9, 9); // from the side, so the brick shows its form
        heroSpot.target.position.copy(HERO);
        const workLight = new THREE.SpotLight(0xffe2c2, 0, 0, 0.55, 0.8, 0);
        workLight.position.set(8, 20, 26);
        workLight.target.position.set(-2, 3, -4);
        scene.add(heroSpot, heroSpot.target, workLight, workLight.target);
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
                // the plaster scan's fine grain doubles as fired-clay texture on the bricks
                if (name === "plaster")
                  for (const b of [brickMat, heroMat]) {
                    b.normalMap = normalMap;
                    b.normalScale.set(1.4, 1.4);
                    b.needsUpdate = true;
                  }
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
                m.castShadow = m.receiveShadow = true;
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
        let bake: { mats: T.MeshStandardMaterial[]; scale: number } | null = null;
        const skipBake = import.meta.env.DEV && location.search.includes("nobake"); // A/B in dev
        void import("./luxury-bake")
          .then(({ applyBake }) =>
            skipBake ? null : applyBake(THREE, scene, gltf, loader, Promise.allSettled(pbrJobs)),
          )
          .then((r) => {
            if (disposed || !r) return;
            bake = r;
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
          }
          bloom = new UnrealBloomPass(new THREE.Vector2(s0.w, s0.h), 0.75, 0.55, 0.82);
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
        const lookDir = new THREE.Vector3(),
          lookRight = new THREE.Vector3();
        // Story progress is pinned to the page, not spread evenly over it: an element with
        // `data-stage-p="0.4"` holds progress 0.4 at the moment its centre crosses the
        // viewport centre. The story starts once the hero photo is ~45% scrolled away, and
        // reaches 1 (laptop screen filling the view) as the #quote section enters the bottom.
        // Anchors are measured on layout change only (getBoundingClientRect per scroll forces
        // layout); without any (a test page) progress falls back to the whole page.
        let pts: [number, number][] = [];
        const measure = () => {
          const vh = window.innerHeight,
            sy = window.scrollY;
          const heroH = document.getElementById("portal")?.offsetHeight ?? 0;
          const next: [number, number][] = [[vh / 2 + heroH * 0.45, 0]];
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
        const readScroll = () => {
          lastActivity = performance.now();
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
        measure();
        readScroll();
        p = target;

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
        const build = (q: number, t: number) => {
          // the hero brick: floats and turns slowly, then flies into the wall's first course
          const fly = ease(win(q, 0.06, 0.095));
          heroBrick.visible = fly < 1;
          if (heroBrick.visible) {
            const first = bricks[0]!.pos;
            heroBrick.position.lerpVectors(HERO, first, fly);
            heroBrick.position.y +=
              Math.sin(t * 0.9) * 0.06 * (1 - fly) + Math.sin(fly * Math.PI) * 0.8;
            heroBrick.rotation.set(0.25 * (1 - fly), t * 0.35 * (1 - fly), 0.12 * (1 - fly));
          }
          heroSpot.intensity = 5 * (1 - win(q, 0.08, 0.2));
          workLight.intensity = 1.6 * win(q, 0.05, 0.15) * (1 - win(q, 0.55, 0.68));

          if (Math.abs(q - lastQ) < 1e-5) return; // nothing else moves while scroll is still
          lastQ = q;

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

          // the rest of the villa: rise, drop or grow into place
          for (const it of pieces) {
            const s = ease(win(q, it.a, it.b));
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
          const led = win(q, 0.52, 0.6),
            on = win(q, 0.55, 0.68),
            poolOn = win(q, 0.6, 0.66);
          M.led.emissiveIntensity = 5 * led;
          M.lamp.emissiveIntensity = 7 * on;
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
        let fadeArmed = false;
        setTimeout(() => {
          // the 1.6 s intro fade is done; later fades (into the contact form) follow the scroll
          renderer.domElement.style.transition = "opacity 0.2s linear";
          fadeArmed = true;
        }, 2000);

        const clock = new THREE.Clock();
        const render = () => {
          const t = reduced ? 0 : clock.getElapsedTime();
          p += (target - p) * (reduced ? 1 : 0.06);
          mx += (tmx - mx) * (reduced ? 0 : 0.04);
          my += (tmy - my) * (reduced ? 0 : 0.04);
          lakeTime.value = t;
          if (grade) grade.uniforms["time"]!.value = t;
          uTime.value = t;
          if (!reduced) life(t);
          build(Math.min(1, p / EXT), t);
          door.position.x =
            (DOOR.x0 + DOOR.x1) / 2 + ease(win(p, 0.79, 0.82)) * (DOOR.x1 - DOOR.x0 - 0.05);
          // the fire is lit with the villa's lights, and flickers
          fireOn.value = win(Math.min(1, p / EXT), 0.55, 0.68);
          const flicker =
            0.75 + 0.15 * Math.sin(t * 13.1) * Math.sin(t * 7.3) + 0.1 * Math.sin(t * 23.7 + 1.3);
          fireMat.emissiveIntensity = 4 * fireOn.value * flicker;
          fireLight.intensity = 3.2 * fireOn.value * flicker;
          // fireflies once the garden has grown; dust motes once the lights are on
          firefliesOn.value = win(Math.min(1, p / EXT), 0.74, 0.88) * (1 - win(p, 0.84, 0.88));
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

          if (p <= EXT) {
            const u = held(PATH.length, p / EXT);
            posCurve.getPoint(u, camPos);
            lookCurve.getPoint(u, look);
          } else {
            const u = held(inPath.length, Math.min(1, (p - EXT) / (ZOOM - EXT)));
            inPos.getPoint(u, camPos);
            inLook.getPoint(u, look);
          }
          // portrait screens see less width: pull back so the villa still fits (outdoors only)
          if (camera.aspect < 1 && outdoors > 0)
            camPos
              .sub(look)
              .multiplyScalar(lerp(1, Math.min(2.2, 1 / camera.aspect) * 0.95, outdoors))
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
          const shift = w >= 1024 ? 0.14 * (1 - clamp01(p / 0.08)) : 0;
          if (shift > 0.001) camera.setViewOffset(w, h, -w * shift, 0, w, h);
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
            const li = bake.scale * Math.PI * 2.5 * win(qe, 0.55, 0.68);
            const ai = 0.9 * win(qe, 0.48, 0.62);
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
          if (step === 0 && aoPass) aoPass.enabled = false;
          else {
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
        if (!reduced) raf = requestAnimationFrame(loop);

        cleanup = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          window.removeEventListener("scroll", onScroll);
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("resize", onResize);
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
          lifeMats.forEach((m) => m.dispose());
          lifeMats2.forEach((m) => m.dispose());
          heads.dispose();
          tails.dispose();
          roomTex.dispose();
          realTex.forEach((t) => t.dispose());
          lake.dispose();
          dots.dispose();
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
    </div>
  );
}
