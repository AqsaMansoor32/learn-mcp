import { describe, it, expect } from "vitest";
import { noteKey, notePrefix, isCompanyAdmin } from "../src/tenant";

describe("tenant key isolation", () => {
	const alice = { userId: "alice", orgId: "orgA", role: "member" };
	const bob = { userId: "bob", orgId: "orgA", role: "member" };
	const aliceOther = { userId: "alice", orgId: "orgB", role: "admin" };
	it("separates the same note ID for two users and two companies", () => {
		expect(new Set([noteKey(alice, "note1"), noteKey(bob, "note1"), noteKey(aliceOther, "note1")]).size).toBe(3);
		expect(notePrefix(alice)).toBe("org:orgA:user:alice:note:");
	});
	it("rejects identities that could introduce separators", () => {
		expect(() => notePrefix({ ...alice, orgId: "orgA:user:bob" })).toThrow();
	});
	it("permits only admin or owner roles", () => {
		expect(isCompanyAdmin(alice)).toBe(false);
		expect(isCompanyAdmin({ ...alice, role: "admin" })).toBe(true);
		expect(isCompanyAdmin({ ...alice, role: "owner" })).toBe(true);
		expect(isCompanyAdmin({ ...alice, role: "member,admin" })).toBe(true);
		expect(isCompanyAdmin({ ...alice, role: "notadmin" })).toBe(false);
	});
});
