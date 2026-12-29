https://learn-mcp-step-04.aqsa-mansooor001.workers.dev/mcp

# Step 04 — Adding Authorization with Better Auth and D1

## Design

This step copies Step 03's tools, resources and prompt into a separate Worker. It uses OAuth 2.1 with Better Auth's MCP plugin, JWT signing, Client ID Metadata Documents (CIMD), and organization membership. D1 stores authentication data only; a new KV namespace stores fictional notes. No earlier Worker or namespace is reused.

- `/mcp` rejects missing or invalid tokens with the OAuth discovery challenge; the MCP middleware validates signatures, expiry, issuer, audience and scopes. Discovery is served by the Better Auth handler.
- On first sign-in, a demo user without a company can create a personal company on the company-selection page. The user picks a company before consent. The OAuth token's signed `org_id` claim is taken from the verified consent reference, not from tool arguments.
- Every request rechecks the user's membership and current role in D1. The MCP factory receives only a verified tenant context from the authorization gate.
- KV keys are `org:<orgId>:user:<userId>:note:<noteId>`. Every tool and resource read/list/write uses the verified prefix. Notes under different companies or users are not reachable even when the model knows their IDs.
- `list_company_members` is read-only and checks the current admin or owner role. It returns a clear forbidden error for ordinary members.
- The Step 03 in-memory global resource-changed broadcast was deliberately removed: it could reveal cross-tenant activity. Resource reads remain fresh; a tenant-filtered event system would be a later enhancement.

## Security review

- Better Auth owns OAuth registration, PKCE, redirect URI validation, token issuance and verification. There is one OAuth provider, not two. DCR is enabled as the backwards-compatible fallback; CIMD is restricted to the two exact official ChatGPT URLs (client metadata and signing keys) rather than accepting arbitrary user URLs. The metadata fetcher rejects redirect responses 301/302/303/307/308 and allows 304 revalidation. This allowlist does not claim to provide a generic, DNS-pinned CIMD fetch service.
- The JWT browser-session token route and automatic JWT response header are disabled. The MCP resource requires `mcp:tools` and is bound to its exact URL; short-lived access tokens and strict refresh-token rotation are used. No secrets are placed in source or logs. The example local vars file is a placeholder.
- Authentication UI uses same-origin requests, explicit consent and a restrictive Content Security Policy. Browser origins for MCP are allowlisted; no cross-origin cookies are granted. The platform's client-IP header drives database-backed rate limits. Teaching app only: use a fictional test account and unique password, not any real customer or employee's data.
- SSO is optional, not implemented. SSO proves employee identity from a company IdP while retaining application OAuth and local tenant authorization. Enterprise-managed authorization would verify the identity assertion against the IdP's trusted keys and issuer/audience/expiry, map it to the appropriate membership and issue our own audience-bound token. No unverified claim that Better Auth supports this extension.

## Verification (local)

- Better Auth CLI generated `migrations/0001_auth.sql` from the selected plugins.
- `npm run typecheck`: passed.
- `npm test`: 15/15 passed in 2 test files, including a local D1 migration and real OAuth authorization-code plus PKCE flow, signed access tokens, missing/invalid/tampered tokens, same-company user and cross-company note isolation, private resources, current membership role, removal of membership after token issuance, admin permissions, tenant key construction, and CIMD redirects/304/unknown host.
- `npm run build`: passed.
## Deployment and live verification
- New KV namespace `learn-mcp-step-04-notes`, ID `dcbe6b601c7a4655ab4647093d7b6167`, and new D1 database `learn-mcp-step-04-auth`, ID `13df667f-6665-4559-8fb6-a6534e47b07c`. IDs were verified by listing the resources, not relying on creation output alone.
- Applied the generated schema with `cf d1 migrations apply <D1 ID> --local` before applying to the dedicated remote D1. Remote migration list returned no unapplied migrations.
- Cloudflare deployed `learn-mcp-step-04`, latest version `a89e795c-cbaf-4da7-b381-c21e5f40f354`. The secret was generated randomly and passed securely at deploy; it is not in the repo.
- Live endpoint: a request without a token returned 401 and the protected resource discovery challenge. Metadata identified the correct /mcp resource.
- Two fictional test users in separate companies completed the live OAuth authorization-code flow with PKCE, sign-in, company selection and consent. A note created under one user was readable by that user only, and the second user was denied both read and delete. The read-only resource was isolated too. The test note was removed; see `live-test-results.txt`. DCR was used for this independent test. An independent authorization request using ChatGPT's actual CIMD client ID successfully redirected to /sign-in. Aqsa's subsequent real ChatGPT connection and tool calls verified the host's token exchange, sign-in and authenticated notes access.
- The initial private plugin package did not expose tools to the ChatGPT chat. The custom MCP server route, named Stockroom Auth Step 04, succeeded with ChatGPT's CIMD client. Aqsa completed the demo-account sign-in, company selection and consent (openid, email, profile, offline_access, mcp:tools). ChatGPT created the fictional North Branch note with body Review sample inventory on Monday (actual screenshot: `chatgpt.png`). The assistant independently used the same connected app to list and read that exact note and verified the admin-only company membership listing returned one admin. No real customer data was used. Claude custom connector availability was blocked on the free plan in earlier steps; Step 04 uses ChatGPT and the independent live OAuth tests without claiming a Claude pass.
- The milestone defence was recorded in my own voice and is available below. The final 4:57 recording has been checked for access without sign-in.

- On 29 December 2026, the final notification-isolation correction was deployed without changing the existing database, KV storage or authentication secret. Typecheck, all 15 tests and the build passed. A live unauthenticated request returned HTTP 401, and the authenticated ChatGPT connector successfully read the existing fictional North Branch note.

## Milestone 1 project defence
Defence video (4 minutes 57 seconds): [Watch the Step 04 project defence](https://drive.google.com/file/d/1enF9rcqGYsktZBreEfUKIrNp8r3a68a2/view?usp=sharing).

## Reflection

- **What I learned:** I learned the difference between authentication and authorization, and how OAuth permissions and verified company and user IDs keep private notes separate.
- **What was hard and how I got past it:** Getting the authenticated ChatGPT connection working was difficult. We checked the limited Cloudflare permissions, fixed the ChatGPT signing-key allowlist, and used the custom MCP connector with OAuth.
- **What I will learn next on my own:** I want to learn how to use a real business database with an MCP server.
