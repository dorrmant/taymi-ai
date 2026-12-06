"""
Generate multilingual embeddings (`BAAI/bge-m3` by default, compatible with Cloudflare Workers AI
`@cf/baai/bge-m3`) and upsert them into Qdrant Cloud (or local Qdrant) with scalar int8 quantization.

Run once offline on your Linux PC or Google Colab GPU:
    python3 embed_and_upload.py \
        --jsonl ../data/chunks.jsonl \
        --qdrant-url "$QDRANT_URL" \
        --qdrant-api-key "$QDRANT_API_KEY" \
        --collection ibn_taymiyya_chunks
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import uuid
from pathlib import Path
from typing import Dict, List

from qdrant_client import QdrantClient
from qdrant_client.models import (
    Distance,
    PointStruct,
    QuantizationSearchParams,
    ScalarQuantization,
    ScalarQuantizationConfig,
    ScalarType,
    VectorParams,
)
from sentence_transformers import SentenceTransformer
from tqdm import tqdm


def deterministic_uuid(chunk_id: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_DNS, f"ibn-taymiyya:{chunk_id}"))


def ensure_collection(client: QdrantClient, collection: str, dim: int) -> None:
    existing = {c.name for c in client.get_collections().collections}
    if collection in existing:
        return
    client.create_collection(
        collection_name=collection,
        vectors_config=VectorParams(size=dim, distance=Distance.COSINE, on_disk=True),
        # int8 scalar quantization cuts RAM ~4x so 150k+ chunks fit comfortably in Qdrant Free 1GB RAM
        quantization_config=ScalarQuantization(
            scalar=ScalarQuantizationConfig(type=ScalarType.INT8, quantile=0.99, always_ram=True)
        ),
    )
    client.create_payload_index(collection_name=collection, field_name="book_id", field_schema="keyword")


def main() -> None:
    parser = argparse.ArgumentParser(description="Embed chunks and upload to Qdrant.")
    parser.add_argument("--jsonl", required=True, help="Path to chunks.jsonl")
    parser.add_argument("--qdrant-url", default=os.getenv("QDRANT_URL", ""), help="Qdrant URL")
    parser.add_argument("--qdrant-api-key", default=os.getenv("QDRANT_API_KEY", ""), help="Qdrant API key")
    parser.add_argument("--collection", default="ibn_taymiyya_chunks", help="Qdrant collection name")
    parser.add_argument("--model", default="BAAI/bge-m3", help="HuggingFace embedding model (1024-dim for bge-m3)")
    parser.add_argument("--batch-size", type=int, default=32, help="Embedding batch size")
    parser.add_argument("--upsert-batch", type=int, default=128, help="Qdrant upsert batch size")
    parser.add_argument("--skip", type=int, default=0, help="Skip first N chunks (for resume)")
    parser.add_argument("--limit", type=int, default=0, help="Max chunks to process (0 = all)")
    args = parser.parse_args()

    if not args.qdrant_url:
        raise SystemExit("Error: pass --qdrant-url or set QDRANT_URL")

    model = SentenceTransformer(args.model)
    dim = model.get_sentence_embedding_dimension()
    if dim is None:
        raise RuntimeError(f"Could not determine dimension for {args.model}")

    client = QdrantClient(url=args.qdrant_url, api_key=args.qdrant_api_key or None, timeout=60)
    ensure_collection(client, args.collection, dim)

    records: List[Dict[str, object]] = []
    jsonl_path = Path(args.jsonl)
    opener = gzip.open if jsonl_path.suffix == ".gz" else open
    with opener(jsonl_path, "rt", encoding="utf-8") as f:
        for idx, line in enumerate(f):
            if idx < args.skip:
                continue
            records.append(json.loads(line))
            if args.limit > 0 and len(records) >= args.limit:
                break

    print(f"Embedding {len(records):,} chunks with {args.model} (dim={dim})...")
    pending_points: List[PointStruct] = []

    for start in tqdm(range(0, len(records), args.batch_size)):
        batch = records[start : start + args.batch_size]
        # Prepend title + breadcrumb to enrich semantic retrieval context
        inputs = [
            f"{r.get('title_ar', '')} | {r.get('breadcrumb', '')}\n{r['text_original']}"
            for r in batch
        ]
        vectors = model.encode(inputs, normalize_embeddings=True, show_progress_bar=False)

        for r, vec in zip(batch, vectors):
            pending_points.append(
                PointStruct(
                    id=deterministic_uuid(str(r["id"])),
                    vector=vec.tolist(),
                    payload={
                        "chunk_id": r["id"],
                        "book_id": r["book_id"],
                        "chunk_index": r["chunk_index"],
                        "vol_start": r["vol_start"],
                        "page_start": r["page_start"],
                        "title_en": r.get("title_en", ""),
                        "title_ar": r.get("title_ar", ""),
                    },
                )
            )

        if len(pending_points) >= args.upsert_batch:
            client.upsert(collection_name=args.collection, points=pending_points)
            pending_points.clear()

    if pending_points:
        client.upsert(collection_name=args.collection, points=pending_points)

    print("Upload complete.")


if __name__ == "__main__":
    main()
