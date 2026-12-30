https://learn-mcp-step-05.aqsa-mansooor001.workers.dev/mcp

# Step 05: Relational databases and normal forms

## Purpose and design
Stockroom now answers sales questions using a fictional year of 2026 sales in Postgres. Its sign-in and company memberships remain in a **new** D1 database. Step 04 and its KV notes are not changed. Step 05 has no KV binding. The Worker authenticates each request and gets org_id only from its verified OAuth token plus D1 membership. Sales tools accept named questions, not SQL, and no user- or company-ID tool inputs. Every join and filter uses the company ID. Row-level security and Hyperdrive arrive in Step 06; this step uses explicit scoped queries and composite foreign keys, with read-only transactions.

## From a spreadsheet to a database
### Flat spreadsheet
Migration 001 generates 48 fictional orders with 96 order lines for four customers and five products. One spreadsheet row combines two product lines using pipe-separated cells, so there are 95 source rows. Customer details, product/category information and prices appear repeatedly.
- **Update anomaly:** North Branch has Karachi in older rows but Lahore in newer rows. Updating just one row leaves conflicting cities. A query counting distinct cities per customer exposes the contradiction.
- **Insert anomaly:** A new customer without an order cannot be represented in the flat table because order_id, order_date and product fields are mandatory. In 3NF, the customer can be inserted independently.
- **Delete anomaly:** Deleting the last flat row for a customer removes their customer details from that sheet; normalized customers remain after order lines are removed.

### 1NF: one value per cell
Migration 002 splits packed product IDs, names, category IDs/names, quantities and prices in parallel, preserving all 96 order lines. Primary key (org_id, order_id, line_no) uniquely identifies each row even if the same product appears more than once.

### 2NF: depend on the whole key
Migration 003 creates orders_2nf, products_2nf and items_2nf. An order's date and customer depend on order_id, not an individual order line. Product name and catalog price depend on product_id, not the sale line. These facts move into separate tables. Quantity and historical sale unit price belong to the particular order line.

### 3NF: no dependency on another non-key column
Migration 004 moves name/email/current city into customers (one row per customer) and category name into categories. Orders now reference the customer, and products reference the category. Latest dated record wins for the deliberately inconsistent city in the fictional fixture; the original sheet remains available for comparison. In a real migration, unresolved contradictions should be reviewed with the data owner rather than automatically guessed.

Copy kept on purpose: order_items.unit_price is the price at the time of sale, distinct from products.catalog_price. Changing today's price must not rewrite yesterday's revenue.

All five normalized tables use org_id in primary keys and in foreign keys; NOT NULL and CHECK constraints reject missing and invalid rows, and unique constraints enforce one email/category name per company.

## ER diagram

```mermaid
erDiagram
  CUSTOMERS ||--o{ ORDERS : places
  CATEGORIES ||--o{ PRODUCTS : groups
  ORDERS ||--o{ ORDER_ITEMS : contains
  PRODUCTS ||--o{ ORDER_ITEMS : sold_as
  CUSTOMERS {
    text org_id PK
    text customer_id PK
    text name
    text email
    text city
  }
  CATEGORIES {
    text org_id PK
    text category_id PK
    text name
  }
  PRODUCTS {
    text org_id PK
    text product_id PK
    text category_id FK
    text name
    numeric catalog_price
  }
  ORDERS {
    text org_id PK
    text order_id PK
    text customer_id FK
    date order_date
  }
  ORDER_ITEMS {
    text org_id PK
    text order_id PK,FK
    int line_no PK
    text product_id FK
    int quantity
    numeric unit_price
  }
```

Every relationship includes org_id as a composite foreign key. This stops an order in one company referencing a customer of another company even when customer IDs coincide.

## How to run
- Create a separate D1 auth database and apply migrations/0001_auth.sql.
- Create a Neon project, branch step-05, and dev branch. Run migrations first on dev. Keep the owner Neon database connection URL and a newly generated Better Auth secret in the ignored .dev.vars; do not commit or share them.
- npm install; npm run typecheck; npm test; npm run test:db; npm run build.
- npm run db:migrate applies numbered SQL in a transaction, records hashes, and will not re-run or silently change an applied migration. Separate dev/production URLs must be selected consciously.
- Once signed in to the Step 05 server and after verifying the user's company ID from D1, npm run db:seed-company -- COMPANY_ID copies only fictional sample data into that company's tables. Never seed a real company's data without authorization.
- Worker uses node-postgres. Every connection has an error handler, a connection timeout, and a read-only transaction with a statement timeout. Credentials are Worker secrets, not source.
- describe_schema explains the five tables and keys; answer_business_question supports ten fixed parameterized queries; compare_designs compares revenue by city using the flat and normalized data and shows the anomalous city values. list_company_members remains admin-only.

## Local verification (29 December 2026)
- Typecheck passed.
- 13/13 Worker tests passed (OAuth auth/discovery, current membership checks, role checks, strict named input schema, no injected tenant IDs / arbitrary SQL, CORS, metadata validation).
- Real PostgreSQL 18.7 temporary cluster: all four numbered migrations applied and repeated safely. 95 flat rows, 96 1NF/3NF lines and 48 orders confirmed. Seed repeat idempotence, all ten actual SQL queries, city conflict, equal total revenue, historical price, different company results, foreign key and CHECK constraints, read-only transaction, flat insert/delete anomalies passed.
- Build passed.
- Neon project `stockroom-mcp` (Free plan, Singapore) was verified, and separate `step-05` and `step-05-dev` branches created. All four migrations ran successfully first on dev, then on the fresh step-05 branch. Both show 48 orders, 96 order lines, and PKR 350,216 total historical revenue. The raw spreadsheet has 95 rows, including one packed row. North Branch had Karachi and Lahore in the flat sheet; the normalized current city is Lahore. The original Neon production branch was untouched.
- Cloudflare Worker `learn-mcp-step-05` deployed after local and remote auth migrations on dedicated D1 `learn-mcp-step-05-auth` (45db2e72-357e-44f9-aeb1-4cb092ce78ed). Version `e53d955d-b7cc-4455-b836-6d438e2f1efb`. The Neon connection uses a dedicated read-only role `stockroom_step05_reader` with SELECT access, not the database owner. Its connection URL and new Better Auth secret are Worker secrets only.
- All ten queries worked on hosted Neon. The live OAuth client authorization-code flow succeeded for two fictional companies. Unauthenticated request returned 401. Seeded company returned 48 orders, 4 customers, 376 units and PKR 350,216.00; a separate unseeded company returned zero orders and revenue. Caller-supplied orgId was rejected. describe_schema described five tables; compare_designs reported North Branch's two cities, with Lahore as the normalized value.
- 30 December 2026: the learner connected the OAuth app Stockroom Sales Step 05 and authorized it. The new demo company initially had zero orders. After verifying the company membership and receiving approval, the fictional fixture was seeded in the dedicated Step 05 Neon branch. The authenticated connector returned 48 orders, 4 customers, 376 units and PKR 350,216.00. The learner separately asked ChatGPT to explain the table relationships and calculate full-year sales; the answer matched the database (see chatgpt.png, which shows actual connector use). Claude custom connectors were previously unavailable on the free plan; no Claude pass is claimed.

## Reflection
- I learned how normalization connects customers, products and orders without repeating the same details.
- Connecting Neon and Cloudflare to the authenticated MCP app was difficult; I verified the company ID and tested the sample data.
- Next, I want to learn how row-level security protects each company’s data inside the database.
