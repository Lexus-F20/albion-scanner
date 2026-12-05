const assert = require("node:assert/strict");
const { chromium } = require("playwright");
(async () => {
  const br = await chromium.launch({executablePath:process.env.ALBION_CHROMIUM_PATH});
  try {
    const base=process.env.ALBION_TEST_ORIGIN||"http://127.0.0.1:8765";
    for (const en of [false,true]) {
      const p=await br.newPage({viewport:{width:320,height:780},isMobile:true,hasTouch:true,locale:en?"en-US":"ru-RU"});
      let owner=true, guest=true, requests=0;
      const errors=[];p.on("pageerror",error=>errors.push(error.message));
      await p.route("**/api/account/session", route=>route.fulfill({json:{
        configured:true,mode:"pocketbase",user:guest?null:{email:"testing@example.invalid"}
      }}));
      await p.route("**/api/installers", route=>route.fulfill(owner?{json:{ready:["android","windows"]}}:{status:403,json:{error:"denied"}}));
      await p.route("**/api/account/registration-stats", route=>{
        requests++;
        assert.equal(route.request().method(),"POST");
        return route.fulfill(owner?{json:{total:22,verified:17,last7Days:0}}:{status:403,json:{error:"denied"}});
      });
      await p.goto(base+"/account/?lang="+(en?"en":"ru"));
      await p.locator("#account-pocketbase").waitFor();
      assert.equal(await p.locator("#account-registration-stats").isVisible(),false);
      assert.equal(requests,0);
      assert.equal(await p.locator("#account-installers").isVisible(),false);
      guest=false;
      await p.goto(base+"/account/?lang="+(en?"en":"ru"));
      await p.locator("#account-signed-in").waitFor();
      assert.equal(requests,0);
      await p.locator("#account-installers").waitFor();
      assert.equal(await p.locator("#account-installers-title").innerText(),en?"Private downloads":"Личные загрузки");
      assert.equal(await p.locator("#installer-android").getAttribute("href"),"/api/installers/android");
      assert.equal(await p.locator("#installer-windows").getAttribute("href"),"/api/installers/windows");
      const panel=p.locator("#account-registration-stats");
      await panel.locator("summary").tap();
      await p.locator("#registration-totals").waitFor();
      assert.deepEqual(await p.locator("#registration-totals dd").allTextContents(),["22","17","0"]);
      assert.equal(await panel.locator("summary").innerText(),en?"Registration statistics":"Статистика регистраций");
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      owner=false;
      await panel.locator("#registration-refresh").tap();
      await panel.locator("#registration-status").getByText(en?"Registration statistics are not available":"Нет доступа",{exact:false}).waitFor();
      assert.deepEqual(await p.locator("#registration-totals dd").allTextContents(),["","",""]);
      const denied = p.waitForResponse(r => r.url().endsWith("/api/installers") && r.status() === 403);
      await p.goto(base+"/account/?lang="+(en?"en":"ru"));
      await denied;
      assert.equal(await p.locator("#account-installers").isVisible(),false);
      assert.deepEqual(errors,[]);
      await p.close();
    }
    console.log("RU/EN owner statistics panel, zero rendering, and guest/denied states verified at 320px.");
  } finally {await br.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
