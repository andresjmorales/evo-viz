"use client";

import { useEffect, useState } from "react";
import { taxonGlow } from "@/lib/palette";

/** The map key: what each mark on the globe stands for, and switches for the two busiest layers. */
export function GlobeKey({
  apes,
  regions,
  routes,
  onRegions,
  onRoutes,
}: {
  apes: boolean;
  regions: boolean;
  routes: boolean;
  onRegions: () => void;
  onRoutes: () => void;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  const a = taxonGlow("erectus");
  const b = taxonGlow("neanderthal");
  return (
    <div className="pointer-events-auto relative shrink-0">
      {open ? (
        <div className="fade-up absolute bottom-[calc(100%+8px)] left-0 z-20 w-[272px] rounded-2xl bg-[#04241a]/95 p-4 text-[12.5px] leading-snug text-white/80 shadow-[0_12px_40px_rgba(0,0,0,0.45)] ring-1 ring-white/15 backdrop-blur">
          <dl className="space-y-3">
            <Row swatch={<span className="h-4 w-9 rounded-[5px]" style={{ background: `linear-gradient(90deg, ${a}cc, ${a}33)`, boxShadow: `inset 0 0 0 1px ${a}` }} />} title="Where a species is known">
              Land within reach of a dated find: strong close by, faint where only a route suggests it. It is not a border.
            </Row>
            <Row swatch={<span className="h-4 w-9 rounded-[5px]" style={{ background: `repeating-linear-gradient(115deg, ${a}cc 0 5px, ${b}cc 5px 10px)` }} />} title="More than one species">
              Overlapping regions share the land in stripes.
            </Row>
            <Row
              swatch={
                <svg width="36" height="12" viewBox="0 0 36 12" fill="none" stroke={taxonGlow("sapiens")} strokeWidth="2.5" strokeLinecap="round">
                  <path d="M2 8 C 8 2, 12 3, 17 6" />
                  <path d="M20 7 C 25 10, 30 9, 34 5" strokeDasharray="2.5 5" />
                </svg>
              }
              title="Route"
            >
              Solid by land, dashed over water. The ends are dated; the line between is a guess.
            </Row>
            <Row swatch={<span className="h-[11px] w-[11px] rounded-full border-[2.5px] bg-white" style={{ borderColor: a }} />} title="Dated find">
              Lit while its fossils or tools are dated to this moment. Hover for the name.
            </Row>
            <Row swatch={<span className="h-4 w-9 rounded-[5px]" style={{ background: "linear-gradient(90deg, #9cc4d2, #f1f7f8 60%)" }} />} title="Ice">
              Ice sheets from published reconstructions. Mountain snow and sea ice are drawn from a simple rule.
            </Row>
            <Row swatch={<span className="h-4 w-9 rounded-[5px]" style={{ background: "#8f8d5f", boxShadow: "inset 10px 0 0 #3f5f3f, inset 11px 0 0 #223a28" }} />} title="Land the sea has covered since">
              Shelf laid dry by lower seas. The thin dark line is today’s coast.
            </Row>
            {apes ? (
              <Row swatch={<span className="h-4 w-9 rounded-[5px]" style={{ background: "#e9e0c899", boxShadow: "inset 0 0 0 1px #e9e0c8" }} />} title="African apes">
                Roughly where the apes our lineage came from may have lived. No fossil of them is known.
              </Row>
            ) : null}
          </dl>
        </div>
      ) : null}
      <div className="flex items-center gap-1 rounded-full bg-[#031e14]/70 p-1 text-[12px] ring-1 ring-white/12 backdrop-blur">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={`rounded-full px-3 py-1.5 font-medium transition ${open ? "bg-white text-[var(--hero)]" : "text-white/85 hover:bg-white/10"}`}
        >
          Map key
        </button>
        <Toggle on={regions} onClick={onRegions}>Regions</Toggle>
        <Toggle on={routes} onClick={onRoutes}>Routes</Toggle>
      </div>
    </div>
  );
}

function Row({ swatch, title, children }: { swatch: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[36px_1fr] gap-3">
      <span className="flex justify-center pt-0.5" aria-hidden>{swatch}</span>
      <div>
        <dt className="font-semibold text-white">{title}</dt>
        <dd className="mt-0.5 text-white/65">{children}</dd>
      </div>
    </div>
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-full px-2.5 py-1.5 transition hover:bg-white/10 ${on ? "text-white/85" : "text-white/45"}`}
    >
      <span className={`h-2 w-2 rounded-full transition ${on ? "bg-[var(--mint)]" : "ring-1 ring-white/40"}`} />
      {children}
    </button>
  );
}
