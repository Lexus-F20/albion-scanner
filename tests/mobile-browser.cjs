const assert = require("node:assert/strict");
const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.ALBION_CHROMIUM_PATH });
  try {
    const base = process.env.ALBION_TEST_ORIGIN || "http://127.0.0.1:8765";
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:"ru-RU",serviceWorkers:"block"});
    const errors = [], funnelEvents = [];
    await page.route(url => url.origin === base && url.pathname === "/funnel-client.js", async route => {
      const file = await route.fetch();
      const code = (await file.text()).replace('"https://albionscan.online"', JSON.stringify(base));
      await route.fulfill({ response: file, body: code });
    });
    await page.route(base + "/api/scan-funnel/event", async route => {
      funnelEvents.push(route.request().postDataJSON());
      await route.fulfill({status:204});
    });
    await page.route(/albion-online-data\.com/, async route => {
      const url = new URL(route.request().url());
      const q = Number(url.searchParams.get("qualities")) || 1;
      const date = new Date().toISOString();
      await route.fulfill({json: url.pathname.includes("/prices/") ? [
        {item_id:"T4_BAG", quality:q, city:"Bridgewatch", sell_price_min:700, sell_price_min_date:date, buy_price_max:500, buy_price_max_date:date},
        {item_id:"T4_BAG", quality:q, city:"Black Market", buy_price_max:11000, buy_price_max_date:date},
        {item_id:"T4_BAG", quality:q, city:"Martlock", sell_price_min:12000, sell_price_min_date:date, buy_price_max:10000, buy_price_max_date:date},
      ] : []});
    });
    await page.route(/albion-online-data\.com.*stats\/gold/, route => {
      const now = Date.now();
      return route.fulfill({ json:[3800,3900,3850].map((price,i) => ({price, timestamp:new Date(now - (3-i)*3600000).toISOString()})) });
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
    assert.ok(await page.locator("#dashboard-scan").isVisible());
    await page.locator("#dashboard-gold-trend").waitFor();
    assert.match(await page.locator(".dashboard-trend-line").getAttribute("d"), /^M.*L/);
    const nav = page.locator(".mobile-terminal-nav"), more = nav.locator("#mobile-more");
    for (const width of [320,390]) {
      await page.setViewportSize({width,height:844});
      assert.equal(await nav.locator(":scope > a").count(),4);
      assert.ok(await nav.locator("summary").isVisible());
      assert.equal(await page.locator("header .tabs").isVisible(),false);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await more.locator("summary").tap();
    assert.equal(await more.locator(".terminal-more-links a:visible").count(),6);
    await page.keyboard.press("Escape");
    assert.equal(await more.evaluate(el => el.open),false);
    await more.locator("summary").tap();
    await more.locator('[data-tab="craft"]').tap();
    await page.locator("#tab-craft").waitFor();
    assert.equal(await more.evaluate(el => el.open),false);
    assert.ok(await more.evaluate(el => el.classList.contains("current")));
    await nav.locator('[data-tab="dashboard"]').tap();
    await page.locator('.dashboard-shortcuts a[href="#my/favorites"]').tap();
    await page.waitForFunction(() => document.activeElement?.id === "my-favorites");
    await page.setViewportSize({width:1024,height:900});
    assert.ok(await page.locator("header .tabs").isVisible());
    assert.equal(await nav.isVisible(),false);
    await page.setViewportSize({width:390,height:844});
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
    await bestCity.getByText("Martlock").waitFor();
    assert.equal((await bestCity.locator("td").last().innerText()).replace(/\D/g, ""), "38000");
    await page.getByText("Дневник добычи", {exact:true}).tap();
    await page.locator("#gather-save").tap();
    const entry = page.locator("#gather-history li");
    assert.equal(await entry.count(), 1);
    assert.ok(await page.locator("#gather-save").isDisabled());
    assert.match(await entry.innerText(), /Martlock/);
    await page.reload();
    await page.locator("#gather-history li").waitFor({state:"attached"});
    assert.equal(await page.locator("#gather-history li").count(), 1);
    const importPanel = page.locator("#inventory-image-import");
    async function openManualImport() {
      await importPanel.waitFor();
      if (!(await importPanel.evaluate(el=>el.open))) await importPanel.locator(":scope > summary").tap();
      await importPanel.locator('[data-action="manual"]').tap();
    }
    await openManualImport();
    const rows = importPanel.locator("[data-text-review] textarea");
    const saveRows = page.locator('[data-action="review"]');
    await rows.fill("T4_BAG | 2 | 1\nUNKNOWN | 1 | 1");
    await saveRows.tap();
    await page.getByText(/Проверь строку 2/).waitFor();
    await rows.fill("T4_BAG | 2 | 1");
    await saveRows.tap();
    await page.locator("#bank-notice").getByText("Позиции сохранены в личном банке.").waitFor();
    const fishId = "T4_FISH_FRESHWATER_ALL_COMMON";
    await rows.fill(fishId + " | 2 | 1");
    await saveRows.tap();
    await page.route(/albion-online-data\.com.*FISH/, route => {
      const now = new Date().toISOString();
      return route.fulfill({ json: ["Bridgewatch","Martlock"].flatMap((city, i) =>
        [fishId, "T1_FISHCHOPS"].map(item_id => ({item_id, city, quality:1,
          buy_price_max: 100 + i * 50, buy_price_max_date:now}))) });
    });
    await page.locator("#fish-panel summary").tap();
    await page.locator("#inventory-value-form button").tap();
    await page.locator("#fish-results [data-catch]").first().tap();
    await page.locator("#catchRoute").waitFor();
    assert.match(await page.locator("#catchRoute").innerText(), /× 2/);
    await page.locator("#catchRoute select").selectOption("Bridgewatch");
    await page.locator("#catchRoute input").fill("10");
    assert.match(await page.locator("#catchRoute [role=status]").innerText(), /86/);
    await page.goto(base + "/#inventory");
    await openManualImport();
    await rows.fill("T4_CLOTH | 3 | 1");
    await saveRows.tap();
    await page.goto(base + "/#craft");
    await page.evaluate(() => openCalc("T4_BAG"));
    await page.locator("#calcQty").fill("1");
    assert.match(await page.locator("#inventoryCraft").innerText(), /8 \/ 3 \/ 5/);
    assert.match(await page.locator("#inventoryCraft").innerText(), /8 \/ 0 \/ 8/);
    await page.goto(base + "/market/t4_bag/");
    await page.getByRole("link",{name:"Цены в Азии"}).tap();
    await page.locator("#pricesTable tbody").getByText("Bridgewatch").waitFor();
    assert.equal(await page.locator("#server").inputValue(),"east");
    await page.setViewportSize({width:320,height:760});
    const quote = side => page.locator(`#price-quick-grid [data-side="${side}"]`);
    await quote("buy").getByText("Bridgewatch").waitFor();
    await quote("sell").getByText("Чёрный рынок").waitFor();
    assert.ok(await quote("buy").locator("time").getAttribute("datetime"));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const refreshPrices = /east\.albion-online-data\.com.*stats\/prices\/T4_BAG\.json/;
    await page.route(refreshPrices, route => {
      const now = new Date().toISOString(), old = new Date(Date.now() - 12 * 3600000).toISOString();
      return route.fulfill({ json:[
        { item_id:"T4_BAG",quality:1,city:"Bridgewatch",sell_price_min:500,sell_price_min_date:old,buy_price_max:15000,buy_price_max_date:old },
        { item_id:"T4_BAG",quality:1,city:"Martlock",sell_price_min:800,sell_price_min_date:now },
      ]});
    });
    await page.locator("#price-refresh").tap();
    await quote("buy").getByText("Martlock").waitFor();
    await quote("sell").getByText("Нет свежих данных").waitFor();
    assert.ok(await page.locator("#pricesTable td.old, #pricesTable .old").count());
    assert.equal(await page.locator("#pricesTable tr").filter({hasText:"Bridgewatch"}).locator(".best").count(),0);
    await page.unroute(refreshPrices);
    await page.setViewportSize({width:390,height:844});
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
    await page.locator("#buyIdeasBtn").tap();
    const ideas = page.locator("#buyIdeas article");
    await ideas.first().waitFor();
    assert.equal(await ideas.count(), 2);
    assert.match(await ideas.last().innerText(), /Чёрный рынок/i);
    assert.match(await ideas.last().innerText(), /ROI/);
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({width, height:900});
      for (const theme of ["light", "dark"]) {
        await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
        assert.ok(await ideas.first().evaluate(card => card.scrollWidth <= card.clientWidth &&
          card.getBoundingClientRect().right <= innerWidth), "purchase card fits " + width + " " + theme);
      }
    }
    await page.setViewportSize({width:390, height:844});

    await ideas.first().getByRole("button", {name:"В закупку"}).tap();
    await page.locator("#shopping summary").tap();
    const basket = page.locator("#shopping-list");
    await basket.locator("input").fill("2");
    await basket.locator("input").press("Enter");
    await basket.locator("h3").tap();
    await page.reload();
    await page.waitForFunction(() => Object.hasOwn(ITEMS, "T4_BAG"));
    if (!await basket.isVisible()) await page.locator("#shopping summary").tap();
    assert.equal(await basket.locator("input").inputValue(), "2");
    await page.locator("#shopping-refresh").tap();
    await page.locator("#shopping-status").getByText(/Проверка завершена/).waitFor();
    await basket.getByRole("button",{name:"Собрать рейс из списка"}).tap();
    await page.locator("#routeTable tr[data-item='T4_BAG']").waitFor();
    assert.equal(await page.locator("#routeTable .qty-input").first().inputValue(), "2");
    await page.goto(base + "/#deals");
    await basket.getByRole("button",{name:"Убрать"}).tap();
    const pagePrices = /albion-online-data\.com.*stats\/prices/;
    await page.route(pagePrices, route => {
      const now = new Date().toISOString();
      const ids = decodeURIComponent(new URL(route.request().url()).pathname).split("/").pop().replace(/\.json$/, "").split(",");
      return route.fulfill({json: ids.flatMap((id, i) => [
        {item_id:id, quality:1, city:"Bridgewatch", sell_price_min:700, sell_price_min_date:now},
        {item_id:id, quality:1, city:"Martlock", buy_price_max:10000+i, buy_price_max_date:now}
      ])});
    });
    await page.locator("#buyIdeasBtn").tap();
    const next = page.getByRole("button", {name:"Следующие товары"});
    await next.waitFor();
    const titles = page.locator("#buyIdeas article strong");
    const firstPage = await titles.allTextContents();
    await next.tap();
    assert.ok((await titles.allTextContents()).every(t => !firstPage.includes(t)));
    await page.getByRole("button",{name:"Предыдущие товары"}).tap();
    assert.deepEqual(await titles.allTextContents(), firstPage);
    await page.unroute(pagePrices);
    await page.setViewportSize({width:320, height:720});
    await page.reload();
    await page.waitForFunction(() => Object.hasOwn(ITEMS, "T4_BAG"));
    assert.equal(await page.locator("#settingsPanel").evaluate(panel => panel.open), false);
    await page.locator("#settingsPanel summary").tap();
    assert.equal(await page.locator("#settingsPanel").evaluate(panel => panel.open), true);
    await page.locator("#settingsPanel summary").tap();
    await page.locator("#scanBtn").tap();
    await page.waitForFunction(() => document.activeElement?.id === "scanResultsHeading");
    const saveDeal = page.locator("#dealsTable tr[data-item='T4_BAG'] [data-shopping-deal]").first();
    await saveDeal.waitFor();
    assert.ok(await saveDeal.evaluate(btn => btn.getBoundingClientRect().height >= 44 &&
      btn.getBoundingClientRect().right <= innerWidth));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await saveDeal.tap();
    assert.equal(new URL(page.url()).hash, "#deals");
    assert.equal(await page.locator("#shopping").evaluate(panel => panel.open), true);
    assert.ok(await page.locator("#shopping > summary").evaluate(el => el === document.activeElement));
    assert.match(await page.locator("#shopping-status").innerText(), /сумка.*в списке закупки/i);
    assert.equal(await basket.locator("input").inputValue(), "1");
    await basket.locator("input").fill("3");
    await basket.locator("input").press("Enter");
    await basket.locator("h3").tap();
    await saveDeal.tap();
    assert.equal(await basket.locator("input").count(), 1);
    assert.equal(await basket.locator("input").inputValue(), "3");
    assert.deepEqual(funnelEvents.map(row => row.event), ["opened", "started", "found", "added"]);
    assert.ok(funnelEvents.every(row => Object.keys(row).sort().join() === "day,event"));
    await page.setViewportSize({width:390, height:844});
    await page.locator(".deal-confidence summary").first().tap();
    await page.getByText("Свежесть: 60/60", {exact:false}).first().waitFor();
    assert.equal(await page.locator("#tab-deals").isVisible(), true);
    await page.locator("#scan-report > summary").tap();
    assert.match(await page.locator("#scanDetails").innerText(), /Предметов в ответе/);
    const share = page.locator("[data-share-deal]").first();
    await share.tap();
    await page.getByText("✓ Ссылка скопирована", {exact:true}).waitFor();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(link, /#deal\/T4_BAG\/1\/west\/Bridgewatch\/Martlock\/instant$/);
    await page.locator("[data-route-deal]").first().tap();
    const cargo = page.locator("#routeTable tr[data-item='T4_BAG']").first();
    await cargo.waitFor();
    await page.setViewportSize({width:320,height:780});
    const plan = cargo.locator(".planned-qty");
    await plan.fill("1");
    await plan.press("Tab");
    assert.equal(await plan.inputValue(), "1");
    const number = async sel => Number((await page.locator(sel).innerText()).replace(/[\s\u00a0\u202f+]/gu,""));
    let baseTrip = await number("[data-trip-profit]");
    const panel = page.locator("#routePanel");
    if (!await panel.evaluate(e=>e.open)) await panel.locator("summary").tap();
    const fee = page.locator("#rTripCost");
    await fee.fill("1234");
    await fee.press("Tab");
    assert.equal(await number("[data-trip-profit]"), baseTrip - 1234);
    assert.ok(await number("[data-trip-cost]") > 1234);
    const weights = page.locator("#routeWeights");
    await weights.locator("summary").tap();
    await page.locator("#rWeightItem").selectOption("T4_BAG");
    const weight = page.locator("#rWeightKg");
    await weight.fill("0.333");
    await page.locator("#routeWeightForm button").tap();
    assert.match(await page.locator("[data-trip-weight]").innerText(),/0,333 кг/);
    await weight.fill("2000");
    await page.locator("#routeWeightForm button").tap();
    await cargo.waitFor({state:"hidden"});
    await page.locator("#rLimitWeight").uncheck();
    await cargo.waitFor();
    assert.match(await page.locator("#routeStats").innerText(),/Лимит веса отключён/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    await weight.fill("");
    await page.locator("#routeWeightForm button").tap();
    await page.locator("#rLimitWeight").check();
    await fee.fill("0");
    await fee.press("Tab");
    await plan.fill("");
    await plan.press("Tab");
    console.log("Targeted trip calculator controls passed at 320px.");

    await cargo.locator(".actual-buy").fill("730");
    await cargo.locator(".qty-input").fill("2");
    await cargo.locator("[data-bought]").check();
    await page.goto(base + "/#my");
    await page.locator("#journalBox [data-sell]").first().tap();
    const sale = page.locator("#journalBox form:visible").first();
    await sale.locator("[name=qty]").fill("1");
    await sale.locator("[name=price]").fill("1000");
    await sale.locator("[name=expense]").fill("50");
    assert.match(await sale.locator("output").innerText(), /Безубыточность/);
    await sale.locator("button[type=submit]").tap();
    const purchase = await page.evaluate(() => JSON.parse(localStorage.getItem("journal"))[0]);
    assert.equal(purchase.buy, 730);
    assert.equal(purchase.qty, 2);
    assert.equal(purchase.sales[0].expense, 50);
    assert.equal(purchase.sales[0].qty, 1);
    const sharedPriceRequests = [];
    let sharedPriceMode = "fresh";
    const sharedPrices = /albion-online-data\.com.*stats\/prices\/T4_BAG\.json/;
    await page.route(sharedPrices, route => {
      const url = new URL(route.request().url());
      sharedPriceRequests.push([url.hostname, url.searchParams.get("qualities")]);
      const now = new Date(Date.now() - 3 * 60_000).toISOString();
      const quoteDate = sharedPriceMode === "stale" ? new Date(Date.now() - 20 * 3600000).toISOString() : now;
      return route.fulfill({ json: [
        {item_id:"T4_BAG", quality:1, city:"Bridgewatch", sell_price_min:1400, sell_price_min_date:now},
        {item_id:"T4_BAG", quality:1, city:"Martlock", buy_price_max:8000, buy_price_max_date:quoteDate, sell_price_min:1300, sell_price_min_date:now},
        {item_id:"T4_BAG", quality:2, city:"Bridgewatch", sell_price_min:2000, sell_price_min_date:now},
        {item_id:"T4_BAG", quality:1, city:"Black Market", buy_price_max:13000, buy_price_max_date:now},
        {item_id:"T4_BAG", quality:2, city:"Black Market", buy_price_max:11000, buy_price_max_date:now}
      ]});
    });
    await page.goto(link);
    const sharedDeal = page.locator("#sharedDeal");
    await sharedDeal.getByText(/Расчётная прибыль за штуку/).waitFor();
    assert.match(await sharedDeal.innerText(), /Покупка 1\s?400.*Продажа 8\s?000/s);
    assert.deepEqual(sharedPriceRequests.at(-1), ["west.albion-online-data.com", "1"]);
    const savedShopping = await page.evaluate(() => JSON.parse(localStorage.getItem("shopping:west")));
    assert.equal(savedShopping.find(row => row.item === "T4_BAG")?.qty, 3);
    assert.match(await page.locator("#sharedDeal").innerText(),/Bridgewatch.*Martlock/);
    assert.equal(await page.locator("#server").inputValue(),"west");
    sharedPriceMode = "stale";
    await page.evaluate(() => { location.hash += "/66332211/88441122/11221122"; });
    await sharedDeal.getByText(/Нет свежих цен/).waitFor();
    assert.doesNotMatch(await sharedDeal.innerText(), /66\s?332\s?211|88\s?441\s?122|11\s?221\s?122/);
    sharedPriceMode = "fresh";
    await page.locator("#price-refresh").tap();
    await sharedDeal.getByText(/Продажа 8\s?000/).waitFor();
    await page.evaluate(() => { location.hash = "#deal/T4_BAG/2/east/Bridgewatch/Black%20Market/instant"; });
    await sharedDeal.getByText(/Продажа 13\s?000/).waitFor();
    assert.match(await sharedDeal.innerText(), /Качество заявки: Обычное/);
    assert.deepEqual(sharedPriceRequests.at(-1), ["east.albion-online-data.com", "1,2"]);
    await page.evaluate(() => { location.hash = "#deal/T4_BAG/1/west/Bridgewatch/Martlock/order"; });
    await sharedDeal.getByText(/Продажа 1\s?299/).waitFor();
    assert.match(await sharedDeal.innerText(), /Расчётная прибыль за штуку: -\d+/);
    let releaseShareQuotes;
    let shareQuoteRequested;
    const requested = new Promise(resolve => { shareQuoteRequested = resolve; });
    const resumeQuotes = new Promise(resolve => { releaseShareQuotes = resolve; });
    await page.route(sharedPrices, async route => {
      shareQuoteRequested();
      await resumeQuotes;
      return route.fallback();
    }, {times: 1});
    await page.locator("#price-refresh").tap();
    await requested;
    try {
      await page.evaluate(() => { location.hash = "#deal/%"; });
      await sharedDeal.waitFor({state:"hidden"});
      assert.equal(await sharedDeal.textContent(), "");
    } finally { releaseShareQuotes(); }
    await page.waitForFunction(() => !document.querySelector("#price-refresh").disabled);
    assert.equal(await sharedDeal.isVisible(), false);
    await page.unroute(sharedPrices);
    const viewport = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(viewport[0] <= viewport[1], viewport);
    await page.locator("#gsOpen").tap();
    await page.locator("#gsInput").fill("сумка");
    await page.locator("#gsList li[data-item]").first().tap();
    await page.locator("#itemName").getByText(/Сумка/).waitFor();
    await page.evaluate(() => { location.hash="#prices/%"; });
    await page.waitForFunction(() => location.hash === "#prices/%");
    await page.goto(base + "/guides/");
    await page.locator('.guide-cover a[href="#production"]').tap();
    await page.locator('.guide-list a[href="/guides/fishing-income/"]').tap();
    await page.locator(".guide-contents summary").tap();
    await page.locator('.guide-contents a[href="#step-2"]').tap();
    assert.equal(await page.locator("section:target").getAttribute("id"), "step-2");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.route(base + "/api/scan-funnel/report?days=7", async route => {
      assert.equal(route.request().headers()["x-admin-key"], "test-owner-key");
      await route.fulfill({json:{from:"2026-11-27",to:"2026-12-03",
        totals:{opened:4,started:3,found:2,added:1,empty:1,failed:0}}});
    });
    await page.goto(base + "/scan-funnel/");
    await page.locator("#funnel-key").fill("test-owner-key");
    await page.getByRole("button", {name:"Показать отчёт"}).tap();
    await page.getByRole("heading", {name:"Этапы"}).waitFor();
    assert.match(await page.locator("#stage-added").innerText(), /50/);
    assert.ok(!page.url().includes("test-owner-key"));
    await page.goto(base + "/#deals");
    await page.evaluate(() => {
      const current = JSON.parse(localStorage.getItem("settings") || "{}");
      localStorage.setItem("settings", JSON.stringify({...current, server:"west", categories:["accessories"],
        tiers:[4], enchants:[0], qualities:[1], from:["Bridgewatch"], to:["Martlock"],
        modes:["instant"], minProfit:50000, minRoi:0, maxRoi:5000, maxAge:3, minVolume:0 }));
    });
    await page.reload();
    await page.waitForFunction(() => Object.hasOwn(ITEMS,"T4_BAG"));
    let priceMode = "fresh";
    await page.route(/albion-online-data\.com.*stats\/prices/, route => {
      const fresh = new Date().toISOString();
      const old = new Date(Date.now() - 12 * 3600000).toISOString();
      return route.fulfill({ json: priceMode === "broken" ? {error:"invalid price response"} : [
        {item_id:"T4_BAG",quality:1,city:"Bridgewatch",sell_price_min:700,sell_price_min_date:fresh},
        {item_id:"T4_BAG",quality:1,city:"Martlock",buy_price_max:10000,buy_price_max_date:priceMode === "old" ? old : fresh},
      ] });
    });
    await page.locator("#scanBtn").tap();
    const empty = page.locator("#emptyState");
    await page.locator('#emptyState[data-reason="profit"]').waitFor();
    await empty.getByRole("button",{name:"Открыть настройку"}).tap();
    assert.equal(await page.locator("#minProfit").inputValue(), "50000");
    assert.equal(await page.evaluate(() => document.activeElement.id), "minProfit");
    await page.locator("#minProfit").fill("0");
    await page.locator("#minProfit").press("Tab");
    priceMode = "old";
    await page.locator("#scanBtn").tap();
    await page.locator('#emptyState[data-reason="stale"]').waitFor();
    await empty.getByRole("button",{name:"Открыть настройку"}).tap();
    assert.equal(await page.locator("#maxAge").inputValue(), "3");
    assert.equal(await page.evaluate(() => document.activeElement.id), "maxAge");
    priceMode = "broken";
    await page.locator("#scanBtn").tap();
    await page.locator('#emptyState[data-reason="network"]').waitFor();
    priceMode = "fresh";
    await empty.getByRole("button",{name:"Повторить незагруженные запросы"}).tap();
    await page.locator("#dealsTable tr[data-item=T4_BAG]").waitFor();
    await page.locator("#dealSearch").fill("nonsense query");
    await page.locator('#emptyState[data-reason="view"]').waitFor();
    await empty.getByRole("button",{name:"Показать все сделки"}).tap();
    await page.locator("#dealsTable tr[data-item=T4_BAG]").waitFor();
    assert.equal(await page.locator("#maxAge").inputValue(), "3");
    await page.goto(base + "/#dashboard");
    await page.locator("#dashboard-scan").tap();
    await page.waitForFunction(() => document.activeElement?.id === "scanResultsHeading");
    assert.equal(new URL(page.url()).hash,"#deals");
    const card = page.locator("#dealsTable tr[data-item=T4_BAG]").first();
    await card.waitFor();
    assert.ok(await card.evaluate(node => {
      const y = cls => node.querySelector(cls).getBoundingClientRect().top;
      return y(".deal-item") < y(".deal-profit") && y(".deal-profit") < y(".deal-buy") && y(".deal-buy") < y(".deal-controls");
    }));
    await page.goto(base + "/black-market/");
    const savedScope = await page.evaluate(() => {
      const current = JSON.parse(localStorage.getItem("settings") || "{}");
      const next = JSON.stringify({...current, server:"west", categories:["accessories"], tiers:[4], enchants:[0],
        qualities:[3], from:["Bridgewatch"], to:["Martlock"], modes:["order"], safeOnly:true,
        minProfit:0, minRoi:0, maxRoi:5000, minVolume:0, maxAge:3 });
      localStorage.setItem("settings", next);
      return next;
    });
    let scopeRequest;
    await page.route(/albion-online-data\.com.*stats\/prices/, route => {
      const url = new URL(route.request().url()), fresh = new Date().toISOString();
      scopeRequest = [url.searchParams.get("locations"), url.searchParams.get("qualities")];
      return route.fulfill({ json:[
        {item_id:"T4_BAG",quality:3,city:"Bridgewatch",sell_price_min:700,sell_price_min_date:fresh},
        {item_id:"T4_BAG",quality:1,city:"Bridgewatch",sell_price_min:300,sell_price_min_date:fresh},
        {item_id:"T4_BAG",quality:1,city:"Black Market",buy_price_max:11000,buy_price_max_date:fresh},
        {item_id:"T4_BAG",quality:3,city:"Martlock",sell_price_min:12000,sell_price_min_date:fresh},
      ] });
    });
    await page.setViewportSize({width:320,height:760});
    await page.getByRole("link",{name:"Открыть сканер Чёрного рынка"}).tap();
    const mode = page.locator("#black-market-mode");
    await mode.waitFor();
    assert.match(new URL(page.url()).hash,/^#deals\/black-market$/);
    assert.ok(await page.locator("[data-preset=bm]").evaluate(el => el.classList.contains("active")));
    assert.equal(await page.locator("#buyIdeasBtn").isVisible(),false);
    await page.waitForFunction(() => Object.hasOwn(ITEMS,"T4_BAG"));
    await page.locator("#scanBtn").tap();
    const scoped = page.locator("#dealsTable tr[data-item=T4_BAG]");
    await scoped.waitFor();
    assert.equal(await scoped.count(),1);
    assert.equal(await scoped.getAttribute("data-q"),"3");
    assert.match(await scoped.locator(".deal-sell").innerText(),/Чёрный рынок/);
    assert.deepEqual(scopeRequest,["Bridgewatch,Black Market","1,2,3"]);
    assert.equal(await page.evaluate(() => localStorage.getItem("settings")),savedScope);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await mode.getByRole("link",{name:"Вернуться к обычному сканированию"}).tap();
    await mode.waitFor({state:"hidden"});
    assert.equal(new URL(page.url()).hash,"#deals");
    assert.equal(await page.evaluate(() => localStorage.getItem("settings")),savedScope);
    assert.deepEqual(errors,[]);
    console.log("Mobile Chromium passed: scan → shopping (320px), guide → server prices → quality watch, shared deal, global search, invalid URL.");
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
