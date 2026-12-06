"""
Export the local SQLite database (`ibn_taymiyya.db`) into batched `.sql` files
for Cloudflare D1 (`wrangler d1 execute`).

Usage:
    python3 export_d1_sql.py \
        --db ../data/ibn_taymiyya.db \
        --out-dir ../data/d1_batches \
        --rows-per-file 1000
"""

from __future__ import annotations

import argparse
import sqlite3
from pathlib import Path


def sql_escape(val: object) -> str:
    if val is None:
        return "NULL"
    if isinstance(val, (int, float)):
        return str(val)
    s = str(val).replace("'", "''")
    return f"'{s}'"


def main() -> None:
    parser = argparse.ArgumentParser(description="Export SQLite corpus to batched D1 SQL files.")
    parser.add_argument("--db", required=True, help="Path to local SQLite DB")
    parser.add_argument("--out-dir", required=True, help="Directory for output .sql batch files")
    parser.add_argument("--rows-per-file", type=int, default=800, help="Chunk rows per SQL file")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.sql"):
        old.unlink()

    conn = sqlite3.connect(args.db)
    cur = conn.cursor()

    # 0000_books.sql
    books = cur.execute(
        """SELECT book_id, version_uri, title_ar, title_en, subject_ar, editor,
                  publisher, edition_info, vols, chunk_count, word_count
           FROM books ORDER BY book_id"""
    ).fetchall()

    books_sql = out_dir / "0000_books.sql"
    with books_sql.open("w", encoding="utf-8") as f:
        for row in books:
            vals = ", ".join(sql_escape(v) for v in row)
            f.write(
                "INSERT OR REPLACE INTO books "
                "(book_id, version_uri, title_ar, title_en, subject_ar, editor, publisher, edition_info, vols, chunk_count, word_count) "
                f"VALUES ({vals});\n"
            )

    # Chunk + FTS batches
    total_chunks = cur.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
    batch_num = 1
    offset = 0

    while offset < total_chunks:
        rows = cur.execute(
            """SELECT c.id, c.book_id, c.chunk_index, c.vol_start, c.page_start,
                      c.vol_end, c.page_end, c.breadcrumb, c.text_original,
                      c.text_normalized, c.word_count, f.breadcrumb_norm
               FROM chunks c
               JOIN chunks_fts f ON f.id = c.id
               ORDER BY c.book_id, c.chunk_index
               LIMIT ? OFFSET ?""",
            (args.rows_per_file, offset),
        ).fetchall()

        if not rows:
            break

        batch_path = out_dir / f"{batch_num:04d}_chunks.sql"
        with batch_path.open("w", encoding="utf-8") as f:
            for r in rows:
                c_vals = ", ".join(sql_escape(v) for v in r[:11])
                f.write(
                    "INSERT OR REPLACE INTO chunks "
                    "(id, book_id, chunk_index, vol_start, page_start, vol_end, page_end, breadcrumb, text_original, text_normalized, word_count) "
                    f"VALUES ({c_vals});\n"
                )
                f_vals = ", ".join(sql_escape(v) for v in (r[0], r[1], r[9], r[11]))
                f.write(
                    "INSERT INTO chunks_fts (id, book_id, text_normalized, breadcrumb_norm) "
                    f"VALUES ({f_vals});\n"
                )

        batch_num += 1
        offset += len(rows)

    conn.close()
    print(f"Exported {len(books)} books and {total_chunks:,} chunks into {batch_num} SQL files in {out_dir}")


if __name__ == "__main__":
    main()
