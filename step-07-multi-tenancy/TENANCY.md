# Stockroom tenant isolation decision

## Decision before implementation (30 December 2026)

Stockroom serves many fictional small distributors and one enterprise customer from one Worker.

| Model | Isolation | Cost and migrations | Noisy neighbours | Restore, compliance |
| --- | --- | --- | --- | --- |
| Shared schema + forced RLS (pool) | Rows scoped to verified company; two independent guards (query and RLS) | Single migration and shared infrastructure; lowest operating overhead | Shared compute and connection budget; bounded tools and tenant limits matter | Tenant-specific recovery requires carefully extracting its rows; not equivalent to physical isolation |
| Schema per company (bridge) | Separate namespaces; mistakes in roles or search paths still matter | More migrations and schema inventory; one database | Still shares compute | Schema-level recovery is possible but coordinated with shared resources |
| Database per company (silo) | Separate endpoint, credentials and database; retain RLS as defense in depth | More connection configs, migrations, monitoring and restore operations | Dedicated compute can isolate load | Independent restore and access control; dedicated database alone does not prove regulatory compliance |

Choose the pool model for most companies and a dedicated Neon branch/database and Hyperdrive for the enterprise. This is an educational simulation within one Neon project, not a claim of independent project/account compliance. Separate branches are made only from the fictional Step 06 development fixture, not the learner's live company.

References: [Neon multitenancy guide](https://neon.com/docs/guides/multitenancy), [tenant context](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/where-the-tenant-comes-from/), [isolation models](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/three-ways-to-keep-data-apart/), [tenant lifecycle](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/a-companys-life/), [transaction scope](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/one-company-per-transaction/).

## Data access inventory and plan

- Verify bearer token and on every request re-read membership/current role from D1. The chosen tenant of a token is immutable, even if the browser selects another company later.
- D1 tenant registry maps only provisioned company IDs to known shared or enterprise binding. First authenticated company defaults to shared. Only the operator may assign the dedicated tier; there is no model-facing tier switch.
- Sales tools use one router and the existing parameterized per-transaction RLS. Neither model arguments nor sales queries can choose a database. The server continues to return actual stored sales denominated in PKR; company currency setting is a preference, not a conversion.
- Settings are the only KV entries; cache key comes from verified tenant context, not arbitrary strings from a tool. Cache is advisory, never a source of authorization. Writes invalidate the key. Short TTL bounds eventual consistency; company settings cannot authorize a financial write.
- No notes, resources or prompts are advertised by Step 06 or this step. Unsupported reads are tested to fail without disclosing data.
- Company management checks current admin role, scopes every lookup/mutation to the verified organization, and accepts invitations only from an authenticated browser session with matching verified email. No email is sent. Membership removal is limited to ordinary members; admin/owner changes require an operator workflow.
- Tenant envelope, tenantKey, and tenantObjectName will be used by later steps. Any future handler must re-check membership, not trust the envelope as authorization.
- Logs: fixed error text and tenant-scoped diagnostic key only, no raw business rows, user email, passwords, tokens or connection strings.
- Optional SSO is deferred: would link a verified enterprise IdP to one organization; users with multiple memberships still need the company picker at OAuth connection time.

## Verification

Local typecheck passes. Worker suite: 18 tests in three test files. Verified authenticated tools/list, current role and membership on each call, forged tenant/price inputs, tenant-scoped KV reads, non-member company switch, unsupported resource/prompt, member-only settings/invite/remove denied, wrong or unverified recipient denied, two-company OAuth tokens remain bound to their own company, access after removal denied. Tests use explicitly verified fictional email fixture only.

Disposable PostgreSQL 18.7: applied all six migrations and two actual databases, checked transaction-bound RLS, both roles, bounded pagination and atomic create_order, planted bug detection, cross-company settings inserts/updates denied, unfiltered settings query scoped by RLS, guessed order ID denied, router reached distinct database names. Shared context could not read an enterprise-only order. Existing tests validate no staging access, no truncate and no schema creation.

Live Neon branches migrated and catalog verified: 11 enabled/forced RLS tables on both, new connector NOBYPASSRLS, old connector NOLOGIN, empty tenant sees zero orders, fixture sees 48. Both new Hyperdrive configurations were created successfully by the learner from the local CLI with private passwords and query caching disabled. Cloudflare D1 and KV provisioned, Worker deployed with both independent Hyperdrive bindings. Live tests passed: a genuine OAuth client authorized a shared admin and an enterprise admin, then the enterprise user reconnected as an ordinary shared member. Their distinct token contexts persisted. Shared settings PKR/1/125; dedicated settings USD/7/500. Member write rejected, both admins could set their own values. New enterprise-only order total PKR 1,300 was inaccessible from both shared identities, and forged orgId rejected. Enterprise count increased to 49; shared remained 48. Membership removal immediately denied the existing shared token with 403 while the dedicated token remained valid. Direct restricted-owner Neon verification confirmed each company lives on its own database, and querying the other company in either database returned zero orders/settings. Learner ChatGPT screenshots show the shared Personal company, successful administrator settings update (verified by a second live read), and enterprise-only order refusal. The learner also reconnected to the fictional enterprise as an ordinary member, saw the 49 enterprise orders (including the previously refused order), then received the expected 403 for an attempted settings change; a separate live read verified threshold 500 remained unchanged.

For this demo, the invitation acceptance endpoint requires a signed-in user with established verified email (matching invitation). The Worker sends no email and does not auto-verify newly created accounts; operator-provisioned fictional accounts can be used in controlled integration tests. Real deployment requires a trusted email verification or identity-provider flow.
