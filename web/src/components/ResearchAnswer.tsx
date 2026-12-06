"use client";

import React from "react";

interface ResearchAnswerProps {
  markdown: string;
  isStreaming: boolean;
  statusMessage: string | null;
  modelUsed: string | null;
  cached: boolean;
  maxRef: number;
  onCitationClick: (refNum: number) => void;
}

function parseBracketRefs(group: string, maxRef: number): number[] {
  const nums: number[] = [];
  for (const part of group.split(",")) {
    const trimmed = part.trim();
    const rangeMatch = trimmed.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start >= 1 && end >= start && end - start <= 20) {
        for (let n = start; n <= end; n++) {
          if (n <= maxRef) nums.push(n);
        }
      }
      continue;
    }
    const single = trimmed.match(/^(\d+)$/);
    if (single) {
      const n = Number(single[1]);
      if (n >= 1 && n <= maxRef) nums.push(n);
    }
  }
  return Array.from(new Set(nums));
}

function renderInlineCitations(
  text: string,
  maxRef: number,
  onCitationClick: (refNum: number) => void
): React.ReactNode[] {
  const parts = text.split(/(\[\s*\d+(?:\s*(?:,|[-–])\s*\d+)*\s*\])/g);
  return parts.map((part, idx) => {
    const m = part.match(/^\[\s*(\d+(?:\s*(?:,|[-–])\s*\d+)*)\s*\]$/);
    if (m) {
      const refs = parseBracketRefs(m[1], maxRef);
      if (refs.length > 0) {
        return (
          <span key={idx} className="inline-flex flex-wrap items-center gap-0.5 align-baseline">
            {refs.map((refNum) => (
              <button
                key={refNum}
                type="button"
                onClick={() => onCitationClick(refNum)}
                className="font-mono-tech mx-0.5 inline-flex cursor-pointer items-center rounded border border-amber-400/45 bg-amber-400/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300 transition hover:border-amber-300 hover:bg-amber-400/30"
                title={`Jump to reference [${refNum}]`}
              >
                {String(refNum).padStart(2, "0")}
              </button>
            ))}
          </span>
        );
      }
      return <span key={idx}>{part}</span>;
    }

    const boldParts = part.split(/(\*\*[^*]+\*\*)/g);
    return (
      <React.Fragment key={idx}>
        {boldParts.map((bp, bIdx) =>
          bp.startsWith("**") && bp.endsWith("**") ? (
            <strong key={bIdx} className="font-semibold text-white">
              {bp.slice(2, -2)}
            </strong>
          ) : (
            bp
          )
        )}
      </React.Fragment>
    );
  });
}

export function ResearchAnswer({
  markdown,
  isStreaming,
  statusMessage,
  modelUsed,
  cached,
  maxRef,
  onCitationClick,
}: ResearchAnswerProps) {
  if (!markdown && !isStreaming && !statusMessage) return null;

  const lines = markdown.split("\n");

  return (
    <section className="relative overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0c1017]/85 p-5 shadow-[0_0_40px_-15px_rgba(45,212,191,0.22)] backdrop-blur-xl sm:p-6">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-teal-400/50 to-transparent" />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-3.5">
        <div className="flex items-center gap-2.5">
          <span className="h-2 w-2 rounded-full bg-teal-400 shadow-[0_0_10px_#2dd4bf]" />
          <h2 className="font-mono-tech text-xs font-semibold tracking-widest text-slate-100 uppercase">
            Synthesis &amp; Translation Output
          </h2>
        </div>
        <div className="font-mono-tech flex items-center gap-2 text-[11px] text-slate-400">
          {cached && (
            <span className="rounded border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-300">
              CACHE HIT
            </span>
          )}
          {modelUsed && (
            <span className="rounded border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] text-slate-300">
              {modelUsed}
            </span>
          )}
          {isStreaming && (
            <span className="animate-pulse text-teal-300">STREAMING ●</span>
          )}
        </div>
      </div>

      {!markdown && isStreaming && (
        <div className="space-y-4 py-3">
          <div className="font-mono-tech flex items-center gap-3 text-xs tracking-wide text-teal-300">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-amber-300 border-t-transparent" />
            <span>{statusMessage || "Preparing grounded translation…"}</span>
          </div>
          <div className="space-y-2.5 pt-1">
            <div className="h-2.5 w-4/5 animate-pulse rounded-full bg-white/[0.06]" />
            <div className="h-2.5 w-11/12 animate-pulse rounded-full bg-white/[0.05]" />
            <div className="h-2.5 w-3/5 animate-pulse rounded-full bg-white/[0.04]" />
          </div>
        </div>
      )}

      <div className="space-y-3.5 text-[14.5px] leading-relaxed text-slate-200/95">
        {lines.map((line, idx) => {
          const trimmed = line.trim();
          if (!trimmed) return <div key={idx} className="h-1" />;

          if (trimmed.startsWith("### ")) {
            const heading = trimmed.slice(4);
            const isContextual = /contextual note/i.test(heading);
            return (
              <div
                key={idx}
                className={`mt-5 flex flex-wrap items-center gap-2.5 border-l-2 pl-3 ${
                  isContextual ? "border-amber-400" : "border-teal-400"
                }`}
              >
                <h3 className="text-base font-semibold tracking-tight text-white">
                  {heading}
                </h3>
                {isContextual && (
                  <span className="font-mono-tech rounded border border-amber-400/35 bg-amber-400/10 px-2 py-0.5 text-[10px] tracking-wider text-amber-300 uppercase">
                    Historical Context · Not a Quote
                  </span>
                )}
              </div>
            );
          }

          if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
            return (
              <div key={idx} className="flex gap-2.5 pl-1.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300/80" />
                <div>{renderInlineCitations(trimmed.slice(2), maxRef, onCitationClick)}</div>
              </div>
            );
          }

          return <p key={idx}>{renderInlineCitations(trimmed, maxRef, onCitationClick)}</p>;
        })}
      </div>
    </section>
  );
}
