import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-06",
		compatibilityDate: "2026-12-30",
		compatibilityFlags: ["nodejs_compat"],
		entrypoint,
		env: {
			HYPERDRIVE: bindings.hyperdrive({ id: "766f033fcae34a2fbea2b981a9efb503", ...(process.env.STOCKROOM_DEV_DATABASE_URL ? {dev:{connectionString:process.env.STOCKROOM_DEV_DATABASE_URL}} : {}) }),
			AUTH_DB: bindings.d1({ id: "ce4caa66-16fd-40a9-bea2-bc14f586f877", name: "learn-mcp-step-06-auth" }),
			BETTER_AUTH_SECRET: bindings.secret(),
		},
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
	},
});
