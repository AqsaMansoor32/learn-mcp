import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-05",
		compatibilityDate: "2026-12-29",
		compatibilityFlags: ["nodejs_compat"],
		entrypoint,
		env: {
			DATABASE_URL: bindings.secret(),
			AUTH_DB: bindings.d1({ id: "45db2e72-357e-44f9-aeb1-4cb092ce78ed", name: "learn-mcp-step-05-auth" }),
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
