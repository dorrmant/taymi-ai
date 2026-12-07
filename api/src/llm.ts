import { containsArabic } from "./arabic";
import { ChunkSource, Env, QueryExpansion } from "./types";

const EXPANSION_SYSTEM_PROMPT = `You are a Classical Arabic search query expander for Ibn Taymiyya's works (d. 728 AH / 1328 CE).
Given a user query in English or Arabic, output ONLY valid JSON with:
- "arabic_exact": array of 2-6 exact Classical Arabic single words or short terms as Ibn Taymiyya himself would write (NEVER include "Ibn Taymiyya" or "fatwa"). Examples:
  * "Bengalis" -> ["البنغال", "بنغالة"]
  * "Mongols" -> ["التتار", "المغول", "الياسق", "قتال التتار"]
  * "intention in prayer" -> ["النية", "القصد"]
- "arabic_broad": array of 2-5 broader classical Arabic single terms/concepts if exact matches might not exist (e.g. for "Bengalis": ["الهند", "السند", "المشرق"]; for "Mongols": ["جنكيز", "قازان", "الشام"]).
- "complexity": "comparative" if the question asks to compare books, trace arguments, list all positions, or distinguish views; otherwise "simple".`;

export async function expandQueryToArabic(query: string, env: Env): Promise<QueryExpansion> {
  const fallback: QueryExpansion = {
    arabic_exact: containsArabic(query) ? [query] : [],
    arabic_broad: [],
    complexity: /compar|across|differ|all books|trace|refut|opponent/i.test(query)
      ? "comparative"
      : "simple",
  };

  const trimmedWords = query.trim().split(/\s+/).length;
  // Short Arabic queries don't need an extra LLM roundtrip before FTS5 search
  if (containsArabic(query) && trimmedWords <= 5 && fallback.complexity === "simple") {
    return fallback;
  }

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
          temperature: 0,
          max_tokens: 450,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: EXPANSION_SYSTEM_PROMPT },
            { role: "user", content: query },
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
          return {
            arabic_exact: Array.isArray(parsed.arabic_exact) ? parsed.arabic_exact : fallback.arabic_exact,
            arabic_broad: Array.isArray(parsed.arabic_broad) ? parsed.arabic_broad : [],
            complexity: parsed.complexity === "comparative" ? "comparative" : fallback.complexity,
          };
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
          contents: [{ role: "user", parts: [{ text: query }] }],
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
          return {
            arabic_exact: Array.isArray(parsed.arabic_exact) ? parsed.arabic_exact : fallback.arabic_exact,
            arabic_broad: Array.isArray(parsed.arabic_broad) ? parsed.arabic_broad : [],
            complexity: parsed.complexity === "comparative" ? "comparative" : fallback.complexity,
          };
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
2. ATTRIBUTION CHECK: Ibn Taymiyya frequently quotes opponents (Mu'tazila, Ash'aris, philosophers, etc.) before refuting them. Check PREV_CONTEXT and NEXT_CONTEXT carefully and explicitly state whether a passage reflects:
   - **Adopted View** (Ibn Taymiyya's own position), or
   - **Reported / Refuted View** (an opponent or scholar he is quoting), or
   - **Unclear / Needs wider context**.
3. NOTHING VOID & TRANSPARENT GAPS:
   - Exact Arabic keyword hits for [${expansion.arabic_exact.join("، ")}]: ${exactKeywordCount}.
   - If the retrieved passages do NOT directly address the user's specific subject (for example, exactKeywordCount is 0 for a modern or distant subject like Bengalis), begin under **### Direct Corpus Findings** by clearly stating that no direct mention was found in the indexed works. If broader related passages were retrieved (e.g. about India / al-Hind or distant lands), summarize ONLY what those passages actually say with [n] citations.
   - Then add **### Contextual Note (Not a Direct Quote)** explaining the historical/geographical reason (e.g. Ibn Taymiyya lived 661–728 AH in Mamluk Damascus and Cairo, engaging Levantine, Egyptian, Hijazi, and Mongol/Ilkhanate affairs rather than distant regions), clearly separated from his quoted writings.
4. OUTPUT STRUCTURE (answer in the user's language, English or Arabic, keeping key Arabic terms & accurate translations):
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
