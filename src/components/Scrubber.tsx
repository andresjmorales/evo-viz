"use client";

import { useEffect, useRef } from "react";
import type * as React from "react";
import { CHAPTERS, chapterIndexForKa, isAlive } from "@/data/story";
import { taxa } from "@/data/taxa";
import { CLIMATE_START_KA, SEA_MEASURED_TO_KA, seaLevel } from "@/lib/climate";
import { formatKa, timeParts } from "@/lib/format";
import { taxonGlow } from "@/lib/palette";
import { kaToX, xToKa } from "@/lib/timeScale";
import { timeStore, useKa, usePlaying } from "@/lib/timeStore";

const TICKS = [7000, 5000, 3000, 2000, 1000, 400, 200, 50, 20, 0];
const pc = (ka: number) => `${kaToX(ka, 100).toFixed(2)}%`;
const ROW = 3.2;
const MAP_H = taxa.length * ROW + 4;
const ICE_H = 20;

/** Sea level below today's, drawn as a skyline: the taller it stands, the more water is locked up as ice. */
const ICE_LINE = Array.from({ length: 701 }, (_, i) => {
  const x = i / 700;
  const ka = xToKa(x, 1);
  const v = ka > CLIMATE_START_KA ? 0 : Math.min(1, Math.max(0, -seaLevel(ka) / 135));
  return `${(x * 1000).toFixed(1)},${(ICE_H - v * (ICE_H - 1)).toFixed(2)}`;
}).join(" ");
const ICE_SURE = kaToX(SEA_MEASURED_TO_KA, 100);

/** The time control: a miniature family tree you drag a playhead across. */
export function Scrubber() {
  const ka = useKa();
  const playing = usePlaying();
  const track = useRef<HTMLDivElement>(null);
  const chapter = chapterIndexForKa(ka);
  const { value, unit } = timeParts(ka);
  const ghost = useRef<HTMLDivElement>(null);

  // The playhead follows the clock directly, frame by frame; the rest re-renders only when the date changes.
  useEffect(() => {
    const move = () => track.current?.style.setProperty("--t", `${kaToX(timeStore.ka, 100).toFixed(3)}%`);
    move();
    return timeStore.subscribe(move);
  }, []);
  const showGhost = (clientX: number | null) => {
    const g = ghost.current;
    const r = track.current?.getBoundingClientRect();
    if (!g || !r) return;
    if (clientX === null) {
      g.style.opacity = "0";
      return;
    }
    const x = Math.min(r.width, Math.max(0, clientX - r.left));
    g.style.opacity = "1";
    g.style.transform = `translateX(${x}px)`;
    (g.firstElementChild as HTMLElement).textContent = formatKa(xToKa(x, r.width));
  };

  const seek = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r) return;
    timeStore.pause();
    timeStore.setKa(xToKa(clientX - r.left, r.width));
  };

  return (
    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end sm:gap-6">
      <div className="flex shrink-0 items-center gap-3 sm:w-[236px] sm:gap-4">
        <button
          type="button"
          onClick={() => timeStore.toggle()}
          aria-label={playing ? "Pause" : "Play through time"}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--mint)] text-[var(--hero)] shadow-[0_0_0_4px_rgba(143,240,189,0.14)] sm:h-12 sm:w-12 sm:shadow-[0_0_0_6px_rgba(143,240,189,0.14)] transition hover:scale-105 hover:bg-white"
        >
          {playing ? (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><rect x="2.5" y="2" width="4" height="12" rx="1" /><rect x="9.5" y="2" width="4" height="12" rx="1" /></svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.3v11.4a.8.8 0 0 0 1.2.7l9.3-5.7a.8.8 0 0 0 0-1.4L5.2 1.6A.8.8 0 0 0 4 2.3Z" /></svg>
          )}
        </button>
        <div className="min-w-0 flex-1 max-sm:flex max-sm:items-baseline max-sm:gap-2 sm:leading-none">
          <div className="display text-[28px] leading-none sm:text-[34px] tabular-nums text-white">{value}</div>
          <div className="truncate text-[12px] text-white/60 sm:mt-1.5">{unit || "the present day"}</div>
        </div>
        <div className="flex gap-1.5 sm:hidden">
          <Step label="Previous chapter" to={chapter > 0 ? CHAPTERS[chapter - 1].ka : null} d="M10 3.5 5.5 8l4.5 4.5" />
          <Step label="Next chapter" to={chapter < CHAPTERS.length - 1 ? CHAPTERS[chapter + 1].ka : null} d="M6 3.5 10.5 8 6 12.5" />
        </div>
      </div>

      <div className="min-w-0 flex-1">
        <div className="relative mb-1.5 hidden h-6 sm:block">
          {CHAPTERS.map((c, i) => (
            <button
              key={c.id}
              type="button"
              title={c.title}
              aria-label={`Chapter ${i + 1}: ${c.title}`}
              onClick={() => {
                timeStore.glideTo(c.ka);
              }}
              style={{ left: pc(c.ka) }}
              className={`absolute top-0 grid h-6 w-6 -translate-x-1/2 place-items-center rounded-full text-[11px] font-semibold transition ${
                i === chapter
                  ? "bg-[var(--mint)] text-[var(--hero)]"
                  : i < chapter
                    ? "bg-white/25 text-white hover:bg-white/40"
                    : "bg-white/10 text-white/60 hover:bg-white/25"
              }`}
            >
              {i + 1}
            </button>
          ))}
        </div>
        <div
          ref={track}
          role="slider"
          tabIndex={0}
          aria-label="Time"
          aria-valuemin={0}
          aria-valuemax={7200}
          aria-valuenow={Math.round(ka)}
          aria-valuetext={formatKa(ka)}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seek(e.clientX);
          }}
          onPointerLeave={() => showGhost(null)}
          onPointerMove={(e) => {
            showGhost(e.pointerType === "mouse" && !e.buttons ? e.clientX : null);
            if (e.buttons || e.pointerType === "touch") {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(e.clientX);
            }
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.05 : 0.01;
            const t = kaToX(ka, 1);
            if (e.key === "ArrowRight") timeStore.setKa(xToKa(t + step, 1));
            else if (e.key === "ArrowLeft") timeStore.setKa(xToKa(t - step, 1));
            else if (e.key === " ") timeStore.toggle();
            else return;
            e.preventDefault();
          }}
          className="relative cursor-ew-resize touch-none select-none rounded-xl bg-white/[0.06] px-0 py-1.5 ring-1 sm:py-2 ring-white/10"
          style={{ "--t": "0%" } as React.CSSProperties}
        >
          <svg
            viewBox={`0 0 1000 ${MAP_H}`}
            preserveAspectRatio="none"
            className="block h-[30px] w-full sm:h-[62px]"
            aria-hidden
          >
            {taxa.map((t, i) => (
              <line
                key={t.id}
                x1={kaToX(t.rangeStartKa, 1000)}
                x2={Math.max(kaToX(t.rangeEndKa, 1000), kaToX(t.rangeStartKa, 1000) + 3)}
                y1={i * ROW + 3}
                y2={i * ROW + 3}
                stroke={taxonGlow(t.id)}
                strokeWidth={isAlive(t.rangeStartKa, t.rangeEndKa, ka) ? 3.4 : 2}
                strokeOpacity={isAlive(t.rangeStartKa, t.rangeEndKa, ka) ? 1 : 0.62}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                className="transition-[stroke-width,stroke-opacity] duration-300"
              />
            ))}
          </svg>
          <svg
            viewBox={`0 0 1000 ${ICE_H}`}
            preserveAspectRatio="none"
            className="mt-1 block h-[14px] w-full sm:mt-1.5 sm:h-5"
            aria-hidden
          >
            <defs>
              <linearGradient id="ice-lane" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="#e6f6fb" stopOpacity="0.95" />
                <stop offset="1" stopColor="#8cc6d8" stopOpacity="0.25" />
              </linearGradient>
              <linearGradient id="ice-sure" x1="0" x2="1" y1="0" y2="0">
                <stop offset={`${ICE_SURE - 2}%`} stopColor="#fff" stopOpacity="0.4" />
                <stop offset={`${ICE_SURE + 1}%`} stopColor="#fff" />
              </linearGradient>
              <mask id="ice-mask">
                <rect width="1000" height={ICE_H} fill="url(#ice-sure)" />
              </mask>
            </defs>
            <polygon points={`0,${ICE_H} ${ICE_LINE} 1000,${ICE_H}`} fill="url(#ice-lane)" mask="url(#ice-mask)" />
          </svg>
          <span className="pointer-events-none absolute bottom-[7px] left-2 hidden text-[9.5px] text-white/50 lg:inline" title="Fainter before 800 thousand years ago, where the record is a rough estimate">
            Ice ages
          </span>
          <div
            className="pointer-events-none absolute inset-y-0 right-0 rounded-r-xl bg-[#04241a]/60"
            style={{ left: "var(--t)" }}
          />
          <div ref={ghost} className="pointer-events-none absolute inset-y-0 left-0 w-px bg-white/45 opacity-0 transition-opacity duration-150">
            <span className="absolute -top-7 left-0 -translate-x-1/2 whitespace-nowrap rounded-md bg-white px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--hero)] shadow" />
          </div>
          <div
            className="pointer-events-none absolute inset-y-[-5px] w-[2px] -translate-x-1/2 rounded bg-white shadow-[0_0_14px_rgba(255,255,255,0.45)]"
            style={{ left: "var(--t)" }}
          >
            <span className="absolute -bottom-[7px] left-1/2 h-[14px] w-[14px] -translate-x-1/2 rounded-full border-[3px] border-white bg-[var(--green-bright)] shadow-[0_2px_8px_rgba(0,0,0,0.4)]" />
          </div>
        </div>
        <div className="relative mt-2.5 h-4 text-[10.5px] tabular-nums text-white/45">
          {TICKS.map((k) => (
            <span
              key={k}
              className={`absolute ${k === 0 ? "-translate-x-full" : k === 7000 ? "" : "-translate-x-1/2"} ${
                k === 50 ? "hidden xl:inline" : k === 5000 || k === 3000 || k === 400 || k === 20 || k === 200 ? "hidden sm:inline" : ""
              }`}
              style={{ left: pc(k) }}
            >
              {k === 0 ? "now" : formatKa(k)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Step({ label, to, d }: { label: string; to: number | null; d: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={to === null}
      onClick={() => to !== null && timeStore.glideTo(to)}
      className="grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white transition active:bg-white/25 disabled:opacity-30"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
    </button>
  );
}
