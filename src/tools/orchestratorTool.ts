import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { fetchWithRetries, getEmbeddings, hasPgvector } from "../libs/embeddingsManager";
import { rewriteTool } from "./rewriteTool";
import { searchSOPTool } from "./searchSOPTool";
import { searchPolicyTool } from "./searchPolicyTool";
import { sopWorkflowTool } from "./sopWorkflowTool";

type Input = { text?: string; preferSemantic?: boolean; limit?: number };

// The orchestrator uses an LLM to choose which tool to call given the rewritten query.
export const orchestratorTool = createTool({
  id: "orchestrator-tool",
  description:
    "Decides which backend tool to call for a user query (rewrite, SOP search, Policy search, top5, or SOP workflow) and executes it. Returns the chosen tool and the result.",
  inputSchema: z.object({
    text: z.string().optional().default("").describe("User query text to process"),
    preferSemantic: z.boolean().optional().default(false).describe("Prefer semantic search using embeddings"),
    limit: z.number().optional().default(10).describe("Maximum number of results (1-50)"),
  }),
  outputSchema: z.any().describe("Tool selection result with chosen tool name and execution result"),
  execute: async ( contextOrInput: any) => {
    console.log("orchestrator-tool - start");
    const input: Input = (contextOrInput && contextOrInput.input) ? contextOrInput.input : contextOrInput || {};
    const text = input?.text || "";
    const preferSemantic = !!input?.preferSemantic;
    const limit = Math.max(1, Math.min(input?.limit ?? 10, 50));

    // Step 1: rewrite using the rewrite tool (programmatic call)
    let rewritten = text;
    try {
      const r = await rewriteTool.execute({ input: { text } } as any);
      // rewriteTool returns an object; guard its shape before accessing
      if (r && typeof r === "object") {
        const rr = r as any;
        if (typeof rr.rewritten === "string" && rr.rewritten.length > 0) {
          rewritten = rr.rewritten;
        } else if (rr.output && typeof rr.output === "object" && typeof rr.output.rewritten === "string") {
          rewritten = rr.output.rewritten;
        }
      }
    } catch (e) {
      // fallback to original text
    }

    // Step 2: ask LLM which tool to call and what params
    try {
      const openRouterUrl = process.env.OPEN_ROUTER_URL || process.env.OPEN_ROUTER || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1";
      const apiKey = process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY;
      if (!apiKey) {
        return { error: "Missing API key for decision LLM", rewritten };
      }

      const endpoint = `${openRouterUrl.replace(/\/$/, "")}/chat/completions`;
      const model = process.env.OPENAI_MODEL || process.env.OPENAI_REWRITE_MODEL || "gpt-3.5-turbo";

//       const system = `You are a decision agent. Given a user's rewritten query, choose the single best tool to call from: [searchSOP, searchPolicy, top5SOP, top5Policy, sopWorkflow, none].
// Return a JSON object only, with fields: {"tool": <toolName>, "params": <object>} where params contains keys appropriate for the chosen tool (e.g., text, limit, preferSemantic). If none, return tool: "none".`;

      const system = `You are a decision agent. Given a user's rewritten query, choose the single best tool to call from: [searchSOP, searchPolicy, top5SOP, top5Policy, sopWorkflow].
Return a JSON object only, with fields: {"tool": <toolName>, "params": <object>} where params contains keys appropriate for the chosen tool (e.g., text, limit, preferSemantic).`;

      const userPrompt = `Rewritten query: "${rewritten}"\nPrefer semantic search: ${preferSemantic}\nLimit: ${limit}`;

      const body = {
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.0,
        max_tokens: 200,
      };

      const resp = await fetchWithRetries(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
      }, { retries: 2, timeoutMs: 6000 });

      if (!resp.ok) return { error: `LLM decision failed ${resp.status}`, rewritten };
      const data = await resp.json();
      const content = data?.choices?.[0]?.message?.content || data?.choices?.[0]?.text;
      if (!content) return { error: "Empty decision response", rewritten };

      // Parse JSON from model output. It should be plain JSON.
      let decision: any;
      try {
        decision = JSON.parse(content);
      } catch (e) {
        // attempt to extract JSON substring
        const m = content.match(/\{[\s\S]*\}/);
        if (m) decision = JSON.parse(m[0]);
        else return { error: "Could not parse decision JSON", raw: content, rewritten };
      }

      const toolName: string = decision.tool;
      const params = decision.params || {};
      // normalize params
      params.text = params.text || rewritten;
      params.limit = Math.max(1, Math.min(params.limit ?? limit, 100));
      params.preferSemantic = params.preferSemantic ?? preferSemantic;

      // Step 3a: If semantic search is preferred and pgvector available, compute query embedding
      if (preferSemantic && (await hasPgvector())) {
        try {
          const embeddings = await getEmbeddings([rewritten]);
          if (Array.isArray(embeddings) && embeddings.length > 0 && Array.isArray(embeddings[0])) {
            params.vector = embeddings[0];
          }
        } catch (e) {
          // silently fail; search tools will fall back to text search
        }
      }

      // Step 3: map to local tool and execute programmatically
      const mapping: Record<string, any> = {
        searchSOP: searchSOPTool,
        searchPolicy: searchPolicyTool,
        sopWorkflow: sopWorkflowTool,
      };

      if (!toolName || toolName === "none" || !mapping[toolName]) {
        console.log("orchestrator-tool - end");
        return { tool: "none", rewritten };
      }

      const tool = mapping[toolName];
      const result = await tool.execute({ input: params } as any);
      console.log("orchestrator-tool - end");
      return { tool: toolName, params, rewritten, result };
    } catch (err: any) {
      console.log("orchestrator-tool - end");
      return { error: String(err), rewritten };
    }
  },
});

export default orchestratorTool;
