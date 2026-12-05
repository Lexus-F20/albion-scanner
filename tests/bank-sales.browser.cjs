const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const b = await chromium.launch({executablePath: process.env.ALBION_CHROMIUM_PATH});
  try {
    const base = process.env.ALBION_TEST_ORIGIN || "http://127.0.0.1:8765";
    const p = await b.newPage({viewport:{width:320,height:780},isMobile:true,hasTouch:true,locale:"ru-RU",serviceWorkers:"block"});
    const requests = [];
    await p.addInitScript(() => {
      localStorage.setItem("inventoryLines", JSON.stringify([
        {id:"T4_BAG", quality:1, quantity:5}, {id:"T4_BAG", quality:2, quantity:1},
        {id:"T4_CAPE", quality:1, quantity:2}, {id:"T4_SKILLBOOK_NONTRADABLE", quality:1, quantity:11}
      ]));
    });
    await p.route("**/*",route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await p.route(/albion-online-data.com/, async route => {
      const url = new URL(route.request().url());
      if (!url.pathname.includes("/prices/")) return route.fulfill({json:[]});
      requests.push(url);
      const age = minutes => new Date(Date.now() - minutes * 60000).toISOString();
      const quote = (item_id, quality, city, bid, minutes = 2) => ({
        item_id, quality, city, buy_price_max:bid, buy_price_max_date:age(minutes),
        sell_price_min:999999, sell_price_min_date:age(2)
      });
      return route.fulfill({json:[
        quote("T4_BAG", 1, "Bridgewatch", 1000), quote("T4_BAG", 1, "Martlock", 1500),
        quote("T4_BAG", 2, "Thetford", 3000), quote("T4_BAG", 1, "Caerleon", 10000, 300),
        quote("T4_BAG", 1, "Black Market", 99999), quote("T4_CAPE", 1, "Bridgewatch", 100),
        quote("T4_CAPE", 1, "Thetford", 2000), quote("T4_CAPE", 1, "Brecilien", 99999, -10)
      ]});
    });
    const sales = p.locator("#bank-sales");
    await p.goto(base + "/?lang=ru#inventory", { waitUntil:"domcontentloaded" });
    await sales.locator("#bank-sales-item option").last().waitFor({state:"attached"});
    assert.equal(await sales.locator("#bank-sales-item option").count(), 3);
    await sales.locator("#bank-sales-origin").selectOption("Bridgewatch");
    await sales.getByRole("button",{name:"Сравнить продажу",exact:true}).tap();
    const result = sales.locator("#bank-sales-result"), get = () => result.innerText();
    await result.getByText("Лучшая чистая выручка: Martlock",{exact:false}).waitFor();
    assert.match(await get(), /7[\s\u00a0\u202f]?200 серебра/u);
    assert.match(await get(), /укажи расходы или введи 0/);
    await sales.locator("#bank-sales-transport").fill("300");
    assert.match(await get(), /\+2[\s\u00a0\u202f]?100 серебра/u);
    await sales.locator("#bank-sales-quantity").fill("2");
    assert.match(await get(), /\+660 серебра/u);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].searchParams.get("qualities"), "1");
    assert.equal(requests[0].searchParams.get("locations").includes("Black Market"), false);

    await sales.getByRole("button",{name:"Сравнить предметы банка",exact:true}).tap();
    await result.getByText("Что выгоднее везти по одному виду товара",{exact:true}).waitFor();
    const numbers = (await result.locator("ul").allTextContents()).map(text=>text.replace(/[\u00a0\u202f]/gu," "));
    assert.match(numbers[0], /Thetford · 3 840 серебра · доплата после дороги \+3 348 серебра.*Martlock · 7 200 серебра/u);
    assert.match(numbers[1], /Thetford · 2 880 серебра · доплата неизвестна/u);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].searchParams.get("qualities"), "1,2");
    assert.match(requests[1].pathname, /T4_BAG,T4_CAPE/);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    await p.locator("#server").selectOption("west");
    assert.equal(await result.textContent(), "");
    await p.goto(base + "/?lang=en#inventory", { waitUntil:"domcontentloaded" });
    await sales.getByRole("button",{name:"Compare bank items",exact:true}).waitFor();
    await sales.getByRole("button",{name:"Compare sales",exact:true}).tap();
    await result.getByText("Highest net proceeds: Martlock",{exact:false}).waitFor();
    assert.match(await get(), /7,200 silver/u);
    assert.equal(requests.at(-1).hostname, "west.albion-online-data.com");
    console.log("Bank sales: single item and batch, exact quality, transport, market switch and EN, 320px.");
  } finally { await b.close(); }
})().catch(err=>{console.error(err); process.exitCode = 1;});
