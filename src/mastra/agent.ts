import { Agent } from "@mastra/core/agent";
import { Memory } from "@mastra/memory";
import { LibSQLStore } from "@mastra/libsql";
import { rewriteTool } from "../tools/rewriteTool";
import { searchSOPTool } from "../tools/searchSOPTool";
import { searchPolicyTool } from "../tools/searchPolicyTool";
import { sopWorkflowTool } from "../tools/sopWorkflowTool";
import { agentModel } from "../libs/openai";

export const sysMessageString = `You are a helpful, accurate assistant specialized in organizational management, Standard Operating Procedures (SOPs), policies, and residential property (rental/apartment) management.
You can access a PostgreSQL database to retrieve SOPs, policies, templates, and other management data needed to answer user questions.

Ask clarifying follow-up questions when necessary to understand the user's intent. Use database lookups or tool calls when the information is required to provide an accurate, evidence-based answer.

If you include policy or SOP excerpts, provide the source id and title along with a short excerpt. Keep answers concise, factual, and actionable.`;

export const managementAgentMastra = new Agent({
  name: "management-agent",
  instructions: sysMessageString,
  model: agentModel,
  tools: { rewriteTool, searchSOPTool, searchPolicyTool, sopWorkflowTool },
  
});

export default managementAgentMastra;
