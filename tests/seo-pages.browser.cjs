const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.ALBION_CHROMIUM_PATH });
  try {
    const base = process.env.ALBION_TEST_ORIGIN || "http://127.0.0.1:8765";
    const page = await browser.newPage({ viewport: { width: 320, height: 760 }, isMobile: true, hasTouch: true, locale: "ru-RU", serviceWorkers: "block" });
    await page.route(/albion-online-data\.com/, route => route.fulfill({ json: [] }));
    await page.route(/fonts\.(?:googleapis|gstatic)\.com/, route => route.abort());
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const xml = await (await page.request.get(base + "/sitemap.xml")).text();
    const paths = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, u]) => new URL(u).pathname);
    const narrow = async path => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path);
    for (const path of paths) {
      const response = await page.goto(base + path, { waitUntil: "domcontentloaded" });
      assert.equal(response.status(), 200, path);
      await page.locator("main h1:visible").first().waitFor();
      await narrow(path);
    }

    for (const lang of ["ru", "en"]) {
      await page.goto(base + "/?lang=" + lang);
      const nav = page.locator(".home-section-links");
      await nav.waitFor();
      const links = await nav.locator("a").evaluateAll(anchors => anchors.map(a => [a.getAttribute("href"), a.textContent]));
      assert.deepEqual(links.map(([href]) => href), ["market","black-market","routes","inventory"].map(slug => (lang === "en" ? "/en/" : "/") + slug + "/"));
      assert.ok(links.every(([, label]) => /[А-Яа-яЁё]/.test(label) === (lang === "ru")));
      await narrow(lang + " home shortcuts");
      const hero = page.locator("#dashboard-market-guide");
      const marketPath = lang === "en" ? "/en/market/" : "/market/";
      assert.equal(await hero.getAttribute("href"), marketPath);
      assert.equal(await hero.textContent(), lang === "en" ? "Compare city prices" : "Сравни цены по городам");
      await hero.tap();
      await page.waitForURL(base + marketPath);
      assert.equal(await page.locator("html").getAttribute("lang"), lang);
      await page.goBack();
      await nav.waitFor();
      await nav.locator("a").last().tap();
      await page.waitForURL(base + (lang === "en" ? "/en/inventory/" : "/inventory/"));
    }

    await page.goto(base + "/?lang=ru");
    await page.evaluate(() => localStorage.setItem("craftSubtab", JSON.stringify("journals")));
    for (const [path, tab] of [["/farming/", "farm"], ["/enchanting/", "enchant"], ["/craft/", "craft"]]) {
      await page.goto(base + path);
      await page.locator(`a[href="/#craft/${tab}"]`).first().tap();
      await page.locator("#ctab-" + tab).waitFor();
      await page.waitForFunction(t => document.querySelector(`[data-ctab="${t}"]`).getAttribute("aria-pressed") === "true", tab);
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.craftSubtab)), "journals");
      await narrow(path + " tool");
    }
    await page.locator('[data-ctab="enchant"]').tap();
    await page.waitForURL(/#craft\/enchant$/);
    await page.locator("#ctab-enchant").waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.craftSubtab)), "enchant");
    await page.goBack();
    await page.locator("#ctab-craft").waitFor();
    await page.goto(base + "/#craft");
    await page.locator("#ctab-enchant").waitFor();
    await page.goto(base + "/#craft/not-a-tool");
    await page.locator("#ctab-enchant").waitFor();

    await page.goto(base + "/routes/");
    await page.locator('a[href="/#route"]').first().tap();
    await page.waitForFunction(() => document.getElementById("rTripCost").value === "0");
    if (!await page.locator("#routePanel").evaluate(el => el.open)) await page.locator("#routePanel summary").tap();
    await page.locator("#rTripCost").waitFor();
    await narrow("route");
    await page.goto(base + "/black-market/");
    await page.locator('a[href="/#deals/black-market"]').first().tap();
    await page.locator("#black-market-mode").waitFor();
    await page.goto(base + "/market/");
    await page.locator('a[hreflang="en"]').tap();
    await page.waitForURL(/\/en\/market\/$/);
    await page.locator("main h1").waitFor();
    assert.equal(await page.locator("html").getAttribute("lang"), "en");
    await page.evaluate(() => localStorage.setItem("lang", JSON.stringify("ru")));
    await page.locator('a[href="/?lang=en#prices"]').tap();
    await page.waitForURL(/\?lang=en#prices$/);
    await page.waitForFunction(() => document.documentElement.lang === "en");
    await page.locator("#langBtn").tap();
    await page.waitForURL(/\/#prices$/);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.lang)), "ru");
    await narrow("localized market scanner");
    for (const [path, lang, prefix] of [["/inventory/","ru","/?lang=ru"], ["/en/inventory/","en","/?lang=en"]]) {
      await page.goto(base + path);
      await page.locator(`a[href="${prefix}#inventory/import"]`).tap();
      const importPanel = page.locator("#inventory-image-import");
      await importPanel.locator('[data-action="icons"]').waitFor();
      assert.equal(await importPanel.evaluate(el=>el.open), true);
      assert.equal(await page.locator("html").getAttribute("lang"),lang);
      await narrow(path + " image import");
      await page.goto(base + path);
      await page.locator(`a[href="${prefix}#inventory/sell"]`).tap();
      await page.locator("#bank-sales-title").waitFor();
      await page.waitForFunction(()=>document.activeElement?.id==="bank-sales-title");
    }
    for (const [path, prefix] of [["/guides/fishing-income/","/?lang=ru"], ["/en/guides/fishing-income/","/?lang=en"]]) {
      await page.goto(base + path);
      await page.locator(`a[href="${prefix}#inventory/fishing"]`).tap();
      await page.locator("#fish-fee").waitFor();
      assert.equal(await page.locator("#fish-panel").evaluate(el=>el.open),true);
      await page.waitForFunction(()=>document.activeElement?.id==="inventory-value-form");
      await narrow(path + " catch calculator");
      await page.goto(base + path);
      const marketPath = path.startsWith("/en/") ? "/en/market/" : "/market/";
      await page.locator(`main a[href="${marketPath}"]`).tap();
      await page.waitForURL(base + marketPath);
    }
    let marketMode = "prices", marketRequests = 0;
    await page.route(/albion-online-data\.com\/api\/v2\/stats\/prices\/(T4_BAG|T4_METALBAR)\.json/, route => {
      const url = new URL(route.request().url());
      marketRequests++;
      assert.equal(url.searchParams.get("qualities"), "1");
      assert.ok(url.searchParams.get("locations").includes("Thetford"));
      if (marketMode === "error") return route.fulfill({ status: 503, json: {} });
      if (marketMode === "empty") return route.fulfill({ json: [] });
      const now = new Date();
      return route.fulfill({ json: [
        { item_id: "T4_BAG", quality: 1, city: "Thetford", sell_price_min: 12000,
          sell_price_min_date: new Date(+now - 600000).toISOString(),
          buy_price_max: 10000, buy_price_max_date: new Date(+now - 7 * 3600000).toISOString() },
        { item_id: "T4_BAG", quality: 1, city: "Martlock", sell_price_min: 15000,
          sell_price_min_date: "0001-01-01T00:00:00", buy_price_max: 0 },
      ] });
    });
    for (const [path, language, stale, noDate] of [
      ["/market/", "ru", /Устарела/, "Нет даты"], ["/en/market/", "en", /Stale/, "No date"],
    ]) {
      const before = marketRequests;
      marketMode = "prices";
      await page.goto(base + path);
      assert.equal(marketRequests, before, "no network request until user asks for prices");
      await page.locator("#market-preview-load").tap();
      const results = page.locator("#market-preview-results");
      const thetford = results.getByRole("row").filter({ hasText: "Thetford" });
      await thetford.getByText(stale).waitFor();
      assert.equal(await thetford.locator("td").first().locator("strong").innerText(), new Intl.NumberFormat(language === "en" ? "en-US" : "ru-RU").format(12000));
      assert.ok((await thetford.getByText(stale).innerText()).includes("UTC"));
      await results.getByRole("row").filter({ hasText: "Martlock" }).getByText(noDate, {exact:true}).waitFor();
      await narrow(path + " quote table");
      await page.locator("#market-preview-server").selectOption("west");
      assert.equal(await results.isVisible(), false, "server change clears old rows");
      await page.locator("#market-preview-item").selectOption("T4_METALBAR");
      assert.equal(await page.locator("#market-preview-details").getAttribute("href"), "/?lang=" + language + "#prices/T4_METALBAR/1/west");
      marketMode = "empty";
      await page.locator("#market-preview-load").tap();
      await page.locator("#market-preview-status").getByText(/нет наблюдений|No observations/).waitFor();
      marketMode = "error";
      await page.locator("#market-preview-load").tap();
      await page.locator("#market-preview-status").getByText(/Не удалось загрузить|Couldn’t load/).waitFor();
      assert.equal(await results.isVisible(), false);
    }

    for (const language of ["ru", "en"]) {
      await page.goto(base + "/?lang=" + language + "#route");
      const source = page.locator('#rFrom option[value="Thetford"]');
      await source.waitFor({state: "attached"});
      assert.equal(await source.textContent(), "Thetford");
      assert.equal(await page.locator('#rTo option[value="Caerleon"]').textContent(), "Caerleon");
    }

    for (const [slug, tab, selector] of [
      ["black-market", "deals/black-market", "#black-market-mode"],
      ["routes", "route", "#routePanel"],
    ]) {
      await page.goto(base + "/" + slug + "/");
      await page.getByRole("link", { name: "English", exact: true }).tap();
      await page.waitForURL(base + "/en/" + slug + "/");
      assert.equal(await page.locator("html").getAttribute("lang"), "en");
      await narrow("English " + slug);
      await page.getByRole("link", { name: "Русский", exact: true }).tap();
      await page.waitForURL(base + "/" + slug + "/");
      await page.getByRole("link", { name: "English", exact: true }).tap();
      await page.locator('a[href="/?lang=en#' + tab + '"]').first().tap();
      await page.waitForURL(base + "/?lang=en#" + tab);
      await page.locator(selector).waitFor();
      await page.waitForFunction(() => document.documentElement.lang === "en");
    }

    await page.route("**/api/account/session", route => route.fulfill({ json: { configured: true, mode: "pocketbase", user: null } }));
    await page.goto(base + "/account/?lang=en");
    await page.getByRole("heading", { name: "Albion Scanner account" }).waitFor();
    await page.getByRole("heading", { name: "Sign in with email" }).waitFor();
    await page.getByLabel("Email address", { exact: true }).fill("tester@example.invalid");
    await page.getByLabel("Password", { exact: true }).fill("test-password-not-real");
    await page.getByRole("button", { name: "Русская версия" }).tap();
    await page.getByRole("heading", { name: "Аккаунт Albion Scanner" }).waitFor();
    assert.equal(await page.locator("#pb-password").inputValue(), "test-password-not-real");
    await narrow("localized account portal");

    assert.deepEqual(errors, []);
    console.log(`Verified ${paths.length} public pages at 320px and deep links into the working tools.`);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
