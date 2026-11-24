import { useEffect, useRef } from "react";
import type * as T from "three";

/**
 * Fixed full-screen WebGL backdrop: a wireframe tower that "builds" floor by floor
 * as the visitor scrolls, a tower crane that rises with it, drifting dust and
 * floating shards. The camera orbits and climbs with scroll and leans toward the cursor.
 * three.js is loaded lazily on the client so SSR and first paint stay light.
 */
export default function Scene3D({ reduced }: { reduced: boolean }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};

    import("three").then((THREE) => {
      const el = host.current;
      if (disposed || !el) return;

      let renderer: T.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: "high-performance",
        });
      } catch {
        return; // no WebGL: the CSS backdrop alone still looks fine
      }
      const mobile = window.innerWidth < 768;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.5 : 1.75));
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setClearColor(0x000000, 0);
      el.appendChild(renderer.domElement);
      renderer.domElement.style.opacity = "0";
      renderer.domElement.style.transition = "opacity 1.6s ease";
      requestAnimationFrame(() => (renderer.domElement.style.opacity = "1"));

      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog(0x12161a, 16, 52);
      const camera = new THREE.PerspectiveCamera(
        42,
        window.innerWidth / window.innerHeight,
        0.1,
        120,
      );

      const BRONZE = 0xc89d66;
      const IVORY = 0xf4f1ec;
      const lineMat = (opacity: number, color = BRONZE) =>
        new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });

      // ---------- tower ----------
      const FLOORS = 18,
        W = 4.4,
        D = 4.4,
        FH = 1.05;
      const tower = new THREE.Group();
      scene.add(tower);

      const slabGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(W, 0.12, D));
      const colPts: number[] = [];
      for (const x of [-W / 2, 0, W / 2])
        for (const z of [-D / 2, 0, D / 2]) {
          if (x === 0 && z === 0) continue;
          colPts.push(x, 0, z, x, FH, z);
        }
      const colGeo = new THREE.BufferGeometry().setAttribute(
        "position",
        new THREE.Float32BufferAttribute(colPts, 3),
      );
      const braceA = new THREE.BufferGeometry().setAttribute(
        "position",
        new THREE.Float32BufferAttribute(
          [
            -W / 2,
            0,
            D / 2,
            0,
            FH,
            D / 2,
            0,
            0,
            D / 2,
            -W / 2,
            FH,
            D / 2,
            W / 2,
            0,
            -D / 2,
            W / 2,
            FH,
            0,
            W / 2,
            0,
            0,
            W / 2,
            FH,
            -D / 2,
          ],
          3,
        ),
      );
      const braceB = new THREE.BufferGeometry().setAttribute(
        "position",
        new THREE.Float32BufferAttribute(
          [
            0,
            0,
            D / 2,
            W / 2,
            FH,
            D / 2,
            W / 2,
            0,
            D / 2,
            0,
            FH,
            D / 2,
            -W / 2,
            0,
            0,
            -W / 2,
            FH,
            -D / 2,
            -W / 2,
            0,
            -D / 2,
            -W / 2,
            FH,
            0,
          ],
          3,
        ),
      );
      const glassGeo = new THREE.PlaneGeometry(W, FH * 0.86);

      type Floor = {
        g: T.Group;
        skel: [T.LineBasicMaterial, T.LineBasicMaterial, T.LineBasicMaterial];
        glass: T.MeshBasicMaterial;
        i: number;
      };
      const floors: Floor[] = [];
      for (let i = 0; i < FLOORS; i++) {
        const g = new THREE.Group();
        const slabM = lineMat(0),
          colM = lineMat(0),
          brM = lineMat(0);
        g.add(new THREE.LineSegments(slabGeo, slabM));
        g.add(new THREE.LineSegments(colGeo, colM));
        g.add(new THREE.LineSegments(i % 2 ? braceA : braceB, brM));
        const glass = new THREE.MeshBasicMaterial({
          color: BRONZE,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        for (let k = 0; k < 4; k++) {
          const p = new THREE.Mesh(glassGeo, glass);
          p.rotation.y = (k * Math.PI) / 2;
          p.position.set(
            Math.sin((k * Math.PI) / 2) * (W / 2),
            FH / 2,
            Math.cos((k * Math.PI) / 2) * (D / 2),
          );
          g.add(p);
        }
        tower.add(g);
        floors.push({ g, skel: [slabM, colM, brM], glass, i });
      }
      // roof crown
      const crownM = lineMat(0, IVORY);
      const crown = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.CylinderGeometry(0, 1.6, 2.2, 4, 1)),
        crownM,
      );
      crown.rotation.y = Math.PI / 4;
      tower.add(crown);

      // ---------- crane ----------
      const crane = new THREE.Group();
      crane.position.set(W / 2 + 1.6, 0, -D / 2 - 0.8);
      tower.add(crane);
      const mastM = lineMat(0.55);
      const mast = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(0.45, 1, 0.45)),
        mastM,
      );
      crane.add(mast);
      const mastRungs: number[] = [];
      for (let y = 0; y < 1; y += 0.025)
        mastRungs.push(-0.225, y - 0.5, 0.225, 0.225, y + 0.0125 - 0.5, 0.225);
      const rungs = new THREE.LineSegments(
        new THREE.BufferGeometry().setAttribute(
          "position",
          new THREE.Float32BufferAttribute(mastRungs, 3),
        ),
        lineMat(0.25),
      );
      crane.add(rungs);
      const head = new THREE.Group();
      crane.add(head);
      const jib = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(11, 0.35, 0.35)),
        lineMat(0.7),
      );
      jib.position.x = -3.2;
      head.add(jib);
      const cab = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(0.7, 0.6, 0.7)),
        lineMat(0.8, IVORY),
      );
      cab.position.y = -0.4;
      head.add(cab);
      const apex = new THREE.LineSegments(
        new THREE.BufferGeometry().setAttribute(
          "position",
          new THREE.Float32BufferAttribute(
            [0, 0.2, 0, 0, 1.8, 0, 0, 1.8, 0, -8.6, 0.2, 0, 0, 1.8, 0, 2.2, 0.2, 0],
            3,
          ),
        ),
        lineMat(0.45),
      );
      head.add(apex);
      const counter = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.6, 0.6),
        new THREE.MeshBasicMaterial({ color: BRONZE, transparent: true, opacity: 0.25 }),
      );
      counter.position.set(1.9, -0.2, 0);
      head.add(counter);
      const hookLine = new THREE.Line(
        new THREE.BufferGeometry().setAttribute(
          "position",
          new THREE.Float32BufferAttribute([0, 0, 0, 0, -1, 0], 3),
        ),
        lineMat(0.5, IVORY),
      );
      hookLine.position.x = -6;
      head.add(hookLine);
      const load = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1.4, 0.25, 0.5)),
        lineMat(0.9, IVORY),
      );
      head.add(load);

      // ---------- site: grid floor + boundary rings ----------
      const grid = new THREE.GridHelper(120, 120, BRONZE, BRONZE);
      (grid.material as T.Material).transparent = true;
      (grid.material as T.Material).opacity = 0.09;
      (grid.material as T.Material).depthWrite = false;
      scene.add(grid);
      const rings: T.LineLoop[] = [];
      for (let r = 0; r < 3; r++) {
        const pts: number[] = [];
        const rad = 5 + r * 2.6;
        for (let a = 0; a < 128; a++)
          pts.push(
            Math.cos((a / 128) * Math.PI * 2) * rad,
            0.01,
            Math.sin((a / 128) * Math.PI * 2) * rad,
          );
        const ring = new THREE.LineLoop(
          new THREE.BufferGeometry().setAttribute(
            "position",
            new THREE.Float32BufferAttribute(pts, 3),
          ),
          lineMat(0.25 - r * 0.06),
        );
        scene.add(ring);
        rings.push(ring);
      }

      // ---------- dust ----------
      const N = mobile ? 500 : 1400;
      const dustPos = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        const r = 4 + Math.random() * 26,
          a = Math.random() * Math.PI * 2;
        dustPos.set([Math.cos(a) * r, Math.random() * 30 - 2, Math.sin(a) * r], i * 3);
      }
      const dust = new THREE.Points(
        new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(dustPos, 3)),
        new THREE.PointsMaterial({
          color: BRONZE,
          size: mobile ? 0.07 : 0.055,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      scene.add(dust);

      // ---------- floating shards ----------
      const shards: { m: T.LineSegments; base: T.Vector3; spin: number; ph: number }[] = [];
      const shapes = [
        new THREE.OctahedronGeometry(0.6),
        new THREE.IcosahedronGeometry(0.5),
        new THREE.BoxGeometry(0.7, 0.7, 0.7),
        new THREE.TetrahedronGeometry(0.6),
      ];
      for (let i = 0; i < (mobile ? 7 : 14); i++) {
        const m = new THREE.LineSegments(
          new THREE.EdgesGeometry(shapes[i % shapes.length]),
          lineMat(0.5 + Math.random() * 0.3, i % 3 ? BRONZE : IVORY),
        );
        const a = Math.random() * Math.PI * 2,
          r = 8 + Math.random() * 10;
        const base = new THREE.Vector3(Math.cos(a) * r, 1 + Math.random() * 22, Math.sin(a) * r);
        m.position.copy(base);
        m.scale.setScalar(0.6 + Math.random() * 1.2);
        scene.add(m);
        shards.push({ m, base, spin: 0.2 + Math.random() * 0.5, ph: Math.random() * 10 });
      }

      // ---------- state & loop ----------
      let target = 0,
        s = 0,
        mx = 0,
        my = 0,
        tmx = 0,
        tmy = 0,
        build = 0;
      const readScroll = () => {
        const total = document.documentElement.scrollHeight - window.innerHeight;
        target = total > 0 ? Math.min(1, Math.max(0, window.scrollY / total)) : 0;
      };
      readScroll();
      if (reduced) s = target;
      const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
      const look = new THREE.Vector3();
      const clock = new THREE.Clock();

      const render = () => {
        const t = reduced ? 0 : clock.getElapsedTime();
        const k = reduced ? 1 : 0.055;
        s += (target - s) * k;
        mx += (tmx - mx) * (reduced ? 0 : 0.05);
        my += (tmy - my) * (reduced ? 0 : 0.05);

        // construction progress: start with a few floors, finish at page end
        const goal = 0.22 + s * 0.9;
        build += (goal - build) * (reduced ? 1 : 0.08);
        const done = build * FLOORS;
        for (const f of floors) {
          const a = clamp01(done - f.i);
          const ease = 1 - Math.pow(1 - a, 3);
          f.g.position.y = f.i * FH + (1 - ease) * 2.2;
          f.g.visible = a > 0.001;
          f.skel[0].opacity = ease * 0.95;
          f.skel[1].opacity = ease * 0.75;
          f.skel[2].opacity = ease * 0.35;
          f.glass.opacity =
            clamp01(done - f.i - 2.5) * 0.06 +
            (f.i % 4 === 1
              ? clamp01(done - f.i - 2.5) * 0.05 * (0.6 + 0.4 * Math.sin(t * 1.5 + f.i))
              : 0);
        }
        const top = Math.min(done, FLOORS) * FH;
        crownM.opacity = clamp01(done - FLOORS + 0.6) * 0.9;
        crown.position.y = FLOORS * FH + 1.1;
        const mastH = top + 3.2;
        mast.scale.y = mastH;
        mast.position.y = mastH / 2;
        rungs.scale.y = mastH;
        rungs.position.y = mastH / 2;
        head.position.y = mastH + 0.2;
        head.rotation.y = 0.9 + Math.sin(t * 0.18) * 0.9 + s * 2.4;
        const drop = 2 + (Math.sin(t * 0.5) * 0.5 + 0.5) * Math.max(1, top * 0.35);
        hookLine.scale.y = drop;
        load.position.set(-6, -drop - 0.15, 0);
        load.rotation.y = t * 0.4;

        rings.forEach((r, i) => {
          r.rotation.y = t * (0.04 + i * 0.03) * (i % 2 ? -1 : 1);
        });
        dust.rotation.y = t * 0.015 + s * 0.6;
        dust.position.y = -s * 6;
        for (const sh of shards) {
          sh.m.rotation.x = t * sh.spin;
          sh.m.rotation.y = t * sh.spin * 0.7;
          sh.m.position.y = sh.base.y + Math.sin(t * 0.6 + sh.ph) * 0.6 - s * 4;
        }

        // camera: orbit + climb with scroll, lean to cursor
        const ang = 0.75 + s * Math.PI * 1.25 + mx * 0.35;
        const rad = (mobile ? 22 : 17) - s * 2.5;
        const camY = 2.4 + s * 16 + -my * 2;
        camera.position.set(Math.sin(ang) * rad, camY, Math.cos(ang) * rad);
        look.set(0, 3.2 + s * 13, 0);
        camera.lookAt(look);
        // push the tower to the right on wide screens, centre it as the page goes on
        const w = window.innerWidth,
          h = window.innerHeight;
        if (w >= 1024) camera.setViewOffset(w, h, -w * 0.2 * (1 - clamp01(s * 4)), 0, w, h);
        else camera.clearViewOffset();

        renderer.render(scene, camera);
      };

      let raf = 0;
      const loop = () => {
        raf = requestAnimationFrame(loop);
        if (!document.hidden) render();
      };
      const onScroll = () => {
        readScroll();
        if (reduced) render();
      };
      const onMove = (e: PointerEvent) => {
        tmx = e.clientX / window.innerWidth - 0.5;
        tmy = e.clientY / window.innerHeight - 0.5;
      };
      const onResize = () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        readScroll();
        if (reduced) render();
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("resize", onResize);
      if (reduced) render();
      else loop();

      cleanup = () => {
        cancelAnimationFrame(raf);
        window.removeEventListener("scroll", onScroll);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("resize", onResize);
        scene.traverse((o) => {
          const m = o as T.Mesh;
          m.geometry?.dispose();
          const mat = m.material as T.Material | T.Material[] | undefined;
          (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
        });
        renderer.dispose();
        renderer.domElement.remove();
      };
    });

    return () => {
      disposed = true;
      cleanup();
    };
  }, [reduced]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0">
      <div ref={host} className="absolute inset-0" />
      {/* vignette keeps foreground text readable over the scene */}
      <div className="scene-vignette absolute inset-0" />
    </div>
  );
}
