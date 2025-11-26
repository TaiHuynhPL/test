#!/usr/bin/env ts-node
import { pool, query as dbQuery } from "../src/db";
import { ensureSopEmbeddingsPopulated, countSopEmbeddings } from "../src/libs/embeddingsManager";

function parseArgs() {
  const args = process.argv.slice(2);
  const out: any = { batchSize: undefined, model: undefined, force: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--batchSize") out.batchSize = parseInt(args[++i], 10);
    else if (a === "--model") out.model = args[++i];
    else if (a === "--force") out.force = true;
    else if (a === "-h" || a === "--help") out.help = true;
  }
  return out;
}

async function main() {
  const args = parseArgs();
  if (args.help) {
    console.log("Usage: ts-node ./scripts/populate-sop-embeddings.ts [--batchSize N] [--model MODEL] [--force]");
    process.exit(0);
  }

  if (!process.env.DATABASE_URL) {
    console.error("Environment variable DATABASE_URL is not set. Aborting.");
    process.exit(2);
  }

  console.log("Checking existing sop_embeddings rows...");
  const existing = await countSopEmbeddings();
  console.log(`Existing rows in sop_embeddings: ${existing}`);

  if (existing > 0 && !args.force) {
    console.log("sop_embeddings already populated. Use --force to truncate and repopulate.");
    await pool.end();
    process.exit(0);
  }

  if (existing > 0 && args.force) {
    console.log("Truncating sop_embeddings as --force provided...");
    try {
      await dbQuery("TRUNCATE TABLE sop_embeddings");
    } catch (e: any) {
      console.error("Failed to truncate sop_embeddings:", String(e));
      await pool.end();
      process.exit(2);
    }
  }

  console.log("Starting population of sop_embeddings (on-the-fly embeddings)");
  try {
    const res = await ensureSopEmbeddingsPopulated({ batchSize: args.batchSize, model: args.model });
    console.log("Result:", res);
  } catch (e: any) {
    console.error("Error populating embeddings:", String(e));
  } finally {
    try {
      await pool.end();
    } catch (e) {
      // ignore
    }
  }
}

main().catch((e) => {
  console.error("Unhandled error:", e);
  process.exit(2);
});
