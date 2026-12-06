#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
API_DIR="$ROOT_DIR/api"
WEB_DIR="$ROOT_DIR/web"
BATCH_DIR="$ROOT_DIR/data/d1_batches"
STATE_FILE="$ROOT_DIR/data/.d1_uploaded_batches"
PAGES_PROJECT="${PAGES_PROJECT:-taymi-ai}"

cd "$API_DIR"

echo "==> 1. Checking Cloudflare authentication..."
if ! npx wrangler whoami >/dev/null 2>&1; then
  echo "Not authenticated with Cloudflare."
  echo "Either run:  cd \"$API_DIR\" && npx wrangler login"
  echo "Or export CLOUDFLARE_API_TOKEN=... and re-run ./deploy.sh"
  exit 1
fi

echo "==> 2. Ensuring D1 database exists..."
if grep -q "REPLACE_WITH_D1_DATABASE_ID" wrangler.toml; then
  CREATE_OUT="$(npx wrangler d1 create ibn_taymiyya_db --location weur 2>&1 || true)"
  echo "$CREATE_OUT"
  DB_ID="$(echo "$CREATE_OUT" | grep -Eo '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -n 1 || true)"
  if [ -z "$DB_ID" ]; then
    # Fallback: look up existing database by name
    DB_ID="$(npx wrangler d1 list --json | jq -r '.[] | select(.name=="ibn_taymiyya_db") | .uuid' | head -n 1)"
  fi
  if [ -z "$DB_ID" ]; then
    echo "Could not determine D1 database UUID automatically."
    exit 1
  fi
  sed -i "s/REPLACE_WITH_D1_DATABASE_ID/$DB_ID/g" wrangler.toml
  echo "Updated api/wrangler.toml with D1 database_id=$DB_ID"
fi

echo "==> 3. Applying D1 schema..."
npx wrangler d1 execute ibn_taymiyya_db --remote -y --file=schema.sql

echo "==> 4. Importing SQL batches (resume-safe)..."
touch "$STATE_FILE"
for sql_file in "$BATCH_DIR"/*.sql; do
  base="$(basename "$sql_file")"
  if grep -Fxq "$base" "$STATE_FILE"; then
    continue
  fi
  echo "  -> Uploading $base..."
  for attempt in 1 2 3; do
    if npx wrangler d1 execute ibn_taymiyya_db --remote -y --file="$sql_file"; then
      echo "$base" >> "$STATE_FILE"
      break
    fi
    if [ "$attempt" -eq 3 ]; then
      echo "Failed uploading $base after 3 attempts."
      exit 1
    fi
    echo "  -> Retrying $base in 3s (attempt $((attempt + 1))/3)..."
    sleep 3
  done
done

echo "==> 5. Syncing secrets from api/.dev.vars..."
if [ -f .dev.vars ]; then
  while IFS='=' read -r k v; do
    [ -z "${k:-}" ] && continue
    [[ "$k" =~ ^# ]] && continue
    printf '%s' "$v" | npx wrangler secret put "$k"
  done < .dev.vars
fi

echo "==> 6. Deploying Cloudflare Worker API..."
DEPLOY_OUT="$(npx wrangler deploy 2>&1)"
echo "$DEPLOY_OUT"
WORKER_URL="$(echo "$DEPLOY_OUT" | grep -Eo 'https://[a-zA-Z0-9._-]+\.workers\.dev' | head -n 1 || true)"

if [ -z "$WORKER_URL" ]; then
  echo "Worker deployed, but could not parse workers.dev URL automatically."
  echo "Set NEXT_PUBLIC_API_URL manually and run: cd web && npm run build && npx wrangler pages deploy out --project-name $PAGES_PROJECT"
  exit 0
fi

echo "==> 7. Building & deploying Next.js PWA to Cloudflare Pages ($PAGES_PROJECT)..."
cd "$WEB_DIR"
NEXT_PUBLIC_API_URL="$WORKER_URL" npm run build
"$API_DIR/node_modules/.bin/wrangler" pages project create "$PAGES_PROJECT" --production-branch main --force >/dev/null 2>&1 || true
"$API_DIR/node_modules/.bin/wrangler" pages deploy out --project-name "$PAGES_PROJECT" --commit-dirty=true

echo ""
echo "=========================================="
echo "TAYMI AI DEPLOYED!"
echo "API URL:  $WORKER_URL"
echo "Web URL:  https://${PAGES_PROJECT}.pages.dev"
echo "=========================================="
