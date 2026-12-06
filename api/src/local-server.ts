import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import worker from "./index";
import { Env } from "./types";

function loadDevVars(filePath: string): Record<string, string> {
  const vars: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return vars;
  for (const line of fs.readFileSync(filePath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    vars[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return vars;
}

function createLocalD1Shim(sqlite: DatabaseSync): D1Database {
  const wrapStmt = (sql: string, boundArgs: unknown[] = []) => {
    const stmt = sqlite.prepare(sql);
    const coerce = (v: unknown) => (v === undefined ? null : v) as string | number | Uint8Array | null;
    const params = boundArgs.map(coerce);

    return {
      bind(...args: unknown[]) {
        return wrapStmt(sql, args);
      },
      async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
        const row = stmt.get(...params) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (col) return (row[col] as T) ?? null;
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }> {
        const rows = stmt.all(...params) as T[];
        return { results: rows, success: true };
      },
      async run() {
        const info = stmt.run(...params);
        return { success: true, meta: { changes: Number(info.changes ?? 0) } };
      },
    };
  };

  return {
    prepare(sql: string) {
      return wrapStmt(sql);
    },
  } as unknown as D1Database;
}

const rootDir = path.resolve(process.cwd(), "..");
const dbPath = path.join(rootDir, "data", "ibn_taymiyya.db");
const schemaPath = path.join(process.cwd(), "schema.sql");
const devVars = loadDevVars(path.join(process.cwd(), ".dev.vars"));

const sqlite = new DatabaseSync(dbPath);
// Ensure cache & rate-limit tables exist in local DB
sqlite.exec(fs.readFileSync(schemaPath, "utf8"));

const env: Env = {
  DB: createLocalD1Shim(sqlite),
  QDRANT_URL: devVars.QDRANT_URL,
  QDRANT_API_KEY: devVars.QDRANT_API_KEY,
  QDRANT_COLLECTION: devVars.QDRANT_COLLECTION || "ibn_taymiyya_chunks",
  GROQ_API_KEY: devVars.GROQ_API_KEY,
  GEMINI_API_KEY: devVars.GEMINI_API_KEY,
  GROQ_FAST_MODEL: devVars.GROQ_FAST_MODEL || "llama-3.1-8b-instant",
  GROQ_REASON_MODEL: devVars.GROQ_REASON_MODEL || "llama-3.3-70b-versatile",
  GEMINI_MODEL: devVars.GEMINI_MODEL || "gemini-3.6-flash",
  DAILY_AI_LIMIT: devVars.DAILY_AI_LIMIT || "25",
  ALLOWED_ORIGIN: "*",
};

const ctx = {
  waitUntil(promise: Promise<unknown>) {
    promise.catch((err) => console.error("[waitUntil error]", err));
  },
  passThroughOnException() {},
} as unknown as ExecutionContext;

const PORT = Number(process.env.PORT || "8787");

const server = http.createServer(async (req, res) => {
  try {
    const url = `http://127.0.0.1:${PORT}${req.url || "/"}`;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const bodyBuf = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
    }

    const webReq = new Request(url, {
      method: req.method || "GET",
      headers,
      body: req.method && !["GET", "HEAD"].includes(req.method) ? bodyBuf : undefined,
    });

    const webRes = await worker.fetch(webReq, env, ctx);
    const outHeaders: Record<string, string> = {};
    webRes.headers.forEach((v, k) => {
      outHeaders[k] = v;
    });
    res.writeHead(webRes.status, outHeaders);

    if (webRes.body) {
      const nodeStream = Readable.fromWeb(webRes.body as unknown as import("node:stream/web").ReadableStream);
      nodeStream.pipe(res);
    } else {
      res.end();
    }
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : "Internal error" }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Local Ibn Taymiyya API listening on http://127.0.0.1:${PORT} (SQLite: ${dbPath})`);
});
