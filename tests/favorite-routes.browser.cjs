const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.ALBION_CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 760 }, isMobile: true, hasTouch: true, locale: "ru-RU", serviceWorkers: "block" });
    const base = process.env.ALBION_TEST_ORIGIN || "http://127.0.0.1:8765";
    const errors = [], priceRequests = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route(/albion-online-data\.com/, route => {
      const url = new URL(route.request().url()), date = new Date(Date.now() - 60000).toISOString();
      if (!url.pathname.includes("/prices/")) return route.fulfill({ json: [] });
      priceRequests.push(url);
      return route.fulfill({ json: [
        {item_id:"T4_BAG", quality:1, city:"Bridgewatch", sell_price_min:700, sell_price_min_date:date},
        {item_id:"T4_BAG", quality:1, city:"Martlock", buy_price_max:5500, buy_price_max_date:date},
        {item_id:"T4_BAG", quality:1, city:"Lymhurst", buy_price_max:4500, buy_price_max_date:date},
        {item_id:"T4_BAG", quality:1, city:"Black Market", buy_price_max:5800, buy_price_max_date:date},
      ] });
    });
    await page.addInitScript(() => {
      if (!localStorage.getItem("settings")) localStorage.setItem("settings", JSON.stringify({
        server:"europe", categories:["accessories"], tiers:[4], enchants:[0], qualities:[1],
        from:["Bridgewatch"], to:["Lymhurst"], modes:["instant"], minProfit:1000, minRoi:10, maxRoi:3000,
      }));
    });
    const list = page.locator("#favorite-route-list"), active = page.locator("#favorite-route-active");
    const save = page.locator("#favorite-route-form button");
    const panel = page.locator("#favorite-routes summary");
    const from = page.locator("#favorite-route-from"), to = page.locator("#favorite-route-to");
    const runs = list.locator("[data-favorite-run]");
    await page.goto(base + "/#deals");
    await panel.tap();
    await from.selectOption("Bridgewatch");
    await to.selectOption("Bridgewatch");
    await save.tap();
    assert.match(await page.locator("#favorite-route-status").innerText(), /разные города/);
    await to.selectOption("Martlock");
    await save.tap(); await save.tap();
    assert.equal(await runs.count(), 1);
    assert.match(await page.locator("#favorite-route-status").innerText(), /уже в избранном/);
    await to.selectOption("Black Market"); await save.tap();
    assert.equal(await runs.count(), 2);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    await page.reload(); await panel.tap();
    await runs.first().tap();
    const row = page.locator("#dealsTable tbody tr").first();
    await row.waitFor();
    assert.equal(await active.locator("h2").innerText(), "Bridgewatch → Martlock");
    assert.equal(await row.locator(".deal-sell").innerText(), "Martlock\n5 500\nсразу в заказ");
    assert.ok(priceRequests.length);
    assert.ok(priceRequests.every(url => url.searchParams.get("locations") === "Bridgewatch,Martlock"));
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.settings).to), ["Lymhurst"]);
    await active.getByRole("link").tap();
    await active.waitFor({state:"hidden"});
    assert.equal(await page.locator("#dealsTable tbody tr").count(),0);

    const mark = priceRequests.length;
    await runs.last().tap(); await row.waitFor();
    assert.ok(await active.locator(".risk").isVisible());
    assert.match(await row.locator(".deal-sell").innerText(), /Чёрный рынок/);
    assert.ok(priceRequests.length > mark);
    assert.ok(priceRequests.slice(mark).every(url => url.searchParams.get("locations") === "Bridgewatch,Black Market"));
    await active.getByRole("link").tap();
    await page.locator("#server").selectOption("west"); assert.equal(await runs.count(),0);
    await page.locator("#server").selectOption("europe"); assert.equal(await runs.count(),2);
    await list.getByRole("button",{name:"Убрать: Bridgewatch → Martlock"}).tap();
    assert.equal(await runs.count(),1);
    await page.reload(); await panel.tap(); assert.equal(await runs.count(),1);

    await page.goto(base + "/#deals/route/Bridgewatch/%E0%A4%A");
    await active.waitFor({state:"hidden"});
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
