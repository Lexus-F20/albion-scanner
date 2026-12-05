const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const br = await chromium.launch({executablePath:process.env.ALBION_CHROMIUM_PATH});
  try {
    const base=process.env.ALBION_TEST_ORIGIN||"http://127.0.0.1:8765";
    for (const en of [false,true]) {
      const p=await br.newPage({viewport:{width:320,height:780},isMobile:true,hasTouch:true,locale:en?"en-US":"ru-RU",serviceWorkers:"block"});
      const external = [], errors = [];
      await p.route("**/*",route => {
        if (route.request().url().startsWith(base) || route.request().url().startsWith("blob:")) return route.continue();
        external.push(route.request().url());
        return route.abort();
      });
      p.on("pageerror", e=>errors.push(e.message));
      await p.addInitScript(()=> {
        localStorage.inventoryLines=JSON.stringify([{id:"T4_WOOD",quality:1,quantity:8},{id:"T4_CLOTH",quality:1,quantity:4}]);
        let pending = {}, shown = false;
        window.shareToAlbion = image => { pending = {open:true, image}; window.inventoryListener(); };
        window.openAlbionFromNotice = () => { pending={open:true}; window.inventoryListener(); };
        window.Capacitor = {getPlatform:()=> "android", Plugins:{AlbionInventory:{
          addListener: async (_name, listener) => { window.inventoryListener=listener; },
          take: async () => { const result=pending; pending={}; return result; },
          shortcutStatus: async () => ({shown}),
          showShortcut: async () => { shown=true; },
          removeShortcut: async () => { shown=false; }
        }}};
      });
      await p.goto(base + (en ? "/?lang=en" : "/?lang=ru"));
      await p.waitForFunction(()=>window.inventoryListener);
      // Build a deterministic, legible tooltip image; actual local OCR runs, not a mock.
      const source = en ? "Pine Logs x 13" : "Бревна сосны x 13";
      const shot = await p.evaluate(text => {
        const c = document.createElement("canvas"); c.width=1080; c.height=520;
        const g=c.getContext("2d"); g.fillStyle="#fff"; g.fillRect(0,0,c.width,c.height);
        g.fillStyle="#080808"; g.font="56px sans-serif"; g.fillText(text,90,170);
        return c.toDataURL("image/jpeg",.98).split(",")[1];
      }, source);
      await p.evaluate(blob => shareToAlbion(blob), shot);
      await p.waitForURL(/#inventory$/);
      const panel=p.locator("details").filter({has:p.locator('[data-action="scan"]')});
      await panel.locator("img").waitFor();
      const netStart=external.length;
      await panel.locator('[data-action="scan"]').tap();
      const draft=panel.locator("textarea");
      await p.waitForFunction(() => document.querySelector('[data-action="scan"]').closest("details").querySelector("textarea").value.includes("T4_WOOD"), {timeout:30000});
      assert.equal(await draft.inputValue(),"T4_WOOD | 13 | ");
      assert.equal(external.slice(netStart).filter(url => /tesseract|traineddata|wasm/.test(url)).length, 0);
      assert.equal((await p.evaluate(()=>JSON.parse(localStorage.inventoryLines)))[0].quantity,8);
      await panel.locator('[data-action="review"]').tap();
      await panel.getByText(en?"Check row 1":"Проверь строку 1",{exact:false}).waitFor();
      for (let i=0;i<2;i++) {
        await draft.fill("T4_WOOD | 13 | 1");
        await panel.locator('[data-action="review"]').tap();
        await p.locator("#bank-notice").getByText(en?"Items saved in the personal bank.":"Позиции сохранены в личном банке.").waitFor();
        assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.inventoryLines)),
          [{id:"T4_WOOD",quality:1,quantity:13},{id:"T4_CLOTH",quality:1,quantity:4}]);
        assert.equal(await p.locator("#inventory-transfer").evaluate(el=>el.open),false);
      }
      // Bridge the independently tested recognizer output to the real Android UI.
      await p.route(/\/icon-worker\.js(?:\?|$)/, route=>route.fulfill({contentType:"application/javascript",body:
        `self.onmessage=()=>self.postMessage({results:[{x:100,y:100,scale:1,tier:4,enchantment:1,quality:4,
          candidates:[{id:"T4_BAG@1",score:10}]}]})`}));
      await panel.locator('[data-action="icons"]').tap();
      const card = panel.locator("[data-icon-cards] fieldset");
      await card.waitFor();
      await p.waitForFunction(()=>!document.querySelector('[data-action="icons"]').disabled);
      assert.equal(await card.locator("select").nth(0).inputValue(),"T4_BAG@1");
      assert.equal(await card.locator("select").nth(1).inputValue(),"4");
      await card.locator("input").fill("2");
      await panel.locator('[data-action="save-icons"]').tap();
      assert.deepEqual((await p.evaluate(()=>JSON.parse(localStorage.inventoryLines))).at(-1),
        {id:"T4_BAG@1",quality:4,quantity:2});
      await p.locator("[data-inventory-remove]").last().tap();
      assert.equal((await p.evaluate(()=>JSON.parse(localStorage.inventoryLines))).length,2);
      await p.locator("#bank-undo").tap();
      assert.equal((await p.evaluate(()=>JSON.parse(localStorage.inventoryLines))).length,3);
      const add = p.getByRole("button",{name:en?"Add notification shortcut":"Добавить ярлык в уведомления"});
      const remove = p.getByRole("button",{name:en?"Remove notification shortcut":"Убрать ярлык из уведомлений"});
      await add.tap(); await remove.waitFor();
      await p.evaluate(()=>{location.hash="#deals";});
      await p.waitForURL(/#deals$/);
      await p.evaluate(()=>openAlbionFromNotice());
      await p.waitForURL(/#inventory$/);
      await remove.tap(); await add.waitFor();
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors,[]);
      await p.close();
    }
    console.log("RU/EN offline OCR, confirm/update without duplicates, and notification navigation passed.");
  } finally {await br.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
