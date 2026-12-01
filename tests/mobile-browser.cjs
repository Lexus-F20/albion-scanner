const assert = require("node:assert/strict");
const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.ALBION_CHROMIUM_PATH });
  try {
    const base = process.env.ALBION_TEST_ORIGIN || "http://127.0.0.1:8765";
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:"ru-RU",serviceWorkers:"block"});
    const errors = [];
    await page.route(/albion-online-data\.com/, async route => {
      const url = new URL(route.request().url());
      const q = Number(url.searchParams.get("qualities")) || 1;
      const date = new Date().toISOString();
      await route.fulfill({json: url.pathname.includes("/prices/") ? [
        {item_id:"T4_BAG", quality:q, city:"Bridgewatch", sell_price_min:700, sell_price_min_date:date, buy_price_max:500, buy_price_max_date:date},
        {item_id:"T4_BAG", quality:q, city:"Martlock", sell_price_min:12000, sell_price_min_date:date, buy_price_max:10000, buy_price_max_date:date},
      ] : []});
    });
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(base + "/");
    await page.locator("#dashboard-controls input").first().waitFor({state:"attached"});
    await page.getByText("Настроить виджеты", {exact:true}).tap();
    await page.locator("#dashboard-controls input").first().uncheck();
    assert.equal(await page.locator('[data-widget="deals"]').isVisible(), false);
    await page.reload();
    await page.locator("#dashboard-controls input").first().waitFor({state:"attached"});
    assert.equal(await page.locator('[data-widget="deals"]').isVisible(), false);
    await page.goto(base + "/#inventory");
    await page.locator("#inventory-search").fill("сумка");
    await page.locator('#inventory-options [data-id="T4_BAG"]').tap();
    await page.locator("#inventory-quantity").fill("2");
    await page.locator("#inventory-form button[type=submit]").tap();
    await page.locator("#inventory-lines").getByText(/Сумка/).waitFor();
    await page.reload();
    await page.locator("#inventory-lines").getByText(/Сумка/).waitFor();
    await page.locator("#inventory-minutes").fill("30");
    await page.locator("#inventory-cost").fill("200");
    await page.locator("#inventory-value-form button").tap();
    const bestCity = page.locator("#inventory-results tr").first();
    await bestCity.getByText("Мартлок").waitFor();
    assert.equal((await bestCity.locator("td").last().innerText()).replace(/\D/g, ""), "38000");
    await page.getByText("Дневник добычи", {exact:true}).tap();
    await page.locator("#gather-save").tap();
    const entry = page.locator("#gather-history li");
    assert.equal(await entry.count(), 1);
    assert.ok(await page.locator("#gather-save").isDisabled());
    assert.match(await entry.innerText(), /Мартлок/);
    await page.reload();
    await page.locator("#gather-history li").waitFor({state:"attached"});
    assert.equal(await page.locator("#gather-history li").count(), 1);
    await page.getByText("Импорт скриншота", {exact:true}).tap();
    await page.locator("#ocr-review").fill("T4_BAG | 2 | 1\nUNKNOWN | 1 | 1");
    await page.locator("#ocr-import").tap();
    await page.getByText("Проверь строку 2", {exact:true}).waitFor();
    await page.locator("#ocr-review").fill("T4_BAG | 2 | 1");
    await page.locator("#ocr-import").tap();
    await page.getByText("Импорт завершён", {exact:true}).waitFor();
    await page.goto(base + "/market/t4_bag/");
    await page.getByRole("link",{name:"Цены в Азии"}).tap();
    await page.locator("#pricesTable tbody").getByText("Бриджуотч").waitFor();
    assert.equal(await page.locator("#server").inputValue(),"east");
    await page.locator("#priceQuality").selectOption("3");
    await page.locator("#watchItem").tap();
    assert.equal(await page.locator("#watchQuality").inputValue(),"3");
    await page.locator("#watchPrice").fill("1000");
    await page.locator("#watchForm button[type=submit]").tap();
    await page.locator("#watchTable").getByText("Выдающееся",{exact:false}).waitFor();
    await page.evaluate(() => {
      const current = JSON.parse(localStorage.getItem("settings") || "{}");
      localStorage.setItem("settings", JSON.stringify({
        ...current, server: "west", categories: ["accessories"], tiers: [4], enchants: [0],
        qualities: [1], from: ["Bridgewatch"], to: ["Martlock"], modes: ["instant"], maxRoi: 5000,
      }));
    });
    await page.goto(base + "/#deals");
    await page.reload();
    await page.waitForFunction(() => Object.hasOwn(ITEMS, "T4_BAG"));
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.locator("#scanBtn").tap();
    await page.locator(".deal-confidence summary").first().tap();
    await page.getByText("Свежесть: 60/60", {exact:false}).first().waitFor();
    assert.equal(await page.locator("#tab-deals").isVisible(), true);
    const share = page.locator("[data-share-deal]").first();
    await share.tap();
    await page.getByText("✓ Ссылка скопирована", {exact:true}).waitFor();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(link, /#deal\/T4_BAG\/1\/west\/Bridgewatch\/Martlock\/instant\//);
    await page.goto(link);
    await page.locator("#sharedDeal").waitFor();
    assert.match(await page.locator("#sharedDeal").innerText(),/Бриджуотч.*Мартлок/);
    assert.equal(await page.locator("#server").inputValue(),"west");
    const viewport = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(viewport[0] <= viewport[1], viewport);
    await page.locator("#gsOpen").tap();
    await page.locator("#gsInput").fill("сумка");
    await page.locator("#gsList li[data-item]").first().tap();
    await page.locator("#itemName").getByText(/Сумка/).waitFor();
    await page.evaluate(() => { location.hash="#prices/%"; });
    await page.waitForFunction(() => location.hash === "#prices/%");
    assert.deepEqual(errors,[]);
    console.log("Mobile Chromium passed: guide → server prices → quality watch, shared deal, global search, invalid URL.");
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
