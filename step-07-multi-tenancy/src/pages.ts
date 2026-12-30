// Same-origin pages. OAuth parameters are not trusted; Better Auth verifies
// the signed query, client registration, PKCE, and redirect URI.
const common = `
const status = document.querySelector("#status");
const params = new URLSearchParams(location.search);
const oauthQuery = (() => {
  if (!params.has("sig")) return "";
  const names = new Set(params.getAll("ba_param"));
  const signed = new URLSearchParams();
  for (const [k,v] of params) if (k === "sig" || k === "ba_param" || names.has(k)) signed.append(k,v);
  return signed.toString();
})();
async function api(path, data) {
  const options = data === undefined ? {} : { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(data) };
  const result = await fetch("/api/auth" + path, options);
  const json = await result.json();
  if (!result.ok || json.error) throw new Error(json.message || json.error_description || "Request failed");
  return json;
}
function next(result) {
  if (result.redirect === true && typeof result.url === "string") {
    // Better Auth returns the validated next URL.
    location.assign(result.url);
  } else { throw new Error("No OAuth continuation was returned"); }
}
const onError = e => { status.textContent = e.message || "Request failed"; };
`;
const login = `
<form id="login">
<label>Email <input name="email" type="email" autocomplete="email" required></label>
<label>Password <input name="password" type="password" autocomplete="current-password" required minlength="12"></label>
<label>Name for new accounts <input name="name" autocomplete="name"></label>
<button value="signin">Sign in</button><button value="signup">Create demo account</button>
</form>
<p>Use a fictional demo account and a unique password, never a reused password.</p>
`;
const loginScript = `
document.querySelector("#login").onsubmit = async e => {
  e.preventDefault(); status.textContent = "Please wait...";
  try {
    const data=Object.fromEntries(new FormData(e.target));
    if(!oauthQuery) throw new Error("Start from your MCP client's Connect button.");
    if(e.submitter.value === "signup"){
      const result=await api("/sign-up/email",{name:data.name || "Demo user",email:data.email,password:data.password,oauth_query:oauthQuery});
      if(result.redirect) return next(result);
    }
    next(await api("/sign-in/email",{email:data.email,password:data.password,oauth_query:oauthQuery}));
  } catch(e){onError(e);}
};
`;
const companies = `
<p>Choose the company whose sales this connector may access.</p>
<div id="companies"></div>
`;
const companyScript = `
(async () => {
  try {
    let companies = await api("/organization/list");
    if(!Array.isArray(companies)) throw new Error("Could not load companies");
    if(companies.length === 0) {
      // Creating a personal company gives a first-time user a private tenant.
      await api("/organization/create",{ name:"Personal company",slug:"personal-"+crypto.randomUUID() });
      companies=await api("/organization/list");
    }
    for(const company of companies){
      const button = document.createElement("button");
      button.textContent = company.name;
      button.onclick = async () => {
        try {
          await api("/organization/set-active",{organizationId:company.id});
          next(await api("/oauth2/continue",{postLogin:true,oauth_query:oauthQuery}));
        } catch(e){onError(e);}
      };
      document.querySelector("#companies").append(button);
    }
  } catch(e){onError(e);}
})();
`;
const consent = `
<p>This client is requesting access to sales in the chosen company. It may read sales, create orders and manage company settings and membership if your current role allows it.</p>
<p id="client"></p><p id="scopes"></p>
<button id="allow">Allow access</button><button id="deny">Deny</button>
`;
const consentScript = `
document.querySelector("#client").textContent="Client: "+(params.get("client_id") || "(unknown)");
document.querySelector("#scopes").textContent="Requested scopes: "+(params.get("scope") || "(default)");
for(const [id,accept] of [["allow",true],["deny",false]]) document.querySelector("#"+id).onclick=async()=>{
  try{next(await api("/oauth2/consent",{accept,oauth_query:oauthQuery}));}catch(e){onError(e);}
};
`;

const invitation = `
<p>Sign in with the exact verified email to which the invitation was issued. No email is sent by Stockroom.</p>
<form id="inviteLogin">
<label>Email <input name="email" type="email" autocomplete="email" required></label>
<label>Password <input name="password" type="password" autocomplete="current-password" required></label>
<button>Sign in</button>
</form>
<form id="acceptInvite">
<label>Invitation code <input name="invitationId" required></label>
<button>Accept invitation</button>
</form>`;
const invitationScript = `
document.querySelector("#inviteLogin").onsubmit=async e=>{
 e.preventDefault();try{await api("/sign-in/email",Object.fromEntries(new FormData(e.target)));status.textContent="Signed in. Enter the invitation code.";}catch(e){onError(e);}
};
document.querySelector("#acceptInvite").onsubmit=async e=>{
 e.preventDefault();try{await api("/organization/accept-invitation",Object.fromEntries(new FormData(e.target)));status.textContent="Invitation accepted. Reconnect your MCP client and choose the company.";}catch(e){onError(e);}
};
`;
export function authPage(path: string): Response | null {
	const pages = {
		"/sign-in": ["Sign in", login, loginScript],
		"/select-company": ["Select company", companies, companyScript],
		"/consent": ["Authorize connector", consent, consentScript],
        "/accept-invitation": ["Accept invitation", invitation, invitationScript],
	} as const;
	if (!(path in pages) || !Object.hasOwn(pages,path)) return null;
	const [title, body, script] = pages[path as keyof typeof pages];
	const nonce = crypto.randomUUID();
	return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | Stockroom</title><style nonce="${nonce}">body{font:16px system-ui;color:#172b4d;background:#eef3f8;margin:0;padding:24px}main{max-width:560px;background:white;margin:8vh auto;padding:28px;border-radius:12px;box-shadow:0 3px 24px #1232}label{display:block;margin:15px 0}input{box-sizing:border-box;display:block;width:100%;padding:10px;border:1px solid #9aa9bb;border-radius:6px}button{padding:10px 14px;margin:8px 8px 8px 0;border:0;border-radius:6px;background:#1d4ed8;color:white;cursor:pointer}#status{white-space:pre-wrap;color:#a12020}</style><main><h1>Stockroom: ${title}</h1>${body}<p id="status" role="status"></p></main><script nonce="${nonce}">${common}${script}</script></html>`, {
		headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`},
	});
}
