import { useEffect, useRef } from "react";
import type * as T from "three";

/**
 * Scroll-scrubbed construction story: a modern luxury villa is built on screen in
 * seven stages, from lime-marked plot to a lit-up home at night. Everything is
 * procedural (no model or texture downloads). three.js loads lazily on the client.
 *
 * Scroll → progress mapping: elements with `data-stage-p="0.36"` pin that progress to the
 * moment their centre crosses the viewport centre; the page top is 0 and the bottom is 1.
 */
const STAGES = [
  { name: "Site marking", from: 0 },
  { name: "Foundation", from: 0.08 },
  { name: "Brickwork", from: 0.2 },
  { name: "Structure", from: 0.4 },
  { name: "Finishing", from: 0.64 },
  { name: "Landscaping", from: 0.8 },
  { name: "Handover", from: 0.91 },
] as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const seg = (p: number, a: number, b: number) => clamp01((p - a) / (b - a));
const smooth = (x: number) => x * x * (3 - 2 * x);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// seeded random so the villa looks the same on every visit
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

type Opening = { u0: number; u1: number; v0: number; v1: number; door?: boolean };
type Wall = { id: string; ax: number; az: number; bx: number; bz: number; open: Opening[] };

const GF_Y = 0.45,
  GF_H = 3.2; // plinth top, ground-floor wall height
const S1_Y = GF_Y + GF_H,
  SLAB = 0.25; // first-floor slab
const FF_Y = S1_Y + SLAB,
  FF_H = 3.0;
const ROOF_Y = FF_Y + FF_H;

const gfWalls: Wall[] = [
  {
    id: "gf-front",
    ax: -7,
    az: 5,
    bx: 7,
    bz: 5,
    open: [
      { u0: 1, u1: 8.6, v0: 0, v1: 2.8 },
      { u0: 10.5, u1: 11.9, v0: 0, v1: 2.5, door: true },
    ],
  },
  { id: "gf-right", ax: 7, az: 5, bx: 7, bz: -5, open: [{ u0: 2.5, u1: 6.5, v0: 0.8, v1: 2.6 }] },
  {
    id: "gf-back",
    ax: 7,
    az: -5,
    bx: -7,
    bz: -5,
    open: [
      { u0: 2, u1: 4.4, v0: 0.9, v1: 2.4 },
      { u0: 8, u1: 11.5, v0: 0.9, v1: 2.4 },
    ],
  },
  { id: "gf-left", ax: -7, az: -5, bx: -7, bz: 5, open: [{ u0: 3, u1: 7, v0: 0.9, v1: 2.4 }] },
];
const ffWalls: Wall[] = [
  {
    id: "ff-front",
    ax: -5,
    az: 4.5,
    bx: 9,
    bz: 4.5,
    open: [
      { u0: 0.8, u1: 5.8, v0: 0, v1: 2.6 },
      { u0: 8.2, u1: 13.2, v0: 0, v1: 2.6 },
    ],
  },
  { id: "ff-right", ax: 9, az: 4.5, bx: 9, bz: -4.5, open: [{ u0: 1, u1: 8, v0: 0, v1: 2.6 }] },
  {
    id: "ff-back",
    ax: 9,
    az: -4.5,
    bx: -5,
    bz: -4.5,
    open: [
      { u0: 2, u1: 4, v0: 0.9, v1: 2.2 },
      { u0: 7, u1: 10, v0: 0.9, v1: 2.2 },
    ],
  },
  {
    id: "ff-left",
    ax: -5,
    az: -4.5,
    bx: -5,
    bz: 4.5,
    open: [{ u0: 2.5, u1: 6.5, v0: 0.9, v1: 2.4 }],
  },
];
// what each wall stretch is finished in
const cladding = (id: string, u: number): "plaster" | "stone" | "wood" => {
  if (id === "gf-right") return "stone";
  if (id === "gf-front" && ((u > 8.6 && u < 10.5) || u > 11.9)) return "stone";
  if (id === "ff-front" && u > 5.8 && u < 8.2) return "wood";
  return "plaster";
};

const KEYS: { p: number; pos: [number, number, number]; look: [number, number, number] }[] = [
  { p: 0, pos: [20, 24, 30], look: [1, 0, 1] },
  { p: 0.12, pos: [15, 8, 19], look: [0, 0.4, 0] },
  { p: 0.3, pos: [-14, 5.5, 15], look: [0, 1.8, 0] },
  { p: 0.46, pos: [-7, 10, 19], look: [1, 3.4, 0] },
  { p: 0.62, pos: [16, 8.5, 17], look: [1, 4, 0] },
  { p: 0.76, pos: [12, 3, 21], look: [1, 3.2, 1] },
  { p: 0.88, pos: [-8, 5.5, 27], look: [1, 2.4, 4] },
  { p: 0.975, pos: [22, 4.2, 26], look: [1, 3, 1] },
  { p: 1, pos: [24, 5, 28], look: [1, 3, 1] },
];

/**
 * Without `progress`: full-screen homepage backdrop driven by page scroll.
 * With `progress` (0–1): embedded in its parent box (which must be positioned and sized),
 * showing the build at that point. Used by the client portal for "your villa today".
 */
export default function Scene3D({ reduced, progress }: { reduced: boolean; progress?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const hudNum = useRef<HTMLSpanElement>(null);
  const hudName = useRef<HTMLSpanElement>(null);
  const hudBar = useRef<HTMLDivElement>(null);
  const embed = progress !== undefined;
  const progressRef = useRef(progress ?? 0);
  const renderRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    progressRef.current = progress ?? 0;
    // reduced motion has no animation loop, so draw the new stage directly
    if (reduced) renderRef.current?.();
  }, [progress, reduced]);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};

    Promise.all([
      import("three"),
      import("three/examples/jsm/objects/Sky.js"),
      import("three/examples/jsm/postprocessing/EffectComposer.js"),
      import("three/examples/jsm/postprocessing/RenderPass.js"),
      import("three/examples/jsm/postprocessing/UnrealBloomPass.js"),
      import("three/examples/jsm/postprocessing/OutputPass.js"),
    ]).then(
      ([
        THREE,
        { Sky },
        { EffectComposer },
        { RenderPass },
        { UnrealBloomPass },
        { OutputPass },
      ]) => {
        const el = host.current;
        if (disposed || !el) return;
        seed = 7;

        let renderer: T.WebGLRenderer;
        try {
          renderer = new THREE.WebGLRenderer({
            antialias: true,
            powerPreference: "high-performance",
          });
        } catch {
          return;
        }
        const mobile = window.innerWidth < 768;
        const size = () =>
          embed
            ? { w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) }
            : { w: window.innerWidth, h: window.innerHeight };
        const s0 = size();
        // budget phones (≤4 cores or ≤3 GB RAM): no shadow pass, 1× pixel ratio
        const nav = navigator as Navigator & { deviceMemory?: number };
        const lowPower =
          mobile && ((nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 3);
        renderer.setPixelRatio(
          Math.min(window.devicePixelRatio, lowPower ? 1 : mobile ? 1.25 : 1.6),
        );
        renderer.setSize(s0.w, s0.h);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.6;
        renderer.shadowMap.enabled = !lowPower;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        el.appendChild(renderer.domElement);
        renderer.domElement.style.opacity = "0";
        renderer.domElement.style.transition = "opacity 1.4s ease";

        const scene = new THREE.Scene();
        scene.fog = new THREE.FogExp2(0x9a8f86, 0.0085);
        const camera = new THREE.PerspectiveCamera(mobile ? 50 : 38, s0.w / s0.h, 0.5, 1500);

        // ---------- procedural textures (world-scaled via box UVs) ----------
        const tex = (
          size: number,
          draw: (g: CanvasRenderingContext2D, s: number) => void,
          srgb = true,
        ) => {
          const c = document.createElement("canvas");
          c.width = c.height = size;
          draw(c.getContext("2d")!, size);
          const t = new THREE.CanvasTexture(c);
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          if (srgb) t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = renderer.capabilities.getMaxAnisotropy();
          return t;
        };
        const speckle = (
          g: CanvasRenderingContext2D,
          s: number,
          base: string,
          n: number,
          cols: string[],
          max = 3,
        ) => {
          g.fillStyle = base;
          g.fillRect(0, 0, s, s);
          for (let i = 0; i < n; i++) {
            g.fillStyle = cols[(rnd() * cols.length) | 0]!;
            g.globalAlpha = 0.05 + rnd() * 0.25;
            const r = 0.5 + rnd() * max;
            g.fillRect(rnd() * s, rnd() * s, r, r);
          }
          g.globalAlpha = 1;
        };
        const concreteT = tex(512, (g, s) => {
          speckle(g, s, "#a29d96", 9000, ["#6f6b66", "#c9c4bb", "#8a857e"], 2.5);
          for (let i = 0; i < 6; i++) {
            const gr = g.createRadialGradient(rnd() * s, rnd() * s, 0, rnd() * s, rnd() * s, 120);
            gr.addColorStop(0, "rgba(70,65,60,0.12)");
            gr.addColorStop(1, "rgba(70,65,60,0)");
            g.fillStyle = gr;
            g.fillRect(0, 0, s, s);
          }
        });
        const plasterT = tex(512, (g, s) =>
          speckle(g, s, "#ebe5da", 7000, ["#d8d0c2", "#f6f2ea", "#cfc6b6"], 2),
        );
        const stoneT = tex(512, (g, s) => {
          g.fillStyle = "#5a5148";
          g.fillRect(0, 0, s, s);
          let y = 0;
          while (y < s) {
            const h = 10 + rnd() * 22;
            let x = -rnd() * 60;
            while (x < s) {
              const w = 40 + rnd() * 110;
              const l = 38 + rnd() * 24,
                hue = 28 + rnd() * 14;
              g.fillStyle = `hsl(${hue} ${12 + rnd() * 14}% ${l}%)`;
              g.fillRect(x + 1.5, y + 1.5, w - 3, h - 3);
              g.fillStyle = "rgba(255,255,255,0.06)";
              g.fillRect(x + 1.5, y + 1.5, w - 3, 2);
              x += w;
            }
            y += h;
          }
        });
        const woodT = tex(512, (g, s) => {
          const slat = s / 8;
          for (let i = 0; i < 8; i++) {
            g.fillStyle = `hsl(${24 + rnd() * 6} ${42 + rnd() * 10}% ${26 + rnd() * 8}%)`;
            g.fillRect(i * slat, 0, slat - 5, s);
            for (let k = 0; k < 26; k++) {
              g.strokeStyle = `rgba(30,15,5,${0.08 + rnd() * 0.15})`;
              g.lineWidth = 0.6 + rnd();
              const x = i * slat + rnd() * (slat - 6);
              g.beginPath();
              g.moveTo(x, 0);
              g.bezierCurveTo(x + rnd() * 6 - 3, s * 0.3, x + rnd() * 6 - 3, s * 0.7, x, s);
              g.stroke();
            }
          }
          g.fillStyle = "#140c07";
          for (let i = 0; i < 8; i++) g.fillRect(i * slat + slat - 5, 0, 5, s);
        });
        const deckT = tex(512, (g, s) => {
          const b = s / 10;
          for (let i = 0; i < 10; i++) {
            g.fillStyle = `hsl(${26 + rnd() * 6} ${35 + rnd() * 10}% ${38 + rnd() * 8}%)`;
            g.fillRect(0, i * b, s, b - 3);
            for (let k = 0; k < 18; k++) {
              g.fillStyle = `rgba(40,20,8,${0.05 + rnd() * 0.12})`;
              g.fillRect(rnd() * s, i * b + rnd() * b, 30 + rnd() * 120, 1);
            }
          }
        });
        const grassT = tex(512, (g, s) => {
          speckle(g, s, "#47602f", 26000, ["#5b7a39", "#344a22", "#6b8a44", "#3f5a2a"], 3);
        });
        const dirtT = tex(512, (g, s) => {
          speckle(g, s, "#7a6149", 22000, ["#5f4936", "#94785c", "#6c5541", "#a89077"], 3.5);
        });
        const paverT = tex(512, (g, s) => {
          const n = 4,
            c = s / n;
          for (let i = 0; i < n; i++)
            for (let j = 0; j < n; j++) {
              g.fillStyle = `hsl(30 ${4 + rnd() * 5}% ${55 + rnd() * 10}%)`;
              g.fillRect(i * c + 2, j * c + 2, c - 4, c - 4);
            }
          g.globalCompositeOperation = "destination-over";
          g.fillStyle = "#4b4640";
          g.fillRect(0, 0, s, s);
          g.globalCompositeOperation = "source-over";
          speckle(g, s, "rgba(0,0,0,0)", 4000, ["#3d3934", "#9b948a"], 2);
        });

        const std = (o: T.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
        const M = {
          concrete: std({ map: concreteT, roughness: 0.92 }),
          plaster: std({ map: plasterT, roughness: 0.88 }),
          stone: std({ map: stoneT, roughness: 0.8 }),
          wood: std({ map: woodT, roughness: 0.6 }),
          deck: std({ map: deckT, roughness: 0.7 }),
          grass: std({ map: grassT, roughness: 1, transparent: true, opacity: 0 }),
          dirt: std({ map: dirtT, roughness: 1 }),
          outer: std({ map: grassT, color: 0x9a9a88, roughness: 1 }),
          paver: std({ map: paverT, roughness: 0.85 }),
          brick: std({ roughness: 0.86 }),
          steel: std({ color: 0x9aa0a6, metalness: 0.75, roughness: 0.35 }),
          rebar: std({ color: 0x5b3b2a, metalness: 0.5, roughness: 0.7 }),
          frame: std({ color: 0x232426, metalness: 0.7, roughness: 0.35 }),
          glass: std({
            color: 0x1d2a30,
            metalness: 0.95,
            roughness: 0.04,
            transparent: true,
            opacity: 0.62,
          }),
          lime: new THREE.MeshBasicMaterial({ color: 0xf3f1ea }),
          stake: std({ color: 0x8a6a45, roughness: 0.9 }),
          foliage: std({ color: 0x2f4a26, roughness: 0.95 }),
          foliage2: std({ color: 0x3e5c2c, roughness: 0.95 }),
          trunk: std({ color: 0x4a3626, roughness: 1 }),
          coping: std({ color: 0xd9d2c4, map: plasterT, roughness: 0.7 }),
          poolTile: std({ color: 0x2c7f95, roughness: 0.3 }),
          water: std({
            color: 0x2b9ab8,
            roughness: 0.05,
            metalness: 0.1,
            transparent: true,
            opacity: 0.86,
            emissive: 0x0c88aa,
            emissiveIntensity: 0,
          }),
          led: std({ color: 0x222222, emissive: 0xffcf96, emissiveIntensity: 0 }),
          lamp: std({ color: 0x2a2a2a, emissive: 0xffc685, emissiveIntensity: 0 }),
          spoil: std({ map: dirtT, color: 0xb9a08a, roughness: 1 }),
        };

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
        const all: T.Object3D[] = [];
        const mk = (
          geo: T.BufferGeometry,
          mat: T.Material,
          x = 0,
          y = 0,
          z = 0,
          parent: T.Object3D = scene,
          shadow = true,
        ) => {
          const m = new THREE.Mesh(geo, mat);
          m.position.set(x, y, z);
          m.castShadow = shadow;
          m.receiveShadow = true;
          parent.add(m);
          all.push(m);
          return m;
        };
        /** Box whose origin sits at its bottom (for growing upward via scale.y). */
        const baseBox = (
          w: number,
          h: number,
          d: number,
          mat: T.Material,
          x: number,
          y: number,
          z: number,
          tile = 2,
        ) => {
          const g = boxGeo(w, h, d, tile);
          g.translate(0, h / 2, 0);
          return mk(g, mat, x, y, z);
        };
        const ground = (
          w: number,
          d: number,
          mat: T.Material,
          x: number,
          z: number,
          y = 0,
          tile = 4,
        ) => {
          const g = new THREE.PlaneGeometry(w, d);
          const uv = g.attributes["uv"] as T.BufferAttribute;
          for (let i = 0; i < uv.count; i++)
            uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * d) / tile);
          const m = mk(g, mat, x, y, z, scene, false);
          m.rotation.x = -Math.PI / 2;
          return m;
        };

        // ---------- sky, sun, environment ----------
        const sky = new Sky();
        sky.scale.setScalar(800);
        scene.add(sky);
        const skyU = sky.material.uniforms;
        skyU["turbidity"]!.value = 7;
        skyU["rayleigh"]!.value = 1.6;
        skyU["mieCoefficient"]!.value = 0.006;
        skyU["mieDirectionalG"]!.value = 0.85;
        const envScene = new THREE.Scene();
        const envSky = new Sky();
        envSky.scale.setScalar(10);
        envScene.add(envSky);
        const pmrem = new THREE.PMREMGenerator(renderer);
        let envRT: T.WebGLRenderTarget | null = null;
        let lastElev = 999;
        const sunDir = new THREE.Vector3();

        const sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
        sun.castShadow = true;
        sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
        const sc = sun.shadow.camera;
        sc.left = -24;
        sc.right = 24;
        sc.top = 24;
        sc.bottom = -24;
        sc.near = 1;
        sc.far = 140;
        sun.shadow.bias = -0.0004;
        sun.shadow.normalBias = 0.03;
        sun.target.position.set(1, 0, 2);
        scene.add(sun, sun.target);
        const hemi = new THREE.HemisphereLight(0xcfd8e6, 0x5a4a3a, 0.6);
        scene.add(hemi);
        const porch1 = new THREE.PointLight(0xffb36b, 0, 14, 1.6);
        porch1.position.set(-2, 3.3, 6.3);
        const porch2 = new THREE.PointLight(0xffb36b, 0, 14, 1.6);
        porch2.position.set(5, 6.6, 5.6);
        const poolLight = new THREE.PointLight(0x46d4ff, 0, 12, 1.4);
        poolLight.position.set(-1.5, 0.2, 9.75);
        scene.add(porch1, porch2, poolLight);

        // stars for the night shot
        const starPos = new Float32Array(900 * 3);
        for (let i = 0; i < 900; i++) {
          const a = rnd() * Math.PI * 2,
            e = 0.12 + rnd() * 1.3;
          starPos.set(
            [Math.cos(a) * Math.cos(e) * 600, Math.sin(e) * 600, Math.sin(a) * Math.cos(e) * 600],
            i * 3,
          );
        }
        const starMat = new THREE.PointsMaterial({
          color: 0xffffff,
          size: 1.6,
          sizeAttenuation: false,
          transparent: true,
          opacity: 0,
          fog: false,
          depthWrite: false,
        });
        const stars = new THREE.Points(
          new THREE.BufferGeometry().setAttribute(
            "position",
            new THREE.BufferAttribute(starPos, 3),
          ),
          starMat,
        );
        scene.add(stars);

        // ---------- ground: outer land, plot (with pool cut-out) ----------
        ground(400, 400, M.outer, 0, 0, -0.03, 6);
        const plotRects: [number, number, number, number][] = [
          [-13, 16, -10, 8],
          [-13, 16, 11.5, 15],
          [-13, -6, 8, 11.5],
          [3, 16, 8, 11.5],
        ];
        for (const [x0, x1, z0, z1] of plotRects) {
          ground(x1 - x0, z1 - z0, M.dirt, (x0 + x1) / 2, (z0 + z1) / 2, 0);
          ground(x1 - x0, z1 - z0, M.grass, (x0 + x1) / 2, (z0 + z1) / 2, 0.02, 3);
        }
        const poolCover = ground(9, 3.5, M.dirt, -1.5, 9.75, 0);

        // ---------- stage 1: site marking ----------
        const marking = new THREE.Group();
        scene.add(marking);
        const limeLines: T.Mesh[] = [];
        const outline = (x0: number, x1: number, z0: number, z1: number) => {
          const pts: [number, number, number, number][] = [
            [x0, z0, x1, z0],
            [x1, z0, x1, z1],
            [x1, z1, x0, z1],
            [x0, z1, x0, z0],
          ];
          for (const [ax, az, bx, bz] of pts) {
            const len = Math.hypot(bx - ax, bz - az);
            const g = new THREE.BoxGeometry(len, 0.02, 0.09);
            g.translate(len / 2, 0, 0);
            const m = mk(g, M.lime, ax, 0.035, az, marking, false);
            m.rotation.y = -Math.atan2(bz - az, bx - ax);
            limeLines.push(m);
          }
        };
        outline(-7, 7, -5, 5);
        outline(-6, 3, 8, 11.5);
        const colsGF: [number, number][] = [
          [-7, -5],
          [0, -5],
          [7, -5],
          [-7, 0],
          [7, 0],
          [-7, 5],
          [0, 5],
          [7, 5],
        ];
        const colsFF: [number, number][] = [
          [-5, -4.5],
          [2, -4.5],
          [9, -4.5],
          [-5, 4.5],
          [2, 4.5],
          [9, 4.5],
        ];
        const stakes: T.Mesh[] = [];
        for (const [x, z] of [
          [-7.8, -5.8],
          [7.8, -5.8],
          [7.8, 5.8],
          [-7.8, 5.8],
          [-6.6, 12.2],
          [3.6, 12.2],
        ] as const) {
          stakes.push(baseBox(0.06, 0.7, 0.06, M.stake, x, 0, z));
        }
        const stringGeo = new THREE.BufferGeometry().setFromPoints(
          [
            [-7.8, -5.8],
            [7.8, -5.8],
            [7.8, 5.8],
            [-7.8, 5.8],
            [-7.8, -5.8],
          ].map(([x, z]) => new THREE.Vector3(x, 0.62, z)),
        );
        const strings = new THREE.Line(
          stringGeo,
          new THREE.LineBasicMaterial({ color: 0xf6f2e8, transparent: true, opacity: 0 }),
        );
        marking.add(strings);
        all.push(strings);
        for (const [x, z] of colsGF)
          mk(new THREE.BoxGeometry(1.3, 0.02, 1.3), M.lime, x, 0.035, z, marking, false);

        // ---------- stage 2: foundation ----------
        const footings = colsGF.map(([x, z]) => baseBox(1.3, 0.32, 1.3, M.concrete, x, 0, z));
        const spoil = [
          [-10.5, -7.5, 2.6],
          [13, 6, 2.1],
          [-11, 3, 1.6],
        ].map(([x, z, r]) => {
          const g = new THREE.IcosahedronGeometry(1, 3);
          const p = g.attributes["position"] as T.BufferAttribute;
          for (let i = 0; i < p.count; i++) {
            const v = new THREE.Vector3().fromBufferAttribute(p, i);
            v.multiplyScalar(1 + Math.sin(v.x * 5) * Math.cos(v.z * 4) * 0.08 + rnd() * 0.05);
            if (v.y < 0) v.y *= 0.1;
            p.setXYZ(i, v.x, v.y, v.z);
          }
          g.computeVertexNormals();
          const m = mk(g, M.spoil, x, 0, z);
          m.userData["r"] = r;
          m.scale.setScalar(0.001);
          return m;
        });
        // rebar cages sticking out of every column position
        const rebarCount = (colsGF.length + colsFF.length) * 4;
        const rebar = new THREE.InstancedMesh(
          new THREE.CylinderGeometry(0.014, 0.014, 1, 6).translate(0, 0.5, 0),
          M.rebar,
          rebarCount,
        );
        rebar.castShadow = true;
        scene.add(rebar);
        all.push(rebar);
        const dummy = new THREE.Object3D();
        {
          let i = 0;
          for (const [x, z] of colsGF)
            for (const [dx, dz] of [
              [-0.1, -0.1],
              [0.1, -0.1],
              [0.1, 0.1],
              [-0.1, 0.1],
            ] as const) {
              dummy.position.set(x + dx, 0.3, z + dz);
              dummy.scale.set(1, 1.6, 1);
              dummy.updateMatrix();
              rebar.setMatrixAt(i++, dummy.matrix);
            }
          for (const [x, z] of colsFF)
            for (const [dx, dz] of [
              [-0.1, -0.1],
              [0.1, -0.1],
              [0.1, 0.1],
              [-0.1, 0.1],
            ] as const) {
              dummy.position.set(x + dx, S1_Y + SLAB, z + dz);
              dummy.scale.set(1, 1.2, 1);
              dummy.updateMatrix();
              rebar.setMatrixAt(i++, dummy.matrix);
            }
        }
        rebar.count = 0;
        const plinthBeams = [
          baseBox(14.35, GF_Y, 0.35, M.concrete, 0, 0, -5),
          baseBox(14.35, GF_Y, 0.35, M.concrete, 0, 0, 5),
          baseBox(0.35, GF_Y, 10, M.concrete, -7, 0, 0),
          baseBox(0.35, GF_Y, 10, M.concrete, 7, 0, 0),
        ];
        const plinthFill = baseBox(13.7, GF_Y - 0.02, 9.7, M.concrete, 0, 0, 0, 3);

        // ---------- columns, slabs ----------
        const colGF = colsGF.map(([x, z]) =>
          baseBox(0.38, GF_H, 0.38, M.concrete, x, GF_Y, z, 1.5),
        );
        const colFF = colsFF.map(([x, z]) =>
          baseBox(0.38, FF_H, 0.38, M.concrete, x, FF_Y, z, 1.5),
        );
        const slabGeo = (w: number, d: number, t: number) => {
          const g = boxGeo(w, t, d, 3);
          g.translate(w / 2, t / 2, 0);
          return g;
        };
        const slab1 = mk(slabGeo(16.6, 10.6, SLAB), M.concrete, -7.3, S1_Y, 0);
        const roof = mk(slabGeo(15.2, 11.4, 0.28), M.concrete, -5.6, ROOF_Y, 0.4);
        const fascia = [
          baseBox(15.2, 0.55, 0.12, M.plaster, 2, ROOF_Y, 6.04),
          baseBox(15.2, 0.55, 0.12, M.plaster, 2, ROOF_Y, -5.24),
          baseBox(0.12, 0.55, 11.4, M.plaster, -5.54, ROOF_Y, 0.4),
          baseBox(0.12, 0.55, 11.4, M.plaster, 9.54, ROOF_Y, 0.4),
        ];
        const soffit = mk(boxGeo(2.2, 0.04, 9.6, 1.2), M.wood, 8.1, S1_Y - 0.02, 0);
        const leds = [
          mk(new THREE.BoxGeometry(15, 0.04, 0.05), M.led, 2, ROOF_Y - 0.02, 5.95, scene, false),
          mk(new THREE.BoxGeometry(16.4, 0.04, 0.05), M.led, 1, S1_Y - 0.02, 5.25, scene, false),
          mk(
            new THREE.BoxGeometry(0.05, 0.04, 11.2),
            M.led,
            9.45,
            ROOF_Y - 0.02,
            0.4,
            scene,
            false,
          ),
        ];

        // ---------- bricks (instanced, laid course by course) ----------
        const BL = 0.4,
          BH = 0.15,
          BD = 0.22,
          GAP = 0.014;
        type B = { x: number; y: number; z: number; r: number; l: number };
        const genBricks = (walls: Wall[], y0: number, h: number) => {
          const out: B[] = [];
          const rows = Math.round(h / BH);
          for (let r = 0; r < rows; r++) {
            const v = r * BH + BH / 2;
            for (const w of walls) {
              const dx = w.bx - w.ax,
                dz = w.bz - w.az,
                len = Math.hypot(dx, dz);
              const ux = dx / len,
                uz = dz / len,
                rot = -Math.atan2(dz, dx);
              for (let u = r % 2 ? -BL / 2 : 0; u < len; u += BL) {
                let pieces: [number, number][] = [[Math.max(0, u), Math.min(len, u + BL)]];
                for (const o of w.open) {
                  if (v < o.v0 || v > o.v1 + 0.15) continue;
                  pieces = pieces.flatMap(([s, e]) => {
                    if (e <= o.u0 || s >= o.u1) return [[s, e] as [number, number]];
                    const res: [number, number][] = [];
                    if (s < o.u0) res.push([s, o.u0]);
                    if (e > o.u1) res.push([o.u1, e]);
                    return res;
                  });
                }
                for (const [s, e] of pieces) {
                  if (e - s < 0.06) continue;
                  const m = (s + e) / 2;
                  out.push({ x: w.ax + ux * m, y: y0 + v, z: w.az + uz * m, r: rot, l: e - s });
                }
              }
            }
          }
          return out;
        };
        const bGF = genBricks(gfWalls, GF_Y, GF_H);
        const bFF = genBricks(ffWalls, FF_Y, FF_H);
        const bricksAll = [...bGF, ...bFF];
        const bricks = new THREE.InstancedMesh(
          boxGeo(1, BH - GAP, BD, 1),
          M.brick,
          bricksAll.length,
        );
        bricks.castShadow = true;
        bricks.receiveShadow = true;
        const col = new THREE.Color();
        const baseMat: T.Matrix4[] = [];
        bricksAll.forEach((b, i) => {
          dummy.position.set(b.x, b.y, b.z);
          dummy.rotation.set(0, b.r, 0);
          dummy.scale.set(b.l - GAP, 1, 1);
          dummy.updateMatrix();
          baseMat.push(dummy.matrix.clone());
          bricks.setMatrixAt(i, dummy.matrix);
          col.setHSL(0.03 + rnd() * 0.025, 0.5 + rnd() * 0.15, 0.3 + rnd() * 0.1);
          bricks.setColorAt(i, col);
        });
        bricks.count = 0;
        scene.add(bricks);
        all.push(bricks);
        let lastAnimFrom = 0;
        let lastLaid = -1;

        // brick pallets on site that shrink as bricks are laid
        const stackN = 6 * 6 * 8;
        const stack = new THREE.InstancedMesh(boxGeo(0.38, BH - GAP, BD, 1), M.brick, stackN);
        stack.castShadow = true;
        {
          let i = 0;
          for (let y = 0; y < 8; y++)
            for (let a = 0; a < 6; a++)
              for (let b = 0; b < 6; b++) {
                dummy.position.set(10.4 + a * 0.4, 0.15 + y * BH + BH / 2, -7.5 + b * 0.24);
                dummy.rotation.set(0, 0, 0);
                dummy.scale.set(1, 1, 1);
                dummy.updateMatrix();
                stack.setMatrixAt(i, dummy.matrix);
                col.setHSL(0.03 + rnd() * 0.025, 0.5 + rnd() * 0.15, 0.3 + rnd() * 0.1);
                stack.setColorAt(i++, col);
              }
        }
        scene.add(stack);
        all.push(stack);
        const pallet = baseBox(2.6, 0.15, 1.6, M.deck, 11.4, 0, -6.9, 1);

        // lintels over openings
        const lintels: { m: T.Mesh; ff: boolean; v: number }[] = [];
        for (const [walls, y0, ff] of [
          [gfWalls, GF_Y, false],
          [ffWalls, FF_Y, true],
        ] as const)
          for (const w of walls) {
            const dx = w.bx - w.ax,
              dz = w.bz - w.az,
              len = Math.hypot(dx, dz);
            for (const o of w.open) {
              const m = (o.u0 + o.u1) / 2,
                L = o.u1 - o.u0 + 0.3;
              const lm = baseBox(
                L,
                0.15,
                BD + 0.01,
                M.concrete,
                w.ax + (dx / len) * m,
                y0 + o.v1,
                w.az + (dz / len) * m,
                1,
              );
              lm.rotation.y = -Math.atan2(dz, dx);
              lintels.push({ m: lm, ff, v: o.v1 });
            }
          }

        // ---------- finishing: plaster / stone / wood skins ----------
        type Skin = {
          m: T.Mesh;
          ff: boolean;
          v0: number;
          h: number;
          kind: "plaster" | "stone" | "wood";
        };
        const skins: Skin[] = [];
        for (const [walls, y0, H, ff] of [
          [gfWalls, GF_Y, GF_H, false],
          [ffWalls, FF_Y, FF_H, true],
        ] as const)
          for (const w of walls) {
            const dx = w.bx - w.ax,
              dz = w.bz - w.az,
              len = Math.hypot(dx, dz);
            const cuts = [0, len, ...w.open.flatMap((o) => [o.u0, o.u1])].sort((a, b) => a - b);
            for (let k = 0; k < cuts.length - 1; k++) {
              const a = cuts[k]!,
                b = cuts[k + 1]!;
              if (b - a < 0.01) continue;
              const mid = (a + b) / 2;
              const o = w.open.find((q) => mid > q.u0 && mid < q.u1);
              const bands: [number, number][] = o
                ? [
                    [0, o.v0],
                    [o.v1, H],
                  ]
                : [[0, H]];
              for (const [v0, v1] of bands) {
                if (v1 - v0 < 0.02) continue;
                const kind = cladding(w.id, mid);
                const thick = BD + (kind === "plaster" ? 0.05 : 0.09);
                const ext = a === 0 || b === len ? 0.2 : 0;
                const m = baseBox(
                  b - a + ext,
                  v1 - v0,
                  thick,
                  M[kind],
                  w.ax + (dx / len) * mid,
                  y0 + v0,
                  w.az + (dz / len) * mid,
                  kind === "stone" ? 1.6 : kind === "wood" ? 1.2 : 2,
                );
                m.rotation.y = -Math.atan2(dz, dx);
                m.visible = false;
                skins.push({ m, ff, v0, h: v1 - v0, kind });
              }
            }
          }

        // ---------- windows, doors, interiors ----------
        type Win = { g: T.Group; glow: T.MeshStandardMaterial; order: number };
        const wins: Win[] = [];
        let order = 0;
        for (const [walls, y0] of [
          [gfWalls, GF_Y],
          [ffWalls, FF_Y],
        ] as const)
          for (const w of walls) {
            const dx = w.bx - w.ax,
              dz = w.bz - w.az,
              len = Math.hypot(dx, dz);
            const ux = dx / len,
              uz = dz / len;
            // inward normal points toward the house centre
            let nx = uz,
              nz = -ux;
            if ((1 - w.ax) * nx + (0 - w.az) * nz < 0) {
              nx = -nx;
              nz = -nz;
            }
            for (const o of w.open) {
              const W = o.u1 - o.u0,
                H = o.v1 - o.v0,
                m = (o.u0 + o.u1) / 2;
              const g = new THREE.Group();
              g.position.set(w.ax + ux * m, y0 + o.v0 + H / 2, w.az + uz * m);
              g.rotation.y = -Math.atan2(dz, dx);
              scene.add(g);
              const glow = std({
                color: 0x14110e,
                roughness: 1,
                emissive: 0xffb066,
                emissiveIntensity: 0,
              });
              // interior "room" plane set back behind the glass
              const back = mk(new THREE.PlaneGeometry(W, H), glow, 0, 0, 0, g, false);
              const inwardLocal = new THREE.Vector3(nx, 0, nz).applyAxisAngle(
                new THREE.Vector3(0, 1, 0),
                Math.atan2(dz, dx),
              );
              back.position.copy(inwardLocal.multiplyScalar(0.9));
              back.rotation.y = inwardLocal.z > 0 ? Math.PI : 0;
              if (o.door) {
                mk(boxGeo(W - 0.08, H - 0.04, 0.08, 1.2), M.wood, 0, 0, 0, g);
                mk(new THREE.BoxGeometry(0.04, 1.1, 0.04), M.frame, W / 2 - 0.25, 0, 0.08, g);
                mk(new THREE.BoxGeometry(0.04, 1.1, 0.04), M.frame, W / 2 - 0.25, 0, -0.08, g);
              } else {
                mk(new THREE.BoxGeometry(W, H, 0.02), M.glass, 0, 0, 0, g, false);
                const mull = Math.max(1, Math.round(W / 2.4));
                for (let k = 1; k < mull; k++)
                  mk(
                    new THREE.BoxGeometry(0.06, H, 0.1),
                    M.frame,
                    -W / 2 + (W / mull) * k,
                    0,
                    0,
                    g,
                  );
              }
              const t = 0.07;
              mk(new THREE.BoxGeometry(W + t * 2, t, 0.12), M.frame, 0, H / 2 + t / 2, 0, g);
              mk(new THREE.BoxGeometry(W + t * 2, t, 0.12), M.frame, 0, -H / 2 - t / 2, 0, g);
              mk(new THREE.BoxGeometry(t, H, 0.12), M.frame, -W / 2 - t / 2, 0, 0, g);
              mk(new THREE.BoxGeometry(t, H, 0.12), M.frame, W / 2 + t / 2, 0, 0, g);
              g.visible = false;
              wins.push({ g, glow, order: order++ });
            }
          }
        // shuffle light-up order so windows switch on one by one, not wall by wall
        wins.forEach((w) => (w.order = rnd()));

        // ---------- scaffolding (dismantled top-down when finishing starts) ----------
        type Tube = { y: number; mat: T.Matrix4 };
        const tubes: Tube[] = [];
        const scaf = (x0: number, x1: number, z0: number, z1: number, top: number) => {
          const lift = 1.6;
          const per: [number, number, number, number][] = [
            [x0, z0, x1, z0],
            [x1, z0, x1, z1],
            [x1, z1, x0, z1],
            [x0, z1, x0, z0],
          ];
          for (const [ax, az, bx, bz] of per) {
            const len = Math.hypot(bx - ax, bz - az),
              n = Math.max(1, Math.round(len / 2.2));
            for (let k = 0; k < n; k++) {
              const x = ax + ((bx - ax) * k) / n,
                z = az + ((bz - az) * k) / n;
              for (let y = 0; y < top; y += lift) {
                dummy.position.set(x, y, z);
                dummy.rotation.set(0, 0, 0);
                dummy.scale.set(1, lift, 1);
                dummy.updateMatrix();
                tubes.push({ y, mat: dummy.matrix.clone() });
              }
            }
            for (let y = lift; y <= top; y += lift) {
              // after the Z quarter-turn the tube runs along local -x, i.e. from b back to a
              dummy.position.set(bx, y, bz);
              dummy.rotation.set(0, -Math.atan2(bz - az, bx - ax), Math.PI / 2);
              dummy.scale.set(1, len, 1);
              dummy.updateMatrix();
              tubes.push({ y: y - 0.01, mat: dummy.matrix.clone() });
            }
          }
        };
        scaf(-8.1, 10.1, -6.1, 6.6, 7.9);
        tubes.sort((a, b) => a.y - b.y);
        const scaffold = new THREE.InstancedMesh(
          new THREE.CylinderGeometry(0.03, 0.03, 1, 6).translate(0, 0.5, 0),
          M.steel,
          tubes.length,
        );
        // horizontal tubes are centred, so shift their geometry origin back to the middle
        tubes.forEach((t, i) => scaffold.setMatrixAt(i, t.mat));
        scaffold.castShadow = true;
        scaffold.count = 0;
        scene.add(scaffold);
        all.push(scaffold);

        // ---------- landscaping ----------
        const deck = baseBox(15.5, 0.12, 2.8, M.deck, 0.2, 0, 6.6, 2);
        const steps = baseBox(3, 0.3, 0.6, M.deck, -3.4, 0, 5.5, 1);
        const drive = baseBox(4, 0.05, 17, M.paver, 10.5, 0, 6.5, 1.2);
        const pool = new THREE.Group();
        pool.position.set(-1.5, 0, 9.75);
        scene.add(pool);
        mk(new THREE.BoxGeometry(9, 0.05, 3.5), M.poolTile, 0, -1.4, 0, pool, false);
        for (const [w, d, x, z] of [
          [9, 0.05, 0, -1.75],
          [9, 0.05, 0, 1.75],
          [0.05, 3.5, -4.5, 0],
          [0.05, 3.5, 4.5, 0],
        ])
          mk(new THREE.BoxGeometry(w, 1.4, d), M.poolTile, x, -0.7, z, pool, false);
        const water = mk(new THREE.PlaneGeometry(9, 3.5, 24, 10), M.water, 0, -1.3, 0, pool, false);
        water.rotation.x = -Math.PI / 2;
        for (const [w, d, x, z] of [
          [9.8, 0.4, 0, -1.95],
          [9.8, 0.4, 0, 1.95],
          [0.4, 3.5, -4.7, 0],
          [0.4, 3.5, 4.7, 0],
        ] as const)
          mk(boxGeo(w, 0.1, d, 1), M.coping, x, 0.05, z, pool);
        pool.visible = false;

        const wallSegs: [number, number, number, number][] = [
          [-13, -10, 16, -10],
          [16, -10, 16, 15],
          [16, 15, 12.6, 15],
          [8.4, 15, -13, 15],
          [-13, 15, -13, -10],
        ];
        const boundary = wallSegs.map(([ax, az, bx, bz]) => {
          const len = Math.hypot(bx - ax, bz - az);
          const m = baseBox(len, 1.5, 0.25, M.stone, (ax + bx) / 2, 0, (az + bz) / 2, 1.6);
          m.rotation.y = -Math.atan2(bz - az, bx - ax);
          m.add(baseBox(len + 0.1, 0.08, 0.35, M.coping, 0, 1.5, 0, 1)); // re-parented: rides the wall's growth
          return m;
        });
        const gate = baseBox(4.2, 1.7, 0.08, M.frame, 10.5, 0, 15, 1);

        // trees and shrubs: organic displaced spheres
        const blob = (r: number, sx: number, sy: number, sz: number) => {
          const g = new THREE.IcosahedronGeometry(r, 4);
          const p = g.attributes["position"] as T.BufferAttribute;
          const o = rnd() * 10;
          for (let i = 0; i < p.count; i++) {
            const v = new THREE.Vector3().fromBufferAttribute(p, i);
            const n =
              Math.sin(v.x * 3.1 + o) * Math.sin(v.y * 2.7 + o) * Math.sin(v.z * 3.3) * 0.12 +
              Math.sin(v.x * 9 + v.z * 7 + o) * 0.04;
            v.multiplyScalar(1 + n);
            p.setXYZ(i, v.x * sx, v.y * sy, v.z * sz);
          }
          g.computeVertexNormals();
          return g;
        };
        const greens: { g: T.Group; at: number }[] = [];
        const tree = (x: number, z: number, kind: "cypress" | "shade" | "shrub", at: number) => {
          const g = new THREE.Group();
          g.position.set(x, 0, z);
          scene.add(g);
          if (kind === "cypress") {
            mk(
              new THREE.CylinderGeometry(0.08, 0.12, 0.8, 6).translate(0, 0.4, 0),
              M.trunk,
              0,
              0,
              0,
              g,
            );
            mk(blob(1, 0.75, 3, 0.75), M.foliage, 0, 3.2, 0, g);
          } else if (kind === "shade") {
            mk(
              new THREE.CylinderGeometry(0.16, 0.3, 3.4, 8).translate(0, 1.7, 0),
              M.trunk,
              0,
              0,
              0,
              g,
            );
            for (let k = 0; k < 6; k++) {
              const a = (k / 6) * Math.PI * 2;
              mk(
                blob(1.4 + rnd() * 0.5, 1, 0.75, 1),
                k % 2 ? M.foliage : M.foliage2,
                Math.cos(a) * 1.4,
                4 + rnd() * 1.2,
                Math.sin(a) * 1.4,
                g,
              );
            }
            mk(blob(1.8, 1, 0.8, 1), M.foliage2, 0, 5.4, 0, g);
          } else {
            mk(
              blob(0.6 + rnd() * 0.3, 1.2, 0.75, 1),
              rnd() > 0.5 ? M.foliage : M.foliage2,
              0,
              0.35,
              0,
              g,
            );
          }
          g.scale.setScalar(0.001);
          g.visible = false;
          greens.push({ g, at });
        };
        for (let k = 0; k < 7; k++) tree(-12, -8.5 + k * 3.2, "cypress", 0.83 + k * 0.004);
        for (let k = 0; k < 6; k++) tree(-9 + k * 3.6, -9, "cypress", 0.84 + k * 0.004);
        tree(-10, 11.5, "shade", 0.82);
        tree(14.4, -6, "shade", 0.83);
        for (let k = 0; k < 9; k++) tree(-7 + k * 1.5, 13.6, "shrub", 0.85 + k * 0.003);
        for (let k = 0; k < 6; k++) tree(13.6, 1 + k * 2.4, "shrub", 0.86 + k * 0.003);
        tree(-7.8, 7.2, "shrub", 0.86);
        tree(4.6, 8.2, "shrub", 0.865);
        const bollards = [0, 1, 2, 3, 4]
          .flatMap((k) =>
            [8.1, 12.9].map((x) => {
              const b = baseBox(0.14, 0.7, 0.14, M.frame, x, 0, 1 + k * 3.2, 1);
              const top = mk(new THREE.BoxGeometry(0.15, 0.08, 0.15), M.lamp, 0, 0.62, 0, b, false);
              return [b, top];
            }),
          )
          .flat();

        // ---------- post-processing (desktop only) ----------
        let composer: InstanceType<typeof EffectComposer> | null = null;
        let bloom: InstanceType<typeof UnrealBloomPass> | null = null;
        if (!mobile) {
          composer = new EffectComposer(renderer);
          composer.addPass(new RenderPass(scene, camera));
          bloom = new UnrealBloomPass(new THREE.Vector2(s0.w, s0.h), 0.2, 0.55, 0.88);
          composer.addPass(bloom);
          composer.addPass(new OutputPass());
        }

        // ---------- scroll → progress ----------
        let target = 0,
          p = 0,
          mx = 0,
          my = 0,
          tmx = 0,
          tmy = 0;
        // Stage anchors are measured once and on layout change, not on every scroll event
        // (getBoundingClientRect per scroll forces layout).
        let pts: [number, number][] = [];
        const measure = () => {
          const vh = window.innerHeight;
          const next: [number, number][] = [[vh / 2, 0]];
          document.querySelectorAll<HTMLElement>("[data-stage-p]").forEach((n) => {
            const r = n.getBoundingClientRect();
            next.push([r.top + window.scrollY + r.height / 2, Number(n.dataset["stageP"])]);
          });
          next.push([document.documentElement.scrollHeight - vh / 2, 1]);
          pts = next.sort((a, b) => a[0] - b[0]);
        };
        // embedded: the parent sets progress; no page anchors to track
        const layoutObserver = embed
          ? null
          : new ResizeObserver(() => {
              measure();
              readScroll();
            });
        if (!embed) {
          measure();
          layoutObserver?.observe(document.body);
        }
        let lastActivity = performance.now();
        const readScroll = () => {
          lastActivity = performance.now();
          if (embed) return void (target = clamp01(progressRef.current));
          const y = window.scrollY + window.innerHeight / 2;
          if (!pts.length || y <= pts[0]![0]) return void (target = 0);
          for (let i = 1; i < pts.length; i++)
            if (y <= pts[i]![0]) {
              const [y0, p0] = pts[i - 1]!,
                [y1, p1] = pts[i]!;
              target = clamp01(lerp(p0, p1, (y - y0) / Math.max(1, y1 - y0)));
              return;
            }
          target = 1;
        };
        readScroll();
        if (reduced) p = target;

        const look = new THREE.Vector3(),
          camPos = new THREE.Vector3(),
          right = new THREE.Vector3();
        const clock = new THREE.Clock();
        let stageShown = -1;

        const update = (t: number) => {
          // stage 1: marking
          const mk1 = seg(p, 0.005, 0.07);
          limeLines.forEach((m, i) => {
            const k = easeOut(seg(mk1, i * 0.08, i * 0.08 + 0.4));
            m.scale.x = Math.max(0.0001, k);
          });
          stakes.forEach(
            (s, i) => (s.scale.y = Math.max(0.0001, easeOut(seg(p, 0.004 * i, 0.03 + 0.004 * i)))),
          );
          (strings.material as T.LineBasicMaterial).opacity =
            seg(p, 0.03, 0.06) * (1 - seg(p, 0.14, 0.17));
          marking.visible = p < 0.21;
          stakes.forEach((s) => (s.visible = p < 0.21));

          // stage 2: foundation
          footings.forEach((f, i) => {
            const k = easeOut(seg(p, 0.085 + i * 0.004, 0.115 + i * 0.004));
            f.scale.y = Math.max(0.0001, k);
            f.visible = k > 0.001;
          });
          spoil.forEach((s, i) => {
            const k = easeOut(seg(p, 0.08 + i * 0.01, 0.12 + i * 0.01)) * (1 - seg(p, 0.8, 0.84));
            s.scale.setScalar(Math.max(0.001, k * s.userData["r"]));
            s.visible = k > 0.002;
          });
          const rb = seg(p, 0.11, 0.15);
          rebar.count =
            Math.floor(rb * colsGF.length * 4) + Math.floor(seg(p, 0.44, 0.46) * colsFF.length * 4);
          rebar.visible = rebar.count > 0 && p < 0.5;
          plinthBeams.forEach((b, i) => {
            const k = easeOut(seg(p, 0.14 + i * 0.008, 0.17 + i * 0.008));
            b.scale.y = Math.max(0.0001, k);
            b.visible = k > 0.001;
          });
          const pf = easeOut(seg(p, 0.17, 0.2));
          plinthFill.scale.y = Math.max(0.0001, pf);
          plinthFill.visible = pf > 0.001;

          // stage 3: GF columns + bricks
          colGF.forEach((c, i) => {
            const k = easeOut(seg(p, 0.2 + i * 0.004, 0.24 + i * 0.004));
            c.scale.y = Math.max(0.0001, k);
            c.visible = k > 0.001;
          });
          const gfp = seg(p, 0.22, 0.4),
            ffp = seg(p, 0.49, 0.61);
          const laid = gfp < 1 ? gfp * bGF.length : bGF.length + ffp * bFF.length;
          const n = Math.min(bricksAll.length, Math.ceil(laid));
          const K = 90; // bricks still "landing"
          const from = Math.max(0, n - K);
          const start = Math.min(lastAnimFrom, from);
          // only touch (and upload) instances that moved; nothing at all while scroll is still
          const changed = laid !== lastLaid && n > start;
          if (changed)
            for (let i = start; i < n; i++) {
              if (i < from) bricks.setMatrixAt(i, baseMat[i]!);
              else {
                const f = clamp01((laid - i) / K); // 0 = just appeared, 1 = settled
                const drop = (1 - easeOut(f)) * 0.9;
                dummy.matrix.copy(baseMat[i]!);
                dummy.matrix.elements[13] += drop;
                bricks.setMatrixAt(i, dummy.matrix);
              }
            }
          lastAnimFrom = from;
          lastLaid = laid;
          bricks.count = n;
          if (changed) {
            bricks.instanceMatrix.clearUpdateRanges();
            bricks.instanceMatrix.addUpdateRange(start * 16, (n - start) * 16);
            bricks.instanceMatrix.needsUpdate = true;
          }
          stack.count =
            p < 0.15
              ? 0
              : Math.floor(stackN * (1 - clamp01(laid / bricksAll.length)) * seg(p, 0.15, 0.19));
          pallet.visible = p > 0.15 && p < 0.8;
          lintels.forEach((l) => (l.m.visible = (l.ff ? ffp * FF_H : gfp * GF_H) >= l.v));

          // stage 4: structure
          const s1 = easeOut(seg(p, 0.4, 0.46));
          slab1.scale.x = Math.max(0.0001, s1);
          slab1.visible = s1 > 0.001;
          colFF.forEach((c, i) => {
            const k = easeOut(seg(p, 0.46 + i * 0.004, 0.5 + i * 0.004));
            c.scale.y = Math.max(0.0001, k);
            c.visible = k > 0.001;
          });
          const rf = easeOut(seg(p, 0.6, 0.65));
          roof.scale.x = Math.max(0.0001, rf);
          roof.visible = rf > 0.001;

          // scaffold rises with the work, then comes down top-first
          const scafH = lerp(0, 7.9, seg(p, 0.21, 0.62)) * (1 - seg(p, 0.66, 0.71));
          let sc = 0;
          while (sc < tubes.length && tubes[sc]!.y < scafH) sc++;
          scaffold.count = sc;

          // stage 5: finishing
          const pl = seg(p, 0.65, 0.73),
            cl = seg(p, 0.7, 0.77);
          for (const s of skins) {
            const k = s.kind === "plaster" ? pl : cl;
            const H = s.ff ? FF_H : GF_H;
            const lvl = (s.ff ? seg(k, 0.35, 1) : seg(k, 0, 0.65)) * H;
            const f = clamp01((lvl - s.v0) / s.h);
            s.m.visible = f > 0.001;
            s.m.scale.y = Math.max(0.0001, f);
          }
          const finished = pl > 0.6;
          const cm = finished ? M.plaster : M.concrete;
          for (const c of [...colGF, ...colFF, slab1, roof]) if (c.material !== cm) c.material = cm;
          bricks.visible = !(pl >= 1 && cl >= 1);
          fascia.forEach((f, i) => {
            const k = easeOut(seg(p, 0.7 + i * 0.006, 0.74 + i * 0.006));
            f.scale.y = Math.max(0.0001, k);
            f.visible = k > 0.001;
          });
          soffit.visible = cl > 0.5;
          const wn = seg(p, 0.72, 0.8);
          wins.forEach((w, i) => {
            const k = easeOut(seg(wn, (i / wins.length) * 0.7, (i / wins.length) * 0.7 + 0.3));
            w.g.visible = k > 0.001;
            w.g.scale.set(1, Math.max(0.0001, k), 1);
          });
          leds.forEach((l) => (l.visible = p > 0.74));

          // stage 6: landscaping
          const ls = seg(p, 0.8, 0.88);
          M.grass.opacity = smooth(seg(ls, 0, 0.6));
          poolCover.visible = ls < 0.15;
          pool.visible = ls >= 0.15;
          water.position.y = lerp(-1.35, -0.1, easeOut(seg(ls, 0.25, 0.7)));
          deck.scale.y = steps.scale.y = Math.max(0.0001, easeOut(seg(ls, 0.05, 0.3)));
          deck.visible = steps.visible = ls > 0.05;
          drive.scale.y = Math.max(0.0001, easeOut(seg(ls, 0.1, 0.35)));
          drive.visible = ls > 0.1;
          boundary.forEach((b, i) => {
            const k = easeOut(seg(ls, 0.2 + i * 0.05, 0.45 + i * 0.05));
            b.scale.y = Math.max(0.0001, k);
            b.visible = k > 0.001;
          });
          gate.visible = ls > 0.6;
          gate.scale.y = Math.max(0.0001, easeOut(seg(ls, 0.6, 0.75)));
          for (const g of greens) {
            const k = easeOut(seg(p, g.at, g.at + 0.04));
            g.g.visible = k > 0.001;
            g.g.scale.setScalar(Math.max(0.001, k));
          }
          for (let i = 0; i < bollards.length; i += 2) bollards[i]!.visible = ls > 0.5;
          if (!reduced && pool.visible) {
            const pos = (water.geometry as T.BufferGeometry).getAttribute(
              "position",
            ) as T.BufferAttribute;
            for (let i = 0; i < pos.count; i++) {
              const x = pos.getX(i),
                y = pos.getY(i);
              pos.setZ(i, Math.sin(x * 2.2 + t * 1.4) * 0.012 + Math.cos(y * 3 + t * 1.1) * 0.01);
            }
            pos.needsUpdate = true;
            (water.geometry as T.BufferGeometry).computeVertexNormals();
          }

          // stage 7: dusk → night, lights on
          const night = smooth(seg(p, 0.89, 0.96));
          const elev =
            p < 0.64
              ? lerp(30, 17, p / 0.64)
              : p < 0.9
                ? lerp(17, 4, seg(p, 0.64, 0.9))
                : lerp(4, -5, seg(p, 0.9, 1));
          const azim = lerp(205, 235, p);
          sunDir.setFromSphericalCoords(
            1,
            THREE.MathUtils.degToRad(90 - elev),
            THREE.MathUtils.degToRad(azim),
          );
          skyU["sunPosition"]!.value.copy(sunDir);
          if (Math.abs(elev - lastElev) > 0.6) {
            envSky.material.uniforms["sunPosition"]!.value.copy(sunDir);
            for (const k of ["turbidity", "rayleigh", "mieCoefficient", "mieDirectionalG"] as const)
              envSky.material.uniforms[k]!.value = skyU[k]!.value;
            envRT?.dispose();
            envRT = pmrem.fromScene(envScene, 0.04);
            scene.environment = envRT.texture;
            lastElev = elev;
          }
          scene.environmentIntensity = lerp(0.9, 0.12, night);
          sun.position.copy(sun.target.position).addScaledVector(sunDir, 60);
          sun.intensity = lerp(3.4, 0.35, night) * clamp01(0.35 + elev / 12);
          sun.color.setHSL(
            lerp(0.1, 0.06, seg(p, 0.6, 0.95)),
            lerp(0.5, 0.85, seg(p, 0.6, 0.95)),
            lerp(0.9, 0.7, night),
          );
          hemi.intensity = lerp(0.55, 0.14, night);
          hemi.color.setHSL(lerp(0.6, 0.63, night), 0.4, lerp(0.8, 0.35, night));
          renderer.toneMappingExposure = lerp(0.55, 0.85, night);
          (scene.fog as T.FogExp2).color.setHSL(
            lerp(0.07, 0.62, night),
            lerp(0.12, 0.35, night),
            lerp(0.55, 0.06, night),
          );
          starMat.opacity = night * 0.9;

          wins.forEach(
            (w) =>
              (w.glow.emissiveIntensity =
                2.6 * smooth(seg(night, w.order * 0.6, w.order * 0.6 + 0.25))),
          );
          M.led.emissiveIntensity = 3 * smooth(seg(night, 0.3, 0.6));
          M.lamp.emissiveIntensity = 3 * smooth(seg(night, 0.45, 0.7));
          M.water.emissiveIntensity = 0.9 * smooth(seg(night, 0.2, 0.55));
          porch1.intensity = porch2.intensity = 18 * smooth(seg(night, 0.3, 0.7));
          poolLight.intensity = 10 * smooth(seg(night, 0.2, 0.55));
          if (bloom) bloom.strength = lerp(0.12, 0.85, night);

          // camera: eased stops at each stage keyframe
          let i = 1;
          while (i < KEYS.length - 1 && p > KEYS[i]!.p) i++;
          const a = KEYS[i - 1]!,
            b = KEYS[i]!;
          const k = smooth(seg(p, a.p, b.p));
          camPos.set(
            lerp(a.pos[0], b.pos[0], k),
            lerp(a.pos[1], b.pos[1], k),
            lerp(a.pos[2], b.pos[2], k),
          );
          look.set(
            lerp(a.look[0], b.look[0], k),
            lerp(a.look[1], b.look[1], k),
            lerp(a.look[2], b.look[2], k),
          );
          camPos
            .sub(look)
            .multiplyScalar(mobile ? 1.6 : 1.3)
            .add(look);
          // slow drift + cursor lean keep the frame alive even when scrolling stops
          right.subVectors(camPos, look).cross(camera.up).normalize();
          camPos.addScaledVector(right, mx * 2.2 + Math.sin(t * 0.12) * 0.6);
          camPos.y += -my * 1.2 + Math.sin(t * 0.17) * 0.25;
          camera.position.copy(camPos);
          camera.lookAt(look);
          const { w, h } = size();
          // homepage only: nudge the plot right on wide screens so the hero text has room
          const shift = !embed && w >= 1024 ? 0.16 * (1 - smooth(seg(p, 0.02, 0.12))) : 0;
          if (shift > 0.001) camera.setViewOffset(w, h, -w * shift, 0, w, h);
          else if (camera.view?.enabled) camera.clearViewOffset();

          // HUD
          let st = 0;
          while (st < STAGES.length - 1 && p >= STAGES[st + 1]!.from) st++;
          if (st !== stageShown) {
            stageShown = st;
            if (hudNum.current) hudNum.current.textContent = String(st + 1).padStart(2, "0");
            if (hudName.current) hudName.current.textContent = STAGES[st]!.name;
          }
          if (hudBar.current) hudBar.current.style.transform = `scaleX(${p})`;
        };

        const render = () => {
          if (embed) target = clamp01(progressRef.current);
          const t = reduced ? 0 : clock.getElapsedTime();
          p += (target - p) * (reduced ? 1 : 0.07);
          mx += (tmx - mx) * (reduced ? 0 : 0.04);
          my += (tmy - my) * (reduced ? 0 : 0.04);
          update(t);
          if (composer) composer.render();
          else renderer.render(scene, camera);
        };

        // Once the story has settled and nobody has scrolled or moved the pointer for a
        // moment, only the slow ambient drift is animating: drop to 30 fps (15 on phones).
        const IDLE_AFTER = 2500,
          IDLE_FRAME = mobile ? 1000 / 15 : 1000 / 30;
        let raf = 0,
          lastFrame = 0;
        const loop = (now: number) => {
          raf = requestAnimationFrame(loop);
          if (document.hidden) return;
          const settled =
            Math.abs(target - p) < 1e-4 &&
            Math.abs(tmx - mx) < 1e-3 &&
            Math.abs(tmy - my) < 1e-3 &&
            now - lastActivity > IDLE_AFTER;
          if (settled && now - lastFrame < IDLE_FRAME) return;
          lastFrame = now;
          render();
        };
        const onScroll = () => {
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
          if (!embed) measure();
          readScroll();
          if (reduced) render();
        };
        if (!embed) window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("pointermove", onMove, { passive: true });
        window.addEventListener("resize", onResize);
        // an embedded canvas follows its box, which can change without a window resize
        const boxObserver = embed ? new ResizeObserver(onResize) : null;
        boxObserver?.observe(el);
        renderRef.current = render;
        render();
        requestAnimationFrame(() => (renderer.domElement.style.opacity = "1"));
        if (!reduced) raf = requestAnimationFrame(loop);

        cleanup = () => {
          cancelAnimationFrame(raf);
          renderRef.current = null;
          layoutObserver?.disconnect();
          boxObserver?.disconnect();
          window.removeEventListener("scroll", onScroll);
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("resize", onResize);
          scene.traverse((o) => {
            const m = o as T.Mesh;
            m.geometry?.dispose();
          });
          Object.values(M).forEach((m) => m.dispose());
          [concreteT, plasterT, stoneT, woodT, deckT, grassT, dirtT, paverT].forEach((t) =>
            t.dispose(),
          );
          envRT?.dispose();
          pmrem.dispose();
          composer?.dispose();
          renderer.dispose();
          renderer.domElement.remove();
          void all;
        };
      },
    );

    return () => {
      disposed = true;
      cleanup();
    };
  }, [reduced, embed]);

  if (embed)
    return (
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
      >
        <div ref={host} className="absolute inset-0" />
      </div>
    );

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0">
      <div ref={host} className="absolute inset-0" />
      <div className="scene-vignette absolute inset-0" />
      <div className="stage-hud fixed bottom-6 left-6 z-30 hidden md:block">
        <div className="flex items-baseline gap-2 text-[11px] uppercase tracking-[0.25em] text-primary">
          <span>Stage</span>
          <span ref={hudNum} className="font-display text-base text-foreground">
            01
          </span>
          <span className="text-muted-foreground">/ 07</span>
        </div>
        <span
          ref={hudName}
          className="mt-0.5 block font-display text-lg text-foreground md:text-xl"
        >
          Site marking
        </span>
        <div className="mt-2 h-px w-40 overflow-hidden bg-primary/20">
          <div ref={hudBar} className="h-full origin-left scale-x-0 bg-gradient-bronze" />
        </div>
      </div>
    </div>
  );
}
