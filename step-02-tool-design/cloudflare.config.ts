import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-02",
		compatibilityDate: "2026-12-21",
		entrypoint,
		// Uses the local KV simulation by default; remote dev is not enabled.
		env: {
			NOTES: bindings.kv({ id: "198bd1d7e7664c1fb3bd64c4e4bb05eb" }),
		},
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
	},
});
