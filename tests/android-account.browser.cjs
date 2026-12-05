const assert = require("node:assert/strict");
const { chromium } = require("playwright");
(async () => {
 const browser=await chromium.launch({executablePath:process.env.ALBION_CHROMIUM_PATH});
 try {
  const base=process.env.ALBION_TEST_ORIGIN||"http://127.0.0.1:8765";
  for (const en of [false,true]) {
   const page=await browser.newPage({viewport:{width:320,height:780},isMobile:true,hasTouch:true,locale:en?"en-US":"ru-RU",serviceWorkers:"block"});
   await page.route(/albion-online-data\.com|fonts\.googleapis\.com/, req=>req.abort());
   const errors = [];
   page.on("pageerror", e=>errors.push(e.message));
   await page.addInitScript(() => {
    window.testAccount = {ready:false, opens:[], resets:0};
    localStorage.inventoryLines = JSON.stringify([{id:"T4_BAG",quality:1,quantity:8}]);
    window.Capacitor = {
      getPlatform: () => "android", isPluginAvailable: name => name === "AlbionAccount",
      registerPlugin: () => ({
        prepare: async () => ({code:"ABCDEF12"}),
        begin: async ({lang}) => { testAccount.opens.push(lang); },
        check: async () => ({state:testAccount.ready?"ready":"login"}),
        signOut: async () => { testAccount.ready=false; testAccount.resets++; },
        openPortal: async () => {testAccount.opens.push("portal");},
      }),
    };
   });
   await page.goto(base + (en ? "/?lang=en#inventory" : "/?lang=ru#inventory"));
   const controls = page.locator(".account-nav-header");
   const signIn=controls.getByRole("link",{name:en?"Sign in":"Войти"});
   await signIn.tap();
   const dialog=page.getByRole("dialog",{name:en?"Approve sign-in in your browser":"Подтверди вход в браузере"});
   await dialog.getByText(/ABCDEF12/).waitFor();
   await dialog.getByRole("button",{name:en?"Open sign-in":"Открыть вход"}).tap();
   await page.waitForFunction(()=>testAccount.opens.length===1);
   await page.evaluate(()=>{testAccount.ready=true;window.dispatchEvent(new Event("focus"));});
   const profile=controls.getByRole("link",{name:en?"Account":"Аккаунт"});
   await profile.waitFor();
   await dialog.waitFor({state:"hidden"});
   await profile.tap();
   await page.waitForFunction(()=>testAccount.opens.includes("portal"));
   await controls.getByRole("button",{name:en?"Sign out":"Выйти"}).tap();
   await signIn.waitFor();
   assert.deepEqual(await page.evaluate(()=>[testAccount.opens,testAccount.resets,JSON.parse(localStorage.inventoryLines)[0].quantity]),[[en?"en":"ru","portal"],1,8]);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
   // Hosted approval starts on canonical account page, then returns to Android with no credential in the link.
   const proof="a".repeat(64);
   await page.route(base+"/api/android/approve",async req=>{
     assert.deepEqual(req.request().postDataJSON(),{proof});
     await req.fulfill({json:{ok:true}});
   });
   await page.goto(base+"/desktop/connect/#platform=android&lang="+(en?"en":"ru")+"&p="+proof);
   await page.locator("#approve").click();
   const returnLink=page.locator("#returnApp a");
   await returnLink.waitFor();
   assert.match(await returnLink.getAttribute("href"),/^intent:\/\/account\/return#Intent;scheme=albionscanner;/);
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log("RU/EN Android sign-in approval, app return, sign-out and inventory preservation verified at 320px.");
 } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
