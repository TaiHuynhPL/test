import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { generateText } from "ai";
import { agentModel } from "../libs/openai";

type Input = { text?: string; count?: number };

function simpleRewrite(text: string): string {
  if (!text) return "";
  const normalized = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/["'`?!.,:;()\[\]{}<>\/\\|@#\$%\^&\*_+=~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const stopWords = new Set(["the", "a", "an", "is", "are", "of", "for", "in", "on", "to", "how", "what", "when", "where"]);
  const tokens = normalized.split(" ").filter((t) => !stopWords.has(t));
  return tokens.join(" ");
}

export const rewriteTool = createTool({
  id: "rewrite-tool",
  description: "Rewrite user queries into multiple focused, property management domain-specific queries optimized for similarity search",
  inputSchema: z.object({
    text: z.string().describe("Raw user input text to rewrite"),
    count: z.number().optional().default(3).describe("Number of rewritten queries to generate (2-5)"),
  }),
  outputSchema: z.object({
    original: z.string().describe("The original user input"),
    queries: z.array(
      z.object({
        query: z.string().describe("A rewritten, focused query"),
        intent: z.string().describe("The intent or domain focus of this query"),
      })
    ).describe("Array of rewritten queries optimized for property management similarity search"),
  }),
  execute: async ({context}) => {
    console.log("rewrite-tool - start");
    const { text = "", count = 3 }: Input = context || {};
    const countClamped = Math.max(2, Math.min(count, 5));

    if (!text) {
      console.log("rewrite-tool - end");
      return { original: "", queries: [] };
    }

    try {
      const result = await generateText({
        model: agentModel,
        system: `You are an expert in property management domain knowledge. Your task is to take raw user input and generate ${count} focused, concise queries optimized for similarity search in a property management context.

Each query should:
1. Focus on property management specific terminology (lease, tenant, maintenance, rent, property, unit, facility, etc.)
2. Be concise and direct (5-15 words each)
3. Remove ambiguity and colloquial language
4. Emphasize key property management concepts
5. Be suitable for vector/semantic search

Return a JSON object with this structure:
{
  "queries": [
    { "query": "property management specific rewrite", "intent": "what aspect of property management this targets" },
    ...
  ]
}

Return ONLY valid JSON, no additional text.`,
        prompt: `User input to rewrite: "${text}"

Generate ${count} different property management focused rewrites of this query.`,
        temperature: 0.5,
      });

      console.log(result)

      if (result.text && typeof result.text === "string") {
        try {
          const parsed = JSON.parse(result.text);
          if (parsed.queries && Array.isArray(parsed.queries)) {
            const result = {
              original: text,
              queries: parsed.queries.slice(0, countClamped),
            };
            console.log("rewrite-tool - end");
            return result;
          }
        } catch (parseError) {
          // If JSON parsing fails, return fallback with simple rewrite
          console.log("rewrite-tool - end");
          return {
            original: text,
            queries: [
              {
                query: simpleRewrite(text),
                intent: "fallback simple rewrite",
              },
            ],
          };
        }
      }
    } catch (e) {
      // Fallback to simple rewrite on error
      console.log("rewrite-tool - end");
      return {
        original: text,
        queries: [
          {
            query: simpleRewrite(text),
            intent: "fallback simple rewrite due to API error",
          },
        ],
      };
    }

    console.log("rewrite-tool - end");
    return {
      original: text,
      queries: [
        {
          query: simpleRewrite(text),
          intent: "fallback simple rewrite",
        },
      ],
    };
  },
});

export default rewriteTool;
