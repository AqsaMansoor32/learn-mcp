import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-07",
		compatibilityDate: "2026-12-30",
		compatibilityFlags: ["nodejs_compat"],
		entrypoint,
		env: {
			HYPERDRIVE: bindings.hyperdrive({ id: "ae716888eca84013b40b55a10a299332", ...(process.env.STOCKROOM_DEV_DATABASE_URL ? {dev:{connectionString:process.env.STOCKROOM_DEV_DATABASE_URL}} : {}) }),
			ENTERPRISE_HYPERDRIVE: bindings.hyperdrive({ id: "2d08b0397c584650872d48f28e99d5f5", ...(process.env.ENTERPRISE_DEV_DATABASE_URL ? {dev:{connectionString:process.env.ENTERPRISE_DEV_DATABASE_URL}} : {}) }),
			SETTINGS: bindings.kv({ id: "32d260209379497a8eadcb6cd76e60fc" }),
			AUTH_DB: bindings.d1({ id: "fb1f6f7d-3a42-4a99-bba9-67739d32d3d1", name: "learn-mcp-step-07-auth" }),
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
