const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.ALBION_CHROMIUM_PATH });
  const base = process.env.ALBION_TEST_ORIGIN || "http://127.0.0.1:8765";
  try {
    for (const [lang, width, where, signIn, account, signOut] of [
      ["ru", 320, "mobile", "Войти", "Аккаунт", "Выйти"],
      ["en", 320, "mobile", "Sign in", "Account", "Sign out"],
      ["en", 390, "mobile", "Sign in", "Account", "Sign out"],
      ["en", 1024, "desktop", "Sign in", "Account", "Sign out"],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: where === "mobile", hasTouch: where === "mobile", serviceWorkers: "block" });
      let authenticated = false, logoutRequests = 0, rejectLogout = true;
      await page.route(url => url.origin === base && url.pathname === "/account-nav.js", async route => {
        const response = await route.fetch();
        const body = (await response.text()).replace('"https://albionscan.online"', JSON.stringify(base));
        await route.fulfill({ response, body });
      });
      await page.route(base + "/api/account/session", route => route.fulfill({
        json: { configured: true, mode: "pocketbase", user: authenticated ? { email: "pilot@example.invalid" } : null },
      }));
      await page.route(base + "/api/account/logout", async route => {
        assert.equal(route.request().method(), "POST");
        logoutRequests++;
        if (rejectLogout) return route.fulfill({ status: 503, json: { error: "unavailable" } });
        authenticated = false;
        return route.fulfill({ json: { ok: true } });
      });
      await page.addInitScript(() => { localStorage.setItem("test-existing-guest-data", "keep"); });
      await page.goto(base + "/?lang=" + lang);
      const nav = page.locator("header .account-nav-header");
      const link = nav.getByRole("link", { name: signIn, exact: true });
      const logout = nav.getByRole("button", { name: signOut, exact: true });
      const portalURL = base + "/account/?lang=" + lang;
      await link.waitFor();
      assert.equal(await link.getAttribute("href"), portalURL);
      assert.equal(await logout.isVisible(), false);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

      // Verify the visible entry opens the portal, then simulate an active
      // session and return to the same launcher.
      await link.click();
      await page.waitForURL(/\/account\//);
      authenticated = true;
      await page.goto(base + "/?lang=" + lang);
      await logout.waitFor();
      assert.ok(await nav.getByRole("link", { name: account, exact: true }).isVisible());
      assert.equal(await page.getByText("pilot@example.invalid", { exact: true }).count(), 0);
      assert.ok((await logout.boundingBox()).height >= 44);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (where === "mobile") {
        const brand = await page.locator("header .brand").boundingBox();
        const action = await logout.boundingBox();
        assert.ok(action.y < brand.y + brand.height && brand.y < action.y + action.height, "account actions stay on the brand row");
        await page.locator("#mobile-more summary").tap();
        assert.equal(await page.locator("#mobile-more [data-account-nav]").count(), 0);
        await page.keyboard.press("Escape");
      }

      await logout.click();
      await nav.getByText(lang === "en" ? /Could not sign out/ : /Не удалось выйти/).waitFor();
      assert.ok(await logout.isEnabled());
      rejectLogout = false;
      await logout.click();
      await link.waitFor();
      assert.equal(await logout.isVisible(), false);
      assert.equal(await page.evaluate(() => localStorage.getItem("test-existing-guest-data")), "keep");
      assert.equal(logoutRequests, 2);
      await page.goto(base + "/?lang=" + lang + "#my");
      assert.ok(await page.locator("#open-web-account").isVisible());
      assert.equal(await page.locator("#open-web-account").getAttribute("href"), portalURL);
      await page.close();
    }

    // Preview/legacy/Android origins must not use web account APIs. Their
    // existing My Market link remains usable and carries the current locale.
    const unsupported = await browser.newPage({ serviceWorkers: "block" });
    const requests = [];
    unsupported.on("request", req => { if (new URL(req.url()).pathname.startsWith("/api/account/")) requests.push(req.url()); });
    await unsupported.goto(base + "/?lang=en#my");
    assert.equal(await unsupported.locator(".account-nav-header").isVisible(), false);
    await unsupported.getByRole("link", { name: "Sign in to Albion Scanner", exact: true }).waitFor();
    assert.equal(await unsupported.locator("#open-web-account").getAttribute("href"), "https://albionscan.online/account/?lang=en");
    assert.deepEqual(requests, []);
    console.log("Account navigation: RU, EN, mobile and desktop, logout retry, guest data, legacy host.");
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
