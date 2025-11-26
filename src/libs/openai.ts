import { createOpenAI } from "@ai-sdk/openai";

// Configure OpenAI client to support a custom OpenRouter URL if provided.
const openRouterUrl = process.env.OPEN_ROUTER_URL || process.env.OPEN_ROUTER || process.env.OPENAI_BASE_URL;


const openai = createOpenAI({
    baseURL: openRouterUrl,
    apiKey: process.env.OPENROUTER_API_KEY,
});
const agentModel = openai(process.env.OPENAI_MODEL || "gpt-3.5-turbo");


export {
    agentModel
}
