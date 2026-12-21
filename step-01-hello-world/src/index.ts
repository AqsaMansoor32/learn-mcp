import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

// The handler is created once per isolate: it holds no request data.
// For every request it calls the factory below, which builds a fresh
// McpServer. Two concurrent calls therefore never share request state.
const handler = createMcpHandler(() => {
	const server = new McpServer({ name: "learn-mcp-step-01", version: "1.0.0" });

	server.registerTool(
		"greet",
		{
			title: "Greet someone",
			description:
				"Return a friendly greeting for one person. Use it when the user asks you to greet or say hello to someone by name.",
			inputSchema: z.object({
				name: z.string().min(1).describe("The name of the person to greet"),
			}),
		},
		async ({ name }) => ({
			content: [
				{
					type: "text",
					text: `Hello, ${name}! Welcome to Stockroom's MCP server.`,
				},
			],
		}),
	);

	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				"Return the current date and time. Use it for any question about the time or date now. Pass a timezone when the user names a place or zone.",
			inputSchema: z.object({
				timezone: z
					.string()
					.min(1)
					.optional()
					.describe("IANA timezone name, such as Asia/Karachi. Defaults to UTC."),
			}),
		},
		async ({ timezone }) => {
			const zone = timezone ?? "UTC";
			try {
				const formatted = new Intl.DateTimeFormat("en-GB", {
					dateStyle: "full",
					timeStyle: "long",
					timeZone: zone,
				}).format(new Date());
				return { content: [{ type: "text" as const, text: `It is ${formatted} (${zone}).` }] };
			} catch {
				return {
					content: [
						{
							type: "text" as const,
							text: `Unknown timezone "${zone}". Use an IANA name such as Asia/Karachi.`,
						},
					],
					isError: true,
				};
			}
		},
	);

	return server;
});

export default {
	fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response> {
		// The handler serves the MCP endpoint at /mcp (its default route).
		return handler(request, env, ctx);
	},
} satisfies ExportedHandler;
