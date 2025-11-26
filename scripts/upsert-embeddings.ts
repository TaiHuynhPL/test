#!/usr/bin/env ts-node
import fs from "fs";
import path from "path";

import { upsertEmbeddingsBatch } from "../src/libs/embeddingsManager";
import { pool } from "../src/db";

type Row = { id: number; embedding: number[] };

function parseArgs() {
  const args = process.argv.slice(2);
  const out: any = { file: null, format: null, batchSize: 250 };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--file" || a === "-f") out.file = args[++i];
    else if (a === "--format") out.format = args[++i];
    else if (a === "--batchSize") out.batchSize = parseInt(args[++i], 10);
    else if (a === "--help" || a === "-h") out.help = true;
  }
  return out;
}

function tryParseEmbedding(s: string): number[] {
  if (!s) return [];
  const trimmed = s.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      return JSON.parse(trimmed);
    } catch (e) {
      // fallthrough
    }
  }
  // remove quotes
  const cleaned = trimmed.replace(/^"|"$/g, "").replace(/^'|'$/g, "");
  // split by common separators
  const parts = cleaned.split(/[,;\s]+/).filter(Boolean);
  return parts.map((p) => parseFloat(p));
}

async function loadRows(filePath: string, format?: string): Promise<Row[]> {
  const abs = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${abs}`);
  const content = fs.readFileSync(abs, "utf8");
  const rows: Row[] = [];

  const fmt = (format || path.extname(filePath).replace(/^\./, "")).toLowerCase();

  if (fmt === "ndjson" || fmt === "ndjson" || fmt === "jsonl") {
    const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const obj = JSON.parse(line);
      const id = Number(obj.id || obj.ID || obj.key);
      const embedding = Array.isArray(obj.embedding) ? obj.embedding : tryParseEmbedding(String(obj.embedding || ""));
      rows.push({ id, embedding });
    }
    return rows;
  }

  if (fmt === "json") {
    const data = JSON.parse(content);
    if (!Array.isArray(data)) throw new Error("JSON file must contain an array of {id, embedding}");
    for (const obj of data) {
      const id = Number(obj.id || obj.ID || obj.key);
      const embedding = Array.isArray(obj.embedding) ? obj.embedding : tryParseEmbedding(String(obj.embedding || ""));
      rows.push({ id, embedding });
    }
    return rows;
  }

  // CSV fallback - expects header `id,embedding` where embedding is JSON array or comma/space separated numbers
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let start = 0;
  if (lines.length === 0) return rows;
  // check header
  const header = lines[0].toLowerCase();
  if (header.includes("id") && header.includes("embedding")) start = 1;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    // split on first comma
    const idx = line.indexOf(",");
    if (idx === -1) continue;
    const idStr = line.slice(0, idx).trim();
    const embStr = line.slice(idx + 1).trim();
    const id = Number(idStr);
    const embedding = tryParseEmbedding(embStr);
    rows.push({ id, embedding });
  }
  return rows;
}

async function chunkedUpsert(rows: Row[], batchSize = 250) {
  let i = 0;
  while (i < rows.length) {
    const chunk = rows.slice(i, i + batchSize);
    console.log(`Upserting batch ${i}..${i + chunk.length - 1} (${chunk.length} rows)`);
    await upsertEmbeddingsBatch(chunk);
    i += batchSize;
  }
}

async function main() {
  const args = parseArgs();
  if (args.help || !args.file) {
    console.log("Usage: ts-node ./scripts/upsert-embeddings.ts --file <path> [--format csv|json|ndjson] [--batchSize N]");
    process.exit(1);
  }
  const rows = await loadRows(args.file, args.format);
  console.log(`Loaded ${rows.length} rows from ${args.file}`);
  if (rows.length === 0) process.exit(0);

  await chunkedUpsert(rows, args.batchSize || 250);

  // Close DB pool
  try {
    await pool.end();
  } catch (e) {
    // ignore
  }
  console.log("Done upserting embeddings.");
}

main().catch((e) => {
  console.error("Error:", e);
  process.exit(2);
});
