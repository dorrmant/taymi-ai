import { containsArabic, normalizeArabic } from "./arabic";
import { BookRow } from "./types";

export interface ParsedCitation {
  bookId?: string;
  matchedBookTitle?: string;
  vol: number | null;
  page: number | null;
  remainingQuery: string;
}

const STOPWORDS = new Set([
  "the",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "and",
  "or",
  "from",
  "by",
  "about",
  "what",
  "did",
  "does",
  "say",
  "says",
  "said",
  "wrote",
  "write",
  "find",
  "show",
  "check",
  "search",
  "look",
  "read",
  "book",
  "work",
  "volume",
  "vol",
  "page",
  "pg",
  "ibn",
  "taymiyya",
  "taymiyyah",
  "taimiya",
  "taimiyyah",
  "shaykh",
  "islam",
  "al",
  "wa",
  "fi",
  "li",
  "man",
  "ila",
  "ala",
  "bayna",
  "kitab",
  "risala",
  "risalah",
  "fasl",
]);

/** Normalize Latin/Arabic transliteration variants so fuzzy book title matching works smoothly. */
export function normalizeLatinTitle(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’‘ʻʿ`\-_/.,:;!?()[\]{}"']/g, " ")
    // Common OpenITI / academic transliteration variants
    .replace(/\b(al|el|ul)\s+/g, "")
    .replace(/c(?=[aeiou])/g, "")
    .replace(/muc/g, "mu")
    .replace(/oo/g, "u")
    .replace(/aa/g, "a")
    .replace(/ee/g, "i")
    .replace(/iyyah\b/g, "iyya")
    .replace(/ah\b/g, "a")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSlugWords(bookId: string): string {
  const slug = bookId.split(".").pop() || bookId;
  return slug.replace(/([a-z])([A-Z])/g, "$1 $2");
}

function meaningfulTokens(normalized: string): string[] {
  return normalized
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

function extractVolAndPage(rawQuery: string): {
  vol: number | null;
  page: number | null;
  cleaned: string;
} {
  let working = ` ${rawQuery} `;
  let vol: number | null = null;
  let page: number | null = null;

  // Pattern 1: vol X page Y (EN or AR)
  const volPageRe =
    /(?:^|[\s,(])(?:vol(?:ume)?\.?|v\.?|ج\.?|مجلد|جزء)\s*[:\-]?\s*(\d{1,3})\s*[,;:\-/]?\s*(?:p(?:age|ages|g)?\.?|pp\.?|ص\.?|صفحة)\s*[:\-]?\s*(\d{1,5})(?=[\s,).!?]|$)/i;
  const m1 = working.match(volPageRe);
  if (m1) {
    vol = Number(m1[1]);
    page = Number(m1[2]);
    working = working.replace(m1[0], " ");
  }

  // Pattern 2: page Y vol X
  if (vol === null && page === null) {
    const pageVolRe =
      /(?:^|[\s,(])(?:p(?:age|ages|g)?\.?|pp\.?|ص\.?|صفحة)\s*[:\-]?\s*(\d{1,5})\s*[,;:\-/]?\s*(?:vol(?:ume)?\.?|v\.?|ج\.?|مجلد|جزء)\s*[:\-]?\s*(\d{1,3})(?=[\s,).!?]|$)/i;
    const m2 = working.match(pageVolRe);
    if (m2) {
      page = Number(m2[1]);
      vol = Number(m2[2]);
      working = working.replace(m2[0], " ");
    }
  }

  // Pattern 3: standalone vol / v / ج
  if (vol === null) {
    const volOnlyRe =
      /(?:^|[\s,(])(?:vol(?:ume)?\.?|v\.?|ج\.?|مجلد|جزء)\s*[:\-]?\s*(\d{1,3})(?=[\s,).!?]|$)/i;
    const mv = working.match(volOnlyRe);
    if (mv) {
      vol = Number(mv[1]);
      working = working.replace(mv[0], " ");
    }
  }

  // Pattern 4: standalone page / p / pp / ص
  if (page === null) {
    const pageOnlyRe =
      /(?:^|[\s,(])(?:p(?:age|ages|g)?\.?|pp\.?|ص\.?|صفحة)\s*[:\-]?\s*(\d{1,5})(?=[\s,).!?]|$)/i;
    const mp = working.match(pageOnlyRe);
    if (mp) {
      page = Number(mp[1]);
      working = working.replace(mp[0], " ");
    }
  }

  // Pattern 5: slash/colon citation like "3/45" or "3:45"
  if (vol === null && page === null) {
    const slashRe = /(?:^|\s)(\d{1,2})\s*[/:\-]\s*(\d{1,4})(?=\s|$)/;
    const ms = working.match(slashRe);
    if (ms) {
      const maybeVol = Number(ms[1]);
      const maybePage = Number(ms[2]);
      if (maybeVol >= 1 && maybeVol <= 40 && maybePage >= 1 && maybePage <= 2000) {
        vol = maybeVol;
        page = maybePage;
        working = working.replace(ms[0], " ");
      }
    }
  }

  return {
    vol: vol && vol > 0 ? vol : null,
    page: page && page > 0 ? page : null,
    cleaned: working.replace(/\s+/g, " ").trim(),
  };
}

function matchBookInText(
  cleanedText: string,
  books: BookRow[],
  hasVolOrPage: boolean
): { book?: BookRow; matchedTokens: string[] } {
  if (!cleanedText || books.length === 0) return { matchedTokens: [] };

  const normLatin = normalizeLatinTitle(cleanedText);
  const latinTokens = meaningfulTokens(normLatin);
  const arTokens = containsArabic(cleanedText)
    ? normalizeArabic(cleanedText)
        .split(" ")
        .filter((w) => w.length >= 2)
    : [];

  let bestScore = 0;
  let bestBook: BookRow | undefined;
  let bestMatchedTokens: string[] = [];

  for (const book of books) {
    const enNorm = normalizeLatinTitle(book.title_en);
    const slugNorm = normalizeLatinTitle(splitSlugWords(book.book_id));
    const arNorm = normalizeArabic(book.title_ar || "");

    const bookLatinTokens = Array.from(
      new Set([...meaningfulTokens(enNorm), ...meaningfulTokens(slugNorm)])
    );
    const bookArTokens = arNorm ? arNorm.split(" ").filter((w) => w.length >= 2) : [];

    let score = 0;
    const hitTokens: string[] = [];

    // Strong substring check for English title or distinctive multi-word prefix
    if (enNorm.length >= 5 && normLatin.includes(enNorm)) {
      score += 1.3;
      hitTokens.push(...bookLatinTokens);
    } else if (slugNorm.length >= 5 && normLatin.includes(slugNorm)) {
      score += 1.2;
      hitTokens.push(...bookLatinTokens);
    }

    if (bookLatinTokens.length > 0 && latinTokens.length > 0) {
      let overlap = 0;
      for (const bt of bookLatinTokens) {
        const matched = latinTokens.find(
          (qt) => qt === bt || (qt.length >= 4 && bt.startsWith(qt)) || (bt.length >= 4 && qt.startsWith(bt))
        );
        if (matched) {
          overlap += 1;
          hitTokens.push(matched);
        }
      }
      if (overlap > 0) {
        const coverage = overlap / Math.min(bookLatinTokens.length, 4);
        const multiTokenBonus = overlap >= 2 ? 0.2 : 0;
        score = Math.max(score, coverage + overlap * 0.14 + multiTokenBonus);
      }
    }

    if (arNorm.length >= 4 && normalizeArabic(cleanedText).includes(arNorm)) {
      score = Math.max(score, 1.2);
      hitTokens.push(...bookArTokens);
    } else if (bookArTokens.length > 0 && arTokens.length > 0) {
      let arOverlap = 0;
      for (const bt of bookArTokens) {
        if (arTokens.includes(bt)) {
          arOverlap += 1;
          hitTokens.push(bt);
        }
      }
      if (arOverlap > 0) {
        const arCoverage = arOverlap / Math.min(bookArTokens.length, 4);
        score = Math.max(score, arCoverage + arOverlap * 0.12);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestBook = book;
      bestMatchedTokens = hitTokens;
    }
  }

  // Require lower threshold when vol/page is present (e.g. "Minhaj v2 p10"),
  // higher threshold without vol/page so topical words don't hijack searches.
  const minThreshold = hasVolOrPage ? 0.38 : 0.72;
  if (!bestBook || bestScore < minThreshold) {
    return { matchedTokens: [] };
  }
  return {
    book: bestBook,
    matchedTokens: Array.from(new Set(bestMatchedTokens)),
  };
}

/**
 * Parse natural citation references (book name, volume, page) from a search/ask query
 * or explicit parameters, returning the resolved metadata filters and remaining topic words.
 */
export function parseCitationQuery(
  query: string,
  books: BookRow[],
  explicitBookId?: string,
  explicitVol?: number | null,
  explicitPage?: number | null
): ParsedCitation {
  const extracted = extractVolAndPage(query);
  const vol = explicitVol && explicitVol > 0 ? explicitVol : extracted.vol;
  const page = explicitPage && explicitPage > 0 ? explicitPage : extracted.page;

  let bookId = explicitBookId?.trim() || undefined;
  let matchedBookTitle: string | undefined;
  let remaining = extracted.cleaned;

  if (bookId) {
    matchedBookTitle = books.find((b) => b.book_id === bookId)?.title_en;
  } else if (remaining) {
    const match = matchBookInText(remaining, books, vol !== null || page !== null);
    if (match.book) {
      bookId = match.book.book_id;
      matchedBookTitle = match.book.title_en;

      // Remove matched book tokens & filler prepositions only if vol/page is also present
      // or there are leftover non-book topic words to search for.
      const matchedSet = new Set(match.matchedTokens.map((t) => t.toLowerCase()));
      const keptWords = remaining
        .split(/\s+/)
        .filter((rawWord) => {
          const normL = normalizeLatinTitle(rawWord);
          const normA = normalizeArabic(rawWord);
          if (normL && matchedSet.has(normL)) return false;
          if (normA && matchedSet.has(normA)) return false;
          if (normL && STOPWORDS.has(normL) && (vol !== null || page !== null)) return false;
          return true;
        });
      remaining = keptWords.join(" ").trim();
    }
  }

  return {
    bookId,
    matchedBookTitle,
    vol,
    page,
    remainingQuery: remaining,
  };
}
