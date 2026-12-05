const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.env.ALBION_TEST_ORIGIN || "http://127.0.0.1:8765";

(async () => {
  const br = await chromium.launch({executablePath:process.env.ALBION_CHROMIUM_PATH});
  try {
    for (const lang of ["ru","en"]) {
      const p = await br.newPage({viewport:{width:320,height:680}});
      const errors = [], external = [];
      p.on("pageerror", e => errors.push(e.message));
      p.on("request", r => { if (!r.url().startsWith(base+"/")) external.push(r.url()); });
      let loginFails = true, calls = 0, alreadySignedIn = false;
      await p.route("**/api/account/session", route => route.fulfill({json:{configured:true,user:alreadySignedIn?{email:"owner@example.invalid"}:null}}));
      await p.route("**/api/account/login", async route => {
        calls++;
        assert.equal(route.request().method(),"POST");
        assert.deepEqual(route.request().postDataJSON(), {email:"owner@example.invalid",password:"browser-fixture"});
        await route.fulfill(loginFails?{status:401,json:{error:"untrusted server text"}}:{json:{ok:true}});
      });
      const proof="a".repeat(64), lite=base+"/account/lite/?lang="+lang;
      await p.goto(lite+"#desktop="+proof+"&v=3&redirect=https://evil.invalid/");
      await p.locator("#submit").isEnabled();
      assert.equal(await p.locator("html").getAttribute("lang"),lang);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      await p.locator("#email").fill("owner@example.invalid");
      await p.locator("#password").fill("browser-fixture");
      await p.locator("#submit").click();
      await p.getByText(lang==="en"?"Could not sign in. Check your email, password and account verification.":"Не удалось войти. Проверь почту, пароль и подтверждение аккаунта.",{exact:true}).waitFor();
      assert.equal(p.url(),lite);
      loginFails=false;
      await p.locator("#submit").click();
      await p.waitForURL(base+"/desktop/connect/#lang="+lang+"&p="+proof+"&v=3");
      assert.equal(calls,2);
      alreadySignedIn=true;
      await p.goto(lite+"#android="+proof);
      await p.waitForURL(base+"/desktop/connect/#platform=android&lang="+lang+"&p="+proof);
      assert.equal(calls,2);
      await p.goto(lite+"#desktop=invalid&v=3");
      await p.getByText(lang==="en"?"You are signed in.":"Ты вошёл в аккаунт.",{exact:true}).waitFor();
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      await p.close();
    }
  } finally { await br.close(); }
  console.log("Low-bandwidth sign-in, errors, safe Windows/Android returns and RU/EN narrow layout verified.");
})().catch(err=>{console.error(err);process.exitCode=1});
