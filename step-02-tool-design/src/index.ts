import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

const NOTE_KEY_PREFIX = "note:";

const noteSchema = z
	.object({
		id: z.string(),
		title: z.string(),
		body: z.string(),
		createdAt: z.string(),
	})
	.strict();

type Note = z.infer<typeof noteSchema>;

const noteSummarySchema = z
	.object({
		id: z.string(),
		title: z.string(),
		preview: z.string(),
		createdAt: z.string(),
	})
	.strict();

type NoteSummary = z.infer<typeof noteSummarySchema>;

const idSchema = z
	.string()
	.trim()
	.min(1)
	.max(64)
	.describe("The note ID returned by create_note or list_notes.");

function noteKey(id: string): string {
	return `${NOTE_KEY_PREFIX}${id}`;
}

function toSummary(note: Note): NoteSummary {
	const preview = note.body.length > 120 ? `${note.body.slice(0, 117)}...` : note.body;
	return {
		id: note.id,
		title: note.title,
		preview,
		createdAt: note.createdAt,
	};
}

function errorResult(message: string) {
	return {
		content: [{ type: "text" as const, text: message }],
		isError: true,
	};
}

async function loadNote(id: string): Promise<Note | null> {
	const stored = await env.NOTES.get(noteKey(id), "json");
	if (stored === null) {
		return null;
	}
	const parsed = noteSchema.safeParse(stored);
	return parsed.success ? parsed.data : null;
}

// The handler is created once per isolate: it holds no request data.
// For every request it calls the factory below, which builds a fresh
// McpServer. Notes live in the NOTES KV binding, never in this module.
const handler = createMcpHandler(() => {
	const server = new McpServer({ name: "learn-mcp-step-02", version: "1.0.0" });

	server.registerTool(
		"list_notes",
		{
			title: "List account notes",
			description:
				"List the account's notes as short summaries without full bodies, newest first. Use it when the user asks what notes exist, wants to find a note by title, or does not know the note ID. Call get_note with an ID to read a note's full text.",
			inputSchema: z
				.object({
					limit: z
						.number()
						.int()
						.min(1)
						.max(50)
						.optional()
						.describe("Maximum number of notes to return (1-50). Defaults to 20."),
					cursor: z
						.string()
						.trim()
						.min(1)
						.max(512)
						.optional()
						.describe("Opaque cursor returned by a previous list_notes call."),
				})
				.strict(),
			outputSchema: z
				.object({
					notes: z.array(noteSummarySchema),
					nextCursor: z.string().nullable(),
				})
				.strict(),
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ limit, cursor }) => {
			const listed = await env.NOTES.list({
				prefix: NOTE_KEY_PREFIX,
				limit: limit ?? 20,
				cursor,
			});
			const stored = await Promise.all(listed.keys.map((key) => env.NOTES.get(key.name, "json")));
			const notes = stored
				.map((value) => {
					const parsed = noteSchema.safeParse(value);
					return parsed.success ? toSummary(parsed.data) : null;
				})
				.filter((summary): summary is NoteSummary => summary !== null)
				.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
			const nextCursor = listed.list_complete ? null : listed.cursor;
			const text =
				notes.length === 0
					? "No notes found."
					: `Found ${notes.length} note${notes.length === 1 ? "" : "s"}${nextCursor ? " (more notes available with the nextCursor)" : ""}.`;

			return {
				content: [{ type: "text", text }],
				structuredContent: { notes, nextCursor },
			};
		},
	);

	server.registerTool(
		"get_note",
		{
			title: "Read a note",
			description:
				"Read one note's full title and body by its ID. Use it when the user asks to read or open a specific note and gives its ID. If you only know the title, call list_notes first to find the ID.",
			inputSchema: z.object({ id: idSchema }).strict(),
			outputSchema: z.object({ note: noteSchema }).strict(),
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ id }) => {
			const note = await loadNote(id);
			if (note === null) {
				return errorResult(
					`No note found with ID ${JSON.stringify(id)}. Call list_notes to find a valid note ID.`,
				);
			}
			return {
				content: [
					{
						type: "text",
						text: `Note "${note.title}" (${note.id}), created ${note.createdAt}:\n${note.body}`,
					},
				],
				structuredContent: { note },
			};
		},
	);

	server.registerTool(
		"create_note",
		{
			title: "Create a note",
			description:
				"Create and save a new account note. Use it when the user asks to save, add, record or write down a note. Requires a short title and the note body. This adds a new note; it does not edit existing notes.",
			inputSchema: z
				.object({
					title: z
						.string()
						.trim()
						.min(1)
						.max(120)
						.describe("A short title that identifies the note (1-120 characters)."),
					body: z
						.string()
						.trim()
						.min(1)
						.max(5000)
						.describe("The full text of the note (1-5000 characters)."),
				})
				.strict(),
			outputSchema: z.object({ note: noteSchema }).strict(),
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async ({ title, body }) => {
			const note: Note = {
				id: crypto.randomUUID(),
				title,
				body,
				createdAt: new Date().toISOString(),
			};
			// One KV key per note, so listing never depends on Worker memory.
			await env.NOTES.put(noteKey(note.id), JSON.stringify(note));
			return {
				content: [{ type: "text", text: `Created note "${note.title}" with ID ${note.id}.` }],
				structuredContent: { note },
			};
		},
	);

	server.registerTool(
		"delete_note",
		{
			title: "Delete a note",
			description:
				"Permanently delete one note by its ID. Use it only when the user explicitly asks to delete a specific note. This cannot be undone. If you do not know the note ID, call list_notes first.",
			inputSchema: z.object({ id: idSchema }).strict(),
			outputSchema: z
				.object({
					deleted: z.literal(true),
					id: z.string(),
					title: z.string(),
				})
				.strict(),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ id }) => {
			const note = await loadNote(id);
			if (note === null) {
				return errorResult(
					`No note found with ID ${JSON.stringify(id)}, so nothing was deleted. Call list_notes to find a valid note ID.`,
				);
			}
			await env.NOTES.delete(noteKey(id));
			return {
				content: [
					{
						type: "text",
						text: `Deleted note "${note.title}" (${note.id}).`,
					},
				],
				structuredContent: { deleted: true, id: note.id, title: note.title },
			};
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
