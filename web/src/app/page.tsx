"use client";

import { useEffect, useRef, useState } from "react";
import { ReferenceCard } from "@/components/ReferenceCard";
import { ResearchAnswer } from "@/components/ResearchAnswer";
import { BookSummary, SourceCitation } from "@/lib/types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8787";
const HISTORY_KEY = "taymi_ai_history_v1";

const SAMPLE_QUESTIONS = [
  "What did Ibn Taymiyya say about Bengalis?",
  "Majmu al-Fatawa vol 3 page 45",
  "How does Ibn Taymiyya reconcile reason and revelation in Dar' Ta'arud?",
  "ما حكم الحلف بغير الله عند ابن تيمية؟",
];

type LlmEngine = "groq" | "groq-fast" | "gemini";

interface ResolvedFilter {
  bookId?: string | null;
  bookTitle?: string | null;
  vol?: number | null;
  page?: number | null;
}

interface HistoryItem {
  query: string;
  mode: "ask" | "search";
  engine?: LlmEngine;
  bookId: string;
  vol?: string;
  page?: string;
}

export default function HomePage() {
  const [mode, setMode] = useState<"ask" | "search">("ask");
  const [engine, setEngine] = useState<LlmEngine>("groq");
  const [query, setQuery] = useState("");
  const [selectedBook, setSelectedBook] = useState("");
  const [volInput, setVolInput] = useState("");
  const [pageInput, setPageInput] = useState("");
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [sources, setSources] = useState<SourceCitation[]>([]);
  const [resolvedFilter, setResolvedFilter] = useState<ResolvedFilter | null>(null);
  const [highlightTerms, setHighlightTerms] = useState<string[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [answer, setAnswer] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  const [cached, setCached] = useState(false);
  const [exactHits, setExactHits] = useState<number | null>(null);
  const [highlightedRef, setHighlightedRef] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(HISTORY_KEY);
      if (saved) setHistory(JSON.parse(saved) as HistoryItem[]);
    } catch {
      // ignore localStorage access errors
    }

    fetch(`${API_BASE}/api/books`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { books?: BookSummary[] } | null) => {
        if (data?.books) setBooks(data.books);
      })
      .catch(() => {
        // API may not be running during static build
      });
  }, []);

  function pushHistory(item: HistoryItem) {
    setHistory((prev) => {
      const next = [
        item,
        ...prev.filter((p) => !(p.query === item.query && p.mode === item.mode)),
      ].slice(0, 8);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  }

  function clearHistory() {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      // ignore
    }
  }

  function stopStream() {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsLoading(false);
    setStatusMessage(null);
  }

  function jumpToCitation(refNum: number) {
    setHighlightedRef(refNum);
    requestAnimationFrame(() => {
      const el = document.getElementById(`ref-${refNum}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  function exportMarkdown() {
    const lines = [
      `# TAYMI AI — Research Export`,
      `**Query:** ${query}`,
      "",
      answer || "(Direct Scan Mode — Passages Only)",
      "",
      "## Verified References",
      ...sources.map((s) => {
        const cleanAr = s.title_ar && !s.title_ar.startsWith("0728IbnTaymiyya.") ? ` (${s.title_ar})` : "";
        return `\n### [${s.ref}] ${s.title_en}${cleanAr} — Vol. ${s.vol_start}, p. ${s.page_start}\n${
          s.breadcrumb ? `Section: ${s.breadcrumb}\n` : ""
        }\n> ${s.text_original}`;
      }),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "taymi-ai-research.md";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function fetchMoreScans() {
    if ((!query.trim() && !selectedBook && !volInput.trim() && !pageInput.trim()) || loadingMore || !hasMore) {
      return;
    }
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({
        limit: "10",
        offset: String(nextOffset),
      });
      if (query.trim()) params.set("q", query.trim());
      if (selectedBook) params.set("book_id", selectedBook);
      if (volInput.trim()) params.set("vol", volInput.trim());
      if (pageInput.trim()) params.set("page", pageInput.trim());

      const resp = await fetch(`${API_BASE}/api/search?${params.toString()}`);
      const data = (await resp.json()) as {
        sources?: SourceCitation[];
        hasMore?: boolean;
        nextOffset?: number;
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || "Failed to fetch more passages");

      const incoming = data.sources ?? [];
      setSources((prev) => {
        const seenIds = new Set(prev.map((s) => s.id));
        const deduped = incoming.filter((s) => !seenIds.has(s.id));
        return [...prev, ...deduped];
      });
      setHasMore(Boolean(data.hasMore));
      setNextOffset(data.nextOffset ?? nextOffset + incoming.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load more passages");
    } finally {
      setLoadingMore(false);
    }
  }

  async function runQuery(
    e?: React.FormEvent,
    overrideQuery?: string,
    overrideMode?: "ask" | "search",
    overrideEngine?: LlmEngine,
    overrideBook?: string,
    overrideVol?: string,
    overridePage?: string
  ) {
    e?.preventDefault();
    const q = (overrideQuery ?? query).trim();
    const activeMode = overrideMode ?? mode;
    const activeEngine = overrideEngine ?? engine;
    const activeDepth: "fast" | "deep" = activeEngine === "groq-fast" ? "fast" : "deep";
    const activeBook = overrideBook ?? selectedBook;
    const activeVol = (overrideVol ?? volInput).trim();
    const activePage = (overridePage ?? pageInput).trim();
    if (!q && !activeBook && !activeVol && !activePage) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setQuery(q);
    if (overrideMode) setMode(overrideMode);
    if (overrideEngine) setEngine(overrideEngine);
    if (overrideBook !== undefined) setSelectedBook(overrideBook);
    if (overrideVol !== undefined) setVolInput(overrideVol);
    if (overridePage !== undefined) setPageInput(overridePage);

    setError(null);
    setSources([]);
    setResolvedFilter(null);
    setHighlightTerms([]);
    setHasMore(false);
    setNextOffset(0);
    setAnswer("");
    setStatusMessage(activeMode === "ask" ? "Connecting to 124-book Damascus archive…" : null);
    setModelUsed(null);
    setCached(false);
    setExactHits(null);
    setHighlightedRef(null);
    setIsLoading(true);

    const historyLabel =
      q ||
      [
        books.find((b) => b.book_id === activeBook)?.title_en || activeBook,
        activeVol ? `Vol.${activeVol}` : "",
        activePage ? `p.${activePage}` : "",
      ]
        .filter(Boolean)
        .join(" ");

    pushHistory({
      query: historyLabel,
      mode: activeMode,
      engine: activeEngine,
      bookId: activeBook,
      vol: activeVol,
      page: activePage,
    });

    try {
      if (activeMode === "search") {
        const params = new URLSearchParams({ limit: "10", offset: "0" });
        if (q) params.set("q", q);
        if (activeBook) params.set("book_id", activeBook);
        if (activeVol) params.set("vol", activeVol);
        if (activePage) params.set("page", activePage);
        const resp = await fetch(`${API_BASE}/api/search?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = (await resp.json()) as {
          sources?: SourceCitation[];
          resolvedFilter?: ResolvedFilter;
          hasMore?: boolean;
          nextOffset?: number;
          exactKeywordCount?: number;
          expansion?: { arabic_exact?: string[]; arabic_broad?: string[]; concepts?: string[][] };
          error?: string;
        };
        if (!resp.ok) throw new Error(data.error || "Search failed");
        const fetched = data.sources ?? [];
        setSources(fetched);
        setResolvedFilter(data.resolvedFilter ?? null);
        setHasMore(Boolean(data.hasMore));
        setNextOffset(data.nextOffset ?? fetched.length);
        setExactHits(data.exactKeywordCount ?? null);
        setHighlightTerms([
          q,
          ...(data.expansion?.arabic_exact ?? []),
          ...(data.expansion?.concepts?.flat() ?? []),
        ]);
        return;
      }

      const parsedVol = activeVol && /^\d+$/.test(activeVol) ? Number(activeVol) : null;
      const parsedPage = activePage && /^\d+$/.test(activePage) ? Number(activePage) : null;

      const resp = await fetch(`${API_BASE}/api/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: q,
          book_id: activeBook || undefined,
          vol: parsedVol,
          page: parsedPage,
          depth: activeDepth,
          provider: activeEngine,
        }),
        signal: controller.signal,
      });

      if (!resp.ok || !resp.body) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Request failed (${resp.status})`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          let eventName = "message";
          let dataLine = "";
          for (const line of frame.split("\n")) {
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            if (line.startsWith("data:")) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;
          const payload = JSON.parse(dataLine) as Record<string, unknown>;

          if (eventName === "status") {
            setStatusMessage(String(payload.message ?? ""));
          } else if (eventName === "sources") {
            const srcs = (payload.sources as SourceCitation[]) ?? [];
            const exp = payload.expansion as
              | { arabic_exact?: string[]; arabic_broad?: string[]; concepts?: string[][] }
              | undefined;
            setSources(srcs);
            if (payload.resolvedFilter) {
              setResolvedFilter(payload.resolvedFilter as ResolvedFilter);
            }
            setCached(Boolean(payload.cached));
            setHasMore(Boolean(payload.hasMore));
            setNextOffset(typeof payload.nextOffset === "number" ? payload.nextOffset : srcs.length);
            setHighlightTerms([
              q,
              ...(exp?.arabic_exact ?? []),
              ...(exp?.concepts?.flat() ?? []),
            ]);
            if (typeof payload.exactKeywordCount === "number") {
              setExactHits(payload.exactKeywordCount);
            }
          } else if (eventName === "delta") {
            setAnswer((prev) => prev + String(payload.text ?? ""));
          } else if (eventName === "done") {
            setModelUsed((payload.model as string) ?? null);
            setStatusMessage(null);
          } else if (eventName === "error") {
            setError(String(payload.message ?? "Stream error"));
            setStatusMessage(null);
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError(err instanceof Error ? err.message : "Unexpected error");
      setStatusMessage(null);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.07] pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <img
              src="/neofetch-emblem.svg"
              alt="TAYMI AI"
              className="h-10 w-10 rounded-xl border border-white/15 object-cover"
            />
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              TAYMI{" "}
              <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-teal-300 bg-clip-text text-transparent">
                AI
              </span>
            </h1>
            <span className="font-arabic text-xl text-amber-200/75" dir="rtl">
              موسوعة شيخ الإسلام ابن تيمية
            </span>
          </div>

          <p className="text-sm text-slate-400">
            Search across {books.length || 124} works of Ibn Taymiyya with direct Arabic citations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="font-mono-tech flex items-center gap-2 rounded-full border border-white/10 bg-[#0d121a]/90 px-3.5 py-1.5 text-[11px] text-slate-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
            <span>{books.length || 124} WORKS · 11.9M WORDS</span>
          </div>

          <a
            href="https://github.com/dorrmant"
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono-tech inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#0d121a]/90 px-3.5 py-1.5 text-[11px] text-slate-200 transition hover:border-teal-400/50 hover:text-teal-200"
            title="GitHub · @dorrmant"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
              <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.11.78-.25.78-.55 0-.27-.01-1.18-.02-2.14-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.67.79.55A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
            </svg>
            <span>@dorrmant</span>
          </a>

          {sources.length > 0 && (
            <button
              type="button"
              onClick={exportMarkdown}
              className="font-mono-tech rounded-full border border-amber-400/35 bg-amber-400/10 px-3.5 py-1.5 text-[11px] font-medium text-amber-200 transition hover:border-amber-300 hover:bg-amber-400/20"
            >
              EXPORT .MD
            </button>
          )}
        </div>
      </header>

      <section className="relative mb-7 overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0b0f16]/85 p-4 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl sm:p-5">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-400/45 to-transparent" />

        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="font-mono-tech inline-flex rounded-xl border border-white/[0.08] bg-[#06080c] p-1 text-[11px]">
              <button
                type="button"
                onClick={() => setMode("ask")}
                className={`rounded-lg px-3.5 py-1.5 font-medium tracking-wide transition ${
                  mode === "ask"
                    ? "bg-gradient-to-r from-teal-500/90 to-emerald-500/80 text-slate-950 shadow-[0_0_16px_-4px_rgba(45,212,191,0.7)]"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                SYNTHESIS // AI
              </button>
              <button
                type="button"
                onClick={() => setMode("search")}
                className={`rounded-lg px-3.5 py-1.5 font-medium tracking-wide transition ${
                  mode === "search"
                    ? "bg-gradient-to-r from-amber-300 to-amber-500 text-slate-950 shadow-[0_0_16px_-4px_rgba(212,175,55,0.65)]"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                DIRECT SCAN // UNLIMITED
              </button>
            </div>

            {mode === "ask" && (
              <div className="font-mono-tech inline-flex rounded-xl border border-white/[0.08] bg-[#06080c] p-1 text-[10px]">
                <button
                  type="button"
                  onClick={() => setEngine("groq")}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    engine === "groq"
                      ? "bg-teal-400/20 text-teal-200"
                      : "text-slate-500 hover:text-slate-300"
                  }`}
                  title="Groq openai/gpt-oss-120b · 12 passages + deep reasoning"
                >
                  GROQ // 120B
                </button>
                <button
                  type="button"
                  onClick={() => setEngine("groq-fast")}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    engine === "groq-fast"
                      ? "bg-emerald-400/20 text-emerald-200"
                      : "text-slate-500 hover:text-slate-300"
                  }`}
                  title="Groq qwen/qwen3.8-27b · ultra-fast streaming"
                >
                  GROQ // 27B
                </button>
                <button
                  type="button"
                  onClick={() => setEngine("gemini")}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    engine === "gemini"
                      ? "bg-amber-400/20 text-amber-200"
                      : "text-slate-500 hover:text-slate-300"
                  }`}
                  title="Gemini 3.6 Flash · 12-passage synthesis (falls back to Groq)"
                >
                  GEMINI // 3.6
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedBook}
              onChange={(e) => setSelectedBook(e.target.value)}
              className="font-mono-tech max-w-[240px] rounded-xl border border-white/10 bg-[#06080c] px-3 py-2 text-[11px] text-slate-200 focus:border-amber-400/60 focus:outline-none sm:max-w-xs"
            >
              <option value="">SCOPE: ALL WORKS ({books.length || 124})</option>
              {books.map((b) => {
                const showAr = b.title_ar && !b.title_ar.startsWith("0728IbnTaymiyya.");
                return (
                  <option key={b.book_id} value={b.book_id}>
                    {b.title_en}
                    {showAr ? ` (${b.title_ar})` : ""}
                  </option>
                );
              })}
            </select>

            <input
              type="text"
              inputMode="numeric"
              value={volInput}
              onChange={(e) => setVolInput(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="Vol"
              aria-label="Volume number"
              className="font-mono-tech w-16 rounded-xl border border-white/10 bg-[#06080c] px-2.5 py-2 text-center text-[11px] text-slate-200 placeholder-slate-500 focus:border-amber-400/60 focus:outline-none"
            />
            <input
              type="text"
              inputMode="numeric"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="Page"
              aria-label="Page number"
              className="font-mono-tech w-16 rounded-xl border border-white/10 bg-[#06080c] px-2.5 py-2 text-center text-[11px] text-slate-200 placeholder-slate-500 focus:border-amber-400/60 focus:outline-none"
            />
          </div>
        </div>

        <form onSubmit={(e) => runQuery(e)} className="flex flex-col gap-3 sm:flex-row">
          <div className="flex flex-1 flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-xl border border-white/10 bg-[#06080c]/95 px-3 py-2.5 transition focus-within:border-teal-400/60 focus-within:shadow-[0_0_24px_-8px_rgba(45,212,191,0.45)] sm:flex-nowrap sm:py-2">
            <div className="flex shrink-0 items-center gap-2">
              <img
                src="/neofetch-emblem.svg"
                alt="taymi"
                className="h-6 w-6 shrink-0 rounded-md border border-amber-400/30 object-cover sm:h-7 sm:w-7"
              />
              <span className="font-mono-tech inline-flex shrink-0 items-center text-[11px] select-none sm:text-xs">
                <span className="text-amber-300">taymi</span>
                <span className="text-slate-600">@</span>
                <span className="text-teal-300">damascus-0728</span>
                <span className="ml-1.5 text-slate-500">❯</span>
              </span>
            </div>
            <input
              type="text"
              dir="auto"
              maxLength={500}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ask or jump by book, vol & page (e.g. Majmu al-Fatawa vol 3 p 45)..."
              className="min-w-[180px] flex-1 bg-transparent py-1 text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
            />
          </div>
          {isLoading ? (
            <button
              type="button"
              onClick={stopStream}
              className="font-mono-tech rounded-xl border border-rose-400/50 bg-rose-500/20 px-7 py-3.5 text-xs font-bold tracking-wider text-rose-200 uppercase transition hover:bg-rose-500/35"
            >
              STOP
            </button>
          ) : (
            <button
              type="submit"
              disabled={!query.trim() && !selectedBook && !volInput.trim() && !pageInput.trim()}
              className="font-mono-tech rounded-xl border border-amber-300/40 bg-gradient-to-r from-amber-400 via-amber-300 to-teal-300 px-7 py-3.5 text-xs font-bold tracking-wider text-slate-950 uppercase shadow-[0_0_25px_-6px_rgba(212,175,55,0.5)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {mode === "ask" ? "Ask" : "Scan"}
            </button>
          )}
        </form>

        <div className="mt-3.5 flex flex-wrap gap-2">
          {SAMPLE_QUESTIONS.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => runQuery(undefined, sample)}
              className="rounded-full border border-white/[0.08] bg-[#070a0f]/80 px-3 py-1 text-xs text-slate-400 transition hover:border-amber-400/45 hover:text-amber-200"
            >
              {sample}
            </button>
          ))}
        </div>

        <div className="font-mono-tech mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
          <span className="text-amber-300/80 uppercase">PRECISE QUERY FORM:</span>
          <span>
            <code className="text-slate-300">&quot;exact phrase&quot;</code> quote
          </span>
          <span>
            <code className="text-slate-300">term1 AND term2</code> both in chunk
          </span>
          <span>
            <code className="text-slate-300">term1 NEAR term2</code> nearby
          </span>
          <span>
            <code className="text-slate-300">-term</code> exclude
          </span>
          <span>
            <code className="text-slate-300">Book vol X p Y</code> jump to page
          </span>
        </div>

        {history.length > 0 && (
          <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
            <span className="font-mono-tech text-[10px] tracking-wider text-slate-500 uppercase">
              RECENT:
            </span>
            {history.map((h, i) => (
              <button
                key={`${h.query}-${i}`}
                type="button"
                onClick={() =>
                  runQuery(undefined, h.query, h.mode, h.engine || "groq", h.bookId, h.vol ?? "", h.page ?? "")
                }
                className="max-w-[230px] truncate rounded-md border border-white/[0.07] bg-white/[0.02] px-2.5 py-1 text-[11px] text-slate-400 transition hover:border-teal-400/40 hover:text-teal-200"
                title={h.query}
              >
                {h.query}
              </button>
            ))}
            <button
              type="button"
              onClick={clearHistory}
              className="font-mono-tech ml-auto text-[10px] text-slate-600 hover:text-slate-400"
            >
              CLEAR
            </button>
          </div>
        )}
      </section>

      {error && (
        <div className="mb-6 rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className={`grid gap-6 ${mode === "ask" ? "lg:grid-cols-12" : ""}`}>
        {mode === "ask" && (answer || isLoading || statusMessage) && (
          <div className="lg:col-span-7">
            <ResearchAnswer
              markdown={answer}
              isStreaming={isLoading}
              statusMessage={statusMessage}
              modelUsed={modelUsed}
              cached={cached}
              maxRef={sources.length}
              onCitationClick={jumpToCitation}
            />
          </div>
        )}

        {(sources.length > 0 || exactHits !== null) && (
          <section className={`space-y-4 ${mode === "ask" ? "lg:col-span-5" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-mono-tech text-xs font-semibold tracking-widest text-amber-200/90 uppercase">
                  Verified Citations ({sources.length})
                </h2>
                {resolvedFilter && (resolvedFilter.bookTitle || resolvedFilter.vol || resolvedFilter.page) && (
                  <span className="font-mono-tech rounded-md border border-teal-400/30 bg-teal-400/10 px-2 py-0.5 text-[10px] text-teal-200">
                    {[
                      resolvedFilter.bookTitle,
                      resolvedFilter.vol ? `Vol. ${resolvedFilter.vol}` : null,
                      resolvedFilter.page ? `p. ${resolvedFilter.page}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
              </div>
              {exactHits !== null && (
                <span className="font-mono-tech text-[11px] text-slate-400">
                  EXACT HITS: <strong className="text-teal-300">{exactHits}</strong>
                </span>
              )}
            </div>

            {sources.length === 0 && !isLoading ? (
              <div className="rounded-xl border border-white/[0.08] bg-[#0c1017]/80 p-5 text-sm text-slate-400">
                No matching passages were found in the selected scope.
              </div>
            ) : (
              <div className="space-y-4">
                {sources.map((src) => (
                  <ReferenceCard
                    key={src.id}
                    source={src}
                    apiBase={API_BASE}
                    highlighted={highlightedRef === src.ref}
                    highlightTerms={highlightTerms}
                  />
                ))}

                {hasMore && (
                  <button
                    type="button"
                    onClick={fetchMoreScans}
                    disabled={loadingMore}
                    className="font-mono-tech w-full rounded-xl border border-amber-400/35 bg-amber-400/10 px-4 py-3 text-xs font-semibold tracking-wider text-amber-200 uppercase transition hover:border-amber-300 hover:bg-amber-400/20 disabled:opacity-50"
                  >
                    {loadingMore
                      ? "FETCHING MORE PASSAGES…"
                      : "+ FETCH 10 MORE PASSAGES"}
                  </button>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
