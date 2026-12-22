"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { sites } from "@/data/fossils";
import { ICE_SHEET_COLS, ICE_TILES, ICE_TILE_SIZE, PRESENT_ICE, iceState } from "@/data/ice";
import { migrations } from "@/data/migrations";
import { APE_ANCESTOR, FINDS, regionLayers } from "@/data/ranges";
import { SHOTS, shotIndexForKa } from "@/data/story";
import { taxa } from "@/data/taxa";
import { seaLevel } from "@/lib/climate";
import { formatKa } from "@/lib/format";
import { latLonToVec3, routePath, vec3ToLatLon } from "@/lib/geo";
import {
  ATMO_FRAG,
  ATMO_VERT,
  GLOBE_FRAG,
  GLOBE_VERT,
  MAX_REGIONS,
  ROUTE_FRAG,
  ROUTE_VERT,
  SITE_FRAG,
  SITE_VERT,
  WALKER_FRAG,
  WALKER_VERT,
} from "@/lib/globe/shaders";
import { taxonGlow } from "@/lib/palette";
import { stretch, type RegionField } from "@/lib/regions";
import { kaToX } from "@/lib/timeScale";
import { timeStore } from "@/lib/timeStore";

const taxonById = Object.fromEntries(taxa.map((t) => [t.id, t]));
const APE_TINT = "#e9e0c8";

/** A colour as plain display-space numbers; the shaders do no conversion. */
function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function loadTexture(url: string, opts: { mips?: boolean; aniso?: number }): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = THREE.NoColorSpace;
        t.wrapS = THREE.RepeatWrapping;
        t.generateMipmaps = !!opts.mips;
        t.minFilter = opts.mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
        t.anisotropy = opts.aniso ?? 1;
        resolve(t);
      },
      undefined,
      reject,
    );
  });
}

async function pixels(url: string): Promise<ImageData> {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0);
  bmp.close();
  return g.getImageData(0, 0, c.width, c.height);
}

/** Cuts the sheet of ice maps into the layers of one array texture. */
function iceArray(img: ImageData): THREE.DataArrayTexture {
  const [w, h] = ICE_TILE_SIZE;
  const out = new Uint8Array(w * h * ICE_TILES.length);
  ICE_TILES.forEach((_, i) => {
    const x0 = (i % ICE_SHEET_COLS) * w;
    const y0 = Math.floor(i / ICE_SHEET_COLS) * h;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        // Array textures count rows from the bottom.
        out[(i * h + (h - 1 - y)) * w + x] = img.data[((y0 + y) * img.width + x0 + x) * 4];
  });
  const t = new THREE.DataArrayTexture(out, w, h, ICE_TILES.length);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

function regionArray(f: RegionField, layers: number): THREE.DataArrayTexture {
  const { width: w, height: h, data } = f;
  const out = new Uint8Array(data.length);
  const row = w * 4;
  for (let l = 0; l < layers; l++)
    for (let y = 0; y < h; y++) {
      const src = (l * h + y) * row;
      out.set(data.subarray(src, src + row), (l * h + (h - 1 - y)) * row);
    }
  const t = new THREE.DataArrayTexture(out, w, h, layers);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

export interface GlobeApi {
  zoomBy: (factor: number) => void;
  recenter: () => void;
}

export interface GlobeProps {
  /** Emphasise one taxon; others dim. */
  highlight: string | null;
  /** The globe is centred on this element and sized to it, but may draw past its edges. */
  anchor: RefObject<HTMLElement | null>;
  apiRef?: RefObject<GlobeApi | null>;
  showRegions: boolean;
  showRoutes: boolean;
  onPickTaxon: (id: string) => void;
}

export default function Globe({ highlight, anchor, apiRef, showRegions, showRoutes, onPickTaxon }: GlobeProps) {
  const mount = useRef<HTMLDivElement>(null);
  const labelLayer = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const live = useRef({ highlight, onPickTaxon, showRegions, showRoutes });
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    live.current = { highlight, onPickTaxon, showRegions, showRoutes };
  }, [highlight, onPickTaxon, showRegions, showRoutes]);

  useEffect(() => {
    const el = mount.current;
    const layer = labelLayer.current;
    const tipEl = tip.current;
    if (!el || !layer || !tipEl) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      // No WebGL: show the text fallback on the next tick.
      queueMicrotask(() => setFailed(true));
      return;
    }
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = window.innerWidth < 700;
    let dpr = Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(dpr);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    const BASE = 4.1;
    camera.position.copy(latLonToVec3(SHOTS[0].at[0], SHOTS[0].at[1] - 50).multiplyScalar(BASE * 1.25));

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minPolarAngle = 0.2;
    controls.maxPolarAngle = Math.PI - 0.2;
    // The canvas is wider and taller than the globe. A swipe that starts on the
    // globe spins it; one that starts beside it scrolls the page (see onTouch).
    renderer.domElement.style.touchAction = "pan-y";

    // ---------------------------------------------------------------- globe
    const blank = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1);
    blank.needsUpdate = true;
    const globeMat = new THREE.ShaderMaterial({
      uniforms: {
        uLand: { value: null },
        uHeight: { value: null },
        uShore: { value: null },
        uIce: { value: null },
        uIceState: { value: new THREE.Vector4(PRESENT_ICE, PRESENT_ICE, 0, 0) },
        uGreenland: { value: 0 },
        uPresentIce: { value: PRESENT_ICE },
        uDrop: { value: 0 },
        uCold: { value: 0 },
        uTime: { value: 0 },
        uHasRegions: { value: 0 },
        uRegion: { value: blank },
        uCount: { value: 0 },
        uInfo: { value: Array.from({ length: MAX_REGIONS }, () => new THREE.Vector4()) },
        uTint: { value: Array.from({ length: MAX_REGIONS }, () => new THREE.Vector3()) },
        uSpan: { value: new Float32Array(MAX_REGIONS) },
      },
      vertexShader: GLOBE_VERT,
      fragmentShader: GLOBE_FRAG,
    });
    const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 112), globeMat);
    globe.visible = false;
    scene.add(globe);
    const atmo = new THREE.Mesh(
      new THREE.SphereGeometry(1.17, 96, 64),
      new THREE.ShaderMaterial({
        vertexShader: ATMO_VERT,
        fragmentShader: ATMO_FRAG,
        side: THREE.BackSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        transparent: true,
        depthWrite: false,
      }),
    );
    scene.add(atmo);

    let disposed = false;
    const owned: THREE.Texture[] = [blank];
    const keep = <T extends THREE.Texture>(t: T) => {
      if (disposed) t.dispose();
      else owned.push(t);
      return t;
    };
    Promise.all([
      loadTexture(small ? "/geo/land-sm.webp" : "/geo/land.webp", { mips: true, aniso: 8 }),
      loadTexture("/geo/height.webp", { mips: true }),
      loadTexture("/geo/shore.png", { mips: true, aniso: 4 }),
      pixels("/geo/ice.png"),
    ])
      .then(([land, height, shore, ice]) => {
        if (disposed) return;
        globeMat.uniforms.uLand.value = keep(land);
        globeMat.uniforms.uHeight.value = keep(height);
        globeMat.uniforms.uShore.value = keep(shore);
        globeMat.uniforms.uIce.value = keep(iceArray(ice));
        globe.visible = true;
        setReady(true);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });

    // -------------------------------------------------------------- regions
    const layers = regionLayers();
    const spans = layers.map((l) => ({ ...stretch(l), x1: kaToX(l.end, 1), end: l.end, start: l.start }));
    const tints = layers.map((l) => rgb(l.taxonId === APE_ANCESTOR ? APE_TINT : taxonGlow(l.taxonId)));
    let field: RegionField | null = null;
    let regionsAt = 0;
    const worker = new Worker(new URL("../lib/regions.worker.ts", import.meta.url));
    worker.onmessage = (e: MessageEvent<RegionField>) => {
      worker.terminate();
      if (disposed) return;
      field = e.data;
      globeMat.uniforms.uRegion.value = keep(regionArray(field, layers.length));
      regionsAt = performance.now();
    };
    pixels("/geo/terrain-cost.png")
      .then((img) => {
        if (disposed) return;
        worker.postMessage({
          layers,
          terrain: img.data,
          tw: img.width,
          th: img.height,
          width: small ? 512 : 720,
          height: small ? 256 : 360,
        });
      })
      .catch(() => worker.terminate());

    // --------------------------------------------------------------- routes
    const res = new THREE.Vector2(1, 1);
    const routes = migrations.map((m) => {
      const path = routePath(m.path, m.sea);
      const n = path.points.length;
      const pos = new Float32Array(n * 6);
      const prev = new Float32Array(n * 6);
      const next = new Float32Array(n * 6);
      const side = new Float32Array(n * 2);
      const km = new Float32Array(n * 2);
      const sea = new Float32Array(n * 2);
      const idx: number[] = [];
      const R = 1.0045;
      for (let i = 0; i < n; i++) {
        const p = path.points[i];
        const a = path.points[Math.max(0, i - 1)];
        const b = path.points[Math.min(n - 1, i + 1)];
        for (let s = 0; s < 2; s++) {
          const o = (i * 2 + s) * 3;
          pos.set([p.x * R, p.y * R, p.z * R], o);
          prev.set([a.x * R, a.y * R, a.z * R], o);
          next.set([b.x * R, b.y * R, b.z * R], o);
          side[i * 2 + s] = s ? 1 : -1;
          km[i * 2 + s] = path.km[i];
          sea[i * 2 + s] = path.sea[i];
        }
        if (i < n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("aPrev", new THREE.BufferAttribute(prev, 3));
      geo.setAttribute("aNext", new THREE.BufferAttribute(next, 3));
      geo.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
      geo.setAttribute("aKm", new THREE.BufferAttribute(km, 1));
      geo.setAttribute("aSea", new THREE.BufferAttribute(sea, 1));
      geo.setIndex(idx);
      const color = rgb(taxonGlow(m.taxonId));
      const firm = m.status === "settled" || m.status === "strong";
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uRes: { value: res },
          uColor: { value: new THREE.Vector3(...color) },
          uHead: { value: 0 },
          uLen: { value: path.length },
          uOpacity: { value: 1 },
          uTime: { value: 0 },
          uHalf: { value: 10 },
          uCore: { value: 1.6 },
          uLive: { value: 0 },
          uArrow: { value: 11 },
          uKmPx: { value: 21 },
          uHalo: { value: firm ? 0.3 : 0.44 },
        },
        vertexShader: ROUTE_VERT,
        fragmentShader: ROUTE_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      scene.add(mesh);
      const end = taxonById[m.taxonId]?.rangeEndKa ?? 0;
      return { m, path, mesh, mat, color, firm, x0: kaToX(m.startKa, 1), x1: kaToX(m.endKa, 1), xGone: kaToX(end, 1), end };
    });

    // Travellers: a few dozen points per moving route, laid out afresh each frame.
    const PER = 30;
    const MAXW = PER * 6;
    const wPos = new THREE.BufferAttribute(new Float32Array(MAXW * 3), 3);
    const wCol = new THREE.BufferAttribute(new Float32Array(MAXW * 3), 3);
    const wSize = new THREE.BufferAttribute(new Float32Array(MAXW), 1);
    const wAlpha = new THREE.BufferAttribute(new Float32Array(MAXW), 1);
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute("position", wPos);
    wGeo.setAttribute("color", wCol);
    wGeo.setAttribute("aSize", wSize);
    wGeo.setAttribute("aAlpha", wAlpha);
    const wMat = new THREE.ShaderMaterial({
      uniforms: { uDpr: { value: dpr } },
      vertexShader: WALKER_VERT,
      fragmentShader: WALKER_FRAG,
      transparent: true,
      depthWrite: false,
    });
    const walkers = new THREE.Points(wGeo, wMat);
    walkers.frustumCulled = false;
    walkers.renderOrder = 3;
    scene.add(walkers);

    // ------------------------------------------------------ sites and finds
    interface Spot {
      name: string;
      taxonIds: string[];
      from: number;
      to: number;
      pos: THREE.Vector3;
      major: boolean;
      label: HTMLButtonElement | null;
      taxonId: string;
      x0: number;
      shown: boolean;
    }
    const spots: Spot[] = [
      ...FINDS.map((f): Spot => ({
        name: f.name, taxonIds: [f.taxonId], from: f.from, to: f.to, pos: latLonToVec3(f.lat, f.lon, 1.006),
        major: false, label: null, taxonId: f.taxonId, x0: kaToX(f.from, 1), shown: false,
      })),
      ...sites.map((s): Spot => {
        const label = document.createElement("button");
        label.type = "button";
        label.className = "globe-label";
        label.textContent = s.name;
        layer.appendChild(label);
        const spot: Spot = {
          name: s.name, taxonIds: s.taxonIds, from: s.ka[0], to: s.ka[1], pos: latLonToVec3(s.lat, s.lon, 1.007),
          major: true, label, taxonId: s.taxonIds[0], x0: kaToX(s.ka[0], 1), shown: false,
        };
        label.addEventListener("click", () => live.current.onPickTaxon(spot.taxonId));
        return spot;
      }),
    ];
    const ns = spots.length;
    const sCol = new THREE.BufferAttribute(new Float32Array(ns * 3), 3);
    const sSize = new THREE.BufferAttribute(new Float32Array(ns), 1);
    const sAlpha = new THREE.BufferAttribute(new Float32Array(ns), 1);
    const sRing = new THREE.BufferAttribute(new Float32Array(ns), 1);
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(spots.flatMap((s) => s.pos.toArray())), 3));
    sGeo.setAttribute("color", sCol);
    sGeo.setAttribute("aSize", sSize);
    sGeo.setAttribute("aAlpha", sAlpha);
    sGeo.setAttribute("aRing", sRing);
    sGeo.setAttribute("aPhase", new THREE.BufferAttribute(new Float32Array(spots.map((_, i) => (i * 0.618) % 1)), 1));
    const sMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uDpr: { value: dpr } },
      vertexShader: SITE_VERT,
      fragmentShader: SITE_FRAG,
      transparent: true,
      depthWrite: false,
    });
    const sitePoints = new THREE.Points(sGeo, sMat);
    sitePoints.frustumCulled = false;
    sitePoints.renderOrder = 4;
    scene.add(sitePoints);

    // --------------------------------------------------------------- layout
    let W = 1;
    let H = 1;
    let kmPx = 21;
    let globeRadius = 300;
    let bottomEdge = 1e4;
    let leftEdge = 0; // labels stay clear of the text column
    const resize = () => {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const a = (anchor.current ?? el).getBoundingClientRect();
      W = box.width;
      H = box.height;
      renderer.setSize(W, H);
      renderer.getDrawingBufferSize(res);
      res.divideScalar(dpr);
      const radius = Math.min(a.width, a.height) * 0.47;
      globeRadius = radius;
      bottomEdge = a.bottom - box.top - 56;
      // Choose the field of view that gives the globe this radius at the base distance.
      const tanFov = ((H / 2) * Math.tan(Math.asin(1 / BASE))) / radius;
      camera.aspect = W / H;
      camera.fov = (2 * Math.atan(tanFov) * 180) / Math.PI;
      const cx = a.left - box.left + a.width / 2;
      const cy = a.top - box.top + a.height / 2;
      camera.setViewOffset(W, H, W / 2 - cx, H / 2 - cy, W, H);
      camera.updateProjectionMatrix();
      leftEdge = a.left - box.left > 80 ? a.left - box.left - 20 : 0;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    if (anchor.current) ro.observe(anchor.current);
    resize();

    // --------------------------------------------------------------- camera
    let shot = -1;
    let userZoom = 1;
    let holdUntil = 0; // the visitor has the globe until this moment
    let dragging = false;
    let speed = 0;
    let dist = BASE * 1.25;
    const target = new THREE.Vector3();
    let flying = true;
    controls.addEventListener("start", () => {
      dragging = true;
      flying = false;
      speed = 0;
    });
    controls.addEventListener("end", () => {
      dragging = false;
      holdUntil = performance.now() + 7000;
    });
    const zoomBy = (f: number) => {
      userZoom = Math.min(2.6, Math.max(0.8, userZoom * f));
    };
    if (apiRef)
      apiRef.current = {
        zoomBy,
        recenter: () => {
          userZoom = 1;
          holdUntil = 0;
          flying = true;
        },
      };
    const onWheel = (e: WheelEvent) => {
      // Plain scrolling belongs to the page.
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * 0.004));
    };
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    // ---------------------------------------------------------------- hover
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const ball = new THREE.Sphere(new THREE.Vector3(), 1);
    const hit = new THREE.Vector3();
    const mouse = { x: 0, y: 0, over: false, down: [0, 0] as [number, number] };
    const regionsAtPoint = (lat: number, lon: number, x: number, ka: number): string[] => {
      if (!field || !live.current.showRegions) return [];
      const px = Math.min(field.width - 1, Math.floor(((lon + 180) / 360) * field.width));
      const py = Math.min(field.height - 1, Math.floor(((90 - lat) / 180) * field.height));
      const out: string[] = [];
      layers.forEach((l, i) => {
        if (ka > l.start || ka < l.end) return;
        const o = ((i * field!.height + py) * field!.width + px) * 4;
        const d = field!.data;
        const now = (x - spans[i].a) / spans[i].span;
        if (d[o] > 44 && now > d[o + 1] / 255) out.push(l.taxonId);
      });
      return out;
    };
    /** What is under the pointer: a dated spot first, then regions. */
    const probe = () => {
      const ka = timeStore.ka;
      ndc.set((mouse.x / W) * 2 - 1, -(mouse.y / H) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const on = ray.ray.intersectSphere(ball, hit);
      if (!on) return null;
      let best: Spot | null = null;
      let bd = 13;
      const v = new THREE.Vector3();
      for (const s of spots) {
        if (!s.shown || s.pos.dot(camera.position) < 0) continue;
        v.copy(s.pos).project(camera);
        const d = Math.hypot((v.x * 0.5 + 0.5) * W - mouse.x, (-v.y * 0.5 + 0.5) * H - mouse.y);
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
      if (best) return { spot: best as Spot, taxa: [best.taxonId] };
      const [lat, lon] = vec3ToLatLon(hit);
      return { spot: null, taxa: regionsAtPoint(lat, lon, kaToX(ka, 1), ka) };
    };
    /** Is this point of the window on the globe itself? */
    const onGlobe = (clientX: number, clientY: number) => {
      const b = el.getBoundingClientRect();
      ndc.set(((clientX - b.left) / W) * 2 - 1, -((clientY - b.top) / H) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      return ray.ray.intersectsSphere(ball);
    };
    // Runs before the controls see the press.
    const gate = (e: PointerEvent) => {
      if (e.isPrimary) controls.enabled = e.pointerType === "mouse" || onGlobe(e.clientX, e.clientY);
    };
    let pinch = 0;
    const spread = (e: TouchEvent) =>
      Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const onTouch = (e: TouchEvent) => {
      // Cancelling the touch keeps the page still for the whole gesture.
      if (e.cancelable && onGlobe(e.touches[0].clientX, e.touches[0].clientY)) e.preventDefault();
      pinch = e.touches.length === 2 ? spread(e) : 0;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2 || !controls.enabled) return;
      const now = spread(e);
      zoomBy(now / pinch);
      pinch = now;
    };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
      mouse.over = e.pointerType === "mouse";
    };
    const onLeave = () => {
      mouse.over = false;
    };
    const onDown = (e: PointerEvent) => {
      onMove(e);
      mouse.down = [e.clientX, e.clientY];
    };
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - mouse.down[0], e.clientY - mouse.down[1]) > 5) return;
      onMove(e);
      const id = probe()?.taxa.find((t) => t !== APE_ANCESTOR);
      if (id) live.current.onPickTaxon(id);
    };
    const canvas = renderer.domElement;
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    el.addEventListener("pointerdown", gate, true);
    canvas.addEventListener("touchstart", onTouch, { passive: false });
    canvas.addEventListener("touchmove", onTouchMove, { passive: true });
    let tipKey = "";
    const drawTip = () => {
      const got = mouse.over && !dragging ? probe() : null;
      const key = got ? `${got.spot?.name ?? ""}|${got.taxa.join()}` : "";
      canvas.style.cursor = dragging ? "grabbing" : got?.taxa.some((t) => t !== APE_ANCESTOR) ? "pointer" : "grab";
      if (key !== tipKey) {
        tipKey = key;
        tipEl.replaceChildren();
        if (got && (got.spot || got.taxa.length)) {
          if (got.spot) {
            const b = document.createElement("b");
            b.textContent = got.spot.name;
            const age = document.createElement("small");
            age.textContent =
              got.spot.to === 0 ? `from ${formatKa(got.spot.from)}` : `${formatKa(got.spot.from)} – ${formatKa(got.spot.to)}`;
            tipEl.append(b, age);
          }
          for (const id of got.taxa) {
            const row = document.createElement("span");
            const dot = document.createElement("i");
            dot.style.background = id === APE_ANCESTOR ? APE_TINT : taxonGlow(id);
            row.append(dot, id === APE_ANCESTOR ? "African apes, our ancestors among them" : taxonById[id].name);
            tipEl.append(row);
          }
          tipEl.style.opacity = "1";
        } else tipEl.style.opacity = "0";
      }
      if (key) {
        const flip = mouse.x > W - 230;
        tipEl.style.transform = `translate(${mouse.x + (flip ? -14 : 16)}px, ${mouse.y + 14}px) translateX(${flip ? "-100%" : "0"})`;
      }
    };

    // ---------------------------------------------------------------- frame
    const tmp = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    const across = new THREE.Vector3();
    let raf = 0;
    let lastNow = performance.now();
    let time = 0;
    let slow = 0;
    let fast = 0;
    let onScreen = true;
    const io = new IntersectionObserver(([e]) => (onScreen = e.isIntersecting));
    io.observe(el);

    const moveCamera = (now: number, dt: number, ka: number) => {
      const next = shotIndexForKa(ka);
      if (next !== shot) {
        shot = next;
        flying = true;
      }
      const s = SHOTS[shot];
      const wantDist = BASE / (s.zoom * userZoom);
      dist += (Math.max(1.55, wantDist) - dist) * (still ? 1 : 1 - Math.exp(-dt * 2.2));
      camDir.copy(camera.position).normalize();
      if (flying && !dragging && now > holdUntil) {
        target.copy(latLonToVec3(s.at[0], s.at[1]));
        const ang = camDir.angleTo(target);
        if (ang < 0.004) {
          flying = false;
          speed = 0;
        } else {
          // Ease in, cruise, ease out.
          speed += (Math.min(ang * 1.5, 1.25) - speed) * (1 - Math.exp(-dt * 3.2));
          const step = still ? 1 : Math.min(1, (speed * dt) / ang);
          across.crossVectors(camDir, target);
          if (across.lengthSq() < 1e-8) across.set(0, 1, 0);
          camDir.applyAxisAngle(across.normalize(), ang * step);
        }
      }
      camera.position.copy(camDir).multiplyScalar(dist);
      controls.update();
      camDir.copy(camera.position).normalize();
      // The middle of the globe is nearer than its outline, so it is drawn larger.
      // Turn by the same amount for a swipe of one globe-width at any size, and more finely when zoomed in.
      controls.rotateSpeed = ((1.7 * H) / (2 * Math.PI * globeRadius)) * Math.min(1, (dist - 1) / (BASE / 1.12 - 1));
      kmPx = (6371 * (dist - 1)) / (globeRadius * Math.sqrt(BASE * BASE - 1));
    };

    const drawRegions = (ka: number, x: number, hl: string | null, now: number) => {
      const u = globeMat.uniforms;
      u.uHasRegions.value = field && live.current.showRegions ? 1 : 0;
      if (!field) return;
      const appear = still ? 1 : clamp01((now - regionsAt) / 900);
      let n = 0;
      for (let i = 0; i < layers.length && n < MAX_REGIONS; i++) {
        const sp = spans[i];
        if (x < sp.a) continue;
        const gone = sp.end === 0 ? 1 : 1 - smooth(0, 0.022, x - sp.x1);
        if (gone <= 0) continue;
        const id = layers[i].taxonId;
        const dim = hl && hl !== id ? 0.16 : 1;
        u.uInfo.value[n].set(i, (x - sp.a) / sp.span, gone * dim * appear, id === APE_ANCESTOR ? -1 : hl === id ? 1.5 : 1);
        u.uTint.value[n].set(...tints[i]);
        u.uSpan.value[n] = sp.span;
        n++;
      }
      u.uCount.value = n;
    };

    const drawRoutes = (x: number, hl: string | null) => {
      let w = 0;
      for (const r of routes) {
        const raw = (x - r.x0) / Math.max(1e-6, r.x1 - r.x0);
        const show = raw > 0 && live.current.showRoutes;
        r.mesh.visible = show;
        if (!show) continue;
        const p = Math.min(1, raw);
        const moving = p < 1;
        const since = clamp01((x - r.x1) / 0.09);
        const gone = r.end > 0 ? smooth(0, 0.03, x - r.xGone) : 0;
        const dim = hl ? (hl === r.m.taxonId ? 1 : 0.14) : 1;
        const u = r.mat.uniforms;
        const base = moving ? 1 : 0.92 - 0.55 * since;
        u.uOpacity.value = base * (1 - 0.72 * gone) * dim * (r.firm ? 1 : 0.86);
        u.uHead.value = p * r.path.length;
        u.uArrow.value = moving ? 13 : 11 - 3 * since;
        u.uKmPx.value = kmPx;
        u.uLive.value = moving ? 1 : Math.max(0, 1 - since * 6);
        u.uTime.value = gone > 0.5 ? 0 : time;
        u.uCore.value = moving ? 1.9 : 1.75 - 0.75 * since;
        u.uHalf.value = moving ? 11 : 11 - 4 * since;
        if (!moving || w + PER > MAXW || dim < 1) continue;
        const pts = r.path.points;
        const headAt = p * (pts.length - 1);
        for (let k = 0; k < PER; k++) {
          const seed = (k * 0.6180339) % 1;
          const lane = ((k * 0.7548776) % 1) * 2 - 1;
          // Each traveller walks the last stretch of road, over and over.
          const s = (seed + time * (0.035 + 0.02 * ((k * 0.37) % 1))) % 1;
          const reachKm = Math.min(2600, p * r.path.length);
          const at = Math.max(0, headAt - (1 - s) * (reachKm / r.path.length) * (pts.length - 1));
          const i0 = Math.min(pts.length - 2, Math.floor(at));
          const q = pts[i0];
          const q1 = pts[i0 + 1];
          tmp.copy(q).lerp(q1, at - i0);
          across.copy(q1).sub(q).cross(tmp).normalize();
          const wander = lane * 0.017 + 0.004 * Math.sin(time * 1.3 + k * 2.1);
          tmp.addScaledVector(across, wander).normalize().multiplyScalar(1.006);
          wPos.setXYZ(w, tmp.x, tmp.y, tmp.z);
          wCol.setXYZ(w, r.color[0], r.color[1], r.color[2]);
          wSize.setX(w, 4.2 + 2.2 * seed);
          wAlpha.setX(w, smooth(0, 0.25, s) * smooth(1, 0.94, s) * 0.95);
          w++;
        }
      }
      wGeo.setDrawRange(0, w);
      wPos.needsUpdate = wCol.needsUpdate = wSize.needsUpdate = wAlpha.needsUpdate = true;
    };

    const drawSites = (ka: number, x: number, hl: string | null) => {
      const placed: [number, number, number][] = [];
      for (let i = 0; i < ns; i++) {
        const s = spots[i];
        const seen = ka <= s.from;
        const active = seen && ka >= s.to;
        s.shown = active || (seen && s.major);
        const alive = s.taxonIds.find((id) => {
          const tx = taxonById[id];
          return tx && ka <= tx.rangeStartKa && ka >= tx.rangeEndKa;
        });
        s.taxonId = alive ?? s.taxonIds[0];
        const dim = hl && !s.taxonIds.includes(hl) ? 0.25 : 1;
        const c = active ? rgb(taxonGlow(s.taxonId)) : ([0.8, 0.92, 0.86] as const);
        // A short pop when a site first lights up.
        const pop = active ? 1 + 0.9 * (1 - smooth(0, 0.012, x - s.x0)) : 1;
        sCol.setXYZ(i, c[0], c[1], c[2]);
        sSize.setX(i, (s.major ? (active ? 4.4 : 2) : 2.5) * pop);
        sAlpha.setX(i, !s.shown ? 0 : (active ? (s.major ? 1 : 0.92) : 0.4) * dim);
        sRing.setX(i, active && s.major && dim === 1 ? 1 : 0);
        if (!s.label) continue;
        let on = false;
        if (active && dim === 1 && s.pos.dot(camDir) > 0.42) {
          tmp.copy(s.pos).project(camera);
          const px = (tmp.x * 0.5 + 0.5) * W;
          const py = (-tmp.y * 0.5 + 0.5) * H;
          const wide = s.name.length * 6.2 + 26;
          const clash =
            px < leftEdge ||
            px + wide > W - 8 ||
            py < 44 ||
            py > bottomEdge ||
            placed.some(([ax, ay, aw]) => px < ax + aw && ax < px + wide && Math.abs(ay - py) < 24);
          if (!clash) {
            placed.push([px, py, wide]);
            on = true;
            s.label.style.transform = `translate(${px + 11}px, ${py - 11}px)`;
            s.label.style.setProperty("--c", taxonGlow(s.taxonId));
          }
        }
        s.label.style.opacity = on ? "1" : "0";
        s.label.style.pointerEvents = on ? "auto" : "none";
      }
      sCol.needsUpdate = sSize.needsUpdate = sAlpha.needsUpdate = sRing.needsUpdate = true;
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const gap = now - lastNow;
      const dt = Math.min(0.1, gap / 1000);
      lastNow = now;
      if (!onScreen || document.hidden) return;
      if (!still) time += dt;
      const ka = timeStore.ka;
      const x = kaToX(ka, 1);
      const hl = live.current.highlight;
      const u = globeMat.uniforms;
      const drop = Math.max(0, -seaLevel(ka));
      const ice = iceState(ka, drop);
      u.uDrop.value = drop;
      u.uCold.value = ice.cold;
      u.uGreenland.value = ice.greenland;
      u.uIceState.value.set(ice.a, ice.b, ice.mix, ice.retreat);
      u.uTime.value = time;
      sMat.uniforms.uTime.value = time;

      moveCamera(now, dt, ka);
      drawRegions(ka, x, hl, now);
      drawRoutes(x, hl);
      drawSites(ka, x, hl);
      drawTip();
      renderer.render(scene, camera);

      // Give up sharpness before smoothness on slower graphics.
      if (globe.visible && gap < 400) {
        if (gap > 30) slow++;
        else fast++;
        if (slow + fast > 90) {
          if (slow > 60 && dpr > 1) {
            dpr = Math.max(1, dpr - 0.35);
            renderer.setPixelRatio(dpr);
            wMat.uniforms.uDpr.value = sMat.uniforms.uDpr.value = dpr;
            resize();
          }
          slow = fast = 0;
        }
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      worker.terminate();
      ro.disconnect();
      io.disconnect();
      controls.dispose();
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointerdown", gate, true);
      canvas.removeEventListener("touchstart", onTouch);
      canvas.removeEventListener("touchmove", onTouchMove);
      if (apiRef) apiRef.current = null;
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose?.();
        (mesh.material as THREE.Material | undefined)?.dispose?.();
      });
      owned.forEach((t) => t.dispose());
      renderer.dispose();
      canvas.remove();
      layer.replaceChildren();
      tipEl.replaceChildren();
    };
  }, [anchor, apiRef]);

  return (
    <div className="absolute inset-0 select-none">
      <div
        ref={mount}
        className={`absolute inset-0 transition-opacity duration-1000 ${ready ? "opacity-100" : "opacity-0"}`}
        aria-label="Interactive globe showing fossil sites, species regions, ice sheets and dispersal routes"
        role="img"
      />
      <div ref={labelLayer} className="pointer-events-none absolute inset-0 overflow-hidden" />
      <div ref={tip} className="globe-tip" aria-hidden />
      {failed ? (
        <p className="absolute inset-0 grid place-items-center px-8 text-center text-sm text-white/70">
          The 3D globe needs WebGL, which this browser has switched off.
        </p>
      ) : null}
    </div>
  );
}
