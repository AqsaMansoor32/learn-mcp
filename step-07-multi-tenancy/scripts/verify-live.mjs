// Fictional fixture harness for deployed Step 07; setup creates two demo accounts.
// Operator provisions the dedicated tier, adds enterprise user as shared member, and seeds both known IDs before test.
// Use only the isolated course deployment. Temporary session state remains outside the repository and is removed on success.
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const origin='https://learn-mcp-step-07.aqsa-mansooor001.workers.dev';
const resource=origin+'/mcp', redirect='http://127.0.0.1:9876/callback', scopes='openid profile offline_access mcp:tools';
const stateFile=join(tmpdir(),'stockroom-step07-fictional-fixture.json');
let requestCount=0;
async function request(path,opts={}){
 const r=await fetch(origin+path,{redirect:'manual',...opts,headers:{origin,...opts.headers}});
 return r;
}
async function post(path,body,cookie){
 return request('/api/auth'+path,{method:'POST',headers:{'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
}
async function data(r){if(!r.ok)throw Error('Request failed: '+r.status+' '+(await r.text()).slice(0,160));return r.json();}
function cookies(r){return r.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ');}
async function signup(prefix){
 const slug='test07-'+prefix.toLowerCase()+'-'+randomBytes(6).toString('hex');
 const email=slug+'@example.test';
 const r=await post('/sign-up/email',{name:'Fictional Step07 '+prefix,email,password:randomBytes(22).toString('base64url')});
 const cookie=cookies(r);const j=await data(r);assert.ok(cookie&&j.user.id);
 const org=await data(await post('/organization/create',{name:'Fictional Step07 '+prefix+' Company',slug},cookie));
 return {userId:j.user.id,orgId:org.id,cookie,email};
}
async function authorize(u,orgId){
 const reg=await data(await post('/oauth2/register',{client_name:'Step07 independent test',redirect_uris:[redirect],grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none',application_type:'native',scope:scopes}));
 const verifier=randomBytes(42).toString('base64url'), challenge=createHash('sha256').update(verifier).digest('base64url'), st=randomUUID();
 const p=new URLSearchParams({client_id:reg.client_id,response_type:'code',redirect_uri:redirect,scope:scopes,state:st,code_challenge:challenge,code_challenge_method:'S256',resource});
 let r=await request('/api/auth/oauth2/authorize?'+p,{headers:{cookie:u.cookie}});
 const redirectOf=async r=>new URL(r.headers.get('location')||(await data(r)).url,origin);
 let url=await redirectOf(r);assert.equal(url.pathname,'/select-company');
 await data(await post('/organization/set-active',{organizationId:orgId},u.cookie));
 r=await post('/oauth2/continue',{postLogin:true,oauth_query:url.search.slice(1)},u.cookie);
 url=await redirectOf(r);assert.equal(url.pathname,'/consent');
 r=await post('/oauth2/consent',{accept:true,oauth_query:url.search.slice(1)},u.cookie);
 url=await redirectOf(r);assert.equal(url.origin+url.pathname,redirect);assert.equal(url.searchParams.get('state'),st);
 const code=url.searchParams.get('code');assert.ok(code);
 const token=await data(await request('/api/auth/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:reg.client_id,grant_type:'authorization_code',code,redirect_uri:redirect,code_verifier:verifier,resource})}));
 assert.ok(token.access_token);return token.access_token;
}
async function mcp(token,method,params={}){
 const r=await request('/mcp',{method:'POST',headers:{'authorization':'Bearer '+token,'content-type':'application/json','accept':'application/json, text/event-stream','MCP-Protocol-Version':'2025-11-25'},body:JSON.stringify({jsonrpc:'2.0',id:++requestCount,method,params})});
 const raw=await r.text();
 const text=raw.startsWith('event:')||raw.startsWith('data:')?raw.split('\n').find(l=>l.startsWith('data: '))?.slice(6):raw;
 return {status:r.status,json:JSON.parse(text||'null')};
}
const call=(t,name,args={})=>mcp(t,'tools/call',{name,arguments:args});
function success(r){assert.equal(r.status,200);assert.ok(r.json.result&&!r.json.result.isError,JSON.stringify(r.json).slice(0,240));return r.json.result.structuredContent;}
function fail(r){assert.ok(r.status===403||r.json.error||r.json.result?.isError);}
if(process.argv[2]==='setup'){
 if(fs.existsSync(stateFile))throw Error('Fixture already exists. Do not repeat setup.');
 const a=await signup('Shared'), b=await signup('Enterprise');
 fs.writeFileSync(stateFile,JSON.stringify({a,b}),{mode:0o600});
 console.log(JSON.stringify({sharedOrg:a.orgId,enterpriseOrg:b.orgId,enterpriseUser:b.userId,sharedUser:a.userId},null,2));
}else if(process.argv[2]==='test'){
 const {a,b}=JSON.parse(fs.readFileSync(stateFile,'utf8'));
 const ta=await authorize(a,a.orgId), tb=await authorize(b,b.orgId), tm=await authorize(b,a.orgId);
 const tools=await mcp(ta,'tools/list');
 assert.equal(tools.json.result.tools.length,10);
 const aa=success(await call(ta,'get_sales_summary',{groupBy:'month'})),bb=success(await call(tb,'get_sales_summary',{groupBy:'month'}));
 assert.equal(aa.totals.orders,48);assert.equal(bb.totals.orders,48);
 console.log('PASS shared and enterprise sales: 48 fictional orders each');
 const before=success(await call(tm,'list_my_companies'));assert.equal(before.companies.length,2);assert.equal(before.companies.filter(c=>c.active)[0].name,'Fictional Step07 Shared Company');
 fail(await call(tm,'update_company_settings',{currency:'PKR',fiscalYearStart:1,salesThreshold:10}));
 success(await call(ta,'update_company_settings',{currency:'PKR',fiscalYearStart:1,salesThreshold:125}));
 success(await call(tb,'update_company_settings',{currency:'USD',fiscalYearStart:7,salesThreshold:500}));
 assert.equal(success(await call(tm,'get_company_settings')).salesThreshold,125);
 assert.equal(success(await call(tb,'get_company_settings')).salesThreshold,500);
 console.log('PASS member write denied, admins changed own settings, same user tokens bound to different companies');
 const order=success(await call(tb,'create_order',{customerId:'C01',orderDate:'2026-12-30',items:[{productId:'P01',quantity:2}]}));
 assert.equal(order.total,'1300.00');
 assert.equal(success(await call(tb,'get_order',{orderId:order.orderId})).order.order_id,order.orderId);
 fail(await call(ta,'get_order',{orderId:order.orderId}));
 fail(await call(tm,'get_order',{orderId:order.orderId}));
 fail(await call(ta,'get_sales_summary',{orgId:b.orgId}));
 assert.equal(success(await call(tb,'get_sales_summary',{groupBy:'month'})).totals.orders,49);
 assert.equal(success(await call(ta,'get_sales_summary',{groupBy:'month'})).totals.orders,48);
 console.log('PASS dedicated-only order, cross-company lookup and forged tenant refused; totals remain 48 versus 49');
 fail(await call(tm,'remove_member',{email:a.email}));
 success(await call(ta,'remove_member',{email:b.email}));
 assert.equal((await mcp(tm,'tools/list')).status,403);
 assert.equal((await mcp(tb,'tools/list')).status,200);
 console.log('PASS membership removal immediately revoked shared token, enterprise token still valid');
 fs.unlinkSync(stateFile);
 console.log('ALL LIVE CHECKS PASSED');
}
