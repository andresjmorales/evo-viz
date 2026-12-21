import * as THREE from "three";

const RAD = Math.PI / 180;

/** Matches the UV layout of THREE.SphereGeometry with an equirectangular map. */
export function latLonToVec3(lat: number, lon: number, r = 1): THREE.Vector3 {
  const phi = (lon + 180) * RAD;
  const theta = (90 - lat) * RAD;
  return new THREE.Vector3(
    -r * Math.sin(theta) * Math.cos(phi),
    r * Math.cos(theta),
    r * Math.sin(theta) * Math.sin(phi),
  );
}

export function vec3ToLatLon(v: THREE.Vector3): [number, number] {
  const lat = 90 - Math.acos(Math.min(1, Math.max(-1, v.y / v.length()))) / RAD;
  let lon = Math.atan2(v.z, -v.x) / RAD - 180;
  if (lon < -180) lon += 360;
  return [lat, lon];
}

const EARTH_KM = 6371;

export interface RoutePath {
  /** Evenly spaced points on the unit sphere. */
  points: THREE.Vector3[];
  /** Distance of each point from the start, in km. */
  km: Float32Array;
  length: number;
  /** 1 where the route crosses water. */
  sea: Uint8Array;
}

/**
 * A smooth road over the sphere through [lat, lon] waypoints: a centripetal
 * spline, which never overshoots its waypoints, pressed onto the globe. The
 * waypoints are close enough together that it stays on land where they do;
 * `npm run check:routes` samples this same curve.
 */
export function routePath(waypoints: [number, number][], seaSegments: number[] | "all" = [], stepKm = 45): RoutePath {
  const way = waypoints.map(([lat, lon]) => latLonToVec3(lat, lon));
  const curve = new THREE.CatmullRomCurve3(way, false, "centripetal");
  const segs = way.length - 1;
  const dense: THREE.Vector3[] = [];
  const water: number[] = [];
  const PER = 40;
  for (let i = 0; i < segs; i++) {
    const wet = seaSegments === "all" || seaSegments.includes(i) ? 1 : 0;
    for (let k = 0; k < PER; k++) {
      dense.push(curve.getPoint((i + k / PER) / segs).normalize());
      water.push(wet);
    }
  }
  dense.push(way[segs].clone().normalize());
  water.push(water[water.length - 1]);
  const cum = [0];
  for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + dense[i].angleTo(dense[i - 1]) * EARTH_KM);
  const length = cum[cum.length - 1];
  const n = Math.max(24, Math.ceil(length / stepKm)) + 1;
  const points: THREE.Vector3[] = [];
  const km = new Float32Array(n);
  const sea = new Uint8Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const at = (i / (n - 1)) * length;
    while (j < dense.length - 2 && cum[j + 1] < at) j++;
    const f = (at - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
    points.push(dense[j].clone().lerp(dense[j + 1], Math.min(1, f)).normalize());
    km[i] = at;
    sea[i] = water[j];
  }
  return { points, km, length, sea };
}
