import {
  containsArabic,
  isAuthorNoiseTerm,
  normalizeArabic,
  parsePowerQueryOperators,
} from "./arabic";
import { ChunkSource, Env, QueryExpansion } from "./types";

const ARABIC_STOPWORDS = new Set([
  "ما",
  "هل",
  "من",
  "في",
  "عن",
  "الي",
  "علي",
  "حكم",
  "قول",
  "راي",
  "موقف",
  "عند",
  "بين",
  "كيف",
  "لماذا",
  "متي",
  "اين",
  "ان",
  "او",
  "و",
  "ثم",
  "لقد",
  "كان",
]);

const EXPANSION_SYSTEM_PROMPT = `You are a Classical Arabic search query expander for Ibn Taymiyya's works (d. 728 AH / 1328 CE).
Use authentic Mamluk/Classical Islamic Arabic terminology rather than modern calques (e.g. Mongols -> التتار/المغول; Yasa law -> الياسق; music -> السماع/المعازف; resolve clear historical allusions like companions/rulers when helpful).
NEVER put multi-word phrases inside concepts unless an indivisible proper name like "علي بن أبي طالب" — keep concept terms focused!
Output ONLY valid JSON with:
- "concepts": array of 1-4 independent concept groups (string[][]). Each inner array holds 2-6 Classical Arabic forms/synonyms for ONE concept (for "Ali" include ["علي بن أبي طالب", "عليا", "علي", "أبو تراب"]; include active/passive verb roots and masdars like ["أبى", "رفض", "امتنع"] or ["أمر", "أمره"]; NEVER include "ابن تيمية", "شيخ الإسلام", "قال", or "فتوى"; NEVER merge two distinct concepts into one inner array).
  Examples:
  * "Ibn Taymiyya ruling on intention in prayer" -> [["النية", "نية", "ينوي", "القصد"], ["الصلاة", "صلاة", "المصلي"]]
  * "fighting the Mongols fatwa" -> [["التتار", "تتار", "المغول"], ["قتال", "يقاتل", "جهاد", "قتالهم"]]
- "arabic_exact": flat array of 4-6 single Arabic words across concepts.
- "arabic_broad": array of 2-4 related thematic single Arabic words.
- "hyde_arabic": concise 2-3 sentence Classical Arabic passage (35-65 words) written directly in Ibn Taymiyya's authentic scholarly prose addressing the user's question (NEVER start with قال ابن تيمية — start directly with وأما... or فصل...; use exact classical terminology so dense vector matching hits the right chapter).
- "complexity": "comparative" if the question asks to compare books, trace arguments, list all positions, or distinguish views; otherwise "simple".`;

function sanitizeConceptGroups(rawConcepts: unknown): string[][] {
  if (!Array.isArray(rawConcepts)) return [];
  const cleaned: string[][] = [];

  for (const group of rawConcepts) {
    if (!Array.isArray(group)) continue;
    const seen = new Set<string>();
    const items: string[] = [];
    for (const term of group) {
      if (typeof term !== "string") continue;
      const trimmed = term.trim();
      const norm = normalizeArabic(trimmed);
      if (!norm || norm.length < 2 || isAuthorNoiseTerm(norm) || seen.has(norm)) continue;
      seen.add(norm);
      items.push(trimmed);
      if (items.length >= 6) break;
    }
    if (items.length > 0) {
      cleaned.push(items);
    }
    if (cleaned.length >= 4) break;
  }

  return cleaned;
}

function finalizeExpansion(
  parsed: Partial<QueryExpansion>,
  query: string,
  complexityFallback: "simple" | "comparative"
): QueryExpansion {
  const power = parsePowerQueryOperators(query);
  let concepts = sanitizeConceptGroups(parsed.concepts);

  const exactList = Array.isArray(parsed.arabic_exact)
    ? parsed.arabic_exact.filter((t) => typeof t === "string" && !isAuthorNoiseTerm(t))
    : [];
  const broadList = Array.isArray(parsed.arabic_broad)
    ? parsed.arabic_broad.filter((t) => typeof t === "string" && !isAuthorNoiseTerm(t))
    : [];

  // Fallback: if LLM failed to emit concepts, build concepts from exact Arabic words
  if (concepts.length === 0 && exactList.length > 0) {
    concepts = exactList.slice(0, 3).map((t) => [t]);
  }

  // Merge user-explicit Arabic +required or quoted phrases as strict concept groups
  if (power.hasPowerSyntax) {
    const explicitArTerms = [...power.phrases, ...power.required].filter((t) => containsArabic(t));
    for (const term of explicitArTerms) {
      const norm = normalizeArabic(term);
      const alreadyPresent = concepts.some((g) => g.some((x) => normalizeArabic(x) === norm));
      if (norm && !alreadyPresent && !isAuthorNoiseTerm(norm) && concepts.length < 5) {
        concepts.push([term]);
      }
    }
  }

  const flatExact = Array.from(
    new Set([
      ...power.phrases,
      ...power.required.filter((t) => containsArabic(t)),
      ...concepts.flat(),
      ...exactList,
    ])
  ).slice(0, 12);

  const hydeArabic =
    typeof parsed.hyde_arabic === "string" && containsArabic(parsed.hyde_arabic)
      ? parsed.hyde_arabic.trim().slice(0, 600)
      : undefined;

  return {
    arabic_exact: flatExact,
    arabic_broad: Array.from(new Set(broadList)).slice(0, 6),
    concepts,
    exact_phrases: power.phrases.filter((p) => containsArabic(p)),
    exclude_terms: power.excluded.filter((e) => containsArabic(e)),
    hyde_arabic: hydeArabic,
    complexity: parsed.complexity === "comparative" ? "comparative" : complexityFallback,
  };
}

export async function expandQueryToArabic(query: string, env: Env): Promise<QueryExpansion> {
  const power = parsePowerQueryOperators(query);
  const complexityFallback: "simple" | "comparative" =
    /compar|across|differ|all books|trace|refut|opponent/i.test(query) ? "comparative" : "simple";

  // Direct pure Arabic power queries (quoted phrases, AND, NEAR, -exclude) bypass LLM distortion completely
  if (power.isPureArabicPower) {
    const concepts: string[][] = [];
    for (const t of [...power.phrases, ...power.required]) {
      if (!isAuthorNoiseTerm(t)) concepts.push([t]);
    }
    const remWords = normalizeArabic(power.plainQuery)
      .split(" ")
      .filter((w) => w.length >= 2 && !ARABIC_STOPWORDS.has(w) && !isAuthorNoiseTerm(w));
    if (concepts.length === 0 && remWords.length > 0) {
      for (const w of remWords.slice(0, 4)) concepts.push([w]);
    }
    return {
      arabic_exact: Array.from(new Set([...power.phrases, ...power.required, ...concepts.flat()])),
      arabic_broad: [],
      concepts: concepts.slice(0, 4),
      exact_phrases: power.phrases,
      exclude_terms: power.excluded,
      complexity: complexityFallback,
    };
  }

  const trimmedWords = query.trim().split(/\s+/).length;
  // Short plain Arabic queries split directly into concept groups without LLM latency
  if (containsArabic(query) && !power.hasPowerSyntax && trimmedWords <= 6 && complexityFallback === "simple") {
    const words = query
      .trim()
      .split(/\s+/)
      .filter((w) => {
        const nw = normalizeArabic(w);
        return nw.length >= 2 && !ARABIC_STOPWORDS.has(nw) && !isAuthorNoiseTerm(nw);
      });
    const concepts = words.slice(0, 4).map((w) => [w]);
    return {
      arabic_exact: words.length > 0 ? words : [query],
      arabic_broad: [],
      concepts,
      exact_phrases: [],
      exclude_terms: [],
      complexity: "simple",
    };
  }

  const fallback: QueryExpansion = {
    arabic_exact: containsArabic(query) ? [query] : [],
    arabic_broad: [],
    concepts: [],
    exact_phrases: power.phrases.filter((p) => containsArabic(p)),
    exclude_terms: power.excluded.filter((e) => containsArabic(e)),
    complexity: complexityFallback,
  };

  const expanderInput = power.plainQuery || query;

  if (env.GROQ_API_KEY) {
    const expanderModel = env.GROQ_REASON_MODEL || env.GROQ_FAST_MODEL || "openai/gpt-oss-120b";
    try {
      const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          model: expanderModel,
          ...(expanderModel.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
          temperature: 0,
          max_tokens: 760,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: EXPANSION_SYSTEM_PROMPT },
            { role: "user", content: expanderInput },
          ],
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = data.choices?.[0]?.message?.content;
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<QueryExpansion>;
          return finalizeExpansion(parsed, query, complexityFallback);
        }
      }
    } catch {
      // fall through
    }
  }

  if (env.GEMINI_API_KEY) {
    try {
      const model = "gemini-3.1-flash-lite";
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: EXPANSION_SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [{ text: expanderInput }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 512,
            responseMimeType: "application/json",
          },
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<QueryExpansion>;
          return finalizeExpansion(parsed, query, complexityFallback);
        }
      }
    } catch {
      // fall through
    }
  }

  return fallback;
}

function buildResearchSystemPrompt(
  exactKeywordCount: number,
  expansion: QueryExpansion
): string {
  return `You are an academic research assistant for the writings of Ibn Taymiyya (d. 728 AH / 1328 CE).
You DO NOT imitate Ibn Taymiyya. You research his works objectively and strictly from the retrieved passages provided below.

STRICT GROUNDING & ATTRIBUTION RULES:
1. ZERO FABRICATION: Every claim about what Ibn Taymiyya wrote MUST cite a passage using [1], [2], etc. NEVER invent a book title, volume, page number, or quote from memory.
2. VERBATIM PRECISION & NO SELF-CONTRADICTION:
   - When answering historical, hadith, or legal questions ("did X happen?", "did X order Y?"), quote the exact Arabic wording alongside a faithful English translation from the retrieved text.
   - If different passages address distinct sub-claims (for example, a specific Sahih Muslim report vs. broader historical claims or later Umayyad actions), explicitly separate WHICH exact claim each passage affirms, qualifies, or rejects — never flatten distinct statements into a contradiction.
3. ATTRIBUTION CHECK: Ibn Taymiyya frequently quotes opponents (Mu'tazila, Ash'aris, Rafida, Khawarij, philosophers, etc.) before refuting them. Check PREV_CONTEXT and NEXT_CONTEXT carefully and explicitly state whether a passage reflects:
   - **Adopted View** (Ibn Taymiyya's own position), or
   - **Reported / Refuted View** (an opponent or scholar he is quoting), or
   - **Unclear / Needs wider context**.
4. NOTHING VOID & TRANSPARENT GAPS:
   - Exact Arabic keyword hits for [${expansion.arabic_exact.join("، ")}]: ${exactKeywordCount}.
   - If the retrieved passages do NOT directly address the user's specific subject (for example, exactKeywordCount is 0 for a modern or distant subject like Bengalis), begin under **### Direct Corpus Findings** by clearly stating that no direct mention was found in the indexed works. If broader related passages were retrieved (e.g. about India / al-Hind or distant lands), summarize ONLY what those passages actually say with [n] citations.
   - Then add **### Contextual Note (Not a Direct Quote)** explaining the historical/geographical reason clearly separated from his quoted writings.
5. OUTPUT STRUCTURE (answer in the user's language, English or Arabic, keeping key Arabic terms & accurate translations):
   - ### Direct Corpus Findings
   - ### Attribution & Argument Notes
   - ### Contextual Note (Not a Direct Quote)  *(include whenever corpus coverage is absent or historical context helps)*`;
}

function formatPassagesForPrompt(sources: ChunkSource[], includeNeighbors: boolean): string {
  if (sources.length === 0) {
    return "NO PASSAGES RETRIEVED FROM CORPUS.";
  }

  return sources
    .map((s, idx) => {
      const volPage =
        s.vol_start === s.vol_end && s.page_start === s.page_end
          ? `Vol. ${s.vol_start}, p. ${s.page_start}`
          : `Vol. ${s.vol_start} p. ${s.page_start} – Vol. ${s.vol_end} p. ${s.page_end}`;

      const parts = [
        `[${s.ref}] ${s.title_en} (${s.title_ar}) | ${volPage} | Section: ${s.breadcrumb || "N/A"}`,
      ];
      // Keep neighbor context compact on top 4 hits to minimize prompt latency
      const showCtx = includeNeighbors && idx < 4;
      if (showCtx && s.prev_text) {
        parts.push(`PREV_CONTEXT: ${s.prev_text.slice(-260)}`);
      }
      parts.push(`PASSAGE: ${s.text_original}`);
      if (showCtx && s.next_text) {
        parts.push(`NEXT_CONTEXT: ${s.next_text.slice(0, 260)}`);
      }
      return parts.join("\n");
    })
    .join("\n\n---\n\n");
}

async function streamFromGroq(
  systemPrompt: string,
  userPrompt: string,
  model: string,
  apiKey: string,
  onDelta: (token: string) => Promise<void>
): Promise<boolean> {
  const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.15,
      max_tokens: 4096,
      stream: true,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  if (!resp.ok || !resp.body) return false;

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") return true;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) await onDelta(delta);
      } catch {
        // ignore partial SSE JSON
      }
    }
  }
  return true;
}

async function streamFromGemini(
  systemPrompt: string,
  userPrompt: string,
  model: string,
  apiKey: string,
  onDelta: (token: string) => Promise<void>,
  disableThinking = false
): Promise<boolean> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

  const generationConfig: Record<string, unknown> = {
    temperature: 0.15,
    maxOutputTokens: 4096,
  };
  if (disableThinking) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig,
    }),
  });

  if (!resp.ok || !resp.body) return false;

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload) continue;
      try {
        const parsed = JSON.parse(payload) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) await onDelta(text);
      } catch {
        // ignore malformed chunk
      }
    }
  }
  return true;
}

export type LlmProviderChoice = "auto" | "groq" | "groq-fast" | "gemini";

export async function streamGroundedResearch(params: {
  query: string;
  sources: ChunkSource[];
  exactKeywordCount: number;
  expansion: QueryExpansion;
  depth?: "fast" | "deep";
  provider?: LlmProviderChoice;
  env: Env;
  onDelta: (token: string) => Promise<void>;
}): Promise<{ modelUsed: string; fullText: string }> {
  const { query, sources, exactKeywordCount, expansion, depth, provider = "auto", env, onDelta } = params;
  const useDeep = depth === "deep" || (depth !== "fast" && expansion.complexity === "comparative");
  const includeNeighbors = useDeep || sources.length <= 8;
  const systemPrompt = buildResearchSystemPrompt(exactKeywordCount, expansion);
  const passagesBlock = formatPassagesForPrompt(sources, includeNeighbors);
  const userPrompt = `User Question: ${query}\n\nRetrieved Passages:\n${passagesBlock}`;

  let fullText = "";
  const emit = async (chunk: string) => {
    fullText += chunk;
    await onDelta(chunk);
  };

  if (provider === "groq-fast" && env.GROQ_API_KEY) {
    const fastGroq = env.GROQ_FAST_MODEL || "qwen/qwen3.8-27b";
    const ok = await streamFromGroq(systemPrompt, userPrompt, fastGroq, env.GROQ_API_KEY, emit);
    if (ok && fullText.trim().length > 0) return { modelUsed: fastGroq, fullText };
  }

  if (provider === "groq" && env.GROQ_API_KEY) {
    const model = env.GROQ_REASON_MODEL || "openai/gpt-oss-120b";
    const ok = await streamFromGroq(systemPrompt, userPrompt, model, env.GROQ_API_KEY, emit);
    if (ok && fullText.trim().length > 0) return { modelUsed: model, fullText };
  }

  const preferGemini =
    provider === "gemini" || (provider === "auto" && useDeep && Boolean(env.GEMINI_API_KEY));

  if (preferGemini && env.GEMINI_API_KEY) {
    const compModel = env.GEMINI_MODEL || "gemini-3.6-flash";
    const ok = await streamFromGemini(
      systemPrompt,
      userPrompt,
      compModel,
      env.GEMINI_API_KEY,
      emit,
      compModel.includes("3.6") || compModel.includes("3.5-flash")
    );
    if (ok && fullText.trim().length > 0) return { modelUsed: compModel, fullText };
  }

  if (env.GROQ_API_KEY) {
    const model = env.GROQ_REASON_MODEL || "openai/gpt-oss-120b";
    const ok = await streamFromGroq(systemPrompt, userPrompt, model, env.GROQ_API_KEY, emit);
    if (ok && fullText.trim().length > 0) return { modelUsed: model, fullText };
  }

  if (env.GEMINI_API_KEY) {
    const fastModel = "gemini-3.1-flash-lite";
    const ok = await streamFromGemini(systemPrompt, userPrompt, fastModel, env.GEMINI_API_KEY, emit, false);
    if (ok && fullText.trim().length > 0) return { modelUsed: fastModel, fullText };
  }

  const offlineMsg =
    "### Direct Corpus Findings\nNo LLM API key (`GROQ_API_KEY` or `GEMINI_API_KEY`) is configured on the Worker yet. Showing exact retrieved corpus passages below.";
  await emit(offlineMsg);
  return { modelUsed: "retrieval-only", fullText: offlineMsg };
}

export async function translatePassage(
  textOriginal: string,
  titleEn: string,
  env: Env
): Promise<string | null> {
  const prompt = `Translate this Classical Arabic passage from Ibn Taymiyya's "${titleEn}" into clear, faithful academic English. Preserve key Arabic terms in parentheses where helpful. Do not add commentary.\n\nArabic:\n${textOriginal}`;

  if (env.GROQ_API_KEY) {
    try {
      const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          model: env.GROQ_FAST_MODEL || "qwen/qwen3.8-27b",
          temperature: 0.1,
          max_tokens: 1500,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const out = data.choices?.[0]?.message?.content?.trim();
        if (out) return out;
      }
    } catch {
      // fall through
    }
  }

  if (env.GEMINI_API_KEY) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=${encodeURIComponent(
        env.GEMINI_API_KEY
      )}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 900 },
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const out = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (out) return out;
      }
    } catch {
      // fall through
    }
  }

  return null;
}

export interface RerankCandidate {
  id: string;
  title_en: string;
  breadcrumb?: string | null;
  text_original: string;
}

/**
 * Stage-2 Cross-Reranker:
 * Uses Jina (`jina-reranker-v2-base-multilingual`) or HuggingFace (`BAAI/bge-reranker-v2-m3`)
 * if keys are configured, or falls back to a fast built-in Groq listwise relevance reranker.
 */
export async function rerankPassages(
  query: string,
  candidates: RerankCandidate[],
  env: Env
): Promise<string[] | null> {
  if (candidates.length <= 2) return null;
  const pool = candidates.slice(0, 18);

  // 1. Optional Jina Reranker v2 Multilingual (open-weight multilingual cross-encoder)
  if (env.JINA_API_KEY) {
    try {
      const resp = await fetch("https://api.jina.ai/v1/rerank", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.JINA_API_KEY}`,
        },
        signal: AbortSignal.timeout(2800),
        body: JSON.stringify({
          model: "jina-reranker-v2-base-multilingual",
          query,
          documents: pool.map((c) => `${c.title_en}: ${c.text_original.slice(0, 650)}`),
          top_n: pool.length,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { results?: Array<{ index: number }> };
        if (Array.isArray(data.results) && data.results.length > 0) {
          const ordered = data.results
            .map((r) => pool[r.index]?.id)
            .filter((id): id is string => Boolean(id));
          if (ordered.length > 0) return ordered;
        }
      }
    } catch {
      // fall through
    }
  }

  // 2. Optional HuggingFace BAAI/bge-reranker-v2-m3
  if (env.HF_API_KEY) {
    try {
      const scores = await fetch(
        "https://api-inference.huggingface.co/models/BAAI/bge-reranker-v2-m3",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${env.HF_API_KEY}`,
          },
          signal: AbortSignal.timeout(3000),
          body: JSON.stringify({
            inputs: pool.map((c) => ({
              text: query,
              text_pair: c.text_original.slice(0, 600),
            })),
          }),
        }
      );
      if (scores.ok) {
        const raw = (await scores.json()) as Array<Array<{ score: number }>> | Array<{ score: number }>;
        if (Array.isArray(raw) && raw.length === pool.length) {
          const paired = pool.map((c, idx) => {
            const entry = raw[idx];
            const score = Array.isArray(entry) ? entry[0]?.score ?? 0 : (entry as { score?: number })?.score ?? 0;
            return { id: c.id, score };
          });
          return paired.sort((a, b) => b.score - a.score).map((p) => p.id);
        }
      }
    } catch {
      // fall through
    }
  }

  // 3. Built-in Groq listwise snippet reranker (zero extra API key needed)
  if (!env.GROQ_API_KEY) return null;

  const snippetLines = pool.map((c, idx) => {
    const clean = c.text_original.replace(/@Q[BE]@/g, "").replace(/\s+/g, " ").trim().slice(0, 260);
    return `[${idx}] (${c.title_en}${c.breadcrumb ? ` | ${c.breadcrumb.slice(0, 50)}` : ""}): ${clean}`;
  });

  const rerankPrompt = `Rank these Classical Arabic passages by how directly they answer or document: "${query}".
Put directly relevant passages first inside "ranked", and clearly unrelated/noise passages in "irrelevant".
Output ONLY valid JSON: {"ranked": [int...], "irrelevant": [int...]}

Passages:
${snippetLines.join("\n")}`;

  const modelsToTry = [env.GROQ_FAST_MODEL || "qwen/qwen3.8-27b", env.GROQ_REASON_MODEL || "openai/gpt-oss-120b"];
  for (const model of modelsToTry) {
    try {
      const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.GROQ_API_KEY}`,
        },
        signal: AbortSignal.timeout(2800),
        body: JSON.stringify({
          model,
          ...(model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
          temperature: 0,
          max_tokens: 260,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content: "You are a strict relevance reranker for Ibn Taymiyya Arabic search results. Output only JSON.",
            },
            { role: "user", content: rerankPrompt },
          ],
        }),
      });
      if (!resp.ok) continue;
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const raw = data.choices?.[0]?.message?.content;
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { ranked?: unknown; irrelevant?: unknown };
      const rankedIdxs = Array.isArray(parsed.ranked) ? parsed.ranked : [];
      const irrelIdxs = Array.isArray(parsed.irrelevant) ? parsed.irrelevant : [];

      const seen = new Set<number>();
      const validRanked: string[] = [];
      const validIrrel: string[] = [];

      for (const n of rankedIdxs) {
        if (typeof n === "number" && Number.isInteger(n) && n >= 0 && n < pool.length && !seen.has(n)) {
          seen.add(n);
          validRanked.push(pool[n].id);
        }
      }
      for (const n of irrelIdxs) {
        if (typeof n === "number" && Number.isInteger(n) && n >= 0 && n < pool.length && !seen.has(n)) {
          seen.add(n);
          validIrrel.push(pool[n].id);
        }
      }
      const leftover = pool
        .map((c, idx) => ({ id: c.id, idx }))
        .filter((item) => !seen.has(item.idx))
        .map((item) => item.id);

      const finalOrder = [...validRanked, ...leftover, ...validIrrel];
      if (finalOrder.length > 0) return finalOrder;
    } catch {
      // try fallback model
    }
  }

  return null;
}
