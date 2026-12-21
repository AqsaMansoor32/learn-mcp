https://learn-mcp-step-01.aqsa-mansooor001.workers.dev/mcp

# Step 01: Hello World

## Tools

- `greet` takes a name and returns a personalized greeting.
- `get_time` returns the current time in an optional IANA time zone. It defaults to UTC.

## Verification

- Typecheck and both automated tests passed. The concurrency test sent 20 overlapping `greet` requests with different names and checked that each reply contained only its own caller’s name.
- MCP Inspector confirmed both tools locally. After deployment, the public endpoint returned the expected greeting and time for `Asia/Karachi`.
- Claude and ChatGPT both called `greet` with the name Aqsa. Evidence: [Claude tool call](claude.png) and [ChatGPT tool call](chatgpt.png).

## Reflection

- I learned how Claude and ChatGPT can call the same MCP tool and show the response from my server.
- Claude couldn’t find the server at first because I used the Cloudflare URL without `/mcp`. Adding `/mcp` fixed the connection.
- Next, I’ll learn how to name and describe tools so the model picks the right one for each request.
