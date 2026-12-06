import { ChunkSource } from "./types";

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function checkAndIncrementRateLimit(
  db: D1Database,
  ip: string,
  dailyLimit: number
): Promise<{ allowed: boolean; remaining: number; limit: number }> {
  if (dailyLimit <= 0) {
    return { allowed: true, remaining: 9999, limit: 0 };
  }
  const day = new Date().toISOString().slice(0, 10);
  const key = `${ip}:${day}`;
  const now = Math.floor(Date.now() / 1000);

  try {
    const row = await db
      .prepare("SELECT count FROM rate_limits WHERE ip_day_key = ?")
      .bind(key)
      .first<{ count: number }>();

    const current = row?.count ?? 0;
    if (current >= dailyLimit) {
      return { allowed: false, remaining: 0, limit: dailyLimit };
    }

    await db
      .prepare(
        `INSERT INTO rate_limits (ip_day_key, count, updated_at)
         VALUES (?, 1, ?)
         ON CONFLICT(ip_day_key) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at`
      )
      .bind(key, now)
      .run();

    return { allowed: true, remaining: Math.max(0, dailyLimit - (current + 1)), limit: dailyLimit };
  } catch {
    // Allow requests if D1 daily write quota is temporarily reached after bulk import
    return { allowed: true, remaining: dailyLimit, limit: dailyLimit };
  }
}

export interface CachedResearch {
  sources: ChunkSource[];
  answer_markdown: string;
  model_used: string;
}

export async function getCachedAnswer(
  db: D1Database,
  cacheKey: string
): Promise<CachedResearch | null> {
  const row = await db
    .prepare("SELECT sources_json, answer_markdown, model_used FROM query_cache WHERE cache_key = ?")
    .bind(cacheKey)
    .first<{ sources_json: string; answer_markdown: string; model_used: string }>();

  if (!row) return null;
  try {
    return {
      sources: JSON.parse(row.sources_json) as ChunkSource[],
      answer_markdown: row.answer_markdown,
      model_used: row.model_used,
    };
  } catch {
    return null;
  }
}

export async function setCachedAnswer(
  db: D1Database,
  cacheKey: string,
  queryText: string,
  sources: ChunkSource[],
  answerMarkdown: string,
  modelUsed: string
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  try {
    await db
      .prepare(
        `INSERT OR REPLACE INTO query_cache
         (cache_key, query_text, sources_json, answer_markdown, model_used, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(cacheKey, queryText, JSON.stringify(sources), answerMarkdown, modelUsed, now)
      .run();
  } catch {
    // Non-fatal if D1 daily write quota is temporarily reached
  }
}
