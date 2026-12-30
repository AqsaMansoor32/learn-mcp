// CLI-only schema generation uses the same plugin configuration. No deployed
// database or secret is accessed by the generator.
import { DatabaseSync } from "node:sqlite";
import { createAuth } from "./src/auth";
export const auth = createAuth(new DatabaseSync(":memory:") as unknown as D1Database,
	process.env.BETTER_AUTH_SECRET ?? "", "http://localhost:5173");
