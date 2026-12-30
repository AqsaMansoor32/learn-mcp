https://learn-mcp-step-07.aqsa-mansooor001.workers.dev/mcp

# Step 07: multi-tenant architecture

Step 06 is unchanged. The two new Neon branches originate from the clean fictional Step 06 dev fixture:
- Shared: step-07 (br-delicate-wind-brrs6nr9).
- Dedicated: step-07-enterprise (br-wandering-sky-br9kubdw).
- Both migrated through 006_tenant_settings.sql, SHA256 db1084df002da9249902a44e0acc54c6c5beea5a32afcb15e5826bf0343ac43e; migrations 001–005 checksums unchanged.
- Both verified 11 forced-RLS business/staging tables, stockroom_step07_owner NOLOGIN/NOBYPASSRLS, stockroom_step07_connector LOGIN/NOBYPASSRLS, inherited Step06 connector NOLOGIN on these new branches only. No tenant = zero orders; fixture = 48 fictional orders.
- Hyperdrive IDs verified from successful creation: shared ae716888eca84013b40b55a10a299332, enterprise 2d08b0397c584650872d48f28e99d5f5. Both have caching disabled and separate origin hosts. D1 learn-mcp-step-07-auth: fb1f6f7d-3a42-4a99-bba9-67739d32d3d1; settings KV: 32d260209379497a8eadcb6cd76e60fc. Deployed Worker version 047f3d65-0dcc-430d-a087-a0258627c864; all four bindings and the hidden Better Auth secret confirmed.

See TENANCY.md for the decision and tests. Actual sample sales are in PKR, settings currency is a preference. No email is sent for invitations, and the recipient must already have verified email.

## Live verification (30 December 2026)
Unauthenticated MCP returned HTTP 401. Two fictional admin accounts and two independent companies were created in D1. The enterprise account was also made an ordinary member of the shared company for the switching test. Both received 48 sample orders; their OAuth connections picked their respective companies. All ten tools were listed. A member was refused for admin settings changes. Each admin updated its own company settings. The same user reconnected twice and both tokens remained bound to their original companies. Created a fictional order in the dedicated database: two Tea 500g units at 650 = PKR 1,300. The other company's token (both admin and member) could not read its ID, and a forged company parameter was refused. Member removal denied the previous shared token with HTTP 403 while the enterprise token still worked. Direct SQL verified shared: 48 orders, PKR preference, month 1, threshold 125; enterprise: 49 orders, USD preference, month 7, threshold 500. Switching the tenant context to the other test company's ID within either physical database returned zero orders and zero settings. No real customer data used. Learner verified the connected Personal company as an administrator: 48 orders, 376 units and PKR 350,216 in fictional sales. chatgpt.png shows the three most recent orders and initial settings. chatgpt-settings.png shows the confirmed change to PKR, January and threshold 25,000; a separate live read verified the saved settings. chatgpt-isolation.png shows a request for a known enterprise-only order returning Order not found. The same learner then reconnected and selected the fictional enterprise as an ordinary member. chatgpt-enterprise.png shows the active enterprise company, 49 orders, 378 units and PKR 351,516, including the enterprise-only order previously refused; settings USD, July, threshold 500. Initial read errors succeeded on retry. chatgpt-member.png shows the server refusing the confirmed member settings change with 403; a separate live read verified the threshold remained 500. The free Claude plan blocked custom connectors; no Claude pass or screenshot is claimed.

## Reflection
- I learned how one MCP server can serve different companies while keeping their data and permissions separate.
- Setting up two Hyperdrive connections was difficult, but using separate credentials and a local script solved it.
- Next, I want to learn how AI can search business data by meaning instead of exact keywords.
