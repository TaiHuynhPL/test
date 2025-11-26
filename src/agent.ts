import { RuntimeContext } from "@mastra/core/runtime-context";
import { ActivityTypes } from "@microsoft/agents-activity";
import {
  AgentApplicationBuilder,
  MessageFactory,
  TurnContext,
  StreamingResponse,
} from "@microsoft/agents-hosting";
import { managementAgentMastra, sysMessageString } from "./mastra";

export const weatherAgent = new AgentApplicationBuilder().build();

weatherAgent.onConversationUpdate(
  "membersAdded",
  async (context: TurnContext) => {
    await context.sendActivity(
      `Hello and welcome! I can help with SOPs, policies, and property/rental management questions. Ask me anything related to management or housing.`
    );
  }
);

interface AgentResponse {
  contentType: "Text" | "AdaptiveCard";
  content: string;
}

console.log(process.env.OPENAI_MODEL);

// Mastra agent is extracted to `src/mastra/agent.ts` and imported above as `weatherAgentMastra`.

weatherAgent.onActivity(ActivityTypes.Message, async (context, state) => {
  console.log("Received message:", context.activity.text);    
  const text = (context.activity.text || '').trim();

      // Gửi text vào agent của Mastra
      const result = await managementAgentMastra.generate(text, {
        maxSteps: 10,
        toolChoice: "auto",
      });

      console.log("Agent result:", result);

      // Normalize the agent/tool result to a string for Bot Framework
      const responseText = typeof result === 'string' ? result : JSON.stringify(result.text, null, 2);
      
      console.log("Response text:", responseText);
      // Gửi phản hồi trở lại người dùng
      await context.sendActivity(responseText);
    });

// weatherAgent.onMessage(ActivityTypes.Message, async (context, state) => {
//   // Create streaming response to handle multi-step agent execution
//   const streamingResponse = new StreamingResponse(context);

//   try {
//     console.log("Starting agent stream...");
//     // Use the stream method for real-time event streaming
//     const stream = await managementAgentMastra.

//     // Iterate over the text stream to get generated response
//     for await (const chunk of stream.textStream) {
//       console.log("Text chunk:", chunk);
//       streamingResponse.queueTextChunk(chunk);
//     }

//     console.log("Agent stream ended.");

//     await streamingResponse.endStream();
//   } catch (error) {
//     console.error("Error processing agent request:", error);
//     await context.sendActivity("An error occurred while processing your request. Please try again.");
//   }
// });
