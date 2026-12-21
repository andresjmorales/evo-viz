/**
 * When each ice-sheet map applies.
 *
 * The maps are tiles of public/geo/ice.png, built by scripts/build-globe.py.
 * Before the last glacial cycle they are the "best estimate" northern outlines
 * of Batchelor et al. (2019), one for the largest advance of each cold stage.
 * From 17.5 thousand years ago to the present, and for Patagonia and
 * Antarctica throughout, they come from the PaleoMIST 1.0 reconstruction
 * (Gowan et al. 2021).
 *
 * Each pixel holds the distance to the ice margin, so the globe can slide the
 * margin smoothly between maps. Within the older cold stages only the largest
 * extent is published, so the ice is grown from its centres in step with sea
 * level until it reaches that outline.
 */
export const ICE_TILES = [
  "late-gauss", "early-matuyama", "mis20-24", "mis16", "mis12", "mis10", "mis8", "mis6",
  "mis5d", "mis5c", "mis5b", "mis5a", "mis4", "45", "40", "35", "30", "lgm",
  "17.5", "15", "12.5", "10", "7.5", "present",
] as const;
export const ICE_SHEET_COLS = 4;
export const ICE_TILE_SIZE = [720, 360] as const;

const tile = (id: (typeof ICE_TILES)[number]) => ICE_TILES.indexOf(id);
export const PRESENT_ICE = tile("present");

/** Older cold stages: span in ka, lowest sea level in it, and how deep the ice interior runs in km. */
const STAGES = [
  { from: 3590, to: 2600, tile: tile("late-gauss"), low: 36, deep: 733 },
  { from: 2600, to: 1000, tile: tile("early-matuyama"), low: 78, deep: 1276 },
  { from: 1000, to: 700, tile: tile("mis20-24"), low: 96, deep: 1442 },
  { from: 700, to: 580, tile: tile("mis16"), low: 115, deep: 1559 },
  { from: 580, to: 480, tile: tile("mis20-24"), low: 96, deep: 1442 },
  { from: 480, to: 390, tile: tile("mis12"), low: 121, deep: 1515 },
  { from: 390, to: 300, tile: tile("mis10"), low: 109, deep: 1123 },
  { from: 300, to: 200, tile: tile("mis8"), low: 98, deep: 1170 },
  { from: 200, to: 125, tile: tile("mis6"), low: 124, deep: 1515 },
];

/** The last glacial cycle is mapped closely enough to move from map to map. */
const KEYS: [number, number][] = [
  [125, PRESENT_ICE], [116, PRESENT_ICE], [110, tile("mis5d")], [100, tile("mis5c")], [88, tile("mis5b")],
  [80, tile("mis5a")], [65, tile("mis4")], [45, tile("45")], [40, tile("40")], [35, tile("35")],
  [30, tile("30")], [26, tile("lgm")], [20, tile("lgm")], [17.5, tile("17.5")], [15, tile("15")],
  [12.5, tile("12.5")], [10, tile("10")], [7.5, tile("7.5")], [5.5, PRESENT_ICE], [0, PRESENT_ICE],
];

export interface IceState {
  /** Maps to blend, and how far from `a` to `b`. */
  a: number;
  b: number;
  mix: number;
  /** How far, in km, the margin has pulled back from the mapped outline. */
  retreat: number;
  /** How much of present-day Greenland is iced (0 before large northern ice). */
  greenland: number;
  /** 0 = as warm as today or warmer, 1 = full glacial. */
  cold: number;
}

/** What the ice was doing at a moment, given how far below today the sea stood (m). */
export function iceState(ka: number, drop: number): IceState {
  const cold = Math.min(1, Math.max(0, (drop - 8) / 112));
  const greenland = Math.min(1, Math.max(0, (3300 - ka) / 600));
  if (ka > KEYS[0][0]) {
    const s = STAGES.find((x) => ka <= x.from && ka > x.to);
    if (!s) return { a: PRESENT_ICE, b: PRESENT_ICE, mix: 0, retreat: 0, greenland, cold };
    const f = Math.min(1, Math.max(0, (drop - 8) / (s.low - 8)));
    return { a: s.tile, b: s.tile, mix: 0, retreat: (1 - Math.pow(f, 0.75)) * (s.deep + 60), greenland, cold };
  }
  let i = 0;
  while (i < KEYS.length - 2 && ka < KEYS[i + 1][0]) i++;
  const [t0, a] = KEYS[i];
  const [t1, b] = KEYS[i + 1];
  return { a, b, mix: (t0 - ka) / (t0 - t1), retreat: 0, greenland, cold };
}

/** True when noticeably more ice than today covers the northern continents. */
export function iceNoticeable(ka: number, drop: number): boolean {
  const s = iceState(ka, drop);
  if (s.a === PRESENT_ICE && s.b === PRESENT_ICE) return false;
  if (ka > KEYS[0][0]) return drop > 25;
  return !(s.a === PRESENT_ICE && s.mix < 0.4) && !(s.b === PRESENT_ICE && s.mix > 0.6);
}
