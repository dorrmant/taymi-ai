/**
 * Arabic normalization & FTS5 query sanitizer.
 * Normalization logic mirrors `ingestion/arabic_utils.py` 1:1.
 */

const DIACRITICS_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const NON_WORD_RE = /[^\p{L}\p{N}\s]/gu;
const MULTISPACE_RE = /\s+/g;

const CHAR_MAP: Record<string, string> = {
  أ: "ا",
  إ: "ا",
  آ: "ا",
  ٱ: "ا",
  ى: "ي",
  ة: "ه",
  ؤ: "و",
  ئ: "ي",
};

export function normalizeArabic(text: string): string {
  if (!text) return "";
  let s = text.replace(DIACRITICS_RE, "");
  s = s.replace(/[أإآٱىةؤئ]/g, (ch) => CHAR_MAP[ch] ?? ch);
  s = s.replace(NON_WORD_RE, " ");
  s = s.replace(MULTISPACE_RE, " ").trim().toLowerCase();
  return s;
}

export function containsArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

/**
 * Build a safe SQLite FTS5 MATCH expression from Arabic/English terms.
 * Single terms become `"token"`; multi-word terms require all tokens in the chunk (`("w1" AND "w2")`).
 */
export function buildFtsMatchQuery(terms: string[]): string {
  const parts: string[] = [];
  const seen = new Set<string>();

  for (const raw of terms) {
    const norm = normalizeArabic(raw);
    if (!norm) continue;
    const words = norm.split(" ").filter((w) => w.length >= 2);
    if (words.length === 0) continue;

    const expr =
      words.length === 1
        ? `"${words[0]}"`
        : `(${words.map((w) => `"${w}"`).join(" AND ")})`;
    if (!seen.has(expr)) {
      seen.add(expr);
      parts.push(expr);
    }
  }

  return parts.join(" OR ");
}
