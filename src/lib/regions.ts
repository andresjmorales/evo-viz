import type { RegionLayer } from "@/data/ranges";
import { kaToX } from "./timeScale";

/**
 * Spreads each species' region overland from its dated evidence.
 *
 * The grid is equirectangular. For every seed a shortest-path search runs
 * outward across land until it has used up the seed's reach. Each cell then
 * keeps four numbers, packed as RGBA bytes:
 *
 *   R  how well inside the region it is (0 = never reached, 255 = at a seed)
 *   G  when the region first gets there
 *   B  when the evidence that covers it runs out
 *   A  the same as R, but counting dated finds only
 *
 * G and B are positions on the site's time axis, stretched over the species'
 * own span so eight bits are enough.
 */
export interface RegionField {
  width: number;
  height: number;
  /** layers × height × width × 4 bytes. */
  data: Uint8Array;
}

const KM_PER_DEG = 111.2;
/** Travel is slowed or stopped here: [latMin, latMax, lonMin, lonMax, cost]. */
const PLACES: [number, number, number, number, number][] = [
  [17, 30, -15, 33, 1.7], // Sahara
  [35.4, 36.3, -7, -4.4, Infinity], // Strait of Gibraltar
  [-9.6, -7.9, 115.5, 116, Infinity], // Lombok Strait
  [11.9, 13.4, 42.9, 43.5, Infinity], // Bab-el-Mandeb
  [65, 67, -171, -167.5, 2.5], // Bering Strait
];

/** Steps to the neighbours, knight's moves included, so equal distances come out round. */
const MOVES: [number, number][] = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
  [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2],
];

export function stretch(layer: { start: number; end: number }) {
  const a = kaToX(layer.start, 1);
  const b = kaToX(layer.end, 1);
  // Room either side, so a region can grow in and fade out.
  return { a: a - 0.012, span: Math.max(0.02, b - a) + 0.036 };
}

/** `terrain` holds one RGB(A) pixel per half degree; see scripts/build-globe.py. */
export function buildRegions(
  layers: RegionLayer[],
  terrain: Uint8ClampedArray,
  tw: number,
  th: number,
  width: number,
  height: number,
): RegionField {
  const n = tw * th;
  const cost = new Float32Array(n);
  for (let y = 0; y < th; y++) {
    const lat = 90 - ((y + 0.5) / th) * 180;
    for (let x = 0; x < tw; x++) {
      const i = y * tw + x;
      const land = terrain[i * 4] / 255;
      const elev = terrain[i * 4 + 1] * 25;
      const depth = terrain[i * 4 + 2];
      let c = land > 0.35 ? 1 : depth < 95 ? 1.3 : Infinity;
      if (elev > 3200) c *= 2.2;
      if (elev > 4600) c *= 1.8;
      if (Math.abs(lat) > 60) c *= 1.6;
      const lon = ((x + 0.5) / tw) * 360 - 180;
      for (const p of PLACES) if (lat > p[0] && lat < p[1] && lon > p[2] && lon < p[3]) c *= p[4];
      cost[i] = c;
    }
  }

  const data = new Uint8Array(layers.length * width * height * 4);
  const dist = new Float32Array(n);
  const reach = new Float32Array(n);
  const near = new Float32Array(n);
  const first = new Float32Array(n);
  const last = new Float32Array(n);
  const STEP = 12; // km per bucket
  const MARGIN = 1.12; // carry times a little past the edge so filtering has something to read

  layers.forEach((layer, li) => {
    reach.fill(-1);
    near.fill(0);
    first.fill(2);
    last.fill(-1);
    const { a, span } = stretch(layer);
    for (const s of layer.seeds) {
      const x0 = Math.min(tw - 1, Math.floor(((s.lon + 180) / 360) * tw));
      const y0 = Math.min(th - 1, Math.floor(((90 - s.lat) / 180) * th));
      const t0 = (kaToX(s.from, 1) - a) / span;
      const t1 = (kaToX(s.to, 1) - a) / span;
      const limit = s.reach * MARGIN;
      const buckets: number[][] = Array.from({ length: Math.ceil(limit / STEP) + 2 }, () => []);
      const touched: number[] = [y0 * tw + x0];
      dist.fill(Infinity);
      dist[touched[0]] = 0;
      buckets[0].push(touched[0]);
      for (let b = 0; b < buckets.length; b++) {
        const q = buckets[b];
        for (let k = 0; k < q.length; k++) {
          const i = q[k];
          const d = dist[i];
          if (d < (b - 1) * STEP || d > limit) continue;
          const y = (i / tw) | 0;
          const x = i - y * tw;
          const dy = (180 / th) * KM_PER_DEG;
          const dx = dy * Math.max(0.05, Math.cos(((90 - ((y + 0.5) / th) * 180) * Math.PI) / 180));
          for (const [ox, oy] of MOVES) {
            const ny = y + oy;
            if (ny < 0 || ny >= th) continue;
            const j = ny * tw + ((x + ox + tw) % tw);
            if (cost[j] === Infinity) continue;
            // A long step may not hop over a strait.
            if (Math.abs(ox) + Math.abs(oy) > 2) {
              const mx = (x + Math.trunc(ox / 2) + tw) % tw;
              const my = y + Math.trunc(oy / 2);
              if (cost[my * tw + mx] === Infinity || cost[ny * tw + mx] === Infinity) continue;
            }
            const from = cost[i] === Infinity ? 1 : cost[i];
            const nd = d + Math.hypot(ox * dx, oy * dy) * 0.5 * (from + cost[j]);
            if (nd < dist[j] - 0.01 && nd <= limit) {
              if (dist[j] === Infinity) touched.push(j);
              dist[j] = nd;
              buckets[Math.floor(nd / STEP)].push(j);
            }
          }
        }
      }
      // The front takes about a second and a half of playback to cover a full reach.
      // Regions older than the start of the timeline are simply there.
      const front = s.from >= 7200 ? 0 : 0.02 / span / s.reach;
      for (const i of touched) {
        const r = 1 - dist[i] / s.reach;
        if (r > reach[i]) reach[i] = r;
        if (s.find && r > near[i]) near[i] = r;
        const f = t0 + dist[i] * front;
        if (f < first[i]) first[i] = f;
        if (t1 > last[i]) last[i] = t1;
      }
    }

    // Carry values a few cells out to sea, so islands and coasts smaller than
    // a cell still read a sensible value. The shader draws only on land.
    for (let pass = 0; pass < 2; pass++) {
      const r0 = reach.slice();
      for (let i = 0; i < n; i++) {
        if (r0[i] > -1) continue;
        const y = (i / tw) | 0;
        const x = i - y * tw;
        let best = -1;
        for (let oy = -1; oy <= 1; oy++)
          for (let ox = -1; ox <= 1; ox++) {
            const ny = y + oy;
            if (ny < 0 || ny >= th) continue;
            const j = ny * tw + ((x + ox + tw) % tw);
            if (r0[j] > -1 && (best < 0 || r0[j] > r0[best])) best = j;
          }
        if (best >= 0) {
          reach[i] = r0[best] - 0.02;
          near[i] = near[best];
          first[i] = first[best];
          last[i] = last[best];
        }
      }
    }

    const base = li * width * height * 4;
    for (let y = 0; y < height; y++) {
      const ty = Math.min(th - 1, Math.floor(((y + 0.5) / height) * th));
      for (let x = 0; x < width; x++) {
        const i = ty * tw + Math.min(tw - 1, Math.floor(((x + 0.5) / width) * tw));
        const o = base + (y * width + x) * 4;
        if (reach[i] <= -1) {
          data[o + 1] = 255;
          continue;
        }
        // Stored with a floor so the edge (reach 0) sits at 32, not at zero.
        data[o] = Math.round(32 + Math.max(-0.12, Math.min(1, reach[i])) * 223);
        data[o + 1] = Math.round(Math.max(0, Math.min(1, first[i])) * 255);
        data[o + 2] = Math.round(Math.max(0, Math.min(1, last[i])) * 255);
        data[o + 3] = Math.round(near[i] * 255);
      }
    }
  });
  return { width, height, data };
}
