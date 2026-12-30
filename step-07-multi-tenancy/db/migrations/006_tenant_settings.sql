-- Keep historical migration checksums identical. Transfer this branch's runtime ownership to new roles.
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step07_owner') THEN
  CREATE ROLE stockroom_step07_owner NOLOGIN NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step07_connector') THEN
  CREATE ROLE stockroom_step07_connector LOGIN NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('stockroom_step07_owner','stockroom_step07_connector') AND (rolbypassrls OR rolsuper OR rolcreaterole OR rolcreatedb)) THEN
  RAISE EXCEPTION 'Unsafe role';
 END IF;
END $$;
GRANT stockroom_step07_owner TO CURRENT_USER;
GRANT USAGE, CREATE ON SCHEMA public,staging TO stockroom_step07_owner;
GRANT USAGE ON SCHEMA public TO stockroom_step07_connector;
REVOKE ALL ON ALL TABLES IN SCHEMA public,staging FROM stockroom_step06_connector;
REVOKE ALL ON SCHEMA public,staging FROM stockroom_step06_connector;
ALTER ROLE stockroom_step06_connector NOLOGIN;
CREATE TABLE company_settings (
 org_id text PRIMARY KEY,
 currency text NOT NULL CHECK(currency IN ('PKR','USD','EUR','GBP','SAR','AED')),
 fiscal_year_start integer NOT NULL CHECK(fiscal_year_start BETWEEN 1 AND 12),
 sales_threshold numeric(14,2) NOT NULL CHECK(sales_threshold>=0)
);
DO $$
DECLARE t record;
BEGIN
 FOR t IN SELECT n.nspname AS s,c.relname AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE c.relkind='r' AND ((n.nspname='public' AND c.relname IN ('customers','categories','products','orders','order_items','company_settings')) OR n.nspname='staging')
 LOOP
 EXECUTE format('ALTER TABLE %I.%I OWNER TO stockroom_step07_owner',t.s,t.n);
 EXECUTE format('REVOKE TRUNCATE ON TABLE %I.%I FROM stockroom_step07_owner',t.s,t.n);
 END LOOP;
END $$;
ALTER TABLE company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON company_settings FOR ALL TO PUBLIC USING (org_id=current_setting('app.tenant_id',true)) WITH CHECK (org_id=current_setting('app.tenant_id',true));
REVOKE ALL ON company_settings FROM PUBLIC;
GRANT SELECT ON customers,categories,products,orders,order_items,company_settings TO stockroom_step07_connector;
GRANT INSERT ON orders,order_items,company_settings TO stockroom_step07_connector;
GRANT UPDATE(currency,fiscal_year_start,sales_threshold) ON company_settings TO stockroom_step07_connector;
REVOKE ALL ON SCHEMA staging FROM PUBLIC,stockroom_step07_connector;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public,staging FROM PUBLIC,stockroom_step07_connector;
ALTER DEFAULT PRIVILEGES FOR ROLE stockroom_step07_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
