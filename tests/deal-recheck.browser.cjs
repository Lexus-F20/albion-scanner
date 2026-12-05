const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const br = await chromium.launch({executablePath: process.env.ALBION_CHROMIUM_PATH});
  try {
    const base = process.env.ALBION_TEST_ORIGIN || "http://127.0.0.1:8765";
    for (const en of [false, true]) {
      const p = await br.newPage({viewport: {width: 320, height: 780}, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: en ? "en-US" : "ru-RU"});
      const errors = [], checked = [];
      let scenario = "initial";
      const to = en ? "Black Market" : "Martlock";
      p.on("pageerror", e => errors.push(e.message));
      await p.route(/fonts\.(?:googleapis|gstatic)\.com/, req => req.abort());
      await p.route(/albion-online-data\.com/, req => {
        const url = new URL(req.request().url());
        if (!url.pathname.includes("/prices/")) return req.fulfill({json: []});
        const isCheck = url.pathname.endsWith("/T4_BAG.json") && url.searchParams.get("locations") === "Bridgewatch," + to;
        if (isCheck) checked.push(url);
        if (isCheck && scenario === "error") return req.fulfill({status: 503, body: ""});
        const date = new Date(Date.now() - 3 * 60000).toISOString();
        const saleDate = scenario === "stale" ? new Date(Date.now() - 8 * 3600000).toISOString() : date;
        const quote = (city, quality, buy, sell, sellDate = date) => ({item_id:"T4_BAG", city, quality,
          buy_price_max:buy, sell_price_min:sell, buy_price_max_date:sellDate, sell_price_min_date:date});
        const rows = [quote("Bridgewatch", 2, 550, scenario === "loss" ? 1400 : 700)];
        if (scenario !== "missing") {
          rows.push(quote(to, 2, en ? 1000 : 1300, 0, saleDate));
          if (en) rows.push(quote(to, 1, scenario === "loss" ? 1400 : 1500, 0, saleDate));
        }
        const cities = url.searchParams.get("locations"), qualities = url.searchParams.get("qualities");
        return req.fulfill({json:rows.filter(x => cities?.includes(x.city) && qualities?.split(",").includes(String(x.quality)))});
      });
      await p.addInitScript(({to,en}) => {
        localStorage.settings=JSON.stringify({server:"europe",qualities:en?[1,2]:[2],categories:["accessories"],tiers:[4],
          enchants:[0],from:["Bridgewatch"],to:[to],modes:["instant"],minProfit:10,minRoi:0,maxAge:3,maxRoi:300,premium:false});
      }, {to,en});
      await p.goto(base + (en ? "/?lang=en#deals/black-market" : "/#deals"));
      await p.waitForFunction(() => Object.hasOwn(ITEMS, "T4_BAG"));
      await p.locator("#scanBtn").tap();
      const card = p.locator('#dealsTable tr[data-item="T4_BAG"][data-q="2"]').first();
      const button = card.getByRole("button", {name:en ? "Recheck prices" : "Перепроверить цены"});
      await button.waitFor({timeout:8000});
      const originalProfit = await card.locator(".deal-profit > span").innerText();
      const shoppingBefore = await p.evaluate(() => JSON.stringify(shoppingRows()));
      const dialog = p.getByRole("dialog", {name:en ? "Price recheck" : "Перепроверка цен"});
      const close = dialog.getByRole("button", {name:en ? "Close" : "Закрыть"});
      const variants = en
        ? [["loss", /Profit: .*→ -112 silver/],["missing", /quotes are missing/]]
        : [["loss", /Прибыль: .*→ -204 серебра/],["stale", /Котировки устарели/],["error", /Не удалось загрузить цены/]];
      for (const [mode, pattern] of variants) {
        scenario = mode;
        const before = checked.length;
        await button.tap();
        await dialog.getByRole("status").getByText(pattern).waitFor();
        assert.equal(checked.length, before + 1);
        assert.equal(checked.at(-1).searchParams.get("qualities"), en ? "1,2" : "2");
        assert.match(checked.at(-1).hostname, /^europe\./);
        assert.match(await dialog.innerText(), /Bridgewatch/);
        if (en && mode === "loss") assert.match(await dialog.innerText(), /Order quality/);
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
        await close.tap();
        await dialog.waitFor({state:"hidden"});
        assert.equal(await card.locator(".deal-profit > span").innerText(), originalProfit);
      }
      assert.equal(await p.evaluate(() => JSON.stringify(shoppingRows())), shoppingBefore);
      assert.deepEqual(errors, []);
      await p.close();
    }
    console.log("Price recheck: exact item/cities, lower Black Market quality, losses, stale/missing quotes and errors; RU/EN at 320px.");
  } finally { await br.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
