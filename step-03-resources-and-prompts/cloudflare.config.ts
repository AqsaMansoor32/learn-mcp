import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-03",
		compatibilityDate: "2026-12-25",
		entrypoint,
		// Remote KV for deployment; local dev and tests still use the local
		// KV simulation because remote bindings are not enabled.
		env: {
			NOTES: bindings.kv({ id: "a9a918f61d8a4da9aec7ad7a7af427a3" }),
		},
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
	},
});
