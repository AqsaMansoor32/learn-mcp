https://learn-mcp-step-02.aqsa-mansooor001.workers.dev/mcp

# Step 02: Designing Good Tools

## Local verification

`npm run typecheck` completed cleanly with `cf workers types && tsc`.

`npm test` passed all five local tests in `test/index.test.ts`:

1. `lists the notes tools with descriptions, schemas and annotations` — confirmed the server exposes only `list_notes`, `get_note`, `create_note` and `delete_note`, with strict object schemas and the expected annotations.
2. `creates, lists, reads and deletes one fictional note through /mcp using KV` — ran the full create → list → get → delete lifecycle and checked that the note was stored as one `note:<id>` record in the `NOTES` KV binding.
3. `returns clear errors for a missing note without deleting anything` — checked the `isError` responses for `get_note` and `delete_note` with an unknown ID.
4. `returns clear errors for invalid inputs` — checked missing/blank fields, an unknown field, an invalid `limit` and a blank ID, and confirmed no note was stored.
5. `lists an empty notebook before any notes exist` — checked that `list_notes` returns an empty list and `No notes found.`

## Deployment

`npm run deploy` succeeded for `learn-mcp-step-02` at https://learn-mcp-step-02.aqsa-mansooor001.workers.dev. The `/mcp` endpoint is on line 1 of this file.

The deploy output confirmed the `NOTES` binding uses the existing Workers KV namespace `198bd1d7e7664c1fb3bd64c4e4bb05eb` and reported version ID `601e8d91-8acc-4f2a-9a91-f0d32f9df869`. An earlier namespace ID caused deployment to fail; after checking the namespace list and correcting the ID, deployment succeeded.

## ChatGPT tool-selection tests

Five ChatGPT tool-selection tests were run against the deployed server using realistic prompts that did not name a tool. [chatgpt.png](chatgpt.png) captures ChatGPT selecting the note-details tool and returning the fictional note **“North Branch handoff”**: “Send the sample price list by Friday.”

## Claude limitation

Claude's **Add custom connector** control was disabled even after removing the old connector and signing in again. Claude was therefore not verified for Step 02, and this file does not claim a Claude pass. Testing was done with ChatGPT and MCP Inspector under the bootcamp zero-cost workflow ([docs/quratulain-zero-cost-ai-workflow.md](../docs/quratulain-zero-cost-ai-workflow.md)).

## MCP Inspector CLI verification

Using MCP Inspector CLI over HTTP against the deployed `/mcp` endpoint:

- `tools/list` returned the four notes tools with their descriptions, input/output schemas and annotations.
- `create_note` created the fictional note **“Fictional note: Karachi Foods follow-up”** with ID `e865217c-dc07-4e6f-af9b-4ac0902da06f`.
- `list_notes` returned one summary with the matching title, preview and `nextCursor: null`.
- `get_note` returned the note's full title and body.
- `delete_note` returned `deleted: true` for that ID.
- Calling `get_note` again with the deleted ID returned the expected `isError: true` response: `No note found with ID "e865217c-dc07-4e6f-af9b-4ac0902da06f". Call list_notes to find a valid note ID.` MCP Inspector reported the expected `tool_is_error` and exited with code 1.

The captured Inspector result is in [inspector.png](inspector.png).

## Reflection

I learned that clear tool names, descriptions and strict schemas help an AI select the right tool and avoid invalid requests.
The KV namespace ID initially caused deployment to fail. I checked the namespace list, corrected the ID and deployed successfully.
Next I want to learn how MCP resources and prompts work alongside tools.
