const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const br = await chromium.launch({executablePath:process.env.ALBION_CHROMIUM_PATH});
  try {
    const base=process.env.ALBION_TEST_ORIGIN||"http://127.0.0.1:8765";
    for (const en of [false,true]) {
      const p=await br.newPage({viewport:{width:320,height:780},isMobile:true,hasTouch:true,locale:en?"en-US":"ru-RU",serviceWorkers:"block"});
      await p.route(/albion-online-data\.com|fonts\.googleapis\.com/, req=>req.abort());
      await p.addInitScript(()=> localStorage.inventoryLines=JSON.stringify([{id:"T4_BAG",quality:2,quantity:8},{id:"T4_CLOTH",quality:1,quantity:4}]));
      await p.goto(base + (en ? "/?lang=en#inventory" : "/?lang=ru#inventory"));
      const transfer = p.locator("#inventory-transfer");
      const file = p.locator("#inventory-transfer-file");
      const apply = p.locator("#inventory-transfer-apply"), status = p.locator("#inventory-transfer-status");
      const load = items => file.setInputFiles({name:"albion-inventory.json",mimeType:"application/json",
        buffer:Buffer.from(JSON.stringify({type:"albion-scanner-inventory",version:1,items}))});
      await p.locator("#inventory-lines tr").nth(1).waitFor();
      await transfer.locator("summary").tap();
      assert.equal(await transfer.locator("summary").innerText(), en?"Transfer inventory (JSON)":"Перенос инвентаря (JSON)");
      await load([{id:"unknown",quality:1,quantity:12}]);
      await status.getByText(en?"Could not read":"Не удалось прочитать",{exact:false}).waitFor();
      assert.ok(await apply.isDisabled());
      const rows = [{id:"T4_BAG",quality:2,quantity:3},{id:"T4_WOOD",quality:1,quantity:6}];
      for (let i=0;i<2;i++) {
        await load(rows);
        await transfer.locator("li").last().waitFor();
        assert.equal(await transfer.locator("li").count(),2);
        if (!i) assert.equal((await p.evaluate(()=>JSON.parse(localStorage.inventoryLines)))[0].quantity,8);
        await apply.tap();
        await status.getByText(en?"Inventory updated.":"Инвентарь обновлён.").waitFor();
        assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.inventoryLines)),
          [rows[0],{id:"T4_CLOTH",quality:1,quantity:4},rows[1]]);
      }
      await load([{id:"T6_SKILLBOOK_NONTRADABLE",quality:1,quantity:1}]);
      await transfer.locator("li").last().waitFor();
      await apply.tap();
      assert.equal((await p.evaluate(()=>JSON.parse(localStorage.inventoryLines))).at(-1).id,"T6_SKILLBOOK_NONTRADABLE");
      await p.locator("#inventory-lines").getByText(en?"Not tradable":"Нельзя продать",{exact:false}).waitFor();
      const download = p.waitForEvent("download");
      await p.locator("#inventory-transfer-save").tap();
      const f=await download;
      assert.equal(f.suggestedFilename(),"albion-inventory.json");
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      await p.close();
    }
    console.log("Inventory import preview, invalid input, idempotent quantities, preservation and download verified in RU/EN.");
  } finally {await br.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
