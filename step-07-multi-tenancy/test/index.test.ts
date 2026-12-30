import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import tenantsSchema from "../migrations/0002_tenants.sql?raw";
import schema from "../migrations/0001_auth.sql?raw";
import { metadataFetcher } from "../src/auth";

const origin = "https://learn-mcp-step-07.aqsa-mansooor001.workers.dev";
const resource = origin + "/mcp";
const redirectUri = "http://127.0.0.1:9876/callback";
const scopes = "openid profile offline_access mcp:tools";
let alice: {userId:string;cookie:string;orgId:string;token:string};
let bob: typeof alice;
let carol: typeof alice;

let requestNo=0;
function request(path:string, init:RequestInit={}) {
	const headers = new Headers(init.headers);
	headers.set("cf-connecting-ip","192.0.2."+String(++requestNo%250+1));
	headers.set("host", new URL(origin).host);
	return exports.default.fetch(new Request(origin+path,{redirect:"manual",...init,headers}));
}
async function post(path:string,data:unknown,cookie?:string) {
	return request("/api/auth"+path,{method:"POST",headers:{"content-type":"application/json",origin, ...(cookie?{cookie}:{})},body:JSON.stringify(data)});
}
async function okJson(res:Response):Promise<any> {
	const body=await res.text();
	expect(res.ok,body).toBe(true);
	return JSON.parse(body);
}
function cookieOf(response:Response) {
	return response.headers.getSetCookie().map(c=>c.split(";")[0]).join("; ");
}
function redirectOf(response:Response,body?:any):string {
	const target=response.headers.get("location")??body?.url??body?.redirect_uri;
	if (!target) throw new Error("Missing OAuth redirect: "+JSON.stringify(body));
	return new URL(target,origin).href;
}
async function signUp(name:string) {
	const res=await post("/sign-up/email",{name,email:name.toLowerCase()+"@example.test",password:"test-only-unique-password"});
	const cookie=cookieOf(res);
	const json=await okJson(res);
	expect(cookie).toBeTruthy();
	return {userId:json.user.id as string,cookie};
}
async function createOrg(cookie:string) {
	const result=await okJson(await post("/organization/create",{name:"Test company",slug:"test-"+crypto.randomUUID()},cookie));
	return result.id as string;
}
async function setActive(cookie:string,orgId:string) {
	await okJson(await post("/organization/set-active",{organizationId:orgId},cookie));
}
async function authorize(cookie:string,orgId:string) {
	const registration=await okJson(await post("/oauth2/register",{
		client_name:"Integration test",redirect_uris:[redirectUri],grant_types:["authorization_code","refresh_token"],
		response_types:["code"],token_endpoint_auth_method:"none",application_type:"native",scope:scopes
	}));
	const clientId=registration.client_id;
	const verifier="integration-test-pkce-verifier-longer-than-43-characters";
	const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier)));
	const challenge=btoa(String.fromCharCode(...bytes)).replace(/=+$/,"").replace(/\+/g,"-").replace(/\//g,"_");
	const params=new URLSearchParams({client_id:clientId,response_type:"code",redirect_uri:redirectUri,scope:scopes,state:"test-state",code_challenge:challenge,code_challenge_method:"S256",resource});
	let response=await request("/api/auth/oauth2/authorize?"+params,{headers:{cookie}});
	let url=new URL(redirectOf(response, response.headers.get("location") ? undefined : await okJson(response)));
	expect(url.pathname).toBe("/select-company");
	await setActive(cookie,orgId);
	response=await post("/oauth2/continue",{postLogin:true,oauth_query:url.search.slice(1)},cookie);
	url=new URL(redirectOf(response,await okJson(response)));
	expect(url.pathname).toBe("/consent");
	response=await post("/oauth2/consent",{accept:true,oauth_query:url.search.slice(1)},cookie);
	url=new URL(redirectOf(response,await okJson(response)));
	expect(url.origin+url.pathname).toBe(redirectUri);
	expect(url.searchParams.get("state")).toBe("test-state");
	const code=url.searchParams.get("code");
	expect(code).toBeTruthy();
	const token=await okJson(await request("/api/auth/oauth2/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:clientId,grant_type:"authorization_code",code:code!,redirect_uri:redirectUri,code_verifier:verifier,resource})}));
	expect(token.access_token).toBeTruthy();
	return token.access_token as string;
}
async function mcp(method:string,params:Record<string,unknown>,token?:string) {
	const headers:Record<string,string>={"content-type":"application/json",accept:"application/json, text/event-stream","MCP-Protocol-Version":"2025-11-25"};
	if(token)headers.authorization="Bearer "+token;
	const response=await request("/mcp",{method:"POST",headers,body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
	const raw=await response.text();
	const data=raw.startsWith("event:")||raw.startsWith("data:")?raw.split("\n").find(l=>l.startsWith("data: "))?.slice(6):raw;
	return {response,json:data?JSON.parse(data):null};
}
const tool=(name:string,args:Record<string,unknown>,token:string)=>mcp("tools/call",{name,arguments:args},token);

beforeAll(async()=>{
	// Generated SQL is applied only to the isolated local test D1 instance.
	const statements=(schema+";"+tenantsSchema).split(";").map(s=>s.trim()).filter(Boolean);
	await env.AUTH_DB.batch(statements.map(s=>env.AUTH_DB.prepare(s)));
	const a=await signUp("Alice");
	const orgId=await createOrg(a.cookie);
	alice={...a,orgId,token:await authorize(a.cookie,orgId)};
	const b=await signUp("Bob");
	// Test fixture only: represent a member who has accepted a company invitation.
	await env.AUTH_DB.prepare('INSERT INTO member (id,"organizationId","userId",role,"createdAt") VALUES (?,?,?,?,?)')
		.bind(crypto.randomUUID(),orgId,b.userId,"member",new Date().toISOString()).run();
	bob={...b,orgId,token:await authorize(b.cookie,orgId)};
	const c=await signUp("Carol");
	const otherOrgId=await createOrg(c.cookie);
	await env.AUTH_DB.prepare("INSERT INTO tenants(org_id,tier,binding_name) VALUES (?,'enterprise','ENTERPRISE_HYPERDRIVE')").bind(otherOrgId).run();
 carol={...c,orgId:otherOrgId,token:await authorize(c.cookie,otherOrgId)};
},60000);

describe("OAuth-protected MCP endpoint",()=>{
	it("rejects unauthenticated and invalid tokens, advertises discovery",async()=>{
		const a=await mcp("tools/list",{});
		expect(a.response.status).toBe(401);
		expect(a.response.headers.get("www-authenticate")).toContain("resource_metadata");
		const invalid=await mcp("tools/list",{},"not-a-valid-token");
		const [h,p,signature]=alice.token.split(".");
		const tampered=[h,p,(signature[0]==="a"?"b":"a")+signature.slice(1)].join(".");
		expect((await mcp("tools/list",{},tampered)).response.status).toBe(401);
		expect(invalid.response.status).toBe(401);
		const discovery=await request("/.well-known/oauth-protected-resource/mcp");
		expect((await okJson(discovery)).resource).toBe(resource);
	});
	it("exposes bounded reads and one transactional write",async()=>{
        const listing=await mcp("tools/list",{},alice.token);
        const tools=listing.json.result.tools;
        expect(tools.map((t:any)=>t.name).sort()).toEqual(["create_order","get_company_settings","get_order","get_sales_summary","invite_member","list_company_members","list_my_companies","list_orders","remove_member","update_company_settings"]);
        expect(tools.find((t:any)=>t.name==="create_order").annotations.readOnlyHint).toBe(false);
        expect(tools.find((t:any)=>t.name==="create_order").annotations.idempotentHint).toBe(false);
        expect(tools.filter((t:any)=>!["create_order","update_company_settings","invite_member","remove_member"].includes(t.name)).every((t:any)=>t.annotations.readOnlyHint)).toBe(true);
    });
	it("does not let tenants access another settings key, resource, prompt, or member-only write",async()=>{
    await env.SETTINGS.put("org:"+alice.orgId+":settings",JSON.stringify({currency:"PKR",fiscalYearStart:1,salesThreshold:100}));
    await env.SETTINGS.put("org:"+carol.orgId+":settings",JSON.stringify({currency:"USD",fiscalYearStart:7,salesThreshold:500}));
    expect((await tool("get_company_settings",{},alice.token)).json.result.structuredContent.salesThreshold).toBe(100);
    expect((await tool("get_company_settings",{},carol.token)).json.result.structuredContent.salesThreshold).toBe(500);
    expect((await tool("get_company_settings",{key:"org:"+carol.orgId+":settings"},alice.token)).json.result.isError).toBe(true);
    expect((await tool("update_company_settings",{currency:"PKR",fiscalYearStart:1,salesThreshold:10},bob.token)).json.result.isError).toBe(true);
    const guessed=await mcp("resources/read",{uri:"note://"+carol.orgId+"/private"},alice.token);
    expect(guessed.json.error||guessed.json.result?.isError).toBeTruthy();
    const prompt=await mcp("prompts/get",{name:"summarize_notes",arguments:{orgId:carol.orgId}},alice.token);
    expect(prompt.json.error||prompt.json.result?.isError).toBeTruthy();
    const wrong=await post("/organization/set-active",{organizationId:carol.orgId},bob.cookie);
    expect(wrong.ok).toBe(false);
 });
 it("invites only a verified recipient, supports two company tokens and removes membership",async()=>{
    const d=await signUp("Dora");
    expect((await tool("invite_member",{email:"dora@example.test"},bob.token)).json.result.isError).toBe(true);
    const invited=await tool("invite_member",{email:"dora@example.test"},alice.token);
    expect(invited.json.result.isError,JSON.stringify(invited.json)).not.toBe(true);
    const code=invited.json.result.structuredContent.invitationId;
    expect(code).toBeTruthy();
    expect((await post("/organization/accept-invitation",{invitationId:code},carol.cookie)).ok).toBe(false);
    expect((await post("/organization/accept-invitation",{invitationId:code},d.cookie)).ok).toBe(false);
    // Explicit fictional test fixture, not a production email-verification bypass.
    await env.AUTH_DB.prepare('UPDATE user SET "emailVerified"=1 WHERE id=?').bind(d.userId).run();
    await okJson(await post("/organization/accept-invitation",{invitationId:code},d.cookie));
    const dedicatedInvite=await tool("invite_member",{email:"dora@example.test"},carol.token);
    await okJson(await post("/organization/accept-invitation",{invitationId:dedicatedInvite.json.result.structuredContent.invitationId},d.cookie));
    const sharedToken=await authorize(d.cookie,alice.orgId);
    const dedicatedToken=await authorize(d.cookie,carol.orgId);
    expect((await tool("get_company_settings",{},sharedToken)).json.result.structuredContent.salesThreshold).toBe(100);
    expect((await tool("get_company_settings",{},dedicatedToken)).json.result.structuredContent.salesThreshold).toBe(500);
    expect((await tool("list_my_companies",{},dedicatedToken)).json.result.structuredContent.companies).toHaveLength(2);
    expect((await tool("remove_member",{email:"dora@example.test"},bob.token)).json.result.isError).toBe(true);
    expect((await tool("remove_member",{email:"dora@example.test"},alice.token)).json.result.structuredContent.removed).toBe(true);
    expect((await mcp("tools/list",{},sharedToken)).response.status).toBe(403);
    expect((await mcp("tools/list",{},dedicatedToken)).response.status).toBe(200);
    expect((await tool("remove_member",{email:"dora@example.test"},carol.token)).json.result.structuredContent.removed).toBe(true);
    expect((await mcp("tools/list",{},dedicatedToken)).response.status).toBe(403);
 },60000);
 it("uses current company membership roles for the admin tool",async()=>{
		expect((await tool("list_company_members",{},bob.token)).json.result.isError).toBe(true);
		expect((await tool("list_company_members",{},alice.token)).json.result.structuredContent.members).toHaveLength(2);
		expect((await tool("list_company_members",{},carol.token)).json.result.structuredContent.members).toHaveLength(1);
		await env.AUTH_DB.prepare('UPDATE member SET role=? WHERE "userId"=? AND "organizationId"=?')
			.bind("member",alice.userId,alice.orgId).run();
		expect((await tool("list_company_members",{},alice.token)).json.result.isError).toBe(true);
    expect((await tool("update_company_settings",{currency:"PKR",fiscalYearStart:1,salesThreshold:10},alice.token)).json.result.isError).toBe(true);
	});
	it("rejects a token after membership is removed",async()=>{
		await env.AUTH_DB.prepare('DELETE FROM member WHERE "userId"=? AND "organizationId"=?').bind(bob.userId,bob.orgId).run();
		expect((await mcp("tools/list",{},bob.token)).response.status).toBe(403);
	});
	it("supports modern MCP, rejects caller-supplied tenant identity",async()=>{
		const params={_meta:{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}};
		const r=await request("/mcp",{method:"POST",headers:{"content-type":"application/json",accept:"application/json, text/event-stream","MCP-Protocol-Version":"2026-07-28","Mcp-Method":"tools/list",authorization:"Bearer "+carol.token},body:JSON.stringify({jsonrpc:"2.0",id:5,method:"tools/list",params})});
		expect(r.status).toBe(200);
		const data=await r.json() as any;
		expect(data.result.tools.some((t:any)=>t.name==="list_company_members")).toBe(true);
		const forged=await tool("get_sales_summary",{groupBy:"month",orgId:alice.orgId},carol.token);
        expect(forged.json.result.isError).toBe(true);
        const sql=await tool("get_sales_summary",{groupBy:"SELECT * FROM orders"},carol.token);
        expect(sql.json.result.isError).toBe(true);
        const date=await tool("get_sales_summary",{groupBy:"month",startDate:"2027-01-01",endDate:"2026-01-01"},carol.token);
        expect(date.json.result.isError).toBe(true);
        const forgedPrice=await tool("create_order",{customerId:"C01",orderDate:"2026-12-30",items:[{productId:"P01",quantity:1,unitPrice:1}]},carol.token);
        expect(forgedPrice.json.result.isError).toBe(true);
        const badQty=await tool("create_order",{customerId:"C01",orderDate:"2026-12-30",items:[{productId:"P01",quantity:0}]},carol.token);
        expect(badQty.json.result.isError).toBe(true);
	});
	it("rejects untrusted browser origins",async()=>{
		const r=await request("/mcp",{method:"OPTIONS",headers:{origin:"https://evil.example"}});
		expect(r.status).toBe(403);
	});
});

describe("CIMD restricted fetch",()=>{
	it.each([301,302,303,307,308])("rejects %s redirects",async(status)=>{
		const fake=(async()=>new Response(null,{status})) as typeof fetch;
		await expect(metadataFetcher(fake)("https://chatgpt.com/oauth/client.json")).rejects.toThrow("redirect");
	});
	it("accepts 304 and rejects an unknown metadata host",async()=>{
		const fake=(async()=>new Response(null,{status:304})) as typeof fetch;
		expect((await metadataFetcher(fake)("https://chatgpt.com/oauth/client.json")).status).toBe(304);
		expect((await metadataFetcher(fake)("https://chatgpt.com/oauth/jwks.json")).status).toBe(304);
		await expect(metadataFetcher(fake)("https://evil.example/client.json")).rejects.toThrow("Unapproved");
	});
});
