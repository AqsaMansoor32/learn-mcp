# Step 00: Readiness Check

## Tool versions

| Tool | Version |
| --- | --- |
| node | v26.12.1 |
| npm | 11.20.0 |
| git | 2.53.0.windows.1 |
| cf (Cloudflare CLI) | 1.2.0 |

## Check results

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | Yes | Fork and clone done with GitHub Desktop; commit, tag and push practised with this file |
| 2. The terminal | Yes | Nothing: version commands worked, and I understood why a new terminal window doesn't keep my environment variable |
| 3. Reading TypeScript | Yes | Nothing: I worked out the Zod validation, `await` and 404 handling from the code |
| 4. HTTP, JSON and APIs | Yes | Nothing: I read the status code, `Content-Type` and JSON body from the GitHub API response |
| 5. SQL basics | Yes | Nothing: I predicted the `JOIN` + `WHERE` + `GROUP BY` result before reading the answer |
| 6. Keeping secrets safe | Yes | Nothing: I know `.dev.vars` locally, `cf workers secrets update` in production, and to rotate a leaked key first |
| 7. Working with Claude in a Claude project | Yes | Did it in OpenCode with the agent instead: repo folder in the session, AGENTS.md read, skills available, approval before commands |

## Reflection

- What I learned: How to prove my setup with version commands (node, npm, git, cf), and that environment variables belong to one terminal process, so a new window starts without them. I also learned that a leaked key must be rotated first, because deleting the commit doesn't undo the leak.
- What was hard, and how I got past it: Predicting the SQL result and the Zod validation. I got past it by working step by step: WHERE runs before GROUP BY, so a customer with no passing orders disappears; and 2.5 fails int() before any request is sent.
- What I will learn next on my own: Build my first remote MCP server in Step 01 and connect it to Claude and ChatGPT.
