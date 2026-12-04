const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const br = await chromium.launch({executablePath:process.env.ALBION_CHROMIUM_PATH});
  try {
    const base=process.env.ALBION_TEST_ORIGIN||"http://127.0.0.1:8765";
    const p=await br.newPage({viewport:{width:320,height:780},isMobile:true,hasTouch:true,locale:"ru-RU",serviceWorkers:"block"});
    const errors=[], priceRequests=[];
    let scenario="normal", checked=false;
    p.on("pageerror", e=>errors.push(e.message));
    await p.route(/fonts\.(?:googleapis|gstatic)\.com/, r=>r.abort());
    await p.route(/albion-online-data\.com/, r=>{
      const u=new URL(r.request().url()), city=u.searchParams.get("locations"), qualities=u.searchParams.get("qualities");
      if (u.pathname.includes("/history/")) {
        const to=scenario==="black"?"Black Market":"Martlock";
        return r.fulfill({json:scenario==="no-history"?[]:[{item_id:"T4_BAG",quality:2,location:to,data:[{timestamp:new Date(Date.now()-3600000).toISOString(),avg_price:1000,item_count:70}]}]});
      }
      if (!u.pathname.includes("/prices/")) return r.fulfill({json:[]});
      priceRequests.push([city,qualities,u.hostname]);
      const age=scenario==="stale"?8*3600000:180000;
      const date=new Date(Date.now()-age).toISOString();
      const quote=(c,q,buy,sell)=>({item_id:"T4_BAG",city:c,quality:q,buy_price_max:buy,sell_price_min:sell,buy_price_max_date:date,sell_price_min_date:date});
      const rows=scenario==="no-data"?[]:[
        quote("Bridgewatch",2,550,700), quote("Martlock",2,scenario==="loss"?690:checked?1450:1300,1600),
        quote("Black Market",1,checked?1600:1500,0), quote("Black Market",2,800,0)
      ];
      return r.fulfill({json:rows.filter(x=>city.includes(x.city) && qualities.split(",").includes(String(x.quality)))});
    });
    await p.addInitScript(()=>{
      localStorage.settings=JSON.stringify({server:"europe",qualities:[2],categories:["accessories"],tiers:[4],enchants:[0],from:["Bridgewatch"],to:["Martlock"],modes:["instant"],minProfit:10,minRoi:0,maxAge:3,maxRoi:300});
      localStorage.routeSettings=JSON.stringify({from:"Bridgewatch",to:"Martlock",categories:["accessories"],tiers:[4],enchants:[0],modes:["instant"],limitWeight:true});
    });
    await p.goto(base+"/#route");
    await p.waitForFunction(()=>document.querySelector("#rFrom").value==="Bridgewatch");
    const panel=p.locator("#routePanel"), row=p.locator("#routeTable tr[data-item='T4_BAG']");
    const open=async()=>{if(!await panel.evaluate(e=>e.open))await panel.locator("summary").tap()};
    const run=async()=>{await p.locator("#routeBtn").tap(); await p.waitForFunction(()=>!document.querySelector("#routeBtn").disabled)};
    await run(); await row.waitFor();
    assert.equal(priceRequests[0][0],"Bridgewatch,Martlock","single trip must not fetch all markets");
    await row.locator(".qty-input").fill("1");
    await row.locator(".actual-buy").fill("730");
    await row.locator("[data-bought]").check();
    assert.equal(await row.locator(".qty-input").inputValue(),"1");
    await run(); await row.locator("[data-bought]").waitFor();
    assert.ok(await row.locator("[data-bought]").isChecked());
    assert.equal((await p.evaluate(()=>JSON.parse(localStorage.journal))).length,1);

    scenario="black"; await open(); await p.locator("#rTo").selectOption("Black Market");
    assert.equal(await row.count(),0,"changing destination invalidates prior rows");
    checked=false;
    await run(); await row.waitFor();
    assert.ok(priceRequests.some(([c,q])=>c==="Bridgewatch,Black Market" && q==="1,2"));
    assert.match(await row.innerText(),/1\s?500/);
    checked=true;
    await p.locator("#routeRecheck").tap();
    await row.getByText(/1\s?600/).first().waitFor();
    assert.match(await p.locator("#routeNotice").innerText(),/перепроверены/i);

    await p.locator("#server").selectOption("west");
    assert.equal(await row.count(),0,"changing server invalidates route rows");
    await open(); await p.locator("#rTo").selectOption("Martlock");
    checked=false;
    const fallback=p.locator("#routeAlternatives");
    for (const [mode, text] of [["loss",/Убыточно/],["no-history",/Спрос не подтверждён/],["stale",/Котировки устарели/]]) {
      scenario=mode;
      await run();
      await fallback.getByText(text).first().waitFor({timeout:8000});
      assert.equal(await row.count(),0);
      assert.ok(await fallback.getByRole("link",{name:/Проверить цены/}).count());
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    scenario="no-data"; await run();
    await p.locator("#routeEmpty").getByText(/нет пары котировок/i).waitFor();
    assert.equal(await fallback.isVisible(),false);
    assert.deepEqual(errors,[]);
    console.log("Normal and Black Market trip; refresh, server safety, and no-deal alternatives verified at 320px.");
  } finally {await br.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
