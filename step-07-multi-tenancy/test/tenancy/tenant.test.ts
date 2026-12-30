import {describe,it,expect} from "vite-plus/test";
import {tenantKey,tenantObjectName,tenantEnvelope,type TenantContext} from "../../src/tenant";
import {routeDatabase} from "../../src/router";
const a:TenantContext={orgId:"orgA",userId:"alice",role:"admin",tier:"shared",bindingName:"HYPERDRIVE"};
const b:TenantContext={orgId:"orgB",userId:"bob",role:"member",tier:"enterprise",bindingName:"ENTERPRISE_HYPERDRIVE"};
describe("tenant keys and router",()=>{
 it("namespaces every storage name and rejects delimiter injection",()=>{
  expect(tenantKey(a,"settings")).toEqual("org:orgA:settings");
  expect(tenantObjectName(a,"notes")).not.toEqual(tenantObjectName(b,"notes"));
  expect(()=>tenantKey(a,"org:orgB:settings")).toThrow();
  expect(()=>tenantKey({...a,orgId:"orgA:orgB"},"settings")).toThrow();
 });
 it("envelopes carry only identity and request ID; not permissions",()=>{
  expect(tenantEnvelope(a,"req-1")).toEqual({orgId:"orgA",userId:"alice",requestId:"req-1"});
 });
 it("selects distinct databases and never falls back",()=>{
  const env={HYPERDRIVE:{connectionString:"postgresql://shared"},ENTERPRISE_HYPERDRIVE:{connectionString:"postgresql://enterprise"}};
  expect(routeDatabase(env,a).url).toEqual("postgresql://shared");
  expect(routeDatabase(env,b).url).toEqual("postgresql://enterprise");
  expect(()=>routeDatabase(env,{...a,bindingName:"ENTERPRISE_HYPERDRIVE"})).toThrow();
 });
});
