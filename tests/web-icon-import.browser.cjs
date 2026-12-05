const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const br = await chromium.launch({executablePath:process.env.ALBION_CHROMIUM_PATH});
  try {
    const base=process.env.ALBION_TEST_ORIGIN||"http://127.0.0.1:8765";
    for (const en of [false,true]) {
      const p=await br.newPage({viewport:{width:320,height:780},isMobile:true,hasTouch:true,locale:en?"en-US":"ru-RU",serviceWorkers:"block"});
      const screenshotPosts = [], errors = [];
      p.on("pageerror", e=>errors.push(e.message));
      await p.route("**/*",route => {
        if (route.request().method() === "POST") screenshotPosts.push(route.request().url());
        if (route.request().url().startsWith(base) || route.request().url().startsWith("blob:")) return route.continue();
        return route.abort(); // an unavailable optical reader must not block icon review
      });
      // Exercise the real browser widget and bank, with a known recognizer event.
      // Real visual matching is covered by the dedicated matcher tests.
      await p.route(/\/inventory-scan\/icon-worker\.js\?v=1$/,route=>route.fulfill({
        contentType:"application/javascript",
        body:"self.onmessage=()=>self.postMessage({results:[{x:100,y:100,scale:1,tier:4,enchantment:1,quality:4,candidates:[{id:'T4_BAG@1',score:10}]}]})"
      }));
      await p.addInitScript(()=>{
        localStorage.inventoryLines=JSON.stringify([{id:"T4_CLOTH",quality:1,quantity:4}]);
      });
      await p.goto(base + (en ? "/?lang=en#inventory" : "/?lang=ru#inventory"));
      const t=(ru,english)=>en?english:ru;
      const panel=p.locator("details").filter({has:p.locator('[data-action="icons"]')});
      await panel.locator(":scope > summary").tap();
      assert.equal(await p.evaluate(()=>window.Capacitor),undefined);
      assert.equal(await p.locator("#ocr-file").isVisible(),false);
      await p.getByText(t("снимок не загружается на сервер","the image is not uploaded"),{exact:false}).waitFor();
      const shot=await p.evaluate(()=>{
        const canvas=document.createElement("canvas");
        canvas.width=400; canvas.height=250;
        const ctx=canvas.getContext("2d"); ctx.fillStyle="#573a22"; ctx.fillRect(0,0,400,250);
        return canvas.toDataURL("image/png").split(",")[1];
      });
      const picker=panel.locator('input[type="file"]');
      const start=panel.locator('[data-action="icons"]');
      assert.ok(await start.isDisabled());
      await picker.setInputFiles({name:"bag.png",mimeType:"image/png",buffer:Buffer.from(shot,"base64")});
      await panel.locator("img").waitFor();
      await start.tap();
      const card=panel.locator("[data-icon-cards] fieldset");
      await card.waitFor();
      await p.waitForFunction(()=>!document.querySelector('[data-action="icons"]').disabled);
      assert.equal(await card.locator("select").nth(0).inputValue(),"T4_BAG@1");
      assert.equal(await card.locator("select").nth(1).inputValue(),"4");
      assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.inventoryLines)),[{id:"T4_CLOTH",quality:1,quantity:4}]);
      await card.locator('input[type="number"]').fill("3");
      for (let i=0;i<2;i++) {
        await panel.locator('[data-action="save-icons"]').tap();
        await p.locator("#bank-notice").waitFor();
        assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.inventoryLines)),[
          {id:"T4_CLOTH",quality:1,quantity:4},{id:"T4_BAG@1",quality:4,quantity:3}
        ]);
      }
      assert.equal(await p.locator("#inventory-transfer").evaluate(el=>el.open),false);
      assert.equal(await p.getByRole("button",{name:t("Добавить ярлык в уведомления","Add notification shortcut")}).count(),0);
      assert.deepEqual(screenshotPosts,[]);
      assert.deepEqual(errors,[]);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      await p.close();
    }
    console.log("Website without Android: local selection, icon review, no uploads, idempotent personal bank saving, RU/EN at 320px.");
  } finally {await br.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
