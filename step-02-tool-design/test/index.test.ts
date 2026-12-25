import { env, exports } from "cloudflare:workers";
import { afterEach, expect, it } from "vite-plus/test";

const MCP_URL = "https://learn-mcp-step-02.example.workers.dev/mcp";

type TextContent = { type: string; text?: string };

type ToolListing = {
	name: string;
	description?: string;
	inputSchema?: Record<string, unknown>;
	annotations?: Record<string, unknown>;
};

type ToolResult = {
	content?: TextContent[];
	structuredContent?: Record<string, unknown>;
	isError?: boolean;
};

type JsonRpcResponse = {
	jsonrpc: "2.0";
	id: number;
	result?: ToolResult & { tools?: ToolListing[] };
	error?: { code: number; message: string };
};

/** Send one JSON-RPC request to the Worker and return the parsed reply. */
async function callMcp(id: number, method: string, params: Record<string, unknown>): Promise<JsonRpcResponse> {
	const response = await exports.default.fetch(
		new Request(MCP_URL, {
			method: "POST",
			headers: {
				host: "learn-mcp-step-02.example.workers.dev",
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

async function callTool(id: number, name: string, args: Record<string, unknown>): Promise<ToolResult> {
	const reply = await callMcp(id, "tools/call", { name, arguments: args });
	expect(reply.error).toBeUndefined();
	return reply.result ?? {};
}

function textOf(result: ToolResult): string {
	return result.content?.[0]?.text ?? "";
}

afterEach(async () => {
	const listed = await env.NOTES.list({ prefix: "note:" });
	await Promise.all(listed.keys.map((key) => env.NOTES.delete(key.name)));
});

it("lists the notes tools with descriptions, schemas and annotations", async () => {
	const reply = await callMcp(1, "tools/list", {});
	const tools = reply.result?.tools ?? [];
	expect(tools.map((tool) => tool.name).sort()).toEqual([
		"create_note",
		"delete_note",
		"get_note",
		"list_notes",
	]);

	const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
	for (const tool of tools) {
		expect(tool.description?.length ?? 0).toBeGreaterThan(20);
		expect(tool.inputSchema?.type).toBe("object");
		expect(tool.inputSchema?.additionalProperties).toBe(false);
	}

	expect(byName.list_notes.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
	expect(byName.get_note.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
	expect(byName.create_note.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
	expect(byName.delete_note.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
});

it("creates, lists, reads and deletes one fictional note through /mcp using KV", async () => {
	const title = "Call Ali at Karachi Foods";
	const body = "Ali wants the new price list on Friday. Ask about the 12-unit case discount.";

	const created = await callTool(10, "create_note", { title, body });
	expect(created.isError).toBeFalsy();
	const createdNote = created.structuredContent?.note as {
		id: string;
		title: string;
		body: string;
		createdAt: string;
	};
	expect(createdNote).toMatchObject({ title, body });
	expect(createdNote.id).toMatch(/^[0-9a-f-]{36}$/);
	expect(Number.isNaN(Date.parse(createdNote.createdAt))).toBe(false);
	expect(textOf(created)).toContain(`Created note "${title}" with ID ${createdNote.id}`);

	// The note is one record under the NOTES binding, not in Worker memory.
	const stored = await env.NOTES.get(`note:${createdNote.id}`, "json");
	expect(stored).toEqual(createdNote);

	const listed = await callTool(11, "list_notes", {});
	expect(listed.isError).toBeFalsy();
	expect(listed.structuredContent).toMatchObject({ nextCursor: null });
	const summaries = (listed.structuredContent?.notes ?? []) as Array<Record<string, unknown>>;
	expect(summaries).toHaveLength(1);
	expect(summaries[0]).toMatchObject({ id: createdNote.id, title, createdAt: createdNote.createdAt });
	expect(String(summaries[0].preview)).toContain("Ali wants the new price list");
	expect(textOf(listed)).toContain("Found 1 note.");

	const fetched = await callTool(12, "get_note", { id: createdNote.id });
	expect(fetched.isError).toBeFalsy();
	expect(fetched.structuredContent).toEqual({ note: createdNote });
	expect(textOf(fetched)).toContain(body);

	const deleted = await callTool(13, "delete_note", { id: createdNote.id });
	expect(deleted.isError).toBeFalsy();
	expect(deleted.structuredContent).toEqual({ deleted: true, id: createdNote.id, title });
	expect(textOf(deleted)).toContain(`Deleted note "${title}"`);
	expect(await env.NOTES.get(`note:${createdNote.id}`)).toBeNull();

	const afterDelete = await callTool(14, "get_note", { id: createdNote.id });
	expect(afterDelete.isError).toBe(true);
	expect(textOf(afterDelete)).toContain("No note found");
	expect(textOf(afterDelete)).toContain("list_notes");
});

it("returns clear errors for a missing note without deleting anything", async () => {
	const missingId = "fictional-missing-note";

	const fetched = await callTool(20, "get_note", { id: missingId });
	expect(fetched.isError).toBe(true);
	expect(fetched.structuredContent).toBeUndefined();
	expect(textOf(fetched)).toContain("No note found");
	expect(textOf(fetched)).toContain("list_notes");

	const deleted = await callTool(21, "delete_note", { id: missingId });
	expect(deleted.isError).toBe(true);
	expect(deleted.structuredContent).toBeUndefined();
	expect(textOf(deleted)).toContain("No note found");
	expect(textOf(deleted)).toContain("nothing was deleted");
	expect(textOf(deleted)).toContain("list_notes");
});

it("returns clear errors for invalid inputs", async () => {
	const missingTitle = await callTool(30, "create_note", { body: "Fictional note body." });
	expect(missingTitle.isError).toBe(true);
	expect(textOf(missingTitle)).toContain("Input validation error");
	expect(textOf(missingTitle)).toContain("title");

	const blankTitle = await callTool(31, "create_note", { title: "   ", body: "Fictional note body." });
	expect(blankTitle.isError).toBe(true);

	const extraField = await callTool(32, "create_note", {
		title: "Fictional note",
		body: "Fictional note body.",
		orgId: "not-allowed",
	});
	expect(extraField.isError).toBe(true);

	const badLimit = await callTool(33, "list_notes", { limit: 0 });
	expect(badLimit.isError).toBe(true);

	const emptyId = await callTool(34, "get_note", { id: "   " });
	expect(emptyId.isError).toBe(true);

	const listed = await env.NOTES.list({ prefix: "note:" });
	expect(listed.keys).toHaveLength(0);
});

it("lists an empty notebook before any notes exist", async () => {
	const listed = await callTool(40, "list_notes", {});
	expect(listed.isError).toBeFalsy();
	expect(listed.structuredContent).toEqual({ notes: [], nextCursor: null });
	expect(textOf(listed)).toBe("No notes found.");
});
