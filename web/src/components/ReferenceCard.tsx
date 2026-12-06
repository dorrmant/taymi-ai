"use client";

import React, { useState } from "react";
import { ImageExportModal } from "@/components/ImageExportModal";
import { NeighborPassage, SourceCitation } from "@/lib/types";

interface ReferenceCardProps {
  source: SourceCitation;
  apiBase: string;
  highlighted?: boolean;
  highlightTerms?: string[];
}

const MATCH_BADGE: Record<SourceCitation["match_type"], { label: string; cls: string }> = {
  hybrid: { label: "HYBRID", cls: "border-teal-400/30 bg-teal-400/10 text-teal-300" },
  keyword: { label: "LEXICAL", cls: "border-amber-400/30 bg-amber-400/10 text-amber-300" },
  semantic: { label: "VECTOR", cls: "border-sky-400/30 bg-sky-400/10 text-sky-300" },
};

const DIACRITICS_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

function normArabicWord(s: string): string {
  return s
    .replace(DIACRITICS_RE, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .trim();
}

function renderHighlightedArabic(text: string, terms: string[]): React.ReactNode {
  const normTargets = Array.from(
    new Set(
      terms
        .flatMap((t) => t.split(/\s+/))
        .map(normArabicWord)
        .filter((w) => w.length >= 2)
    )
  );
  if (normTargets.length === 0) return text;

  const tokens = text.split(/(\s+)/);
  return tokens.map((tok, i) => {
    if (!tok.trim()) return tok;
    const nw = normArabicWord(tok);
    if (nw && normTargets.some((t) => nw.includes(t))) {
      return (
        <mark key={i} className="rounded bg-amber-400/25 px-0.5 text-amber-200">
          {tok}
        </mark>
      );
    }
    return tok;
  });
}

export function ReferenceCard({
  source,
  apiBase,
  highlighted,
  highlightTerms = [],
}: ReferenceCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [loadingCtx, setLoadingCtx] = useState(false);
  const [neighbors, setNeighbors] = useState<NeighborPassage[] | null>(null);
  const [translation, setTranslation] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showImageModal, setShowImageModal] = useState(false);

  const hasCleanArabicTitle =
    Boolean(source.title_ar) && !source.title_ar.startsWith("0728IbnTaymiyya.");

  const volPage =
    source.vol_start === source.vol_end && source.page_start === source.page_end
      ? `VOL.${String(source.vol_start).padStart(2, "0")} · P.${source.page_start}`
      : `VOL.${String(source.vol_start).padStart(2, "0")} P.${source.page_start} – VOL.${String(
          source.vol_end
        ).padStart(2, "0")} P.${source.page_end}`;

  const badge = MATCH_BADGE[source.match_type];

  async function toggleContext() {
    if (expanded) {
      setExpanded(false);
      return;
    }
    setExpanded(true);
    if (neighbors !== null) return;

    setLoadingCtx(true);
    try {
      const resp = await fetch(`${apiBase}/api/passage/${encodeURIComponent(source.id)}`);
      if (resp.ok) {
        const data = (await resp.json()) as { neighbors?: NeighborPassage[] };
        setNeighbors(data.neighbors ?? []);
      }
    } finally {
      setLoadingCtx(false);
    }
  }

  async function translateThisPassage() {
    if (translation) {
      setTranslation(null);
      return;
    }
    setTranslating(true);
    try {
      const resp = await fetch(`${apiBase}/api/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: source.id }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { translation?: string };
        setTranslation(data.translation ?? "Translation unavailable.");
      }
    } finally {
      setTranslating(false);
    }
  }

  async function copyCitation() {
    const titlePart = hasCleanArabicTitle
      ? `${source.title_en} (${source.title_ar})`
      : source.title_en;
    const text = `[${source.ref}] ${titlePart}, ${volPage}\n${source.text_original}${
      translation ? `\n\nEnglish Translation:\n${translation}` : ""
    }`;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const cleanDisplay = (t: string) => t.replace(/@Q[BE]@/g, "").replace(/\s{2,}/g, " ").trim();

  const prevPassage = neighbors?.find((n) => n.chunk_index < source.chunk_index);
  const nextPassage = neighbors?.find((n) => n.chunk_index > source.chunk_index);

  return (
    <article
      id={`ref-${source.ref}`}
      className={`group relative scroll-mt-6 overflow-hidden rounded-2xl border p-4 backdrop-blur-md transition-all ${
        highlighted
          ? "border-amber-400 bg-[#121722] ring-2 ring-amber-400/60 shadow-[0_0_32px_-6px_rgba(212,175,55,0.55)]"
          : "border-white/[0.08] bg-[#0c1017]/80 hover:border-teal-400/30 hover:bg-[#0e131c]/90"
      }`}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-400/35 to-transparent" />

      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-white/[0.06] pb-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech inline-flex h-6 min-w-7 items-center justify-center rounded-md border border-amber-400/40 bg-amber-400/10 px-1.5 text-[11px] font-semibold text-amber-300">
              {String(source.ref).padStart(2, "0")}
            </span>
            <h3 className="text-sm font-semibold tracking-tight text-slate-100">
              {source.title_en}
            </h3>
            {hasCleanArabicTitle && (
              <span className="font-arabic text-sm text-amber-200/90" dir="rtl">
                {source.title_ar}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <span className="font-mono-tech rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 text-teal-300">
              {volPage}
            </span>
            {source.edition_info && (
              <span className="truncate text-slate-500">{source.edition_info}</span>
            )}
          </div>
          {source.breadcrumb && (
            <p className="font-arabic text-xs text-slate-400/90" dir="rtl">
              {source.breadcrumb}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`font-mono-tech rounded-md border px-2 py-0.5 text-[10px] tracking-wider ${badge.cls}`}>
            {badge.label}
          </span>
          <button
            type="button"
            onClick={translateThisPassage}
            disabled={translating}
            className="font-mono-tech rounded-lg border border-teal-400/30 bg-teal-400/10 px-2.5 py-1 text-[11px] text-teal-200 transition hover:border-teal-300/60 hover:bg-teal-400/20 disabled:opacity-50"
          >
            {translating ? "DECODING…" : translation ? "HIDE EN" : "TRANSLATE"}
          </button>
          <button
            type="button"
            onClick={() => setShowImageModal(true)}
            className="font-mono-tech rounded-lg border border-amber-400/35 bg-amber-400/10 px-2.5 py-1 text-[11px] text-amber-200 transition hover:border-amber-300/60 hover:bg-amber-400/20"
            title="Download book-style card image"
          >
            IMAGE
          </button>
          <button
            type="button"
            onClick={copyCitation}
            className="font-mono-tech rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-white/25 hover:bg-white/[0.08]"
          >
            {copied ? "COPIED" : "COPY"}
          </button>
        </div>
      </header>

      <div className="mt-3 space-y-3">
        {translation && (
          <div className="rounded-xl border border-teal-400/25 bg-teal-950/20 p-3.5 text-[13px] leading-relaxed text-slate-200">
            <div className="font-mono-tech mb-1.5 flex items-center gap-2 text-[10px] font-semibold tracking-widest text-teal-300 uppercase">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
              English Translation
            </div>
            {translation}
          </div>
        )}

        {expanded && prevPassage && (
          <div className="rounded-xl border border-white/[0.06] bg-[#07090e] p-3">
            <div className="font-mono-tech mb-1 text-[10px] tracking-wider text-slate-500 uppercase">
              Preceding · Vol.{prevPassage.vol_start} P.{prevPassage.page_start}
            </div>
            <p className="font-arabic text-base text-slate-400" dir="rtl">
              {cleanDisplay(prevPassage.text_original)}
            </p>
          </div>
        )}

        <div className="rounded-xl border border-white/[0.05] bg-[#070a0f]/90 px-4 py-3">
          <p className="font-arabic text-[19px] text-slate-100" dir="rtl">
            {renderHighlightedArabic(cleanDisplay(source.text_original), highlightTerms)}
          </p>
        </div>

        {expanded && nextPassage && (
          <div className="rounded-xl border border-white/[0.06] bg-[#07090e] p-3">
            <div className="font-mono-tech mb-1 text-[10px] tracking-wider text-slate-500 uppercase">
              Following · Vol.{nextPassage.vol_start} P.{nextPassage.page_start}
            </div>
            <p className="font-arabic text-base text-slate-400" dir="rtl">
              {cleanDisplay(nextPassage.text_original)}
            </p>
          </div>
        )}
      </div>

      <footer className="mt-3 flex items-center justify-between pt-1">
        <button
          type="button"
          onClick={toggleContext}
          className="font-mono-tech text-[11px] tracking-wide text-amber-300/85 transition hover:text-amber-200"
        >
          {loadingCtx
            ? "LOADING ADJACENT FOLIOS…"
            : expanded
              ? "− COLLAPSE CONTEXT"
              : "+ READ SURROUNDING CONTEXT (±1)"}
        </button>
      </footer>

      {showImageModal && (
        <ImageExportModal
          source={source}
          apiBase={apiBase}
          initialTranslation={translation}
          onClose={() => setShowImageModal(false)}
        />
      )}
    </article>
  );
}
