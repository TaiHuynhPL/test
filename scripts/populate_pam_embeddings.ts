#!/usr/bin/env node

/**
 * Populate embeddings for pam_knowledge_base rows where embedding is NULL.
 *
 * Flow:
 * 1. Fetch rows with NULL embedding column
 * 2. For each row, use phrasing_variants to get embeddings
 * 3. Store embedding vector back in the DB
 */

import { query } from '../src/db';
import { getEmbeddings } from '../src/libs/embeddingsManager';

const BATCH_SIZE = 5; // Process 5 rows at a time to avoid rate limits

async function populatePamEmbeddings() {
  try {
    // Verify DB connection
    const testRes = await query('SELECT NOW()');
    console.log(`✓ DB connected at ${testRes.rows[0].now}\n`);

    // Step 1: Fetch all rows with NULL embedding
    console.log('Step 1: Fetching rows with NULL embedding...');
    const nullRows = await query(
      `SELECT id, phrasing_variants FROM pam_knowledge_base WHERE embedding IS NULL ORDER BY id`
    );
    const totalRows = nullRows.rows.length;
    console.log(`Found ${totalRows} rows with NULL embedding\n`);

    if (totalRows === 0) {
      console.log('No rows to process. Exiting.');
      process.exit(0);
    }

    let processed = 0;
    let skipped = 0;
    let errors = 0;

    // Step 2: Process in batches
    for (let i = 0; i < totalRows; i += BATCH_SIZE) {
      const batch = nullRows.rows.slice(i, i + BATCH_SIZE);
      console.log(`\n--- Batch ${Math.floor(i / BATCH_SIZE) + 1} (rows ${i + 1}-${Math.min(i + BATCH_SIZE, totalRows)}) ---`);

      // Assume phrasing_variants is a string; use it directly
      const texts = batch.map((row: any) => row.phrasing_variants || '');
console.log(`Texts to embed:`, texts);
      // Step 3: Get embeddings for all phrasing_variants in this batch
      console.log(`Getting embeddings for ${batch.length} texts...`);
      const embeddings = await getEmbeddings(texts);

      if (!Array.isArray(embeddings) || embeddings.length !== batch.length) {
        console.error(`ERROR: Embeddings count mismatch. Expected ${batch.length}, got ${embeddings.length}`);
        errors += batch.length;
        continue;
      }

      // Step 4: Store embeddings back in DB
      for (let j = 0; j < batch.length; j++) {
        const row = batch[j];
        const text = texts[j];
        const embedding = embeddings[j];

        if (!embedding || !Array.isArray(embedding) || embedding.length === 0) {
          console.warn(`⚠ Skipped row ${row.id}: embedding is empty`);
          skipped++;
          continue;
        }

        try {
          const vecStr = '[' + embedding.join(',') + ']';
          await query(
            `UPDATE pam_knowledge_base SET embedding = $1::vector WHERE id = $2`,
            [vecStr, row.id]
          );
          console.log(`✓ Row ${row.id}: "${text}" [embedded]`);
          processed++;
        } catch (err) {
          console.error(`✗ Row ${row.id}: Failed to update DB: ${err.message}`);
          errors++;
        }
      }

      // Small delay between batches to avoid rate limiting
      if (i + BATCH_SIZE < totalRows) {
        console.log('Waiting before next batch...');
        await new Promise(r => setTimeout(r, 1000));
      }
    }

    console.log('\n=== Summary ===');
    console.log(`Total rows: ${totalRows}`);
    console.log(`✓ Processed: ${processed}`);
    console.log(`⚠ Skipped: ${skipped}`);
    console.log(`✗ Errors: ${errors}`);
    console.log(`\nDone!`);

    process.exit(0);
  } catch (err: any) {
    console.error('Fatal error:', err.message);
    console.error(err.stack);
    process.exit(1);
  }
}

// Run
populatePamEmbeddings();