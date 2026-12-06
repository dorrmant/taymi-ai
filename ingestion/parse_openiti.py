"""
Parse OpenITI `0728IbnTaymiyya` corpus into a local SQLite database (with FTS5)
and a JSONL file ready for embedding and Cloudflare D1 export.

Usage:
    python3 parse_openiti.py \
        --corpus-dir ../corpus/openiti_0750AH/data/0728IbnTaymiyya \
        --out-db ../data/ibn_taymiyya.db \
        --out-jsonl ../data/chunks.jsonl
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import re
import sqlite3
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterator, List, Optional, Tuple

from arabic_utils import clean_openiti_line, normalize_arabic
from book_titles import BOOK_TITLES

PAGE_RE = re.compile(r"PageV(\d+)P(\d+[A-Za-z]?)")
HEADING_RE = re.compile(r"^###\s+(\|+)\s*(.*)$")
META_RE = re.compile(r"^#META#\s+([^\s:]+)\s*::\s*(.*)$")


@dataclass
class BookMetadata:
    book_id: str
    version_uri: str
    title_ar: str
    title_en: str
    subject_ar: str
    editor: str
    publisher: str
    edition_info: str
    vols: str
    source_path: str


def slug_to_readable_title(book_id: str) -> str:
    if book_id in BOOK_TITLES:
        return BOOK_TITLES[book_id][0]
    slug = book_id.split(".", 1)[-1]
    return re.sub(r"(?<!^)([A-Z])", r" \1", slug).strip()


def select_primary_book_file(book_dir: Path) -> Optional[Path]:
    """Select the OpenITI PRIMARY_VERSION text file inside a book directory."""
    yml_files = sorted(book_dir.glob("*-ara*.yml"))
    chosen_base: Optional[Path] = None

    for yml_path in yml_files:
        content = yml_path.read_text(encoding="utf-8", errors="ignore")
        if "PRIMARY_VERSION" in content:
            chosen_base = Path(str(yml_path)[:-4])
            break

    if chosen_base is None:
        # Fallback: pick the largest non-yml, non-inProgress file
        candidates = [
            p
            for p in book_dir.glob("*-ara*")
            if not p.name.endswith(".yml") and not p.name.endswith(".inProgress")
        ]
        if not candidates:
            return None
        return max(candidates, key=lambda p: p.stat().st_size)

    for suffix in (".completed", ".mARkdown", ""):
        candidate = Path(str(chosen_base) + suffix)
        if candidate.exists() and candidate.is_file():
            return candidate
    return None


def parse_book_header(lines: List[str], book_id: str, file_path: Path) -> Tuple[BookMetadata, int]:
    """Extract `#META#` fields and return (BookMetadata, body_start_index)."""
    meta: Dict[str, str] = {}
    body_start = 0

    for idx, raw in enumerate(lines):
        line = raw.strip()
        if line == "#META#Header#End#":
            body_start = idx + 1
            break
        m = META_RE.match(line)
        if m:
            key, val = m.group(1).strip(), m.group(2).strip()
            if val and val not in ("NODATA", "NOTGIVEN", "NOT_FOUND", "NOCODE"):
                meta[key] = val

    fallback_ar = BOOK_TITLES[book_id][1] if book_id in BOOK_TITLES else book_id
    title_ar = meta.get("029.BookTITLEalt") or meta.get("020.BookTITLE") or fallback_ar
    ed_parts = [
        p
        for p in (
            meta.get("040.EdEDITOR"),
            meta.get("043.EdPUBLISHER"),
            meta.get("041.EdNUMBER") or meta.get("041.EdNumber"),
            meta.get("045.EdYEAR"),
        )
        if p
    ]
    return (
        BookMetadata(
            book_id=book_id,
            version_uri=file_path.name,
            title_ar=title_ar,
            title_en=slug_to_readable_title(book_id),
            subject_ar=meta.get("021.BookSUBJ", ""),
            editor=meta.get("040.EdEDITOR", ""),
            publisher=meta.get("043.EdPUBLISHER", ""),
            edition_info=" — ".join(ed_parts),
            vols=meta.get("022.BookVOLS", ""),
            source_path=str(file_path),
        ),
        body_start,
    )


def iter_paragraphs(lines: List[str], start_idx: int) -> Iterator[Dict[str, object]]:
    """
    Yield logical paragraphs with live volume, page range, and heading breadcrumb.
    Handles OpenITI `# ` paragraphs, `~~` continuations, `### |` headings, and `PageV..P...`.
    """
    heading_stack: Dict[int, str] = {}
    cur_vol = 1
    cur_page = "1"
    saw_real_page = False

    para_lines: List[str] = []
    para_vol_start = cur_vol
    para_page_start = cur_page
    para_vol_end = cur_vol
    para_page_end = cur_page

    def current_breadcrumb() -> str:
        if not heading_stack:
            return ""
        return " > ".join(heading_stack[k] for k in sorted(heading_stack.keys()) if heading_stack[k])

    def flush_para() -> Optional[Dict[str, object]]:
        nonlocal para_lines
        if not para_lines:
            return None
        joined = " ".join(x for x in para_lines if x).strip()
        para_lines = []
        # Skip pure formatting/front-matter noise lines
        if not joined or joined in ("* * * *", "] :", ":", "* * *"):
            return None
        return {
            "text": joined,
            "vol_start": para_vol_start,
            "page_start": para_page_start,
            "vol_end": para_vol_end,
            "page_end": para_page_end,
            "breadcrumb": current_breadcrumb(),
        }

    for raw in lines[start_idx:]:
        stripped = raw.strip()
        if not stripped:
            continue

        # Update page tracker from any markers on this line
        markers = PAGE_RE.findall(stripped)
        first_marker_vol = cur_vol
        first_marker_page = cur_page
        if markers:
            v_str, p_str = markers[0]
            v_int = int(v_str)
            p_clean = p_str.lstrip("0") or "0"
            if v_int > 0 or p_clean != "0":
                saw_real_page = True
                first_marker_vol, first_marker_page = v_int, p_clean
            else:
                first_marker_vol, first_marker_page = 0, "0"

            last_v, last_p = markers[-1]
            cur_vol = int(last_v)
            cur_page = last_p.lstrip("0") or "0"

        # Heading line
        hm = HEADING_RE.match(stripped)
        if hm:
            flushed = flush_para()
            if flushed:
                yield flushed
            level = len(hm.group(1))
            htext = clean_openiti_line(hm.group(2)).strip("[] ")
            # Clear deeper headings
            for k in list(heading_stack.keys()):
                if k >= level:
                    del heading_stack[k]
            if htext and htext not in ("-", "1-"):
                heading_stack[level] = htext
            continue

        cleaned = clean_openiti_line(stripped)

        if stripped.startswith("# ") or stripped == "#":
            flushed = flush_para()
            if flushed:
                yield flushed
            if cleaned:
                para_lines = [cleaned]
                if markers and (first_marker_vol > 0 or saw_real_page):
                    para_vol_start = first_marker_vol
                    para_page_start = first_marker_page
                else:
                    para_vol_start = cur_vol
                    para_page_start = cur_page
                para_vol_end = cur_vol
                para_page_end = cur_page
        else:
            # Continuation line (`~~` or plain text)
            if cleaned:
                if not para_lines:
                    para_vol_start = cur_vol
                    para_page_start = cur_page
                para_lines.append(cleaned)
                para_vol_end = cur_vol
                para_page_end = cur_page

    flushed = flush_para()
    if flushed:
        yield flushed


def build_chunks_for_book(
    meta: BookMetadata,
    lines: List[str],
    body_start: int,
    target_words: int = 240,
    max_words: int = 340,
) -> List[Dict[str, object]]:
    """Group paragraphs into retrieval chunks preserving volume/page/breadcrumb metadata."""
    chunks: List[Dict[str, object]] = []
    buf_texts: List[str] = []
    buf_words = 0
    buf_vol_start = 1
    buf_page_start = "1"
    buf_vol_end = 1
    buf_page_end = "1"
    buf_breadcrumb = ""
    chunk_idx = 0

    def emit() -> None:
        nonlocal buf_texts, buf_words, chunk_idx
        if not buf_texts:
            return
        text_original = "\n".join(buf_texts).strip()
        text_normalized = normalize_arabic(text_original)
        if len(text_normalized) < 15:
            buf_texts = []
            buf_words = 0
            return

        chunk_id = f"{meta.book_id}:{chunk_idx:06d}"
        chunks.append({
            "id": chunk_id,
            "book_id": meta.book_id,
            "chunk_index": chunk_idx,
            "vol_start": buf_vol_start,
            "page_start": buf_page_start,
            "vol_end": buf_vol_end,
            "page_end": buf_page_end,
            "breadcrumb": buf_breadcrumb,
            "text_original": text_original,
            "text_normalized": text_normalized,
            "word_count": buf_words,
        })
        chunk_idx += 1
        buf_texts = []
        buf_words = 0

    for para in iter_paragraphs(lines, body_start):
        ptext = str(para["text"])
        pwords = len(ptext.split())
        pbreadcrumb = str(para["breadcrumb"])

        # Skip Shamela front-matter header block (vol 0, page 0) if short metadata blurb
        if int(para["vol_start"]) == 0 and str(para["page_start"]) == "0" and pwords < 40:
            if any(prefix in ptext for prefix in ("الكتاب:", "المؤلف:", "المحقق:", "الناشر:", "الطبعة:", "عدد الصفحات:")):
                continue

        # Flush if breadcrumb changed significantly or chunk would exceed max_words
        if buf_texts and ((pbreadcrumb and pbreadcrumb != buf_breadcrumb and buf_words >= 80) or (buf_words + pwords > max_words)):
            emit()

        # If a single long paragraph exceeds max_words, split by sentence/word slices
        if pwords > max_words:
            words = ptext.split()
            for i in range(0, len(words), target_words):
                piece = " ".join(words[i : i + target_words])
                buf_texts = [piece]
                buf_words = len(piece.split())
                buf_vol_start = int(para["vol_start"])
                buf_page_start = str(para["page_start"])
                buf_vol_end = int(para["vol_end"])
                buf_page_end = str(para["page_end"])
                buf_breadcrumb = pbreadcrumb
                emit()
            continue

        if not buf_texts:
            buf_vol_start = int(para["vol_start"])
            buf_page_start = str(para["page_start"])
            buf_breadcrumb = pbreadcrumb

        buf_texts.append(ptext)
        buf_words += pwords
        buf_vol_end = int(para["vol_end"])
        buf_page_end = str(para["page_end"])

        if buf_words >= target_words:
            emit()

    emit()
    return chunks


def init_sqlite(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if db_path.exists():
        db_path.unlink()
    conn = sqlite3.connect(str(db_path))
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.executescript("""
        CREATE TABLE books (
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

        CREATE TABLE chunks (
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

        CREATE INDEX idx_chunks_book_idx ON chunks(book_id, chunk_index);

        CREATE VIRTUAL TABLE chunks_fts USING fts5(
            id UNINDEXED,
            book_id UNINDEXED,
            text_normalized,
            breadcrumb_norm
        );
    """)
    return conn


def main() -> None:
    parser = argparse.ArgumentParser(description="Parse OpenITI Ibn Taymiyya books into SQLite + JSONL.")
    parser.add_argument("--corpus-dir", required=True, help="Path to data/0728IbnTaymiyya")
    parser.add_argument("--out-db", required=True, help="Output SQLite database path")
    parser.add_argument("--out-jsonl", required=True, help="Output JSONL chunks path")
    parser.add_argument("--limit-books", type=int, default=0, help="Optional limit on number of books (0 = all)")
    parser.add_argument("--filter-book", default="", help="Optional substring filter on book_id")
    args = parser.parse_args()

    corpus_dir = Path(args.corpus_dir)
    out_db = Path(args.out_db)
    out_jsonl = Path(args.out_jsonl)
    out_jsonl.parent.mkdir(parents=True, exist_ok=True)

    book_dirs = sorted([p for p in corpus_dir.iterdir() if p.is_dir()])
    if args.filter_book:
        book_dirs = [p for p in book_dirs if args.filter_book.lower() in p.name.lower()]
    if args.limit_books > 0:
        book_dirs = book_dirs[: args.limit_books]

    conn = init_sqlite(out_db)
    total_chunks = 0
    total_words = 0
    total_books = 0

    with out_jsonl.open("w", encoding="utf-8") as jf:
        for bdir in book_dirs:
            book_id = bdir.name
            primary_file = select_primary_book_file(bdir)
            if not primary_file:
                print(f"[SKIP] No primary file in {book_id}")
                continue

            raw_lines = primary_file.read_text(encoding="utf-8", errors="ignore").splitlines()
            meta, body_start = parse_book_header(raw_lines, book_id, primary_file)
            chunks = build_chunks_for_book(meta, raw_lines, body_start)

            book_words = sum(int(c["word_count"]) for c in chunks)
            conn.execute(
                """INSERT INTO books (book_id, version_uri, title_ar, title_en, subject_ar, editor, publisher, edition_info, vols, chunk_count, word_count)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    meta.book_id,
                    meta.version_uri,
                    meta.title_ar,
                    meta.title_en,
                    meta.subject_ar,
                    meta.editor,
                    meta.publisher,
                    meta.edition_info,
                    meta.vols,
                    len(chunks),
                    book_words,
                ),
            )

            conn.executemany(
                """INSERT INTO chunks (id, book_id, chunk_index, vol_start, page_start, vol_end, page_end, breadcrumb, text_original, text_normalized, word_count)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                [
                    (
                        c["id"],
                        c["book_id"],
                        c["chunk_index"],
                        c["vol_start"],
                        c["page_start"],
                        c["vol_end"],
                        c["page_end"],
                        c["breadcrumb"],
                        c["text_original"],
                        c["text_normalized"],
                        c["word_count"],
                    )
                    for c in chunks
                ],
            )

            conn.executemany(
                "INSERT INTO chunks_fts (id, book_id, text_normalized, breadcrumb_norm) VALUES (?, ?, ?, ?)",
                [
                    (
                        c["id"],
                        c["book_id"],
                        c["text_normalized"],
                        normalize_arabic(str(c["breadcrumb"])),
                    )
                    for c in chunks
                ],
            )

            for c in chunks:
                jf.write(
                    json.dumps(
                        {
                            "id": c["id"],
                            "book_id": c["book_id"],
                            "title_ar": meta.title_ar,
                            "title_en": meta.title_en,
                            "chunk_index": c["chunk_index"],
                            "vol_start": c["vol_start"],
                            "page_start": c["page_start"],
                            "vol_end": c["vol_end"],
                            "page_end": c["page_end"],
                            "breadcrumb": c["breadcrumb"],
                            "text_original": c["text_original"],
                        },
                        ensure_ascii=False,
                    )
                    + "\n"
                )

            total_books += 1
            total_chunks += len(chunks)
            total_words += book_words
            print(f"[OK] {book_id}: {len(chunks)} chunks, {book_words:,} words ({meta.title_ar})")

    conn.commit()
    conn.close()
    print(f"\nDone: {total_books} books, {total_chunks:,} chunks, {total_words:,} words.")
    print(f"SQLite DB: {out_db} ({out_db.stat().st_size / (1024 * 1024):.1f} MB)")
    print(f"JSONL:     {out_jsonl} ({out_jsonl.stat().st_size / (1024 * 1024):.1f} MB)")


if __name__ == "__main__":
    main()
