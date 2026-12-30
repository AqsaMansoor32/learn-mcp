CREATE TABLE tenants (
 org_id TEXT PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
 tier TEXT NOT NULL CHECK (tier IN ('shared','enterprise')),
 binding_name TEXT NOT NULL CHECK (
 (tier='shared' AND binding_name='HYPERDRIVE') OR
 (tier='enterprise' AND binding_name='ENTERPRISE_HYPERDRIVE'))
);
CREATE UNIQUE INDEX tenants_single_enterprise ON tenants(binding_name) WHERE tier='enterprise';
CREATE UNIQUE INDEX member_unique_company_user ON member("organizationId","userId");
