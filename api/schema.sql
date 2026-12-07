-- Cloudflare D1 schema for Ibn Taymiyya AI Research Assistant

CREATE TABLE IF NOT EXISTS books (
    book_id TEXT PRIMARY KEY,
    version_uri TEXT NOT NULL,
    title_ar TEXT NOT NULL,
    title_en TEXT NOT NULL,
    subject_ar TEXT,
    editor TEXT,
    publisher TEXT,
    edition_info TEXT,
    vols TEXT,
    chunk_count INTEGER DEFAULT 0,
    word_count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS chunks (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    vol_start INTEGER NOT NULL,
    page_start TEXT NOT NULL,
    vol_end INTEGER NOT NULL,
    page_end TEXT NOT NULL,
    breadcrumb TEXT,
    text_original TEXT NOT NULL,
    text_normalized TEXT NOT NULL,
    word_count INTEGER NOT NULL,
    FOREIGN KEY (book_id) REFERENCES books(book_id)
);

CREATE INDEX IF NOT EXISTS idx_chunks_book_idx ON chunks(book_id, chunk_index);
CREATE INDEX IF NOT EXISTS idx_chunks_book_vol ON chunks(book_id, vol_start);

CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
    id UNINDEXED,
    book_id UNINDEXED,
    text_normalized,
    breadcrumb_norm
);

-- Cache repeated research answers & query embeddings to preserve free LLM quota
CREATE TABLE IF NOT EXISTS query_cache (
    cache_key TEXT PRIMARY KEY,
    query_text TEXT NOT NULL,
    sources_json TEXT NOT NULL,
    answer_markdown TEXT NOT NULL,
    model_used TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

-- Simple per-IP daily quota for AI synthesis (keyword/semantic search remains unlimited)
CREATE TABLE IF NOT EXISTS rate_limits (
    ip_day_key TEXT PRIMARY KEY,
    count INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
);
