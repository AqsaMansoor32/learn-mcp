import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";
import { randomBytes } from "node:crypto";

// Always use an ephemeral secret with the isolated local test bindings.
process.env.STOCKROOM_DEV_DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
process.env.ENTERPRISE_DEV_DATABASE_URL = "postgresql://test:test@127.0.0.1:5433/test";
process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64url");

export default defineConfig({
	plugins: [cloudflareTest({ config: true })],
	resolve: { alias: [{ find: /^zod\/v4$/, replacement: "zod" }] },
});
