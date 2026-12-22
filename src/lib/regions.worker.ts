import type { RegionLayer } from "@/data/ranges";
import { buildRegions } from "./regions";

/** Spreads the species regions off the main thread; it takes a second or so. */
self.onmessage = (
  e: MessageEvent<{ layers: RegionLayer[]; terrain: Uint8ClampedArray; tw: number; th: number; width: number; height: number }>,
) => {
  const { layers, terrain, tw, th, width, height } = e.data;
  const field = buildRegions(layers, terrain, tw, th, width, height);
  (self as unknown as Worker).postMessage(field, [field.data.buffer]);
};
