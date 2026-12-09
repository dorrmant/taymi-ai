import {
  buildConceptAndQuery,
  buildExactPhraseQuery,
  buildFtsMatchQuery,
  buildNearProximityQuery,
  containsArabic,
  expandArabicTokenClitics,
  normalizeArabic,
  parsePowerQueryOperators,
} from "./arabic";
import { rerankPassages } from "./llm";
import { ChunkSource, Env, QueryExpansion } from "./types";

interface DbChunkRow {
  id: string;
  book_id: string;
  chunk_index: number;
  vol_start: number;
  page_start: string;
  vol_end: number;
  page_end: string;
  breadcrumb: string | null;
  text_original: string;
  title_ar: string;
  title_en: string;
  edition_info: string | null;
}

interface QdrantHit {
  score: number;
  payload?: {
    chunk_id?: string;
  };
}

export async function embedQueries(texts: string[], env: Env): Promise<number[][]> {
  if (!env.AI || texts.length === 0) return [];
  try {
    const res = await env.AI.run("@cf/baai/bge-m3", { text: texts });
    return res?.data ?? [];
  } catch {
    return [];
  }
}

export async function embedQuery(text: string, env: Env): Promise<number[] | null> {
  const vecs = await embedQueries([text], env);
  return vecs[0] ?? null;
}

export async function searchQdrant(
  vector: number[],
  env: Env,
  bookId?: string,
  limit = 20
): Promise<Array<{ id: string; score: number }>> {
  if (!env.QDRANT_URL) return [];
  const baseUrl = env.QDRANT_URL.replace(/\/$/, "");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (env.QDRANT_API_KEY) {
    headers["api-key"] = env.QDRANT_API_KEY;
  }

  const body: Record<string, unknown> = {
    vector,
    limit,
    with_payload: ["chunk_id"],
    params: { quantization: { rescore: true } },
  };
  if (bookId) {
    body.filter = { must: [{ key: "book_id", match: { value: bookId } }] };
  }

  const resp = await fetch(
    `${baseUrl}/collections/${encodeURIComponent(env.QDRANT_COLLECTION)}/points/search`,
    { method: "POST", headers, body: JSON.stringify(body) }
  );
  if (!resp.ok) return [];

  const json = (await resp.json()) as { result?: QdrantHit[] };
  return (json.result ?? [])
    .map((h) => ({ id: h.payload?.chunk_id ?? "", score: h.score }))
    .filter((h) => Boolean(h.id));
}

async function runRawFtsQuery(
  db: D1Database,
  matchExpr: string,
  bookId?: string,
  limit = 20,
  vol?: number | null
): Promise<Array<{ id: string; rank: number }>> {
  if (!matchExpr) return [];

  const needsChunkJoin = vol !== null && vol !== undefined;
  let sql = needsChunkJoin
    ? `
      SELECT chunks_fts.id AS id, bm25(chunks_fts) AS rank
      FROM chunks_fts
      JOIN chunks c ON c.id = chunks_fts.id
      WHERE chunks_fts MATCH ?
        AND c.vol_start <= ? AND c.vol_end >= ?
    `
    : `
      SELECT chunks_fts.id AS id, bm25(chunks_fts) AS rank
      FROM chunks_fts
      WHERE chunks_fts MATCH ?
    `;

  const binds: unknown[] = needsChunkJoin ? [matchExpr, vol, vol] : [matchExpr];
  if (bookId) {
    sql += " AND chunks_fts.book_id = ?";
    binds.push(bookId);
  }
  sql += " ORDER BY rank LIMIT ?";
  binds.push(limit);

  try {
    const res = await db.prepare(sql).bind(...binds).all<{ id: string; rank: number }>();
    return res.results ?? [];
  } catch {
    return [];
  }
}

export async function searchFts(
  db: D1Database,
  terms: string[],
  bookId?: string,
  limit = 20,
  vol?: number | null
): Promise<Array<{ id: string; rank: number }>> {
  return runRawFtsQuery(db, buildFtsMatchQuery(terms), bookId, limit, vol);
}

function countConceptCoverage(normText: string, concepts: string[][]): number {
  if (!normText || concepts.length === 0) return 0;
  const wordSet = new Set(normText.split(" "));
  let matched = 0;

  for (const group of concepts) {
    let bestGroupWeight = 0;
    for (const term of group) {
      const nt = normalizeArabic(term);
      if (!nt) continue;
      if (nt.includes(" ")) {
        if (normText.includes(nt)) {
          bestGroupWeight = 1;
          break;
        }
      } else {
        const variants = expandArabicTokenClitics(nt);
        if (variants.some((v) => wordSet.has(v))) {
          // Bare "علي" collides with preposition "على" after alif-maqsura normalization;
          // give full credit if unambiguous ("عليا", "ابن ابي طالب", etc.) or "طالب" is also present.
          if (nt === "علي" && !wordSet.has("عليا") && !wordSet.has("طالب")) {
            bestGroupWeight = Math.max(bestGroupWeight, 0.35);
          } else {
            bestGroupWeight = 1;
            break;
          }
        }
      }
    }
    matched += bestGroupWeight;
  }
  return Number(matched.toFixed(2));
}

async function lookupCitationRows(
  db: D1Database,
  params: {
    bookId?: string;
    vol?: number | null;
    page?: number | null;
    limit: number;
    offset: number;
  }
): Promise<{ rows: DbChunkRow[]; hasMore: boolean }> {
  const { bookId, vol, page, limit, offset } = params;
  const where: string[] = [];
  const binds: unknown[] = [];

  if (bookId) {
    where.push("c.book_id = ?");
    binds.push(bookId);
  }
  if (vol !== null && vol !== undefined) {
    where.push("c.vol_start <= ? AND c.vol_end >= ?");
    binds.push(vol, vol);
  }
  if (page !== null && page !== undefined) {
    if (vol !== null && vol !== undefined) {
      where.push(
        `((c.vol_start = c.vol_end AND CAST(c.page_start AS INTEGER) <= ? AND CAST(c.page_end AS INTEGER) >= ?)
          OR (c.vol_start < c.vol_end AND ((c.vol_start = ? AND CAST(c.page_start AS INTEGER) <= ?)
          OR (c.vol_end = ? AND CAST(c.page_end AS INTEGER) >= ?))))`
      );
      binds.push(page, page, vol, page, vol, page);
    } else {
      where.push("CAST(c.page_start AS INTEGER) <= ? AND CAST(c.page_end AS INTEGER) >= ?");
      binds.push(page, page);
    }
  }

  if (where.length === 0) return { rows: [], hasMore: false };

  const baseSelect = `
    SELECT c.id, c.book_id, c.chunk_index, c.vol_start, c.page_start,
           c.vol_end, c.page_end, c.breadcrumb, c.text_original,
           b.title_ar, b.title_en, b.edition_info
    FROM chunks c
    JOIN books b ON b.book_id = c.book_id
  `;

  const sql = `${baseSelect}
    WHERE ${where.join(" AND ")}
    ORDER BY b.word_count DESC, c.chunk_index ASC
    LIMIT ? OFFSET ?`;

  const res = await db
    .prepare(sql)
    .bind(...binds, limit + 1, offset)
    .all<DbChunkRow>();
  let results = res.results ?? [];

  // Fallback: if a specific page missed (e.g., blank section title page) within a matched book+vol, return closest pages
  if (results.length === 0 && offset === 0 && page !== null && page !== undefined && bookId) {
    const fbWhere = ["c.book_id = ?"];
    const fbBinds: unknown[] = [bookId];
    if (vol !== null && vol !== undefined) {
      fbWhere.push("c.vol_start <= ? AND c.vol_end >= ?");
      fbBinds.push(vol, vol);
    }
    const fbSql = `${baseSelect}
      WHERE ${fbWhere.join(" AND ")}
      ORDER BY ABS(CAST(c.page_start AS INTEGER) - ?) ASC, c.chunk_index ASC
      LIMIT ?`;
    const fbRes = await db
      .prepare(fbSql)
      .bind(...fbBinds, page, limit)
      .all<DbChunkRow>();
    results = fbRes.results ?? [];
    return { rows: results, hasMore: false };
  }

  const hasMore = results.length > limit;
  return { rows: results.slice(0, limit), hasMore };
}

async function fetchChunksByIds(db: D1Database, ids: string[]): Promise<Map<string, DbChunkRow>> {
  const map = new Map<string, DbChunkRow>();
  if (ids.length === 0) return map;

  const placeholders = ids.map(() => "?").join(",");
  const sql = `
    SELECT c.id, c.book_id, c.chunk_index, c.vol_start, c.page_start,
           c.vol_end, c.page_end, c.breadcrumb, c.text_original,
           b.title_ar, b.title_en, b.edition_info
    FROM chunks c
    JOIN books b ON b.book_id = c.book_id
    WHERE c.id IN (${placeholders})
  `;
  const res = await db.prepare(sql).bind(...ids).all<DbChunkRow>();
  for (const row of res.results ?? []) {
    map.set(row.id, row);
  }
  return map;
}

async function fetchAdjacentContext(
  db: D1Database,
  rows: DbChunkRow[]
): Promise<Map<string, { prev?: string; next?: string }>> {
  const out = new Map<string, { prev?: string; next?: string }>();
  if (rows.length === 0) return out;

  const neighborIds: string[] = [];
  const lookup = new Map<string, { targetId: string; dir: "prev" | "next" }[]>();

  const register = (neighborId: string, targetId: string, dir: "prev" | "next") => {
    neighborIds.push(neighborId);
    const list = lookup.get(neighborId) ?? [];
    list.push({ targetId, dir });
    lookup.set(neighborId, list);
  };

  for (const r of rows) {
    if (r.chunk_index > 0) {
      register(`${r.book_id}:${String(r.chunk_index - 1).padStart(6, "0")}`, r.id, "prev");
    }
    register(`${r.book_id}:${String(r.chunk_index + 1).padStart(6, "0")}`, r.id, "next");
  }

  const uniqueNeighbors = Array.from(new Set(neighborIds));
  if (uniqueNeighbors.length === 0) return out;

  const placeholders = uniqueNeighbors.map(() => "?").join(",");
  const res = await db
    .prepare(`SELECT id, text_original FROM chunks WHERE id IN (${placeholders})`)
    .bind(...uniqueNeighbors)
    .all<{ id: string; text_original: string }>();

  for (const n of res.results ?? []) {
    for (const ref of lookup.get(n.id) ?? []) {
      const entry = out.get(ref.targetId) ?? {};
      entry[ref.dir] = n.text_original;
      out.set(ref.targetId, entry);
    }
  }
  return out;
}

export interface RetrievalOutcome {
  sources: ChunkSource[];
  hasMore: boolean;
  nextOffset: number;
  exactKeywordCount: number;
  broadKeywordCount: number;
  semanticCount: number;
}

export async function hybridRetrieve(
  db: D1Database,
  query: string,
  expansion: QueryExpansion,
  env: Env,
  options: {
    bookId?: string;
    vol?: number | null;
    page?: number | null;
    topicQuery?: string;
    topK?: number;
    offset?: number;
    includeNeighbors?: boolean;
    mode?: "hybrid" | "fts";
  } = {}
): Promise<RetrievalOutcome> {
  const topK = options.topK ?? 10;
  const offset = Math.max(0, options.offset ?? 0);
  const poolLimit = Math.min(150, offset + topK + 20);
  const effectiveText = (options.topicQuery ?? query).trim();
  const hasCitationFilter =
    Boolean(options.bookId && !effectiveText) ||
    (options.vol !== null && options.vol !== undefined) ||
    (options.page !== null && options.page !== undefined);

  // Pure metadata lookup (e.g. "Majmu al-Fatawa vol 3 page 45" or vol+page without extra keywords)
  if (hasCitationFilter && (!effectiveText || options.page !== null && options.page !== undefined)) {
    const direct = await lookupCitationRows(db, {
      bookId: options.bookId,
      vol: options.vol,
      page: options.page,
      limit: topK,
      offset,
    });
    if (direct.rows.length > 0 || !effectiveText) {
      const neighbors = options.includeNeighbors
        ? await fetchAdjacentContext(db, direct.rows)
        : new Map<string, { prev?: string; next?: string }>();
      const sources: ChunkSource[] = direct.rows.map((row, idx) => {
        const adj = neighbors.get(row.id);
        return {
          ref: offset + idx + 1,
          id: row.id,
          book_id: row.book_id,
          title_ar: row.title_ar,
          title_en: row.title_en,
          edition_info: row.edition_info ?? "",
          chunk_index: row.chunk_index,
          vol_start: row.vol_start,
          page_start: row.page_start,
          vol_end: row.vol_end,
          page_end: row.page_end,
          breadcrumb: row.breadcrumb ?? "",
          text_original: row.text_original,
          prev_text: adj?.prev,
          next_text: adj?.next,
          score: 1,
          match_type: "keyword",
        };
      });
      return {
        sources,
        hasMore: direct.hasMore,
        nextOffset: offset + sources.length,
        exactKeywordCount: sources.length,
        broadKeywordCount: 0,
        semanticCount: 0,
      };
    }
  }

  const concepts = expansion.concepts ?? [];
  const exactPhrases = expansion.exact_phrases ?? [];
  const excludeTerms = expansion.exclude_terms ?? [];
  const power = parsePowerQueryOperators(effectiveText);

  const phraseExpr = buildExactPhraseQuery(exactPhrases);
  const conceptAndExpr = buildConceptAndQuery(concepts, excludeTerms);
  const nearExpr = buildNearProximityQuery(concepts, 28, power.nearPairs);

  // Pairwise co-occurrence fallback when 3+ concepts exist (recovers hits matching 2 of 3)
  const pairExprs: string[] = [];
  if (concepts.length >= 3) {
    for (let i = 0; i < concepts.length; i++) {
      for (let j = i + 1; j < concepts.length; j++) {
        const expr = buildConceptAndQuery([concepts[i], concepts[j]], excludeTerms);
        if (expr) pairExprs.push(expr);
      }
    }
  }

  const exactTerms = containsArabic(effectiveText)
    ? [effectiveText, ...expansion.arabic_exact]
    : expansion.arabic_exact;
  const broadTerms = expansion.arabic_broad;

  const embedTexts: string[] = [];
  if (options.mode !== "fts" && env.QDRANT_URL && effectiveText && !power.isPureArabicPower) {
    embedTexts.push(power.plainQuery || effectiveText);
    if (expansion.hyde_arabic && containsArabic(expansion.hyde_arabic)) {
      embedTexts.push(expansion.hyde_arabic);
    }
  }

  const vectorPromise =
    embedTexts.length > 0 ? embedQueries(embedTexts, env) : Promise.resolve([]);

  const [phraseHits, nearHits, conceptAndHits, pairHitLists, broadHits, queryVectors] =
    await Promise.all([
      phraseExpr
        ? runRawFtsQuery(db, phraseExpr, options.bookId, poolLimit, options.vol)
        : Promise.resolve([]),
      nearExpr
        ? runRawFtsQuery(db, nearExpr, options.bookId, poolLimit, options.vol)
        : Promise.resolve([]),
      conceptAndExpr
        ? runRawFtsQuery(db, conceptAndExpr, options.bookId, poolLimit, options.vol)
        : Promise.resolve([]),
      pairExprs.length > 0
        ? Promise.all(
            pairExprs.slice(0, 3).map((pe) =>
              runRawFtsQuery(db, pe, options.bookId, Math.min(40, poolLimit), options.vol)
            )
          )
        : Promise.resolve([]),
      concepts.length === 0 && broadTerms.length > 0
        ? searchFts(db, broadTerms, options.bookId, Math.min(80, poolLimit), options.vol)
        : Promise.resolve([]),
      vectorPromise,
    ]);

  // Legacy OR fallback ONLY when precision concept tiers returned too few hits
  const precisionTotal = phraseHits.length + nearHits.length + conceptAndHits.length;
  const fallbackOrHits =
    precisionTotal < 5 && exactTerms.length > 0
      ? await searchFts(db, exactTerms, options.bookId, Math.min(50, poolLimit), options.vol)
      : [];

  const [semanticHits, hydeHits] = await Promise.all([
    queryVectors[0]
      ? searchQdrant(queryVectors[0], env, options.bookId, Math.max(25, poolLimit))
      : Promise.resolve([]),
    queryVectors[1]
      ? searchQdrant(queryVectors[1], env, options.bookId, Math.max(30, poolLimit))
      : Promise.resolve([]),
  ]);

  // Reciprocal Rank Fusion (RRF) weighted toward proximity, full concept co-occurrence, and HyDE
  const rrfScores = new Map<string, number>();
  const hitTypes = new Map<string, Set<"keyword" | "semantic">>();

  const addScore = (id: string, rankIdx: number, weight: number, kind: "keyword" | "semantic") => {
    const score = weight / (60 + rankIdx + 1);
    rrfScores.set(id, (rrfScores.get(id) ?? 0) + score);
    const set = hitTypes.get(id) ?? new Set();
    set.add(kind);
    hitTypes.set(id, set);
  };

  phraseHits.forEach((h, i) => addScore(h.id, i, 4.5, "keyword"));
  nearHits.forEach((h, i) => addScore(h.id, i, 4.0, "keyword"));
  conceptAndHits.forEach((h, i) => addScore(h.id, i, 3.2, "keyword"));
  pairHitLists.forEach((list) => list.forEach((h, i) => addScore(h.id, i, 1.35, "keyword")));
  fallbackOrHits.forEach((h, i) => addScore(h.id, i, concepts.length > 0 ? 0.5 : 1.35, "keyword"));
  broadHits.forEach((h, i) => addScore(h.id, i, 0.7, "keyword"));
  semanticHits.forEach((h, i) => addScore(h.id, i, 0.9, "semantic"));
  hydeHits.forEach((h, i) => addScore(h.id, i, 1.3, "semantic"));

  const preRanked = Array.from(rrfScores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);

  // Fetch top candidate pool (blending top RRF hits + top HyDE/semantic hits so vague queries reach Stage-2!)
  const candidatePoolSize = Math.min(80, Math.max(offset + topK + 20, 45));
  const candidateIdSet = new Set(preRanked.slice(0, candidatePoolSize));
  for (const h of hydeHits.slice(0, 10)) candidateIdSet.add(h.id);
  for (const h of semanticHits.slice(0, 8)) candidateIdSet.add(h.id);
  const candidateIds = Array.from(candidateIdSet);
  const chunkMap = await fetchChunksByIds(db, candidateIds);

  const normExcludes = excludeTerms.map((t) => normalizeArabic(t)).filter(Boolean);
  let rerankedIds = candidateIds
    .map((id) => {
      const row = chunkMap.get(id);
      const baseScore = rrfScores.get(id) ?? 0;
      if (!row) return { id, score: baseScore, cov: 0 };
      const normText = normalizeArabic(row.text_original);
      if (normExcludes.some((ex) => normText.includes(ex))) {
        return { id, score: -1, cov: 0 };
      }
      const cov = concepts.length >= 2 ? countConceptCoverage(normText, concepts) : 0;
      return { id, score: baseScore * (1 + cov * 1.5), cov };
    })
    .filter((item) => item.score >= 0)
    .sort((a, b) => (b.cov !== a.cov ? b.cov - a.cov : b.score - a.score))
    .map((item) => item.id);

  // Stage-2 Relevance Reranker blending top FTS/RRF hits + top HyDE hits
  if (
    offset === 0 &&
    !power.isPureArabicPower &&
    exactPhrases.length === 0 &&
    rerankedIds.length > 2
  ) {
    const stage2Ids: string[] = [];
    const seenS2 = new Set<string>();
    const addS2 = (id: string) => {
      if (!seenS2.has(id) && chunkMap.has(id) && stage2Ids.length < 18) {
        seenS2.add(id);
        stage2Ids.push(id);
      }
    };
    rerankedIds.slice(0, 10).forEach(addS2);
    hydeHits.slice(0, 6).forEach((h) => addS2(h.id));
    semanticHits.slice(0, 4).forEach((h) => addS2(h.id));
    rerankedIds.forEach(addS2);

    const topPool = stage2Ids
      .map((id) => chunkMap.get(id))
      .filter((r): r is DbChunkRow => Boolean(r));
    const stage2Order = await rerankPassages(power.plainQuery || effectiveText, topPool, env);
    if (stage2Order && stage2Order.length > 0) {
      const inStage2 = new Set(stage2Order);
      rerankedIds = [...stage2Order, ...rerankedIds.filter((id) => !inStage2.has(id))];
    }
  }

  const hasMore = preRanked.length > offset + topK;
  const rankedIds = rerankedIds.slice(offset, offset + topK);
  const orderedRows = rankedIds.map((id) => chunkMap.get(id)).filter((r): r is DbChunkRow => Boolean(r));

  const neighbors = options.includeNeighbors
    ? await fetchAdjacentContext(db, orderedRows)
    : new Map<string, { prev?: string; next?: string }>();

  const sources: ChunkSource[] = orderedRows.map((row, idx) => {
    const kinds = hitTypes.get(row.id) ?? new Set(["keyword"]);
    const match_type: ChunkSource["match_type"] =
      kinds.has("keyword") && kinds.has("semantic")
        ? "hybrid"
        : kinds.has("semantic")
          ? "semantic"
          : "keyword";
    const adj = neighbors.get(row.id);
    return {
      ref: offset + idx + 1,
      id: row.id,
      book_id: row.book_id,
      title_ar: row.title_ar,
      title_en: row.title_en,
      edition_info: row.edition_info ?? "",
      chunk_index: row.chunk_index,
      vol_start: row.vol_start,
      page_start: row.page_start,
      vol_end: row.vol_end,
      page_end: row.page_end,
      breadcrumb: row.breadcrumb ?? "",
      text_original: row.text_original,
      prev_text: adj?.prev,
      next_text: adj?.next,
      score: Number((rrfScores.get(row.id) ?? 0).toFixed(5)),
      match_type,
    };
  });

  const exactKeywordCount =
    concepts.length >= 2
      ? conceptAndHits.length || nearHits.length
      : phraseHits.length + conceptAndHits.length + fallbackOrHits.length;

  return {
    sources,
    hasMore,
    nextOffset: offset + sources.length,
    exactKeywordCount,
    broadKeywordCount: broadHits.length + pairHitLists.reduce((a, l) => a + l.length, 0),
    semanticCount: semanticHits.length,
  };
}
