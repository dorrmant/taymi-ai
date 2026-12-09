export interface Env {
  DB: D1Database;
  AI?: {
    run(model: string, input: { text: string | string[] }): Promise<{ data: number[][] }>;
  };
  QDRANT_URL?: string;
  QDRANT_API_KEY?: string;
  QDRANT_COLLECTION: string;
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
  JINA_API_KEY?: string;
  HF_API_KEY?: string;
  GROQ_FAST_MODEL: string;
  GROQ_REASON_MODEL: string;
  GEMINI_MODEL: string;
  DAILY_AI_LIMIT: string;
  ALLOWED_ORIGIN: string;
}

export interface BookRow {
  book_id: string;
  version_uri: string;
  title_ar: string;
  title_en: string;
  subject_ar: string | null;
  editor: string | null;
  publisher: string | null;
  edition_info: string | null;
  vols: string | null;
  chunk_count: number;
  word_count: number;
}

export interface ChunkSource {
  ref: number;
  id: string;
  book_id: string;
  title_ar: string;
  title_en: string;
  edition_info: string;
  chunk_index: number;
  vol_start: number;
  page_start: string;
  vol_end: number;
  page_end: string;
  breadcrumb: string;
  text_original: string;
  prev_text?: string;
  next_text?: string;
  score: number;
  match_type: "keyword" | "semantic" | "hybrid";
}

export interface QueryExpansion {
  arabic_exact: string[];
  arabic_broad: string[];
  concepts?: string[][];
  exact_phrases?: string[];
  exclude_terms?: string[];
  hyde_arabic?: string;
  complexity: "simple" | "comparative";
}
