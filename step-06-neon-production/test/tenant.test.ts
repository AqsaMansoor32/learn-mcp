import { describe, it, expect } from "vitest";
import { isCompanyAdmin } from "../src/tenant";

describe("tenant key isolation", () => {
	const alice = { userId: "alice", orgId: "orgA", role: "member" };
	it("permits only admin or owner roles", () => {
		expect(isCompanyAdmin(alice)).toBe(false);
		expect(isCompanyAdmin({ ...alice, role: "admin" })).toBe(true);
		expect(isCompanyAdmin({ ...alice, role: "owner" })).toBe(true);
		expect(isCompanyAdmin({ ...alice, role: "member,admin" })).toBe(true);
		expect(isCompanyAdmin({ ...alice, role: "notadmin" })).toBe(false);
	});
});
