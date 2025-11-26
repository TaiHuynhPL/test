import { Client, Pool } from "pg";

// Try to load .env for local development (no-op if dotenv isn't installed)
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const dotenv = require("dotenv");
  dotenv.config();
} catch (e) {
  // ignore if dotenv is not present
}

function getConnectionString(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("Environment variable DATABASE_URL is not set.");
  }
  return url;
}

// Create a connection pool for efficient reuse of connections.
const connectionString = getConnectionString();
export const pool = new Pool({ connectionString, ssl: { rejectUnauthorized: false } as any });

// Backwards-compatible helper that returns a new Client instance if some
// older code paths still expect to create a Client directly.
export function createClient(): Client {
  return new Client({ connectionString, ssl: { rejectUnauthorized: false } as any });
}

// A small query wrapper to be used across the codebase. This is the
// preferred API for running queries when using the pool.
export async function query(text: string, params?: any[]) {
  return pool.query(text, params);
}

export async function testConnection(): Promise<void> {
  const client = await pool.connect();
  try {
    const res = await client.query("select question_type from pam_knowledge_base where id = 1");
    console.log("Connected to Postgres, test query result:", res.rows);
  } finally {
    client.release();
  }
}

export default createClient;
