"use client";

import { useEffect, useState } from "react";
import {
  CARD_TEMPLATES,
  CardLanguageMode,
  CardTemplateId,
  renderCitationToCanvas,
} from "@/lib/exportImage";
import { SourceCitation } from "@/lib/types";

interface ImageExportModalProps {
  source: SourceCitation;
  apiBase: string;
  initialTranslation: string | null;
  onClose: () => void;
}

const LANG_OPTIONS: Array<{ id: CardLanguageMode; label: string }> = [
  { id: "en", label: "English Only" },
  { id: "both", label: "Arabic + English" },
  { id: "ar", label: "Arabic Only" },
];

export function ImageExportModal({
  source,
  apiBase,
  initialTranslation,
  onClose,
}: ImageExportModalProps) {
  const [template, setTemplate] = useState<CardTemplateId>("latex");
  const [langMode, setLangMode] = useState<CardLanguageMode>("en");
  const [translation, setTranslation] = useState<string | null>(initialTranslation);
  const [loadingTrans, setLoadingTrans] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  // Auto-fetch English translation whenever English Only or Bilingual mode is active
  useEffect(() => {
    if ((langMode === "en" || langMode === "both") && !translation && !loadingTrans) {
      let active = true;
      setLoadingTrans(true);
      fetch(`${apiBase}/api/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: source.id }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { translation?: string } | null) => {
          if (active && data?.translation) {
            setTranslation(data.translation);
          }
        })
        .finally(() => {
          if (active) setLoadingTrans(false);
        });
      return () => {
        active = false;
      };
    }
  }, [langMode, translation, loadingTrans, apiBase, source.id]);

  useEffect(() => {
    if ((langMode === "en" || langMode === "both") && !translation) {
      return;
    }
    let active = true;
    setRendering(true);
    renderCitationToCanvas({
      source,
      template,
      langMode,
      translation,
    })
      .then((canvas) => {
        if (active) {
          setPreviewUrl(canvas.toDataURL("image/png"));
        }
      })
      .finally(() => {
        if (active) setRendering(false);
      });
    return () => {
      active = false;
    };
  }, [source, template, langMode, translation]);

  function downloadPng() {
    if (!previewUrl) return;
    const safeSlug = source.book_id.split(".").pop() || "citation";
    const a = document.createElement("a");
    a.href = previewUrl;
    a.download = `taymi-${safeSlug}-v${source.vol_start}-p${source.page_start}-${template}-${langMode}.png`;
    a.click();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0b0f16] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-3.5">
          <div>
            <h2 className="font-mono-tech text-xs font-semibold tracking-wider text-amber-300 uppercase">
              Book Card Studio · Download as PNG
            </h2>
            <p className="text-xs text-slate-400">
              {source.title_en} · Vol. {source.vol_start}, p. {source.page_start}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="font-mono-tech rounded-lg border border-white/15 px-3 py-1 text-xs text-slate-300 hover:bg-white/10"
          >
            CLOSE
          </button>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#070a0f] px-5 py-3">
          <div className="flex flex-wrap gap-2">
            {CARD_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setTemplate(tpl.id)}
                className={`rounded-xl border px-3 py-1.5 text-left transition ${
                  template === tpl.id
                    ? "border-amber-400/70 bg-amber-400/15 text-amber-200"
                    : "border-white/10 bg-white/[0.02] text-slate-400 hover:border-white/25 hover:text-slate-200"
                }`}
              >
                <div className="font-mono-tech text-[11px] font-semibold">{tpl.name}</div>
                <div className="text-[10px] text-slate-500">{tpl.subtitle}</div>
              </button>
            ))}
          </div>

          <div className="font-mono-tech inline-flex rounded-xl border border-white/10 bg-[#05070a] p-1 text-[11px]">
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLangMode(opt.id)}
                className={`rounded-lg px-2.5 py-1 transition ${
                  langMode === opt.id
                    ? "bg-teal-400/20 font-semibold text-teal-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-[#05070a] p-5">
          {loadingTrans && !translation ? (
            <div className="font-mono-tech py-16 text-center text-xs text-teal-300">
              Translating passage into English…
            </div>
          ) : previewUrl ? (
            <img
              src={previewUrl}
              alt="Citation card preview"
              className="mx-auto max-w-full rounded-lg border border-white/10 shadow-xl"
            />
          ) : (
            <div className="py-16 text-center text-sm text-slate-400">Rendering book plate…</div>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-white/10 px-5 py-3.5">
          <span className="font-mono-tech text-[11px] text-slate-500">
            {loadingTrans
              ? "Translating…"
              : rendering
                ? "Updating preview…"
                : "1080px book-plate PNG · source URL & timestamp"}
          </span>
          <button
            type="button"
            onClick={downloadPng}
            disabled={!previewUrl || rendering || loadingTrans}
            className="font-mono-tech rounded-xl border border-amber-300/40 bg-gradient-to-r from-amber-400 via-amber-300 to-teal-300 px-5 py-2 text-xs font-bold tracking-wider text-slate-950 uppercase transition hover:brightness-110 disabled:opacity-45"
          >
            Download PNG
          </button>
        </footer>
      </div>
    </div>
  );
}
