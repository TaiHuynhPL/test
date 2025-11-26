import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { hasPgvector, nearestSOPsByVector, getEmbeddings } from "../libs/embeddingsManager";

type Input = { text?: string; limit?: number };

export const searchPolicyTool = createTool({
  id: "search-policy-tool",
  description: "Search Policy entries using semantic similarity. Converts user text to embeddings and finds most similar Policies.",
  inputSchema: z.object({
    text: z.string().describe("Search text to find semantically similar Policy entries"),
    limit: z.number().optional().default(5).describe("Maximum number of results to return (1-10)"),
  }),
  outputSchema: z.union([
    z.array(
      z.object({
        id: z.number(),
        title: z.string(),
        classification: z.string(),
        excerpt: z.string(),
        similarity_score: z.number().optional(),
      })
    ),
    z.object({
      error: z.string(),
    }),
  ]),
  execute: async ({context}) => {
    console.log("search-policy-tool - start");
    const { text = "", limit = 5 }: Input = context || {};
    const clampedLimit = Math.max(1, Math.min(limit, 10));

    if (!text) {
      console.log("search-policy-tool - end");
      return { error: "Search text is required" };
    }

    try {
      // Check if pgvector is available
      if (!(await hasPgvector())) {
        return { error: "Vector search not available - pgvector extension not found" };
      }

      // Generate embeddings for the input text
      const embeddings = await getEmbeddings([text]);
      if (!embeddings || embeddings.length === 0) {
        return { error: "Failed to generate embeddings for search text" };
      }

      const vector = embeddings[0];

      // Perform semantic similarity search
      const rows = await nearestSOPsByVector(vector, "%Policy%", clampedLimit);
      
      if (!rows || rows.length === 0) {
        return [];
      }

      // Return results without embedding vector, just the metadata
      const result = rows.map((r: any) => ({
        id: r.id,
        title: r.title,
        classification: r.classification,
        excerpt: r.excerpt,
      }));
      console.log("search-policy-tool - end");
      return result;
    } catch (err: any) {
      console.log("search-policy-tool - end");
      return { error: String(err) };
    }
  },
});

export default searchPolicyTool;
