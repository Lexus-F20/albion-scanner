import test from "node:test";
import assert from "node:assert/strict";
import {handleAndroid, handleDesktop, DESKTOP_ORIGIN, DESKTOP_LATEST} from "../worker/desktop.js";
const version = DESKTOP_LATEST;
const hash = async input => Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(input))).toString("hex");
const proof = "27".repeat(32), sid = "a".repeat(64), cookie = "__Host-albion_pb=" + sid;
function setup() {
  const values = new Map(), active = new Set();
  const env = {ACCOUNT_ENABLED:"true",ACCOUNT_PROVIDER:"pocketbase",ACCOUNT_SESSIONS:{
    idFromName: x => x, get: x => ({
      approveDesktop: async (source,owner) => {if(values.has(x) && values.get(x).source !== source) return false; values.set(x,{source,owner});return true},
      desktopGrant: async () => values.get(x) || null, desktopSourceActive: async () => active.has(x),
    }),
  }};
  const call = (path, body, headers = {}, origin = DESKTOP_ORIGIN, platform = "desktop") => {
    const url = new URL("/api/"+platform+"/"+path,origin);
    return (platform === "android" ? handleAndroid : handleDesktop)(new Request(url,body ? {method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(body)} : {}),env,url,
      async request => Response.json({user:request.headers.get("Cookie")===cookie ? {email:"private@example.invalid"} : null}));
  };
  return {call,active,values};
}
test("desktop approval requires website session and digest; status revokes with site logout", async () => {
  const {call,active,values} = setup();
  const challenge = await hash(proof);
  active.add(await hash(sid));
  const ok = {Cookie:cookie,Origin:DESKTOP_ORIGIN,"Sec-Fetch-Site":"same-origin"};
  assert.equal((await call("version")).headers.get("Cache-Control"),"no-store");
  assert.equal((await call("status",{proof,version:1})).status,426);
  assert.equal((await call("approve",{proof:challenge,version},{...ok,Origin:"https://other.invalid"})).status,403);
  assert.equal((await call("approve",{proof:challenge,version},{Origin:DESKTOP_ORIGIN})).status,401);
  assert.equal((await call("status",{proof,version},{},"https://preview.invalid")).status,404);
  assert.equal((await (await call("status",{proof,version})).json()).state,"login");
  assert.equal((await call("approve",{proof:challenge,version},ok)).status,200);
  assert.equal((await (await call("status",{proof:challenge,version})).json()).state,"login");
  const ready = await (await call("status",{proof,version})).json();
  assert.equal(ready.state,"ready");
  assert.match(ready.owner,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify([...values.values(), ready]).includes("private@example.invalid"));
  assert.ok(!JSON.stringify([...values.values(), ready]).includes(sid));
  active.clear();
  assert.equal((await (await call("status",{proof,version})).json()).state,"login");
});

test("Android login is separate from Windows, returns no identity or session credential", async () => {
  const {call,active}=setup();
  const challenge=await hash(proof);
  active.add(await hash(sid));
  const android=(path,body,headers={})=>call(path,body,headers,DESKTOP_ORIGIN,"android");
  assert.equal((await android("approve",{proof:challenge},{Origin:DESKTOP_ORIGIN})).status,401);
  assert.equal((await android("approve",{proof:challenge},{Cookie:cookie,Origin:DESKTOP_ORIGIN})).status,200);
  assert.deepEqual(await (await android("status",{proof})).json(),{state:"ready"});
  assert.deepEqual(await (await android("status",{proof:challenge})).json(),{state:"login"});
  assert.equal((await (await call("status",{proof,version})).json()).state,"login");
  active.clear();
  assert.deepEqual(await (await android("status",{proof})).json(),{state:"login"});
});
