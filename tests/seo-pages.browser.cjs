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

    await page.goto(base + "/");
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
