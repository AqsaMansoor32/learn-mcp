-- The bootstrap migration uses the branch's administrative connection.
-- Normal runtime must never use it. SQL-created roles do not join neon_superuser.
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step06_owner') THEN
   CREATE ROLE stockroom_step06_owner NOLOGIN NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step06_connector') THEN
   CREATE ROLE stockroom_step06_connector LOGIN NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('stockroom_step06_owner','stockroom_step06_connector') AND (rolbypassrls OR rolsuper OR rolcreaterole OR rolcreatedb)) THEN
   RAISE EXCEPTION 'Unsafe role';
 END IF;
END $$;
GRANT stockroom_step06_owner TO CURRENT_USER;
GRANT USAGE, CREATE ON SCHEMA public, staging TO stockroom_step06_owner;
GRANT USAGE ON SCHEMA public TO stockroom_step06_connector;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
-- All ten business tables, including historical normalization evidence.
DO $$
DECLARE t record;
BEGIN
 FOR t IN SELECT n.nspname AS s,c.relname AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE c.relkind='r' AND ((n.nspname='public' AND c.relname IN ('customers','categories','products','orders','order_items')) OR n.nspname='staging')
 LOOP
  EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',t.s,t.n);
  EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY',t.s,t.n);
  EXECUTE format('CREATE POLICY company_rows ON %I.%I FOR ALL TO PUBLIC USING (org_id=current_setting(''app.tenant_id'',true)) WITH CHECK (org_id=current_setting(''app.tenant_id'',true))',t.s,t.n);
  EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM PUBLIC',t.s,t.n);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='stockroom_step05_reader') THEN
   EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM stockroom_step05_reader',t.s,t.n);
  END IF;
  EXECUTE format('ALTER TABLE %I.%I OWNER TO stockroom_step06_owner',t.s,t.n);
  EXECUTE format('REVOKE TRUNCATE ON TABLE %I.%I FROM stockroom_step06_owner',t.s,t.n);
 END LOOP;
END $$;
REVOKE ALL ON SCHEMA staging FROM PUBLIC,stockroom_step06_connector;
REVOKE ALL ON ALL TABLES IN SCHEMA staging FROM stockroom_step06_connector;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM stockroom_step06_connector;
GRANT SELECT ON customers,categories,products,orders,order_items TO stockroom_step06_connector;
GRANT INSERT ON orders,order_items TO stockroom_step06_connector;
REVOKE TRUNCATE ON customers,categories,products,orders,order_items FROM stockroom_step06_connector;
-- No SECURITY DEFINER or materialized view is exposed. Restrict user-defined function execution.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public,staging FROM PUBLIC,stockroom_step06_connector;
ALTER DEFAULT PRIVILEGES FOR ROLE stockroom_step06_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
CREATE INDEX IF NOT EXISTS orders_company_page ON orders(org_id,order_date DESC,order_id DESC);
