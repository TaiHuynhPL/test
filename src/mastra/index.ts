import "../loadEnv"; // ensure env files are loaded when mastra is imported
import { Mastra } from "@mastra/core/mastra";
import { LibSQLStore } from "@mastra/libsql";
import managementAgentMastra, { sysMessageString } from "./agent";

export const mastra = new Mastra({
  agents: { managementAgentMastra },
  storage: new LibSQLStore({
    url: "file:./mastra.db",
  }),
});

// Re-export the agent and sysMessageString so other modules can import from `src/mastra`.
export { managementAgentMastra, sysMessageString };

