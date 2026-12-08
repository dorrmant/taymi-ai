/**
 * Arabic normalization, morphological clitic expansion, and FTS5 Boolean/Proximity query builder.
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

const AUTHOR_NOISE = new Set([
  "ابن تيميه",
  "تيميه",
  "شيخ الاسلام",
  "الفتوي",
  "فتاوي",
  "فتوي",
  "الكتاب",
]);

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

export interface ParsedPowerQuery {
  phrases: string[];
  required: string[];
  excluded: string[];
  nearPairs: Array<[string, string]>;
  hasPowerSyntax: boolean;
  isPureArabicPower: boolean;
  plainQuery: string;
}

/**
 * Extract explicit user search operators:
 *  - "exact phrase"
 *  - +required or explicit A AND B
 *  - -excluded or NOT excluded
 *  - A NEAR B
 */
export function parsePowerQueryOperators(raw: string): ParsedPowerQuery {
  let working = raw.trim();
  const phrases: string[] = [];
  const required: string[] = [];
  const excluded: string[] = [];
  const nearPairs: Array<[string, string]> = [];
  let hasPowerSyntax = false;

  // 1. Quoted exact phrases: "..."
  working = working.replace(/"([^"]{2,120})"/g, (_m, inner: string) => {
    hasPowerSyntax = true;
    const clean = inner.trim();
    if (clean) phrases.push(clean);
    return " ";
  });

  // 2. Explicit A NEAR B
  working = working.replace(
    /([^\s+()]+)\s+NEAR(?:\/\d+)?\s+([^\s+()]+)/gi,
    (_m, a: string, b: string) => {
      hasPowerSyntax = true;
      nearPairs.push([a, b]);
      required.push(a, b);
      return " ";
    }
  );

  // 3. Explicit -exclude or NOT term
  working = working.replace(/(?:^|\s)(?:-|NOT\s+)([^\s()+-]{2,60})/g, (_m, tok: string) => {
    hasPowerSyntax = true;
    excluded.push(tok.trim());
    return " ";
  });

  // 4. Explicit +required
  working = working.replace(/(?:^|\s)\+([^\s()+-]{2,60})/g, (_m, tok: string) => {
    hasPowerSyntax = true;
    required.push(tok.trim());
    return " ";
  });

  // 5. Explicit boolean AND chains (e.g. "معاوية AND علي AND سب")
  if (/\s+AND\s+/.test(working)) {
    hasPowerSyntax = true;
    const parts = working
      .split(/\s+AND\s+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 2);
    required.push(...parts);
    working = "";
  }

  const plainParts = [
    ...phrases,
    ...required,
    working.replace(/\s+/g, " ").trim(),
  ].filter(Boolean);
  const plainQuery = Array.from(new Set(plainParts)).join(" ").trim();

  const allPositive = [...phrases, ...required];
  const remainingWords = working.trim();
  const isPureArabicPower =
    hasPowerSyntax &&
    (allPositive.length > 0 || Boolean(remainingWords)) &&
    allPositive.every((t) => containsArabic(t)) &&
    (!remainingWords || containsArabic(remainingWords));

  return {
    phrases,
    required,
    excluded,
    nearPairs,
    hasPowerSyntax,
    isPureArabicPower,
    plainQuery,
  };
}

/**
 * Strip author self-noise like "ابن تيمية" so AND queries don't wipe out matching chunks.
 */
export function isAuthorNoiseTerm(term: string): boolean {
  const norm = normalizeArabic(term);
  return !norm || AUTHOR_NOISE.has(norm);
}

/**
 * Generate safe exact clitic / prefix variants for a single Arabic word so FTS5 `unicode61`
 * matches `بالسب`, `تسب`, `السب`, etc. using exact token B-tree lookups (zero slow wildcards).
 */
export function expandArabicTokenClitics(word: string): string[] {
  const norm = normalizeArabic(word);
  if (!norm || norm.includes(" ") || norm.length < 2 || !containsArabic(norm)) {
    return norm ? [norm] : [];
  }

  const out = new Set<string>([norm]);
  // Strip definite article or common single-letter preposition to recover root base
  let base = norm;
  if (base.startsWith("ال") && base.length >= 4) {
    base = base.slice(2);
    out.add(base);
  } else if (/^[وبلف]/.test(base) && base.length >= 4) {
    if (base.startsWith("بال") && base.length >= 5) {
      base = base.slice(3);
      out.add(base);
    } else if (base.startsWith("وال") && base.length >= 5) {
      base = base.slice(3);
      out.add(base);
    }
  }

  if (base.length >= 2 && base.length <= 7) {
    out.add(`ال${base}`);
    out.add(`ب${base}`);
    out.add(`بال${base}`);
    out.add(`و${base}`);
    out.add(`وال${base}`);
    out.add(`ل${base}`);
  }
  // Short triliteral verb stems often appear prefixed by ت / ي / أ (e.g. سب -> تسب / يسب)
  if (base.length >= 2 && base.length <= 4) {
    out.add(`ت${base}`);
    out.add(`ي${base}`);
  }

  return Array.from(out).slice(0, 12);
}

function termToFtsAtom(raw: string, expandClitics: boolean): string | null {
  const norm = normalizeArabic(raw);
  if (!norm) return null;
  const words = norm.split(" ").filter((w) => w.length >= 2);
  if (words.length === 0) return null;

  if (words.length === 1) {
    const variants = expandClitics ? expandArabicTokenClitics(words[0]) : [words[0]];
    if (variants.length === 1) return `"${variants[0]}"`;
    return `(${variants.map((v) => `"${v}"`).join(" OR ")})`;
  }

  return `("${words.join(" ")}" OR (${words.map((w) => `"${w}"`).join(" AND ")}))`;
}

/**
 * Build an FTS5 OR expression representing one semantic concept group.
 */
export function buildConceptGroupExpr(terms: string[], expandClitics = true): string {
  const atoms: string[] = [];
  const seen = new Set<string>();

  for (const raw of terms) {
    const atom = termToFtsAtom(raw, expandClitics);
    if (atom && !seen.has(atom)) {
      seen.add(atom);
      atoms.push(atom);
    }
  }

  if (atoms.length === 0) return "";
  if (atoms.length === 1) return atoms[0];
  return `(${atoms.join(" OR ")})`;
}

/**
 * Build an FTS5 AND expression enforcing co-occurrence of ALL concept groups (+ optional NOT exclusions).
 */
export function buildConceptAndQuery(
  concepts: string[][],
  excludeTerms: string[] = [],
  expandClitics = true
): string {
  const groupExprs = concepts
    .map((g) => buildConceptGroupExpr(g, expandClitics))
    .filter(Boolean);
  if (groupExprs.length === 0) return "";

  let expr = groupExprs.length === 1 ? groupExprs[0] : `(${groupExprs.join(" AND ")})`;

  const exclExprs = excludeTerms
    .map((t) => {
      const norm = normalizeArabic(t);
      return norm ? `"${norm}"` : null;
    })
    .filter((v): v is string => Boolean(v));

  if (exclExprs.length > 0) {
    expr = `${expr} NOT ${exclExprs.join(" NOT ")}`;
  }
  return expr;
}

/**
 * Build a fast SQLite FTS5 NEAR(..., window) query across top distinctive concepts.
 * Avoids using `"علي"` (which collides with normalized `"على"`) as a solo NEAR anchor when possible.
 */
export function buildNearProximityQuery(
  concepts: string[][],
  window = 28,
  explicitPairs: Array<[string, string]> = []
): string {
  const clauses: string[] = [];
  const seen = new Set<string>();

  const addPair = (a: string, b: string) => {
    const na = normalizeArabic(a);
    const nb = normalizeArabic(b);
    if (!na || !nb || na === nb || na.includes(" ") || nb.includes(" ")) return;
    const key = `${na}::${nb}`;
    if (seen.has(key)) return;
    seen.add(key);
    clauses.push(`NEAR("${na}" "${nb}", ${window})`);
  };

  for (const [a, b] of explicitPairs) {
    for (const va of expandArabicTokenClitics(a).slice(0, 4)) {
      for (const vb of expandArabicTokenClitics(b).slice(0, 4)) {
        addPair(va, vb);
      }
    }
  }

  if (concepts.length >= 2) {
    // Pick up to 2 most specific concept groups (preferring groups whose first token != "علي")
    const rankedGroups = [...concepts].sort((g1, g2) => {
      const s1 = normalizeArabic(g1[0] || "") === "علي" ? 1 : 0;
      const s2 = normalizeArabic(g2[0] || "") === "علي" ? 1 : 0;
      return s1 - s2;
    });
    const gA = rankedGroups[0];
    const gB = rankedGroups[1];

    const tokA = Array.from(
      new Set(
        gA
          .flatMap((t) => expandArabicTokenClitics(t))
          .filter((t) => t.length >= 2 && !t.includes(" "))
      )
    ).slice(0, 5);
    const tokB = Array.from(
      new Set(
        gB
          .flatMap((t) => expandArabicTokenClitics(t))
          .filter((t) => t.length >= 2 && !t.includes(" "))
      )
    ).slice(0, 6);

    for (const a of tokA) {
      for (const b of tokB) {
        if (clauses.length >= 24) break;
        addPair(a, b);
      }
    }
  }

  return clauses.join(" OR ");
}

/**
 * Build an FTS5 exact phrase query from quoted user phrases.
 */
export function buildExactPhraseQuery(phrases: string[]): string {
  const parts: string[] = [];
  for (const p of phrases) {
    const norm = normalizeArabic(p);
    if (!norm) continue;
    const words = norm.split(" ").filter((w) => w.length >= 1);
    if (words.length === 0) continue;
    parts.push(`"${words.join(" ")}"`);
  }
  return parts.join(" AND ");
}

/**
 * Build a safe SQLite FTS5 MATCH expression from flat Arabic/English terms (legacy/fallback OR query).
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
