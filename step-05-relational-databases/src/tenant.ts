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

export function isCompanyAdmin(principal: Principal): boolean {
	// Better Auth supports multiple roles as comma-separated strings. Owners also have admin rights.
	return principal.role.split(",").map((role) => role.trim()).some((role) => role === "admin" || role === "owner");
}
