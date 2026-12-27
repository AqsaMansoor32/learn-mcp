import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-04",
		compatibilityDate: "2026-12-27",
		entrypoint,
		env: {
			NOTES: bindings.kv({ id: "dcbe6b601c7a4655ab4647093d7b6167" }),
			AUTH_DB: bindings.d1({ id: "13df667f-6665-4559-8fb6-a6534e47b07c", name: "learn-mcp-step-04-auth" }),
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
