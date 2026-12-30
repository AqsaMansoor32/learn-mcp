import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { requireMcpAuth } from "@better-auth/mcp";
import { createAuth } from "./auth";
import { authPage } from "./pages";
import { findMembership, isCompanyAdmin, type Principal } from "./tenant";

const PROD_ORIGIN = "https://learn-mcp-step-06.aqsa-mansooor001.workers.dev";
const LOCAL_ORIGIN = "http://localhost:5173";

import { forTenant, listOrders, summary, createOrder, checkPeriod, parseCursor, UserError } from "./production";
const period={
 startDate:z.iso.date().default("2026-01-01"),
 endDate:z.iso.date().default("2027-01-01")
};
const id=z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const readOnly={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
function errorResult(message:string){return {content:[{type:"text" as const,text:message}],isError:true};}
function result(value:Record<string,unknown>){return {content:[{type:"text" as const,text:JSON.stringify(value)}],structuredContent:value};}
function safeError(e:unknown){
 if(e instanceof UserError)return errorResult(e.message);
 console.error("Sales database request failed");
 return errorResult("Sales database unavailable or order could not be saved. Check input and retry after verifying whether an order already exists.");
}
const handler=createMcpHandler(({authInfo})=>{
 const principal=authInfo?.extra?.principal as Principal|undefined;
 if(!principal)throw new Error("Verified tenant context required");
 const server=new McpServer({name:"learn-mcp-step-06",version:"1.0.0"});
 const ctx=()=>({url:env.HYPERDRIVE.connectionString,principal});
 server.registerTool("list_orders",{
  title:"List orders",description:"List this company's orders newest date first; filter by date range, customer ID or product ID. Return a bounded page; pass nextCursor unchanged for the next page with the same filters. Dates: start inclusive, end exclusive.",
  inputSchema:z.object({...period,customerId:id.optional(),productId:id.optional(),limit:z.number().int().min(1).max(50).default(10),cursor:z.string().max(512).optional()}).strict(),annotations:readOnly
 },async a=>{try{checkPeriod(a);parseCursor(a.cursor);return result(await forTenant(ctx(),(db,org)=>listOrders(db,org,a)));}catch(e){return safeError(e);}});
 server.registerTool("get_sales_summary",{
  title:"Summarize sales",description:"Return this company's exact historical sales totals and bounded grouped results by month, product or customer. Product and customer results include IDs for order creation. Use 2026 dates for the sample period.",
  inputSchema:z.object({...period,groupBy:z.enum(["month","product","customer"]).default("month"),limit:z.number().int().min(1).max(50).default(12)}).strict(),annotations:readOnly
 },async a=>{try{checkPeriod(a);return result(await forTenant(ctx(),(db,org)=>summary(db,org,a)));}catch(e){return safeError(e);}});
 server.registerTool("create_order",{
  title:"Create a sales order",description:"Record a new fictional order in the signed-in company. Provide a valid customer ID, order date and unique product IDs with quantities. Current catalog prices are determined by the database, never provided by the caller. Ask for confirmation before recording; do not retry blindly.",
  inputSchema:z.object({customerId:id,orderDate:z.iso.date(),items:z.array(z.object({productId:id,quantity:z.number().int().min(1).max(10000)}).strict()).min(1).max(30)}).strict(),
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}
 },async a=>{try{return result(await forTenant(ctx(),(db,org)=>createOrder(db,org,a),true));}catch(e){return safeError(e);}});
 server.registerTool(
		"list_company_members",
		{
			title: "List company members",
			description: "List people in the signed-in company. Administrators only.",
			inputSchema: z.object({}).strict(),
			outputSchema: z.object({ members: z.array(z.object({ userId: z.string(), name: z.string(), role: z.string() }).strict()) }).strict(),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
		},
		async () => {
			if (!isCompanyAdmin(principal)) return errorResult("403 Forbidden: only company administrators can list members.");
			const result = await env.AUTH_DB.prepare('SELECT m."userId", u.name, m.role FROM member m JOIN user u ON u.id = m."userId" WHERE m."organizationId" = ? ORDER BY u.name LIMIT 100')
				.bind(principal.orgId).all<{userId:string;name:string;role:string}>();
			return { content:[{type:"text",text:`Found ${result.results.length} company members.`}], structuredContent:{members:result.results} };
		}
	);
	return server;
}, { corsOptions: false });

const clientOrigins = new Set(["https://chatgpt.com","https://claude.ai", "http://localhost:6274", "http://127.0.0.1:6274"]);

export default {
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const origin = url.origin;
		if (origin !== PROD_ORIGIN && origin !== LOCAL_ORIGIN) return new Response("Invalid host", { status: 400 });
		const browserOrigin = request.headers.get("origin");
		if (url.pathname === "/mcp") {
			const allowedBrowser = !browserOrigin || browserOrigin === origin || clientOrigins.has(browserOrigin);
			if (!allowedBrowser) return new Response("Origin not permitted", {status:403});
			const cors = new Headers();
			if (browserOrigin) {
				cors.set("Access-Control-Allow-Origin", browserOrigin);
				cors.set("Vary","Origin");
				cors.set("Access-Control-Allow-Methods","POST, GET, DELETE, OPTIONS");
				cors.set("Access-Control-Allow-Headers","Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, DPoP, Mcp-Session-Id");
				cors.set("Access-Control-Expose-Headers","WWW-Authenticate, DPoP-Nonce, MCP-Protocol-Version, Mcp-Session-Id");
			}
			if (request.method === "OPTIONS") return new Response(null, {status:204,headers:cors});
			const auth = createAuth(env.AUTH_DB, env.BETTER_AUTH_SECRET, origin);
			const protect = requireMcpAuth(auth, async (req, claims) => {
				const principal = await findMembership(env.AUTH_DB, claims.sub, claims.org_id);
				if (!principal) return new Response(JSON.stringify({error:"forbidden"}), {status:403,headers:{"content-type":"application/json"}});
				return handler.fetch(req, {authInfo:{
					token: req.headers.get("authorization")?.split(" ")[1] ?? "",
					clientId: typeof claims.client_id === "string" ? claims.client_id : "",
					scopes: typeof claims.scope === "string" ? claims.scope.split(" ") : [],
					expiresAt: claims.exp,
					resource: new URL(origin + "/mcp"),
					extra:{principal},
				}});
			}, {resource:origin + "/mcp", challengeScopes:["openid","profile","offline_access","mcp:tools"], requiredScopes:["mcp:tools"]});
			const result = await protect(request);
			const response = new Response(result.body, result);
			cors.forEach((value,key) => response.headers.set(key,value));
			return response;
		}
		if (request.method === "GET") {
			const page = authPage(url.pathname);
			if (page) return page;
		}
		if (url.pathname.startsWith("/api/auth/") || url.pathname.startsWith("/.well-known/")) {
			const auth = createAuth(env.AUTH_DB, env.BETTER_AUTH_SECRET, origin);
			return auth.handler(request);
		}
		return new Response("Stockroom MCP: connect to /mcp", {status:404});
	},
} satisfies ExportedHandler;
