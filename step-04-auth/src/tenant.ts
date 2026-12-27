// The verified token selects the company. D1 membership supplies the current role.
const SAFE_ID = /^[a-zA-Z0-9_-]{1,128}$/;
export type Principal = Readonly<{ userId: string; orgId: string; role: string }>;

export async function findMembership(db: D1Database, userId: unknown, orgId: unknown): Promise<Principal | null> {
	if (typeof userId !== "string" || typeof orgId !== "string" || !SAFE_ID.test(userId) || !SAFE_ID.test(orgId)) return null;
	const row = await db.prepare('SELECT role FROM member WHERE "userId" = ? AND "organizationId" = ?')
		.bind(userId, orgId).first<{ role: string }>();
	if (!row || typeof row.role !== "string") return null;
	return Object.freeze({ userId, orgId, role: row.role });
}

// No public method accepts a tenant prefix from tool arguments.
export function notePrefix(principal: Principal): string {
	if (!SAFE_ID.test(principal.userId) || !SAFE_ID.test(principal.orgId)) {
		throw new Error("Invalid verified tenant identity");
	}
	return `org:${principal.orgId}:user:${principal.userId}:note:`;
}

export function noteKey(principal: Principal, id: string): string {
	return notePrefix(principal) + id;
}

export function isCompanyAdmin(principal: Principal): boolean {
	// Better Auth supports multiple roles as comma-separated strings. Owners also have admin rights.
	return principal.role.split(",").map((role) => role.trim()).some((role) => role === "admin" || role === "owner");
}
