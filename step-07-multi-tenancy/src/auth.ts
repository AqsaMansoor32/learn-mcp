import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { findMembership } from "./tenant";

// Restrict metadata fetches to known public client metadata and signing keys, rather than
// accepting arbitrary URL input from a caller. Older clients may use DCR.
const trustedClientMetadata = new Set(["https://chatgpt.com/oauth/client.json", "https://chatgpt.com/oauth/jwks.json"]);
export function metadataFetcher(fetcher: typeof fetch = fetch) {
	return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		if (!trustedClientMetadata.has(url.href)) throw new Error("Unapproved client metadata URL");
		const response = await fetcher(input, { ...init, redirect: "manual" });
		if ([301, 302, 303, 307, 308].includes(response.status)) throw new Error("Client metadata redirects are forbidden");
		return response; // 304 is valid for cache revalidation.
	};
}
export function createAuth(db: D1Database, secret: string, origin: string) {
	if (typeof secret !== "string" || secret.length < 32) throw new Error("BETTER_AUTH_SECRET must be set");
	const activeMembership = (user: { id: string }, session: Record<string, unknown>) =>
		findMembership(db, user.id, session.activeOrganizationId);
	return betterAuth({
		baseURL: origin,
		basePath: "/api/auth",
		secret,
		database: db,
		trustedOrigins: [origin],
		disabledPaths: ["/token"],
		advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
		emailAndPassword: { enabled: true, minPasswordLength: 12 },
		rateLimit: { enabled: true, storage: "database", window: 60, max: 100 },
		plugins: [
			jwt({ disableSettingJwtHeader: true }),
			organization({ creatorRole: "admin", allowUserToCreateOrganization: true, requireEmailVerificationOnInvitation: true }),
			mcp({
				loginPage: "/sign-in",
				consentPage: "/consent",
				resource: origin + "/mcp",
				scopes: ["openid", "profile", "email", "offline_access", "mcp:tools"],
				allowDynamicClientRegistration: true,
				allowUnauthenticatedClientRegistration: true,
				clientRegistrationDefaultApplicationType: "infer",
				clientRegistrationDefaultScopes: ["openid", "profile", "email", "offline_access", "mcp:tools"],
				refreshTokenReuseInterval: 0,
				accessTokenExpiresIn: 600,
				postLogin: {
					page: "/select-company",
					shouldRedirect: async ({ user, session, isContinuation }) =>
						!isContinuation || (await activeMembership(user, session)) === null,
					consentReferenceId: async ({ user, session }) => {
						const principal = await activeMembership(user, session);
						if (!principal) throw new Error("Choose a company you belong to");
						return principal.orgId;
					},
				},
				customAccessTokenClaims: async ({ user, referenceId }) => {
					const principal = await findMembership(db, user?.id, referenceId);
					if (!principal) throw new Error("Valid company membership required");
					return { org_id: principal.orgId };
				},
			}),
			cimd({ fetchClientMetadataResource: metadataFetcher(), metadataProfile: "mcp-2026-07-28" }),
		],
	});
}
