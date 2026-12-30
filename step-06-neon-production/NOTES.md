https://learn-mcp-step-06.aqsa-mansooor001.workers.dev/mcp

# Step 06 — Production data tools

## Architecture and deployment plan
Step 05 remains live and unchanged. Step 06 uses its own fictional-data Neon branches: step-06 (br-red-lake-brx2gz70) and step-06-dev (br-jolly-bird-br1213cz), copied from the Step 05 development fixture rather than the learner's authenticated company. Original production remains untouched. Both Step 06 branches retain the four numbered migration checksums and have 005_row_security.sql applied after local verification. Dedicated D1 auth database learn-mcp-step-06-auth (ce4caa66-16fd-40a9-bea2-bc14f586f877), migration applied locally and remotely. Hyperdrive ID 766f033fcae34a2fbea2b981a9efb503 uses the Step 06 SQL-created connector, caching disabled, password set directly by learner. Both bindings verified in deployment; Worker version 4eaaf666-7c04-48e3-9a2b-a3b39db5e558. The Better Auth secret is a Worker secret, never source.

Hyperdrive reuses database connections from Workers. Query caching must be OFF because a cached result keyed by SQL alone could omit the tenant context. Local dev uses a restricted connector URL from STOCKROOM_DEV_DATABASE_URL, never an owner connection or committed secret. The production configuration uses a dedicated SQL-created connector role with no BYPASSRLS, no schema creation, no access to staging, SELECT on five business tables, and INSERT only into orders and order_items. The migration bootstrap login on Neon has BYPASSRLS by design and is never used by a Worker. It transfers ownership of all ten business/normalization tables to stockroom_step06_owner (NOLOGIN, NOBYPASSRLS); owner-level seed operations SET LOCAL ROLE and set the appropriate company. No TRUNCATE privilege for either application role. The privileged administrative bootstrap identity is not an application role. No user-defined security-definer functions or non-invoker views are exposed.

## Tools
- list_orders: date/customer/product filters, stable date + ID keyset cursor, maximum 50 orders per page, actual order totals; no email addresses or raw rows beyond required fields.
- get_sales_summary: optional period and grouping by month/product/customer; exact numeric totals from Postgres and bounded group results.
- create_order: verified tenant ID never accepted from caller; strict customer/product IDs and quantity bounds; copies catalog price from database. All inserts occur in one transaction. Invalid or inaccessible IDs return the same error, not an existence disclosure.
- list_company_members remains a D1 admin-only operation.

## Security
Every normalized table and historical staging table explicitly enables and forces row-level security, with USING and WITH CHECK for all roles. Empty/missing app.tenant_id sees nothing. All three sales tools pass the verified OAuth company into forTenant, which starts a transaction, sets app.tenant_id with a parameter and transaction-local scope, then commits or rolls back and closes the client. Explicit company conditions remain in the queries and composite primary/foreign keys. No arbitrary SQL is provided by MCP clients. Errors and logs do not include rows or credentials. Step 05 spreadsheet comparison is not exposed in Step 06, and staging access is denied to the connector.

## Verification
Local Worker test suite: 13/13; typecheck and build passed. Disposable real Postgres 18.7 test runs migrations and the matrix. The test uses two populated fictional tenants and a marker in one tenant only. It checks all ten tables under the forced owner, all five tables under actual restricted runtime role, rejects access to staging and cross-company writes, checks lack of TRUNCATE and DDL privilege, and validates stable pagination, exact sales totals and rollback. It demonstrates that:
1. A permissive WITH CHECK is caught by the negative write assertion.
2. A query outside forTenant is caught by the expected positive result check (fails closed).
3. Omitting the explicit order tenant filter is masked by RLS; the query check with a bypass-only role on the disposable test database exposes the foreign order. The original query passes; all planted bugs are removed.

Live Neon verification on the dev branch followed by the Step 06 branch: both roles have rolbypassrls=false; ten tables have enabled and forced RLS; no company gives zero orders and the demo fixture gives 48 orders and PKR 350216.00 with the forced owner. The runtime connector has order insert privilege but no schema creation, product update, staging or truncate privilege. Actual live MCP through Hyperdrive passed: independent fictional Alice and Bob authorized via OAuth, unauthenticated returned 401. Seeded Alice saw 48 orders and PKR 350216.00; Bob saw zero. Two pages of three distinct orders, new two-unit P01 order at 1300.00, updated Alice count 49; Bob's cross-company order failed as not found, and a forged tenant parameter was rejected. Learner ChatGPT verification on 30 December 2026 passed: chatgpt.png shows two non-overlapping pages (ORD-048 through ORD-043), chatgpt-sales.png shows 48 orders, 376 units and PKR 350,216.00 grouped by month, chatgpt-confirmation.png shows the request for approval before saving, and chatgpt-order.png shows the confirmed North Branch order for two Tea 500g units at PKR 650 each. Subsequent live summary returned 49 orders, 378 units and PKR 351,516.00. The learner used PowerShell plus a Node handoff to resolve the Windows JSON quoting problem in Hyperdrive creation. Claude free-plan limitation remains; no Claude pass claimed.

## Reflection
- I learned how row-level security keeps company data separate and how transactions keep orders and their items together.
- Hyperdrive setup was difficult because Windows changed the JSON quotation marks; we solved it by passing the JSON file directly through Node.
- Next I want to understand how an app manages multiple companies and their users securely.
