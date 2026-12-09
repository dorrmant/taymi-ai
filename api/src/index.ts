import { parseCitationQuery } from "./citations";
import {
  expandQueryToArabic,
  LlmProviderChoice,
  streamGroundedResearch,
  translatePassage,
} from "./llm";
import {
  checkAndIncrementRateLimit,
  getCachedAnswer,
  setCachedAnswer,
  sha256Hex,
} from "./ratelimit";
import { hybridRetrieve } from "./retrieval";
import { BookRow, Env } from "./types";

let cachedBooksList: BookRow[] | null = null;
async function getBooksCached(db: D1Database): Promise<BookRow[]> {
  if (cachedBooksList && cachedBooksList.length > 0) return cachedBooksList;
  const res = await db.prepare("SELECT * FROM books ORDER BY word_count DESC").all<BookRow>();
  cachedBooksList = res.results ?? [];
  return cachedBooksList;
}

function corsHeaders(env: Env): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

function jsonResp(data: unknown, env: Env, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(env) },
  });
}

function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // 1. Health & optional Qdrant keep-alive ping
    if (path === "/api/health" && request.method === "GET") {
      const stats = await env.DB.prepare(
        "SELECT COUNT(*) AS books, COALESCE(SUM(chunk_count), 0) AS chunks FROM books"
      ).first<{ books: number; chunks: number }>();

      let qdrantOk: boolean | null = null;
      if (url.searchParams.get("ping_qdrant") === "1" && env.QDRANT_URL) {
        const headers: Record<string, string> = {};
        if (env.QDRANT_API_KEY) headers["api-key"] = env.QDRANT_API_KEY;
        const qr = await fetch(
          `${env.QDRANT_URL.replace(/\/$/, "")}/collections/${encodeURIComponent(env.QDRANT_COLLECTION)}`,
          { headers }
        );
        qdrantOk = qr.ok;
      }

      return jsonResp({ ok: true, books: stats?.books ?? 0, chunks: stats?.chunks ?? 0, qdrantOk }, env);
    }

    // 2. List all indexed books
    if (path === "/api/books" && request.method === "GET") {
      const res = await env.DB.prepare(
        "SELECT * FROM books ORDER BY word_count DESC"
      ).all<BookRow>();
      return jsonResp({ books: res.results ?? [] }, env);
    }

    // 3. Instant Search Mode (0 LLM generation cost — paginated unlimited search + Book/Vol/Page jump)
    if (path === "/api/search" && request.method === "GET") {
      const q = (url.searchParams.get("q") ?? "").trim();
      const bookId = (url.searchParams.get("book_id") ?? "").trim() || undefined;
      const volRaw = url.searchParams.get("vol");
      const pageRaw = url.searchParams.get("page");
      const explicitVol = volRaw && /^\d+$/.test(volRaw.trim()) ? Number(volRaw.trim()) : null;
      const explicitPage = pageRaw && /^\d+$/.test(pageRaw.trim()) ? Number(pageRaw.trim()) : null;
      const mode = url.searchParams.get("mode") === "fts" ? "fts" : "hybrid";
      const limit = Math.min(25, Math.max(1, Number(url.searchParams.get("limit") ?? "10")));
      const offset = Math.min(125, Math.max(0, Number(url.searchParams.get("offset") ?? "0")));

      if (!q && !bookId && !explicitVol && !explicitPage) {
        return jsonResp({ error: "Provide a search query or Book / Volume / Page filter" }, env, 400);
      }
      if (q.length > 500) return jsonResp({ error: "Query must be 500 characters or fewer" }, env, 400);

      const books = await getBooksCached(env.DB);
      const parsed = parseCitationQuery(q, books, bookId, explicitVol, explicitPage);
      const isDirectCitation =
        (parsed.vol !== null || parsed.page !== null || Boolean(parsed.bookId)) &&
        !parsed.remainingQuery;

      const expansion =
        isDirectCitation || !parsed.remainingQuery
          ? { arabic_exact: [], arabic_broad: [], complexity: "simple" as const }
          : await expandQueryToArabic(parsed.remainingQuery, env);

      const retrieval = await hybridRetrieve(env.DB, q, expansion, env, {
        bookId: parsed.bookId,
        vol: parsed.vol,
        page: parsed.page,
        topicQuery: parsed.remainingQuery,
        topK: limit,
        offset,
        mode,
        includeNeighbors: false,
      });

      const { hyde_arabic: _omitHyde, ...clientExpansion } = expansion;

      return jsonResp(
        {
          query: q,
          expansion: clientExpansion,
          resolvedFilter: {
            bookId: parsed.bookId ?? null,
            bookTitle: parsed.matchedBookTitle ?? null,
            vol: parsed.vol,
            page: parsed.page,
          },
          hasMore: retrieval.hasMore,
          nextOffset: retrieval.nextOffset,
          exactKeywordCount: retrieval.exactKeywordCount,
          broadKeywordCount: retrieval.broadKeywordCount,
          semanticCount: retrieval.semanticCount,
          sources: retrieval.sources,
        },
        env
      );
    }

    // 4. Passage context reader (previous + current + next chunk)
    if (path.startsWith("/api/passage/") && request.method === "GET") {
      const id = decodeURIComponent(path.slice("/api/passage/".length));
      const target = await env.DB.prepare(
        `SELECT c.*, b.title_ar, b.title_en, b.edition_info
         FROM chunks c JOIN books b ON b.book_id = c.book_id
         WHERE c.id = ?`
      )
        .bind(id)
        .first<Record<string, unknown>>();

      if (!target) return jsonResp({ error: "Passage not found" }, env, 404);

      const bookId = String(target.book_id);
      const idx = Number(target.chunk_index);
      const neighbors = await env.DB.prepare(
        `SELECT chunk_index, vol_start, page_start, text_original
         FROM chunks
         WHERE book_id = ? AND chunk_index IN (?, ?)
         ORDER BY chunk_index`
      )
        .bind(bookId, Math.max(0, idx - 1), idx + 1)
        .all<Record<string, unknown>>();

      return jsonResp({ passage: target, neighbors: neighbors.results ?? [] }, env);
    }

    // 4b. Translate a single passage into English (cached in D1)
    if (path === "/api/translate" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as { id?: string };
      const id = (body.id ?? "").trim();
      if (!id) return jsonResp({ error: "Missing passage `id`" }, env, 400);

      const cacheKey = await sha256Hex(`translate::${id}`);
      const cached = await getCachedAnswer(env.DB, cacheKey);
      if (cached) {
        return jsonResp({ translation: cached.answer_markdown, cached: true }, env);
      }

      const row = await env.DB.prepare(
        `SELECT c.text_original, b.title_en
         FROM chunks c JOIN books b ON b.book_id = c.book_id
         WHERE c.id = ?`
      )
        .bind(id)
        .first<{ text_original: string; title_en: string }>();
      if (!row) return jsonResp({ error: "Passage not found" }, env, 404);

      const translation = await translatePassage(row.text_original, row.title_en, env);
      if (!translation) {
        return jsonResp({ error: "Translation unavailable (no LLM key configured)" }, env, 503);
      }

      const modelTag = env.GROQ_API_KEY
        ? env.GROQ_FAST_MODEL || "qwen/qwen3.8-27b"
        : "gemini-3.1-flash-lite";
      await setCachedAnswer(env.DB, cacheKey, id, [], translation, modelTag);
      return jsonResp({ translation, cached: false }, env);
    }

    // 5. Streamed Grounded AI Research Mode (SSE)
    if (path === "/api/ask" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as {
        query?: string;
        book_id?: string;
        vol?: number | null;
        page?: number | null;
        depth?: "fast" | "deep";
        provider?: LlmProviderChoice;
      };
      const rawQuery = (body.query ?? "").trim();
      const explicitBookId = (body.book_id ?? "").trim() || undefined;
      const explicitVol =
        typeof body.vol === "number" && body.vol > 0 ? Math.floor(body.vol) : null;
      const explicitPage =
        typeof body.page === "number" && body.page > 0 ? Math.floor(body.page) : null;
      const depth = body.depth === "deep" ? "deep" : body.depth === "fast" ? "fast" : undefined;
      const provider: LlmProviderChoice =
        body.provider === "groq" ||
        body.provider === "groq-fast" ||
        body.provider === "gemini"
          ? body.provider
          : "auto";

      if (!rawQuery && !explicitBookId && !explicitVol && !explicitPage) {
        return jsonResp({ error: "Missing `query` or Book / Volume / Page filter" }, env, 400);
      }
      if (rawQuery.length > 500) {
        return jsonResp({ error: "Query must be 500 characters or fewer" }, env, 400);
      }
      const query =
        rawQuery ||
        `Summarize and explain the passage${explicitVol ? ` in Volume ${explicitVol}` : ""}${
          explicitPage ? `, Page ${explicitPage}` : ""
        }.`;

      const cacheKey = await sha256Hex(
        `v5::${provider}::${depth ?? "auto"}::${query.toLowerCase()}::${explicitBookId ?? "ALL"}::v${
          explicitVol ?? ""
        }::p${explicitPage ?? ""}`
      );
      const cached = await getCachedAnswer(env.DB, cacheKey);
      if (cached) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(sseEvent("sources", { sources: cached.sources, cached: true })));
            controller.enqueue(encoder.encode(sseEvent("delta", { text: cached.answer_markdown })));
            controller.enqueue(
              encoder.encode(sseEvent("done", { model: cached.model_used, cached: true }))
            );
            controller.close();
          },
        });
        return new Response(stream, {
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache",
            ...corsHeaders(env),
          },
        });
      }

      const ip = request.headers.get("CF-Connecting-IP") || "local";
      const quota = await checkAndIncrementRateLimit(
        env.DB,
        ip,
        Number(env.DAILY_AI_LIMIT || "25")
      );
      if (!quota.allowed) {
        return jsonResp(
          {
            error: `Daily AI synthesis limit reached (${quota.limit}/day). Instant Book Search remains unlimited.`,
          },
          env,
          429
        );
      }

      const { readable, writable } = new TransformStream();
      const writer = writable.getWriter();
      const encoder = new TextEncoder();
      const send = (event: string, data: unknown) =>
        writer.write(encoder.encode(sseEvent(event, data)));

      ctx.waitUntil(
        (async () => {
          try {
            const books = await getBooksCached(env.DB);
            const parsed = parseCitationQuery(
              rawQuery,
              books,
              explicitBookId,
              explicitVol,
              explicitPage
            );
            const hasCitation =
              parsed.vol !== null || parsed.page !== null || Boolean(parsed.bookId);

            await send("status", {
              step: "expanding",
              message:
                hasCitation && !parsed.remainingQuery
                  ? `Locating ${parsed.matchedBookTitle || "citation"}${
                      parsed.vol ? ` Vol. ${parsed.vol}` : ""
                    }${parsed.page ? `, p. ${parsed.page}` : ""}…`
                  : "Expanding query into Classical Arabic…",
            });

            const expansion =
              hasCitation && !parsed.remainingQuery
                ? { arabic_exact: [], arabic_broad: [], complexity: "simple" as const }
                : await expandQueryToArabic(parsed.remainingQuery || query, env);

            await send("status", { step: "searching", message: "Scanning 124 books…" });

            const topK =
              depth === "deep" || (depth !== "fast" && expansion.complexity === "comparative")
                ? 12
                : 8;
            const retrieval = await hybridRetrieve(env.DB, query, expansion, env, {
              bookId: parsed.bookId,
              vol: parsed.vol,
              page: parsed.page,
              topicQuery: parsed.remainingQuery,
              topK,
              includeNeighbors: true,
            });

            const { hyde_arabic: _omitHyde, ...clientExpansion } = expansion;

            await send("sources", {
              sources: retrieval.sources,
              expansion: clientExpansion,
              resolvedFilter: {
                bookId: parsed.bookId ?? null,
                bookTitle: parsed.matchedBookTitle ?? null,
                vol: parsed.vol,
                page: parsed.page,
              },
              hasMore: retrieval.hasMore,
              nextOffset: retrieval.nextOffset,
              exactKeywordCount: retrieval.exactKeywordCount,
              remainingQuota: quota.remaining,
              cached: false,
            });
            await send("status", {
              step: "synthesizing",
              message: `Found ${retrieval.sources.length} passages — translating & verifying citations…`,
            });

            const { modelUsed, fullText } = await streamGroundedResearch({
              query,
              sources: retrieval.sources,
              exactKeywordCount: retrieval.exactKeywordCount,
              expansion,
              depth,
              provider,
              env,
              onDelta: async (delta) => {
                await send("delta", { text: delta });
              },
            });

            if (fullText && modelUsed !== "retrieval-only") {
              await setCachedAnswer(env.DB, cacheKey, query, retrieval.sources, fullText, modelUsed);
            }
            await send("done", { model: modelUsed, cached: false });
          } catch (err) {
            await send("error", { message: err instanceof Error ? err.message : "Stream error" });
          } finally {
            await writer.close();
          }
        })()
      );

      return new Response(readable, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          ...corsHeaders(env),
        },
      });
    }

    return jsonResp({ error: "Not found" }, env, 404);
  },

  async scheduled(_event: ScheduledEvent, env: Env): Promise<void> {
    if (!env.QDRANT_URL) return;
    const headers: Record<string, string> = {};
    if (env.QDRANT_API_KEY) headers["api-key"] = env.QDRANT_API_KEY;
    await fetch(
      `${env.QDRANT_URL.replace(/\/$/, "")}/collections/${encodeURIComponent(env.QDRANT_COLLECTION)}`,
      { headers }
    ).catch(() => {});
  },
};
