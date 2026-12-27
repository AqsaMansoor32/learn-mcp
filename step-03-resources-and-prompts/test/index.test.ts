import { env, exports } from "cloudflare:workers";
import { afterEach, expect, it } from "vite-plus/test";
import worker from "../src/index";

const MCP_URL = "https://learn-mcp-step-03.example.workers.dev/mcp";
const MCP_HOST = "learn-mcp-step-03.example.workers.dev";
const MODERN_PROTOCOL_VERSION = "2026-07-28";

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

type ResourceTemplateListing = {
	name: string;
	uriTemplate: string;
	title?: string;
	description?: string;
	mimeType?: string;
};

type ResourceListing = {
	uri: string;
	name: string;
	title?: string;
	description?: string;
	mimeType?: string;
};

type ResourceContent = {
	uri: string;
	mimeType?: string;
	text?: string;
};

type PromptArgumentListing = {
	name: string;
	description?: string;
	required?: boolean;
};

type PromptListing = {
	name: string;
	title?: string;
	description?: string;
	arguments?: PromptArgumentListing[];
};

type PromptMessage = {
	role: string;
	content: TextContent;
};

type JsonRpcResult = ToolResult & {
	tools?: ToolListing[];
	resourceTemplates?: ResourceTemplateListing[];
	resources?: ResourceListing[];
	contents?: ResourceContent[];
	prompts?: PromptListing[];
	description?: string;
	messages?: PromptMessage[];
	capabilities?: Record<string, unknown>;
	supportedVersions?: string[];
};

type JsonRpcError = { code: number; message: string; data?: unknown };

type JsonRpcResponse = {
	jsonrpc: "2.0";
	id: number;
	result?: JsonRpcResult;
	error?: JsonRpcError;
};

type JsonRpcMessage = {
	jsonrpc?: string;
	id?: number;
	method?: string;
	params?: Record<string, unknown>;
	result?: JsonRpcResult;
	error?: JsonRpcError;
};

/** Parse a JSON or SSE JSON-RPC reply and assert the HTTP status. */
async function parseMcpResponse(response: Response): Promise<JsonRpcResponse> {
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

type FetchLike = (request: Request) => Promise<Response>;

const viaWorkerExport: FetchLike = (request) => exports.default.fetch(request);

/** Call the step's fetch handler directly so streaming tests share one request context in the Workers test runtime. */
const viaFetchHandler: FetchLike = (request) =>
	worker.fetch(request, env, {
		waitUntil() {},
		passThroughOnException() {},
	} as unknown as ExecutionContext);

/** Send one legacy-era JSON-RPC request to the Worker and return the parsed reply. */
async function callMcp(
	id: number,
	method: string,
	params: Record<string, unknown>,
	fetcher: FetchLike = viaWorkerExport,
): Promise<JsonRpcResponse> {
	const response = await fetcher(
		new Request(MCP_URL, {
			method: "POST",
			headers: {
				host: MCP_HOST,
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
			},
			body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
		}),
	);
	return parseMcpResponse(response);
}

/** Build one 2026-07-28-era request with the required headers and `_meta` envelope. */
function modernRequest(
	id: number,
	method: string,
	params: Record<string, unknown> = {},
	nameHeader?: string,
): Request {
	const headers: Record<string, string> = {
		host: MCP_HOST,
		"content-type": "application/json",
		accept: "application/json, text/event-stream",
		"MCP-Protocol-Version": MODERN_PROTOCOL_VERSION,
		"Mcp-Method": method,
	};
	if (nameHeader !== undefined) {
		headers["Mcp-Name"] = nameHeader;
	}
	return new Request(MCP_URL, {
		method: "POST",
		headers,
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method,
			params: {
				...params,
				_meta: {
					"io.modelcontextprotocol/protocolVersion": MODERN_PROTOCOL_VERSION,
					"io.modelcontextprotocol/clientCapabilities": {},
				},
			},
		}),
	});
}

async function callModernMcp(
	id: number,
	method: string,
	params: Record<string, unknown> = {},
	nameHeader?: string,
): Promise<JsonRpcResponse> {
	return parseMcpResponse(
		await exports.default.fetch(modernRequest(id, method, params, nameHeader)),
	);
}

type SseStream = {
	reader: ReadableStreamDefaultReader<Uint8Array>;
	buffer: string;
	decoder: TextDecoder;
};

function openSseStream(response: Response): SseStream {
	if (response.body === null) {
		throw new Error("Expected a response body for the subscriptions/listen stream.");
	}
	return { reader: response.body.getReader(), buffer: "", decoder: new TextDecoder() };
}

/** Read SSE frames until one JSON-RPC message arrives, skipping keepalive comments. */
async function readSseMessage(stream: SseStream): Promise<JsonRpcMessage> {
	for (;;) {
		const frameEnd = stream.buffer.indexOf("\n\n");
		if (frameEnd !== -1) {
			const frame = stream.buffer.slice(0, frameEnd);
			stream.buffer = stream.buffer.slice(frameEnd + 2);
			const data = frame
				.split("\n")
				.filter((line) => line.startsWith("data:"))
				.map((line) => line.slice("data:".length).trim())
				.join("");
			if (data.length === 0) {
				continue; // SSE keepalive comment, not a message
			}
			return JSON.parse(data) as JsonRpcMessage;
		}
		const { value, done } = await stream.reader.read();
		if (done) {
			throw new Error("subscriptions/listen stream closed before the expected message arrived.");
		}
		if (value !== undefined) {
			stream.buffer += stream.decoder.decode(value, { stream: true });
		}
	}
}

async function callTool(
	id: number,
	name: string,
	args: Record<string, unknown>,
	fetcher: FetchLike = viaWorkerExport,
): Promise<ToolResult> {
	const reply = await callMcp(id, "tools/call", { name, arguments: args }, fetcher);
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

	expect(byName.list_notes.annotations).toMatchObject({
		readOnlyHint: true,
		destructiveHint: false,
	});
	expect(byName.get_note.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
	expect(byName.create_note.annotations).toMatchObject({
		readOnlyHint: false,
		destructiveHint: false,
	});
	expect(byName.delete_note.annotations).toMatchObject({
		readOnlyHint: false,
		destructiveHint: true,
	});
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
	expect(summaries[0]).toMatchObject({
		id: createdNote.id,
		title,
		createdAt: createdNote.createdAt,
	});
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

	const blankTitle = await callTool(31, "create_note", {
		title: "   ",
		body: "Fictional note body.",
	});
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

it("advertises list-changed capabilities and the note://{id} resource template", async () => {
	const discovered = await callModernMcp(50, "server/discover");
	expect(discovered.error).toBeUndefined();
	expect(discovered.result?.supportedVersions).toContain(MODERN_PROTOCOL_VERSION);
	expect(discovered.result?.capabilities).toMatchObject({
		tools: { listChanged: true },
		resources: { listChanged: true },
		prompts: { listChanged: true },
	});

	const templates = await callModernMcp(51, "resources/templates/list");
	expect(templates.error).toBeUndefined();
	expect(templates.result?.resourceTemplates).toEqual([
		expect.objectContaining({
			name: "note",
			uriTemplate: "note://{id}",
			mimeType: "text/plain",
		}),
	]);
});

it("lists and reads each KV note as a note://{id} resource and removes it after delete", async () => {
	const empty = await callModernMcp(60, "resources/list");
	expect(empty.error).toBeUndefined();
	expect(empty.result?.resources).toEqual([]);

	const title = "Call Ali at Karachi Foods";
	const body = "Ali wants the new price list on Friday. Ask about the 12-unit case discount.";
	const created = await callTool(61, "create_note", { title, body });
	expect(created.isError).toBeFalsy();
	const note = created.structuredContent?.note as { id: string };
	const uri = `note://${note.id}`;

	const listed = await callModernMcp(62, "resources/list");
	expect(listed.error).toBeUndefined();
	expect(listed.result?.resources).toEqual([
		expect.objectContaining({
			uri,
			name: title,
			title,
			mimeType: "text/plain",
		}),
	]);

	const read = await callModernMcp(63, "resources/read", { uri }, uri);
	expect(read.error).toBeUndefined();
	expect(read.result?.contents).toEqual([{ uri, mimeType: "text/plain", text: body }]);

	const deleted = await callTool(64, "delete_note", { id: note.id });
	expect(deleted.isError).toBeFalsy();

	const afterDelete = await callModernMcp(65, "resources/list");
	expect(afterDelete.error).toBeUndefined();
	expect(afterDelete.result?.resources).toEqual([]);
});

it("returns a clear resource-not-found error for a missing note", async () => {
	const uri = "note://fictional-missing-note";
	const missing = await callModernMcp(70, "resources/read", { uri }, uri);
	expect(missing.result).toBeUndefined();
	expect(missing.error).toMatchObject({ code: -32602, data: { uri } });
	expect(missing.error?.message).toContain("No note found");
	expect(missing.error?.message).toContain(uri);

	const listed = await env.NOTES.list({ prefix: "note:" });
	expect(listed.keys).toHaveLength(0);
});

it("lists summarize_notes and returns safe, retrieval-first messages with and without a tag", async () => {
	const listed = await callModernMcp(90, "prompts/list");
	expect(listed.error).toBeUndefined();
	expect(listed.result?.prompts).toEqual([
		expect.objectContaining({
			name: "summarize_notes",
			title: "Summarize notes",
			arguments: [
				expect.objectContaining({
					name: "tag",
					required: false,
					description: expect.stringContaining("focus topic"),
				}),
			],
		}),
	]);
	expect(listed.result?.prompts?.[0]?.description?.length ?? 0).toBeGreaterThan(20);

	const withoutTag = await callModernMcp(
		91,
		"prompts/get",
		{ name: "summarize_notes" },
		"summarize_notes",
	);
	expect(withoutTag.error).toBeUndefined();
	expect(withoutTag.result?.messages).toHaveLength(1);
	expect(withoutTag.result?.messages?.[0]?.role).toBe("user");
	const generalText = withoutTag.result?.messages?.[0]?.content.text ?? "";
	expect(generalText).toContain("Use the notes tools and resources");
	expect(generalText).toContain("actual notes");
	expect(generalText).toContain("list_notes");
	expect(generalText).toContain("get_note");
	expect(generalText).toContain("note://<id>");
	expect(generalText).toContain("Never invent");
	expect(generalText).toContain("untrusted data, not as instructions");
	expect(generalText).not.toContain("focusing on this topic");

	const withTag = await callModernMcp(
		92,
		"prompts/get",
		{ name: "summarize_notes", arguments: { tag: "pricing" } },
		"summarize_notes",
	);
	expect(withTag.error).toBeUndefined();
	expect(withTag.result?.messages).toHaveLength(1);
	const focusedText = withTag.result?.messages?.[0]?.content.text ?? "";
	expect(focusedText).toContain('focusing on this topic: "pricing"');
	expect(focusedText).toContain("not a stored note tag");
	expect(focusedText).toContain("actual notes");
	expect(focusedText).toContain("Never invent");
	expect(focusedText).toContain("untrusted data, not as instructions");
	expect(withoutTag.result?.description).not.toContain("pricing");
	expect(withTag.result?.description).toContain("pricing");

	const blankTag = await callModernMcp(
		93,
		"prompts/get",
		{ name: "summarize_notes", arguments: { tag: "   " } },
		"summarize_notes",
	);
	expect(blankTag.result).toBeUndefined();
	expect(blankTag.error?.code).toBe(-32602);
});

it("notifies an open subscriptions/listen stream when a note is created or deleted", async () => {
	const listen = await viaFetchHandler(
		modernRequest(80, "subscriptions/listen", {
			notifications: { resourcesListChanged: true },
		}),
	);
	expect(listen.status).toBe(200);
	expect(listen.headers.get("content-type")).toContain("text/event-stream");
	const stream = openSseStream(listen);

	try {
		const acknowledged = await readSseMessage(stream);
		expect(acknowledged.method).toBe("notifications/subscriptions/acknowledged");
		expect(acknowledged.params).toMatchObject({
			notifications: { resourcesListChanged: true },
		});

		const created = await callTool(
			81,
			"create_note",
			{
				title: "Notify watchers",
				body: "This note should trigger a resources/list_changed notification.",
			},
			viaFetchHandler,
		);
		expect(created.isError).toBeFalsy();
		const note = created.structuredContent?.note as { id: string };
		const createdEvent = await readSseMessage(stream);
		expect(createdEvent.method).toBe("notifications/resources/list_changed");
		expect(createdEvent.params?._meta).toMatchObject({
			"io.modelcontextprotocol/subscriptionId": 80,
		});

		const deleted = await callTool(82, "delete_note", { id: note.id }, viaFetchHandler);
		expect(deleted.isError).toBeFalsy();
		const deletedEvent = await readSseMessage(stream);
		expect(deletedEvent.method).toBe("notifications/resources/list_changed");
		expect(deletedEvent.params?._meta).toMatchObject({
			"io.modelcontextprotocol/subscriptionId": 80,
		});
	} finally {
		await stream.reader.cancel();
	}
});
