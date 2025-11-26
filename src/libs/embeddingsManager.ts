import { query } from "../db";

// Helper to format a JS array of numbers into Postgres vector literal string
function vectorLiteral(vec: number[]): string {
  return `[${vec.join(",")}]`;
} // Closing the vectorLiteral function properly

// Simple fetch with retries and timeout for calling external APIs when needed.
export async function fetchWithRetries(input: RequestInfo, init?: RequestInit, opts?: { retries?: number; timeoutMs?: number }) {
  const retries = opts?.retries ?? 2;
  const timeoutMs = opts?.timeoutMs ?? 8000;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(input, { ...(init || {}), signal: controller.signal as any });
      clearTimeout(id);
      if (!res.ok && attempt < retries) {
        // wait a bit and retry
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (e) {
      clearTimeout(id);
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        continue;
      }
      throw e;
    }
  }
  // Shouldn't reach here
  throw new Error("fetchWithRetries exhausted");
} // Closing the fetchWithRetries function properly

// Check whether pgvector is installed and sop_templates has embedding column
export async function hasPgvector(): Promise<boolean> {
  try {
    const res = await query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'sop_templates' AND column_name = 'embedding'`);
    return !!(res.rows && res.rows[0]);
  } catch (e) {
    return false;
  }
}

// Upsert embedding for a given sop_templates id. `vec` must be provided (precomputed embeddings).
export async function upsertEmbeddingForRow(id: number, vec: number[]) {
  const lit = vectorLiteral(vec);
  // use parameterized query; bind the literal string and cast to vector in SQL
  await query(`UPDATE sop_templates SET embedding = $1::vector, updated_at = now() WHERE id = $2`, [lit, id]);
}

// Batch upsert from array of { id, embedding }
export async function upsertEmbeddingsBatch(rows: Array<{ id: number; embedding: number[] }>) {
  const promises: Promise<any>[] = [];
  for (const r of rows) {
    promises.push(upsertEmbeddingForRow(r.id, r.embedding));
  }
  await Promise.all(promises);
}

// Nearest neighbor search using pgvector. `vec` is JS number[]; classificationPattern like '%SOP%'.
export async function nearestSOPsByVector(vec: number[], classificationPattern: string, limit = 5) {
  console.log("nearestSOPsByVector input vector length:", vec.length, classificationPattern, limit);
  const lit = vectorLiteral(vec);
  const sql = `SELECT id, title, classification, substring(description from 1 for 300) as excerpt FROM sop_templates WHERE classification ILIKE $1 AND embedding IS NOT NULL ORDER BY embedding <-> $2::vector LIMIT $3`;
  const res = await query(sql, [classificationPattern, lit, limit]);
  return res.rows;
}

// Find nearest SOPs by reading stored embeddings for a classification and ordering by distance
export async function nearestByStoredEmbeddings(classificationPattern: string, limit = 5) {
  const sql = `SELECT id, title, classification, substring(description from 1 for 300) as excerpt FROM sop_templates WHERE classification ILIKE $1 AND embedding IS NOT NULL LIMIT $2`;
  // Note: this function returns records with embeddings but doesn't order by distance; use nearestSOPsByVector when you have a query vector.
  const res = await query(sql, [classificationPattern, limit]);
  return res.rows;
}

// Compute embeddings via OpenRouter API.
// Returns array of vectors matching `texts`. If no API key configured, throws an error.
// Uses OpenRouter embeddings endpoint: https://openrouter.ai/docs/api-reference/embeddings
export async function getEmbeddings(texts: string[], model?: string): Promise<number[][]> {
  if (!texts || texts.length === 0) return [];
  
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not configured");

  const endpoint = "https://openrouter.ai/api/v1/embeddings";
  const embModel = model || process.env.OPENROUTER_EMBEDDING_MODEL || "openai/text-embedding-3-small";
  
  const body = {
    model: embModel,
    input: texts,
    encoding_format: "float",
  };

  const resp = await fetchWithRetries(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  }, { retries: 2, timeoutMs: 10000 });

  if (!resp.ok) {
    const txt = await resp.text().catch(() => "");
    throw new Error(`OpenRouter embedding API error: ${resp.status} ${txt}`);
  }
  
  const data = await resp.json();
  
  // Parse OpenRouter response: data.data is array of { embedding, index, object }
  const out: number[][] = [];
  if (Array.isArray(data?.data)) {
    for (const item of data.data) {
      if (Array.isArray(item.embedding)) {
        out.push(item.embedding);
      } else {
        out.push([]);
      }
    }
    return out;
  }
  
  throw new Error("Unexpected OpenRouter embedding response format");
}

// Count how many rows have embeddings in sop_templates
export async function countSopEmbeddings(): Promise<number> {
  try {
    const res = await query(`SELECT count(*) as cnt FROM sop_templates WHERE embedding IS NOT NULL`);
    return parseInt(res.rows[0]?.cnt || "0", 10);
  } catch (e) {
    // if error, treat as zero
    return 0;
  }
}

// Ensure sop_templates embeddings are populated. If embeddings are missing, this will compute embeddings
// for all rows in `sop_templates` in batches and upsert them. Requires embedding API key.
export async function ensureSopEmbeddingsPopulated(options?: { batchSize?: number; model?: string }) {
  const batchSize = options?.batchSize ?? 200;
  const model = options?.model;

  const existing = await countSopEmbeddings();
  if (existing > 0) return { populated: true, existing };

  // Ensure sop_templates exists and fetch ids+text for rows without embeddings
  const totalRes = await query(`SELECT count(*) as cnt FROM sop_templates WHERE embedding IS NULL`);
  const total = parseInt(totalRes.rows[0]?.cnt || "0", 10);
  if (total === 0) return { populated: true, existing: await countSopEmbeddings() };

  let offset = 0;
  let inserted = 0;
  while (offset < total) {
    const res = await query(`SELECT id, title, COALESCE(description, '') as description FROM sop_templates WHERE embedding IS NULL ORDER BY id LIMIT $1 OFFSET $2`, [batchSize, offset]);
    const rows = res.rows;
    const texts = rows.map((r: any) => (r.title || "") + "\n" + (r.description || ""));

    // compute embeddings using external API
    let embeddings: number[][];
    try {
      embeddings = await getEmbeddings(texts, model);
    } catch (e: any) {
      return { populated: false, reason: `embedding_error: ${String(e)}` };
    }

    const toUpsert: Array<{ id: number; embedding: number[] }> = [];
    for (let i = 0; i < rows.length; i++) {
      const id = rows[i].id;
      const vec = embeddings[i];
      if (Array.isArray(vec) && vec.length > 0) toUpsert.push({ id, embedding: vec });
    }

    if (toUpsert.length > 0) {
      await upsertEmbeddingsBatch(toUpsert);
      inserted += toUpsert.length;
    }

    offset += rows.length;
  }

  return { populated: true, inserted };
}

export default {
  hasPgvector,
  upsertEmbeddingForRow,
  upsertEmbeddingsBatch,
  nearestSOPsByVector,
  nearestByStoredEmbeddings,
  fetchWithRetries,
  getEmbeddings,
};
