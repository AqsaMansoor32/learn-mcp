import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

const MCP_URL = "https://learn-mcp-step-01.example.workers.dev/mcp";

type JsonRpcResponse = {
	jsonrpc: "2.0";
	id: number;
	result?: { content?: Array<{ type: string; text?: string }>; isError?: boolean };
	error?: { code: number; message: string };
};

/** Send one JSON-RPC request to the Worker and return the parsed reply. */
async function callMcp(id: number, method: string, params: Record<string, unknown>): Promise<JsonRpcResponse> {
	const response = await exports.default.fetch(
		new Request(MCP_URL, {
			method: "POST",
			headers: {
				host: "learn-mcp-step-01.example.workers.dev",
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
			},
			body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
		}),
	);
	const body = await response.text();
	expect(response.status, body).toBe(200);
	// The streamable HTTP transport may answer either with plain JSON or
	// with a server-sent event whose `data:` line holds the JSON-RPC reply.
	if (response.headers.get("content-type")?.includes("text/event-stream")) {
		const data = body
			.split("\n")
			.filter((line) => line.startsWith("data:"))
			.map((line) => line.slice("data:".length).trim())
			.join("");
		return JSON.parse(data) as JsonRpcResponse;
	}
	return JSON.parse(body) as JsonRpcResponse;
}

it("lists greet and get_time", async () => {
	const reply = await callMcp(1, "tools/list", {});
	const tools = (reply.result as unknown as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name);
	expect(tools).toContain("greet");
	expect(tools).toContain("get_time");
});

it("answers overlapping greet calls each with their own name", async () => {
	const names = Array.from({ length: 20 }, (_, index) => `caller-${String(index).padStart(2, "0")}`);

	// All 20 requests are in flight at once, so the handler's factory has to
	// build a separate server for each one. If any request state lived at
	// module level, one caller would see another caller's name.
	const replies = await Promise.all(
		names.map((name, index) =>
			callMcp(index + 100, "tools/call", { name: "greet", arguments: { name } }),
		),
	);

	replies.forEach((reply, index) => {
		expect(reply.error).toBeUndefined();
		const text = reply.result?.content?.[0]?.text ?? "";
		expect(text).toContain(names[index]);
		// No other caller's name may appear in this reply.
		for (const other of names) {
			if (other !== names[index]) {
				expect(text).not.toContain(other);
			}
		}
	});
});
