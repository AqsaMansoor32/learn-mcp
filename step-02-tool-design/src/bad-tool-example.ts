import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * Deliberately badly designed version of a note-reading tool for the step 2
 * comparison exercise. Do not import or register this in src/index.ts.
 */
export function registerBadNoteTool(server: McpServer): void {
	server.registerTool(
		"notes",
		{
			// No description on purpose: the model cannot tell what this tool does.
			// Loose schema on purpose: any value is accepted, so bad calls reach the handler.
			inputSchema: z.object({
				value: z.any(),
			}),
		},
		async ({ value }) => {
			const raw = await env.NOTES.get(`note:${String(value)}`, "text");
			if (raw === null) {
				return { content: [{ type: "text" as const, text: "Not found" }] };
			}
			return { content: [{ type: "text" as const, text: raw }] };
		},
	);
}
