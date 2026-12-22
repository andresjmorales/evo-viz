import { sites } from "./fossils";
import { migrations } from "./migrations";
import { taxa } from "./taxa";

/**
 * Evidence behind the coloured regions on the globe.
 *
 * Nobody knows the true range of an extinct species: fossils only form and
 * survive in a few kinds of place. So a region here has one plain meaning:
 * land within reach of dated evidence. From every dated find, and from each
 * point where a drawn route passes, the region spreads overland for a set
 * travel distance. Seas stop it, high mountains and deserts slow it. Land near
 * a find is filled in strongly; land reached only from a route is faint.
 *
 * FINDS adds well-dated localities that are not written up as sites on the
 * globe. Coordinates are rounded to about a tenth of a degree and ages to the
 * published mid-range.
 */
export interface Find {
  taxonId: string;
  name: string;
  lat: number;
  lon: number;
  /** Dated evidence here runs from `from` to `to`, in ka. */
  from: number;
  to: number;
}

/** Shown for the ape population both chimpanzees and humans descend from. */
export const APE_ANCESTOR = "ape-ancestor";
export const APE_ANCESTOR_UNTIL_KA = 5600;

type Row = [name: string, lat: number, lon: number, from: number, to: number];

const BY_TAXON: Record<string, Row[]> = {
  ardipithecus: [["Gona", 11.1, 40.3, 4500, 4300]],
  anamensis: [
    ["Allia Bay", 3.6, 36.3, 3970, 3900],
    ["Asa Issie", 10.3, 40.3, 4200, 4100],
    ["Woranso-Mille", 11.5, 40.5, 3850, 3800],
  ],
  afarensis: [
    ["Dikika", 11.1, 40.6, 3400, 3300],
    ["Maka", 10.3, 40.5, 3400, 3350],
    ["Woranso-Mille", 11.5, 40.5, 3600, 3550],
    ["Kantis", -1.4, 36.7, 3450, 3400],
  ],
  africanus: [["Makapansgat", -24.1, 29.2, 3000, 2600]],
  boisei: [
    ["Omo Shungura", 5, 36, 2300, 1300],
    ["Konso", 5.3, 37.4, 1440, 1400],
    ["Peninj", -2.4, 36, 1500, 1300],
    ["Malema", -10, 33.9, 2400, 2300],
  ],
  robustus: [
    ["Drimolen", -25.9, 27.8, 2040, 1950],
    ["Kromdraai", -26, 27.8, 1900, 1700],
  ],
  habilis: [
    ["Hadar (A.L. 666)", 11.1, 40.6, 2330, 2300],
    ["Omo Shungura", 5, 36, 2300, 1900],
  ],
  rudolfensis: [["Uraha", -10.3, 34.2, 2400, 2300]],
  erectus: [
    ["Drimolen", -25.9, 27.8, 2040, 1950],
    ["Swartkrans", -26, 27.8, 1900, 1500],
    ["Konso", 5.3, 37.4, 1440, 1300],
    ["Gona", 11.1, 40.4, 1500, 1260],
    ["Daka", 10.3, 40.5, 1000, 950],
    ["Buia", 14.8, 39.8, 1000, 950],
    ["Olorgesailie", -1.6, 36.4, 970, 900],
    ["Tighennif", 35.4, 0.3, 1000, 700],
    ["Ubeidiya", 32.7, 35.6, 1500, 1200],
    ["Kocabaş", 37.9, 29.3, 1200, 1100],
    ["Gongwangling (Lantian)", 34.2, 109.5, 1630, 1600],
    ["Tangshan, Nanjing", 32.1, 119, 600, 400],
    ["Hexian", 31.8, 118.2, 420, 400],
    ["Sangiran", -7.4, 110.8, 1300, 800],
    ["Ngandong", -7.3, 111.7, 117, 108],
  ],
  floresiensis: [["Mata Menge", -8.7, 121.1, 700, 650]],
  heidelbergensis: [
    ["Boxgrove", 50.9, -0.7, 500, 480],
    ["Arago", 42.8, 2.8, 450, 400],
    ["Petralona", 40.4, 23.2, 350, 280],
    ["Ceprano", 41.5, 13.5, 400, 350],
    ["Ndutu", -3, 35, 450, 400],
    ["Elandsfontein", -33.1, 18.3, 700, 500],
  ],
  neanderthal: [
    ["Sima de los Huesos", 42.4, -3.5, 430, 420],
    ["Swanscombe", 51.4, 0.3, 400, 380],
    ["Krapina", 46.2, 15.9, 130, 120],
    ["Saccopastore", 41.9, 12.5, 250, 240],
    ["Ehringsdorf", 51, 11.3, 230, 200],
    ["Tabun", 32.7, 35, 120, 100],
    ["Kebara", 32.6, 34.9, 60, 55],
    ["Teshik-Tash", 38.2, 67.1, 70, 60],
    ["Chagyrskaya", 51.4, 83.2, 60, 50],
    ["Mezmaiskaya", 44.2, 40, 70, 42],
    ["Kiik-Koba", 45, 34.3, 100, 50],
    ["La Chapelle-aux-Saints", 45, 1.7, 60, 47],
    ["Spy", 50.5, 4.7, 44, 41],
    ["El Sidrón", 43.4, -5.3, 49, 47],
    ["Forbes’ Quarry, Gibraltar", 36.1, -5.3, 90, 60],
    ["Kůlna", 49.4, 16.7, 60, 45],
  ],
  denisovan: [
    ["Cobra Cave, Laos", 20.2, 103.4, 164, 131],
  ],
  sapiens: [
    ["Florisbad", -28.8, 26.1, 260, 230],
    ["Klasies River", -34.1, 24.4, 115, 60],
    ["Border Cave", -27, 32, 170, 40],
    ["Panga ya Saidi", -3.7, 39.7, 78, 0],
    ["Apidima", 36.7, 22.4, 210, 200],
    ["Misliya", 32.7, 35, 190, 175],
    ["Al Wusta", 27.4, 39.4, 90, 85],
    ["Tam Pà Ling", 20.2, 103.4, 70, 45],
    ["Niah", 3.8, 113.8, 45, 0],
    ["Liang Metanduno", -4.9, 122.6, 68, 0],
    ["Lake Mungo", -33.7, 143, 42, 0],
    ["Devil’s Lair", -34.2, 115.1, 47, 0],
    ["Puritjarra", -23.8, 129.9, 35, 0],
    ["Ivane Valley, New Guinea", -8.7, 147.4, 46, 0],
    ["Fa Hien Lena", 6.6, 80.2, 45, 0],
    ["Jwalapuram", 15.3, 78.1, 38, 0],
    ["Haua Fteah", 32.9, 22.1, 45, 0],
    ["Apollo 11 Cave", -27.7, 17.1, 60, 0],
    ["Matupi", 1.3, 30, 40, 0],
    ["Shum Laka", 5.9, 10.1, 30, 0],
    ["Mal’ta", 52.9, 103.5, 24, 0],
    ["Pedra Pintada", -2, -54.5, 13, 0],
    ["Debert", 45.4, -63.4, 12.8, 0],
    ["Igloolik", 69.4, -81.8, 4.3, 0],
    ["Ust’-Ishim", 57.7, 71.2, 45, 44],
    ["Peştera cu Oase", 45, 21.8, 41, 38],
    ["Ranis", 50.7, 11.6, 47, 43],
    ["Kostenki", 51.4, 39, 37, 0],
    ["Tianyuan", 39.7, 115.9, 40, 0],
    ["Sakitari, Okinawa", 26.1, 127.8, 35, 0],
    ["Yana", 70.7, 135.4, 32, 0],
    ["Sunghir", 56.2, 40.5, 34, 30],
    ["Swan Point", 64.3, -146, 14.2, 0],
    ["Paisley Caves", 42.8, -120.6, 14.2, 0],
    ["Page-Ladson", 30.2, -84, 14.5, 0],
    ["Anzick", 45.9, -110.7, 12.8, 0],
    ["Huaca Prieta", -7.9, -79.3, 14, 0],
    ["Arroyo Seco 2", -38.4, -60.2, 14, 0],
    ["Lagoa Santa", -19.6, -44, 12, 0],
    ["Star Carr", 54.2, -0.4, 11.3, 0],
    ["Saqqaq", 70, -52, 4.4, 0],
    ["Teouma, Vanuatu", -17.8, 168.4, 3, 0],
    ["Tonga", -21.2, -175.2, 2.8, 0],
    ["Madagascar", -19, 46.8, 1.3, 0],
    ["Iceland", 64.5, -19, 1.1, 0],
    ["Hawai‘i", 20.8, -156.3, 0.85, 0],
    ["Rapa Nui", -27.1, -109.4, 0.8, 0],
    ["Aotearoa New Zealand", -41, 174, 0.75, 0],
  ],
};

export const FINDS: Find[] = Object.entries(BY_TAXON).flatMap(([taxonId, rows]) =>
  rows.map(([name, lat, lon, from, to]) => ({ taxonId, name, lat, lon, from, to })),
);

/**
 * The African apes our lineage split from. No fossil of this population is
 * known, so these points are a guess at "forest and woodland Africa".
 */
const APES: Row[] = [
  ["", 12, 17, 7200, 5600], ["", 5, 21, 7200, 5600], ["", 2, 32, 7200, 5600],
  ["", -5, 26, 7200, 5600], ["", 8, 37, 7200, 5600], ["", 8, 6, 7200, 5600],
];

/** A point the region spreads from. */
export interface RegionSeed {
  lat: number;
  lon: number;
  from: number;
  to: number;
  /** Overland reach in km. */
  reach: number;
  /** Dated evidence, as opposed to a point along an inferred route. */
  find: boolean;
}

export interface RegionLayer {
  taxonId: string;
  start: number;
  end: number;
  seeds: RegionSeed[];
}

/** Everything the region builder needs, one layer per species. */
export function regionLayers(): RegionLayer[] {
  const layers: RegionLayer[] = taxa.map((t) => {
    const seeds: RegionSeed[] = [];
    const add = (lat: number, lon: number, from: number, to: number, reach: number, find: boolean) => {
      const f = Math.min(from, t.rangeStartKa);
      const e = Math.max(Math.min(to, f), t.rangeEndKa);
      if (f >= t.rangeEndKa && e <= t.rangeStartKa) seeds.push({ lat, lon, from: f, to: e, reach, find });
    };
    // People of the last 15 thousand years left far denser evidence than the
    // few finds listed here, so their reach is wider.
    const reach = (from: number) => (t.id !== "sapiens" ? 700 : from < 15 ? 2200 : from < 60 ? 1300 : 800);
    for (const s of sites) if (s.taxonIds.includes(t.id)) add(s.lat, s.lon, s.ka[0], s.ka[1], reach(s.ka[0]), true);
    for (const f of FINDS) if (f.taxonId === t.id) add(f.lat, f.lon, f.from, f.to, reach(f.from), true);
    // By the start of farming people lived on almost all the land that could be walked to.
    for (const f of FINDS) if (f.taxonId === "sapiens" && t.id === "sapiens" && f.to === 0 && f.from >= 10) add(f.lat, f.lon, 10, 0, 2600, true);
    for (const m of migrations) {
      if (m.taxonId !== t.id) continue;
      const n = m.path.length - 1;
      m.path.forEach(([lat, lon], i) => {
        const at = m.startKa - (i / n) * (m.startKa - m.endKa);
        // Our own species stays once it arrives; for others a route is a passing trace.
        add(lat, lon, at, t.id === "sapiens" && m.startKa < 60 ? 0 : m.endKa, 420, false);
      });
    }
    return { taxonId: t.id, start: t.rangeStartKa, end: t.rangeEndKa, seeds };
  });
  layers.push({
    taxonId: APE_ANCESTOR,
    start: 7200,
    end: APE_ANCESTOR_UNTIL_KA,
    seeds: APES.map(([, lat, lon, from, to]) => ({ lat, lon, from, to, reach: 1000, find: false })),
  });
  return layers;
}
