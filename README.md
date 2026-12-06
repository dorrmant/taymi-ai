# Ibn Taymiyya AI Research Assistant

A free, cloud-hosted academic research assistant grounded in **124 primary OpenITI works of Ibn Taymiyya** (~11.9M words, including *Majmu' al-Fatawa*, *Dar' Ta'arud*, *Minhaj al-Sunnah*, *al-Fatawa al-Kubra*, etc.).

## Architecture ($0/month Free-Tier Stack)
- **Offline Corpus & Embedding (`ingestion/`):** Python scripts parse OpenITI mARkdown into SQLite + FTS5 (`data/ibn_taymiyya.db`) and generate `BAAI/bge-m3` embeddings locally into **Qdrant Cloud Free (4 GB)**.
- **Edge API (`api/`):** **Cloudflare Workers** + **Cloudflare D1 (5 GB)** + **Workers AI (`@cf/baai/bge-m3`)** + **Groq** (fast queries) & **Gemini Flash** (large multi-book comparisons).
- **Web & Mobile PWA (`web/`):** Static **Next.js + Tailwind** deployed on **Cloudflare Pages** (accessible from Linux, desktop, and iPhone Safari "Add to Home Screen").

## 1. Local Corpus Status
All 124 primary OpenITI books are parsed into:
- `data/ibn_taymiyya.db` (460.1 MB SQLite + FTS5)
- `data/chunks.jsonl` (49,532 chunks, 121.4 MB)

To re-run parsing:
```bash
cd ingestion
python3 parse_openiti.py \
  --corpus-dir ../corpus/openiti_0750AH/data/0728IbnTaymiyya \
  --out-db ../data/ibn_taymiyya.db \
  --out-jsonl ../data/chunks.jsonl
```

## 2. Generate Embeddings & Upload to Qdrant Cloud (One-Time, Free)
1. Create a free 4 GB cluster at [cloud.qdrant.io](https://cloud.qdrant.io).
2. Run locally on your Linux PC (or Google Colab T4 GPU for faster encoding):
```bash
cd ingestion
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python3 embed_and_upload.py \
  --jsonl ../data/chunks.jsonl \
  --qdrant-url "https://YOUR-CLUSTER.qdrant.io:6333" \
  --qdrant-api-key "YOUR_QDRANT_KEY"
```

## 3. Deploy Backend (`api/`) to Cloudflare D1 + Workers
```bash
cd api
npm install
npx wrangler login
npx wrangler d1 create ibn_taymiyya_db
# Copy the returned database_id into api/wrangler.toml
npx wrangler d1 execute ibn_taymiyya_db --remote --file=schema.sql

# Export & upload D1 batches
cd ../ingestion
python3 export_d1_sql.py --db ../data/ibn_taymiyya.db --out-dir ../data/d1_batches
cd ../api
for f in ../data/d1_batches/*.sql; do
  npx wrangler d1 execute ibn_taymiyya_db --remote --file="$f"
done

# Add free API secrets & deploy
npx wrangler secret put QDRANT_URL
npx wrangler secret put QDRANT_API_KEY
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put GEMINI_API_KEY
npm run deploy
```

> **Tip:** Set up a free weekly GitHub Action or cron hitting `https://your-worker.workers.dev/api/health?ping_qdrant=1` so Qdrant Cloud Free never suspends after 7 days of inactivity.

## 4. Deploy Frontend (`web/`) to Cloudflare Pages
```bash
cd web
npm install
NEXT_PUBLIC_API_URL="https://your-worker.workers.dev" npm run build
npx wrangler pages deploy out --project-name ibn-taymiyya-research
```
