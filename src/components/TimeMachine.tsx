"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as React from "react";
import { getClaim } from "@/data/catalog";
import { migrations } from "@/data/migrations";
import { CHAPTERS, chapterIndexForKa, isAlive } from "@/data/story";
import { STATURE_CM } from "@/data/figures";
import { taxa } from "@/data/taxa";
import { CLIMATE_START_KA, SEA_MEASURED_TO_KA, seaLevel } from "@/lib/climate";
import { iceNoticeable } from "@/data/ice";
import { APE_ANCESTOR_UNTIL_KA } from "@/data/ranges";
import { taxonGlow } from "@/lib/palette";
import { timeStore, useKaSelector, usePlaying } from "@/lib/timeStore";
import type { GlobeApi } from "./Globe";
import { GlobeKey } from "./GlobeKey";
import { Scrubber } from "./Scrubber";
import { Figure, StatusBadge, shortName, type OpenFn } from "./ui";

const Globe = dynamic(() => import("./Globe"), { ssr: false });

const aliveIds = (ka: number) =>
  taxa
    .filter((t) => isAlive(t.rangeStartKa, t.rangeEndKa, ka))
    .map((t) => t.id)
    .join(",");

/** Silhouette height in px, on one scale so the line-up compares stature. */
const figH = (id: string) => Math.round(((STATURE_CM[id] ?? 150) / 175) * 38);

const routeIds = (ka: number) =>
  migrations
    .filter((m) => ka <= m.startKa && ka >= m.endKa)
    .map((m) => m.id)
    .join(",");

export function TimeMachine({ onOpen }: { onOpen: OpenFn }) {
  const chapterIdx = useKaSelector(chapterIndexForKa, 0);
  const alive = useKaSelector(aliveIds, aliveIds(7200));
  const routes = useKaSelector(routeIds, "");
  const playing = usePlaying();
  const sea = useKaSelector((k) => Math.round(seaLevel(k) / 5) * 5, 0);
  const iceShown = useKaSelector((k) => iceNoticeable(k, Math.max(0, -seaLevel(k))), false);
  const seaNote = useKaSelector(
    (k) =>
      k > CLIMATE_START_KA
        ? "No sea-level record this far back: today’s coasts are shown"
        : k > SEA_MEASURED_TO_KA
          ? "Sea level this far back is a rough estimate"
          : "",
    "",
  );
  const apes = useKaSelector((k) => k > APE_ANCESTOR_UNTIL_KA, true);
  const [hover, setHover] = useState<string | null>(null);
  const [showRegions, setShowRegions] = useState(true);
  const [showRoutes, setShowRoutes] = useState(true);
  const anchor = useRef<HTMLDivElement>(null);
  const globe = useRef<GlobeApi | null>(null);
  const chapter = CHAPTERS[chapterIdx];
  const claim = chapter.claimId ? getClaim(chapter.claimId) : undefined;

  const aliveTaxa = useMemo(
    () => (alive ? alive.split(",").map((id) => taxa.find((t) => t.id === id)!) : []),
    [alive],
  );
  const activeRoutes = useMemo(
    () => (routes ? routes.split(",").map((id) => migrations.find((m) => m.id === id)!) : []),
    [routes],
  );

  // Start the story on arrival unless the visitor prefers stillness.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setTimeout(() => {
      if (window.scrollY < 200 && timeStore.ka > 7000) timeStore.play();
    }, 1400);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <section
      id="story"
      className="hero-bg relative mx-2 overflow-clip rounded-[28px] text-white sm:mx-4"
    >
      <Globe
        highlight={hover}
        anchor={anchor}
        apiRef={globe}
        showRegions={showRegions}
        showRoutes={showRoutes}
        onPickTaxon={(id) => onOpen({ kind: "taxon", id })}
      />
      <div className="hero-scrim pointer-events-none absolute inset-0" />
      <div className="pointer-events-none relative mx-auto grid max-w-[1320px] gap-2 px-5 pt-8 sm:px-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:pt-8">
        <div className="contents lg:relative lg:z-10 lg:flex lg:flex-col lg:py-4 [&>*]:pointer-events-auto">
          <p className="kicker order-1 text-[var(--mint)] max-sm:whitespace-nowrap max-sm:text-[10px] max-sm:tracking-[0.06em]">
            Chapter {chapterIdx + 1} of {CHAPTERS.length} · {chapter.kicker}
          </p>
          <div key={`${chapter.id}-title`} className="fade-up order-1">
            <h1 className="display mt-1 lg:mt-4 text-[32px] leading-[1.05] max-sm:min-h-[2.1em] sm:text-[52px] xl:text-[58px]">
              {chapter.title}
            </h1>
          </div>
          <div key={chapter.id} className="fade-up order-3" style={{ animationDelay: "70ms" }}>
            <p className="mt-2 lg:mt-5 max-w-[520px] text-[16.5px] leading-[1.6] text-white/80 max-sm:min-h-[9.6em]">
              {chapter.body}
            </p>
            {claim ? (
              <button
                type="button"
                onClick={() => onOpen({ kind: "claim", id: claim.id })}
                className="group mt-5 flex max-w-[520px] items-center gap-3 rounded-2xl bg-white/[0.07] px-4 py-3 text-left ring-1 ring-white/10 transition hover:bg-white/[0.12]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] text-white/55">How do we know?</span>
                  <span className="mt-0.5 block text-[14px] font-medium leading-snug">
                    {claim.question}
                  </span>
                </span>
                <StatusBadge status={claim.status} dark />
                <span className="text-white/50 transition group-hover:translate-x-0.5 group-hover:text-white">→</span>
              </button>
            ) : null}
          </div>

          <div className="order-3 mt-5 lg:mt-auto lg:pt-8">
            <p className="text-[12px] text-white/55">
              Alive at this moment
              <span className="ml-2 rounded-full bg-white/10 px-1.5 py-0.5 tabular-nums text-white/80">
                {aliveTaxa.length}
              </span>
            </p>
            <div className="mt-2.5 flex min-h-[68px] flex-wrap max-sm:min-h-[172px] content-start gap-1.5">
              {aliveTaxa.length === 0 ? (
                <span className="text-[13px] leading-relaxed text-white/50">
                  A gap in the fossil record: nothing is securely dated to this moment. The lineage did not stop; its
                  members simply have not been found.
                </span>
              ) : null}
              {aliveTaxa.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onMouseEnter={() => setHover(t.id)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(t.id)}
                  onBlur={() => setHover(null)}
                  onClick={() => onOpen({ kind: "taxon", id: t.id })}
                  title={`${t.name}, about ${STATURE_CM[t.id]} cm tall`}
                  className="fade-up group inline-flex items-end gap-2 rounded-2xl bg-white/[0.08] py-1.5 pl-2 pr-3 text-[13px] ring-1 ring-white/10 transition hover:bg-white/[0.16]"
                >
                  <span
                    className="flex h-[38px] w-[26px] shrink-0 items-end justify-center"
                    style={{ filter: `drop-shadow(0 0 5px ${taxonGlow(t.id)}80)` }}
                  >
                    <Figure
                      taxonId={t.id}
                      height={figH(t.id)}
                      color={taxonGlow(t.id)}
                      className="transition-transform duration-300 group-hover:scale-110"
                      style={{ transformOrigin: "bottom" }}
                    />
                  </span>
                  <em className="pb-0.5">{shortName(t.name)}</em>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div
          ref={anchor}
          className="relative z-10 order-2 -mx-5 h-[min(98vw,470px)] sm:mx-0 sm:h-[540px] lg:h-[clamp(430px,calc(100vh-335px),660px)]"
        >
          <div className="absolute right-3 top-0 flex flex-col items-end gap-2 sm:right-0">
            <div className="pointer-events-auto flex overflow-hidden rounded-full bg-[#031e14]/70 ring-1 ring-white/12 backdrop-blur">
              <GlobeButton label="Zoom in" onClick={() => globe.current?.zoomBy(1.3)}>
                <path d="M8 3.5v9M3.5 8h9" />
              </GlobeButton>
              <GlobeButton label="Zoom out" onClick={() => globe.current?.zoomBy(1 / 1.3)}>
                <path d="M3.5 8h9" />
              </GlobeButton>
              <GlobeButton label="Return to the story’s view" onClick={() => globe.current?.recenter()}>
                <path d="M8 1.8v2.6M8 11.6v2.6M1.8 8h2.6M11.6 8h2.6" />
                <circle cx="8" cy="8" r="2.6" />
              </GlobeButton>
            </div>
          </div>

          <div className="absolute bottom-0 left-3 right-3 flex flex-wrap items-end justify-between gap-2 sm:left-0 sm:right-0">
            <GlobeKey
              apes={apes}
              regions={showRegions}
              routes={showRoutes}
              onRegions={() => setShowRegions((v) => !v)}
              onRoutes={() => setShowRoutes((v) => !v)}
            />
            <div className="flex min-w-0 flex-col items-end gap-1.5">
              {activeRoutes.slice(0, 3).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onMouseEnter={() => setHover(m.taxonId)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => onOpen({ kind: "route", id: m.id })}
                  className="slide-in pointer-events-auto inline-flex max-w-full items-center gap-2 rounded-full bg-[#031e14]/75 py-1.5 pl-3 pr-2 text-[12px] ring-1 ring-white/12 backdrop-blur transition hover:bg-[#031e14] hover:ring-white/30"
                >
                  <span className="route-dash h-[3px] w-5 shrink-0 rounded-full" style={{ "--c": taxonGlow(m.taxonId) } as React.CSSProperties} />
                  <span className="truncate">{m.label}</span>
                  <StatusBadge status={m.status} dark compact />
                </button>
              ))}
              <p className="rounded-full bg-[#031e14]/55 px-2.5 py-1 text-[11px] text-white/65 ring-1 ring-white/10 backdrop-blur" aria-live="off">
                {seaNote && sea > -10
                  ? seaNote
                  : sea <= -10
                    ? `Sea ${Math.abs(sea)} m lower than today${iceShown ? ", ice sheets in the north" : ""}${seaNote ? " (rough estimate)" : ""}`
                    : playing
                      ? "Coasts and ice much as today"
                      : "Drag to spin · Ctrl or ⌘ and scroll to zoom"}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="sticky bottom-0 z-20 mx-auto max-w-[1320px] rounded-t-2xl bg-[#04241a]/85 px-5 pb-2 pt-2.5 backdrop-blur-md sm:px-10 lg:relative lg:bg-transparent lg:pb-7 lg:pt-4 lg:backdrop-blur-none">
        <Scrubber />
      </div>
    </section>
  );
}

function GlobeButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="grid h-9 w-9 place-items-center text-white/75 transition hover:bg-white/10 hover:text-white active:bg-white/20"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        {children}
      </svg>
    </button>
  );
}
