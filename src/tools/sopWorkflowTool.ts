import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { query } from "../db";

type Input = { sopId: number; limit?: number };

export const sopWorkflowTool = createTool({
  id: "sop-workflow-tool",
  description: "Retrieve a specific SOP template by ID and return its workflow steps from sop_steps_template table.",
  inputSchema: z.object({
    sopId: z.number().describe("The ID of the SOP template to retrieve"),
    limit: z.number().optional().default(50).describe("Maximum number of steps to return (1-100)"),
  }),
  outputSchema: z.union([
    z.object({
      template: z.object({
        id: z.number(),
        title: z.string(),
        description: z.string(),
        classification: z.string().optional(),
      }),
      steps: z.array(z.any()).describe("Array of workflow step records from sop_steps_template table"),
    }),
    z.object({
      error: z.string(),
    }),
  ]),
  execute: async ({ context }) => {
    console.log("sop-workflow-tool - start");
    const { sopId, limit = 50 } = context as Input;
    const maxLimit = Math.max(1, Math.min(limit, 100));
    
    try {
      // Retrieve the SOP template by ID
      const tmplRes = await query(`SELECT id, title, description, classification FROM sop_templates WHERE id = $1`, [sopId]);
      if (!tmplRes.rows || tmplRes.rows.length === 0) {
        return { error: `No SOP template found with ID ${sopId}` };
      }
      
      const template = tmplRes.rows[0];
      
      // Retrieve the steps associated with this SOP from sop_steps_template
      const stepsRes = await query(
        `SELECT id, sop_template_id, step_order, step_text, critical, expected_due_days, role, details, timeframe, handoff, required_docs FROM sop_steps_template WHERE sop_template_id = $1 AND deleted_at IS NULL ORDER BY step_order ASC LIMIT $2`,
        [template.id, maxLimit]
      );
      
      const result = {
        template: {
          id: template.id,
          title: template.title,
          description: template.description,
          classification: template.classification,
        },
        steps: stepsRes.rows || [],
      };
      console.log("sop-workflow-tool - end");
      return result;
    } catch (err: any) {
      console.log("sop-workflow-tool - end");
      return { error: String(err) };
    }
  },
});

export default sopWorkflowTool;
