"use client";

import { useEffect, useState } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

const PhotoSaver = registerPlugin<{
  saveImage(options: { base64: string }): Promise<{ saved: boolean }>;
}>("PhotoSaver");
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

function stripDataUrlPrefix(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array<ArrayBuffer> {
  const base64 = stripDataUrlPrefix(dataUrl);
  const bin = atob(base64);
  const buf = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function isAppleMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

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
  const [transError, setTransError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const isNativeIos = Capacitor.isNativePlatform();
  const isAppleTouch = isNativeIos || isAppleMobileDevice();

  // Fetch English translation once when English Only or Bilingual mode is active
  useEffect(() => {
    if ((langMode !== "en" && langMode !== "both") || translation || transError) {
      return;
    }
    let active = true;
    setLoadingTrans(true);
    fetch(`${apiBase}/api/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: source.id }),
    })
      .then(async (r) => {
        if (!r.ok) {
          const err = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || `Translation failed (${r.status})`);
        }
        return r.json() as Promise<{ translation?: string }>;
      })
      .then((data) => {
        if (!active) return;
        if (data?.translation) {
          setTranslation(data.translation);
        } else {
          setTransError("Translation unavailable.");
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setTransError(err instanceof Error ? err.message : "Translation unavailable.");
        }
      })
      .finally(() => {
        if (active) setLoadingTrans(false);
      });
    return () => {
      active = false;
    };
  }, [langMode, translation, transError, apiBase, source.id]);

  useEffect(() => {
    if ((langMode === "en" || langMode === "both") && !translation) {
      return;
    }
    let active = true;
    setRendering(true);
    setSaveMsg(null);
    renderCitationToCanvas({
      source,
      template,
      langMode,
      translation,
    })
      .then((canvas) => {
        if (active) {
          const url = canvas.toDataURL("image/png");
          if (!url || url === "data:,") {
            setSaveMsg("Image rendering exceeded browser canvas limits.");
            return;
          }
          setPreviewUrl(url);
        }
      })
      .catch(() => {
        if (active) {
          setSaveMsg("Failed to render book-plate preview.");
        }
      })
      .finally(() => {
        if (active) setRendering(false);
      });
    return () => {
      active = false;
    };
  }, [source, template, langMode, translation]);

  async function shareNativeFile() {
    if (!previewUrl || saving) return;
    const safeSlug = source.book_id.split(".").pop() || "citation";
    const filename = `taymi-${safeSlug}-v${source.vol_start}-p${source.page_start}-${template}-${langMode}.png`;
    setSaving(true);
    setSaveMsg(null);
    try {
      const written = await Filesystem.writeFile({
        path: filename,
        data: stripDataUrlPrefix(previewUrl),
        directory: Directory.Cache,
      });
      await Share.share({
        title: filename,
        text: `${source.title_en} · Vol. ${source.vol_start}, p. ${source.page_start}`,
        url: written.uri,
        dialogTitle: "Share Citation Card",
      });
    } catch (err: unknown) {
      if (err instanceof Error && (err.name === "AbortError" || /cancel/i.test(err.message))) {
        return;
      }
      setSaveMsg("Could not open share sheet.");
    } finally {
      setSaving(false);
    }
  }

  async function saveOrDownloadPng() {
    if (!previewUrl || saving) return;
    const safeSlug = source.book_id.split(".").pop() || "citation";
    const filename = `taymi-${safeSlug}-v${source.vol_start}-p${source.page_start}-${template}-${langMode}.png`;

    setSaving(true);
    setSaveMsg(null);

    try {
      // 1. Native iOS / Capacitor app: save directly into Apple Photos / Gallery
      if (Capacitor.isNativePlatform()) {
        await PhotoSaver.saveImage({ base64: stripDataUrlPrefix(previewUrl) });
        setSaveMsg("Saved directly to Photos!");
        return;
      }

      // Convert synchronously while user gesture is active for iOS Safari Web Share API
      const bytes = dataUrlToUint8Array(previewUrl);
      const blob = new Blob([bytes], { type: "image/png" });
      const file = new File([blob], filename, { type: "image/png" });

      // 2. iOS Safari / PWA Web Share Level 2 (native Share Sheet -> Save Image)
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: `${source.title_en} · Vol. ${source.vol_start}, p. ${source.page_start}`,
        });
        setSaveMsg("Share sheet opened.");
        return;
      }

      // 3. Fallback for iOS webviews without file share vs desktop browsers
      const blobUrl = URL.createObjectURL(blob);
      if (isAppleTouch) {
        window.open(blobUrl, "_blank", "noopener,noreferrer");
        setSaveMsg("Press & hold the card image above → Save to Photos.");
      } else {
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = filename;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setSaveMsg("Downloaded PNG.");
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 20000);
    } catch (err: unknown) {
      // User dismissing the iOS Share Sheet throws AbortError — don't surface as failure
      if (err instanceof Error && (err.name === "AbortError" || /cancel/i.test(err.message))) {
        return;
      }
      setSaveMsg("Could not auto-save — press & hold the preview image to save to Photos.");
    } finally {
      setSaving(false);
    }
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
              Book Card Studio · Export PNG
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
                onClick={() => {
                  setTransError(null);
                  setLangMode(opt.id);
                }}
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
          ) : transError && (langMode === "en" || langMode === "both") && !translation ? (
            <div className="mx-auto max-w-md py-12 text-center">
              <p className="font-mono-tech text-xs text-rose-300">{transError}</p>
              <button
                type="button"
                onClick={() => setLangMode("ar")}
                className="font-mono-tech mt-3 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-1.5 text-xs text-amber-200 hover:bg-amber-400/20"
              >
                Switch to Arabic Only
              </button>
            </div>
          ) : previewUrl ? (
            <div className="flex flex-col items-center gap-2">
              <img
                src={previewUrl}
                alt="Citation card preview"
                style={{ WebkitTouchCallout: "default" }}
                className="mx-auto max-w-full rounded-lg border border-white/10 shadow-xl"
              />
              {isAppleTouch && (
                <p className="font-mono-tech text-[10px] text-slate-500">
                  Tip: Tap {isNativeIos ? "Save / Share PNG" : "Share / Save PNG"} below or press
                  and hold the image to Save to Photos.
                </p>
              )}
            </div>
          ) : (
            <div className="py-16 text-center text-sm text-slate-400">Rendering book plate…</div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-3.5">
          <span className="font-mono-tech text-[11px] text-slate-400">
            {saveMsg
              ? saveMsg
              : loadingTrans
                ? "Translating…"
                : rendering
                  ? "Updating preview…"
                  : "1080px book-plate PNG · source URL & timestamp"}
          </span>
          <div className="flex items-center gap-2">
            {isNativeIos && (
              <button
                type="button"
                onClick={shareNativeFile}
                disabled={!previewUrl || rendering || loadingTrans || saving}
                className="font-mono-tech rounded-xl border border-white/20 bg-white/[0.04] px-3.5 py-2 text-xs font-semibold tracking-wider text-slate-200 uppercase transition hover:bg-white/10 disabled:opacity-45"
              >
                Share
              </button>
            )}
            <button
              type="button"
              onClick={saveOrDownloadPng}
              disabled={!previewUrl || rendering || loadingTrans || saving}
              className="font-mono-tech rounded-xl border border-amber-300/40 bg-gradient-to-r from-amber-400 via-amber-300 to-teal-300 px-5 py-2 text-xs font-bold tracking-wider text-slate-950 uppercase transition hover:brightness-110 disabled:opacity-45"
            >
              {saving
                ? "Saving…"
                : isNativeIos
                  ? "Save to Photos"
                  : isAppleTouch
                    ? "Save / Share PNG"
                    : "Download PNG"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
