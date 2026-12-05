"use strict";
const $ = id => document.getElementById(id);
const ru = {
 title:"Помощник для Windows",market:"Данные рынка", explain:"В комплекте официальный установщик Albion Online Data Client 0.1.61. Это отдельная программа: если ты её запустишь, она будет отправлять считанные цены рынка и золота в Albion Online Data Project.",
 install:"Скачать встроенный установщик",scanner:"Открыть сканер сделок",license:"Лицензия MIT",faq:"Справка AODP",stock:"Перенос инвентаря",
 manual:"Клиент AODP не читает содержимое сумки. Собери список из встроенного каталога и скачай JSON. На сайте или в новой версии Android: Инвентарь → Перенос инвентаря (JSON).",
 search:"Название или ID предмета",item:"Предмет",quality:"Качество",count:"Количество",add:"Записать количество",save:"Скачать albion-inventory.json",
 inventory:"Открыть инвентарь сайта",choose:"Выбери предмет",limit:"Не больше 100 позиций.",remove:"Убрать",added:"Количество записано.",
 qualities:["Обычное","Хорошее","Выдающееся","Превосходное","Шедевр"],failed:"Не удалось открыть встроенный каталог."
};
const en = {
 title:"Windows companion",market:"Market data",explain:"Includes the official Albion Online Data Client 0.1.61 installer. If you choose to run that separate client, it sends observed market and gold prices to the Albion Online Data Project.",
 install:"Download bundled installer",scanner:"Open deal scanner",license:"MIT license",faq:"AODP help",stock:"Transfer inventory",
 manual:"AODP does not read your bag. Build a list from the bundled catalog and download the JSON file. On the site or in the new Android build: Inventory → Transfer inventory (JSON).",
 search:"Item name or ID",item:"Item",quality:"Quality",count:"Quantity",add:"Set quantity",save:"Download albion-inventory.json",
 inventory:"Open site inventory",choose:"Pick an item",limit:"Up to 100 items are supported.",remove:"Remove",added:"Quantity saved.",
 qualities:["Normal","Good","Outstanding","Excellent","Masterpiece"],failed:"Could not load the bundled catalog."
};
let lang = navigator.language.startsWith("ru") ? "ru" : "en", items = {};
let current = {state:"checking"}, busy = false, saving = false, generation = 0;
const lines = new Map(), label = () => lang === "en" ? en : ru;
const itemName = id => items[id]?.[lang === "en" ? 1 : 0] || id;
const langText = (r,e) => lang === "en" ? e : r;
function choices() {
 const query = $("query").value.trim().toLowerCase();
 const found = query ? Object.entries(items).filter(([id,names]) => [id,...names].some(s => s?.toLowerCase().includes(query))).slice(0,40) : [];
 $("item").replaceChildren(new Option(label().choose,""), ...found.map(([id]) => new Option(itemName(id) + " · " + id,id)));
 if (found.length === 1) $("item").selectedIndex = 1;
}
function render() {
 $("rows").replaceChildren(...Array.from(lines, ([key,{id,quality,quantity}]) => {
  const li = document.createElement("li"), remove = document.createElement("button");
  li.textContent = itemName(id) + " · " + label().qualities[quality-1] + " × " + quantity;
  remove.type = "button";
  remove.textContent = label().remove;
  remove.onclick = () => {const next = new Map(lines); next.delete(key); save(next);};
  li.append(remove);
  return li;
 }));
 $("export").disabled = !lines.size;
}
function localize() {
 document.documentElement.lang = lang;
 $("language").textContent = lang === "en" ? "RU" : "EN";
 for (const el of document.querySelectorAll("[data-text]")) el.textContent = label()[el.dataset.text];
 const loc = "https://albionscan.online/" + (lang === "en" ? "?lang=en" : "?lang=ru");
 $("scanner").href = loc + "#deals";
 $("inventory").href = loc + "#inventory";
 const q = Number($("quality").value) || 1;
 $("quality").replaceChildren(...label().qualities.map((name,i) => new Option(name, i+1, false, i+1===q)));
 $("status").textContent = "";
 choices(); render(); renderGate();
}
$("language").onclick = () => { lang = lang === "en" ? "ru" : "en"; localize(); };
$("query").oninput = choices;
$("stock").onsubmit = event => {
 event.preventDefault();
 const id = $("item").value, quality = Number($("quality").value), quantity = Number($("count").value), key = id + "|" + quality;
 if (!Object.hasOwn(items,id) || !Number.isInteger(quality) || quality < 1 || quality > 5 || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000) return;
 if (!lines.has(key) && lines.size >= 100) { $("status").textContent = label().limit; return; }
 const next = new Map(lines); next.set(key,{id,quality,quantity}); save(next);
};
$("export").onclick = () => {
 if (!lines.size) return;
 const snapshot = pack(lines);
 const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:"application/json"}));
 const a = document.createElement("a");
 a.href = url; a.download = "albion-inventory.json";
 document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url),10000);
};
const pack = entries => ({type:"albion-scanner-inventory",version:1,items:[...entries.values()]});
const options = {method:"POST",headers:{"Content-Type":"application/json"}};

function renderGate() {
 const state = current.state, available = state === "ready" && $("query").disabled === false;
 $("gate").hidden = available;
 $("tools").hidden = !available;
 const login = state === "login", update = state === "update";
 $("signIn").hidden = !login;
 $("update").hidden = !update;
 $("gateCode").hidden = !login;
 $("retry").disabled = busy;
 $("retry").textContent = langText("Проверить ещё раз","Check again");
 $("logout").textContent = langText("Выйти из приложения","Sign out of the app");
 $("signIn").textContent = langText("Подтвердить вход на сайте","Approve sign-in on the website");
 $("update").textContent = langText("Скачать обновление","Download update");
 if (login) {
  $("signIn").href = current.signIn + "&lang=" + lang;
  $("gateCode").textContent = langText("Код: ","Code: ") + current.code;
 }
 if (update) $("update").href = current.download;
 const copy = {
  login:[langText("Войди, чтобы продолжить","Sign in to continue"),langText("Подтверди вход в браузере на albionscan.online. Приложение откроет главное окно после подтверждения.","Approve sign-in on albionscan.online. The app unlocks its main window once confirmed.")],
  update:[langText("Требуется обновление","Update required"),langText("Скачай новую версию, закрой это окно и запусти новый EXE. Сохранённый инвентарь останется на компьютере.","Download the new version, close this window and launch the new EXE. Saved inventory stays on this computer.")],
  offline:[langText("Не удалось проверить доступ","Could not check access"),langText("Проверь интернет и попробуй снова. Пока сайт недоступен, приложение остаётся закрытым.","Check your connection and try again. The app stays locked while the website cannot be reached.")],
  checking:[langText("Проверяю доступ…","Checking access…"),""], ready:[langText("Открываю инвентарь…","Opening inventory…"),""]
 }[state] || ["", ""];
 $("gateTitle").textContent = copy[0];
 $("gateText").textContent = copy[1];
}
function lock(info) {
 generation++;
 current = info;
 lines.clear();
 items = {};
 $("query").disabled = true;
 $("query").value = "";
 choices();
 render();
 renderGate();
}
async function check() {
 if (busy) return;
 busy = true;
 const checkId = generation;
 renderGate();
 try {
  const res = await fetch("status",{cache:"no-store"});
  if (!res.ok) throw new Error();
  const info = await res.json();
  if (checkId !== generation) return;
  if (info.state !== "ready") { lock(info);return; }
  current = info;
  if (location.hash !== "#transfer") { location.replace("/?lang=" + lang); return; }
  if (!$("query").disabled) return;
  const [a,b] = await Promise.all([fetch("items.json"), fetch("draft")]);
  if (!a.ok || !b.ok) throw new Error();
  const [catalog, draft] = await Promise.all([a.json(), b.json()]);
  if (checkId !== generation) return;
  items = catalog;
  for (const row of draft.items) lines.set(row.id+"|"+row.quality,row);
  $("query").disabled = false;
  choices();
  render();
 } catch { if (checkId === generation) lock({state:"offline"}); }
 finally {busy = false;renderGate();}
}
async function save(next) {
 if (saving || current.state !== "ready") return;
 saving = true;
 const saveId = generation;
 try {
  const res = await fetch("draft",{...options,body:JSON.stringify(pack(next))});
  if (saveId !== generation) return;
  if (!res.ok) {
   if (res.status===403) {lock({state:"checking"});void check();return;}
   throw new Error();
  }
  lines.clear();
  for (const [k,v] of next) lines.set(k,v);
  $("status").textContent = label().added;
  render();
 } catch { if (saveId===generation) $("status").textContent=langText("Не удалось сохранить инвентарь.","Could not save your inventory."); }
 finally {saving = false;}
}
$("signIn").onclick = async event => {
 event.preventDefault();
 try {
  const response = await fetch("open?lang=" + lang, {...options, body:"{}"});
  if (response.ok) {
   $("gateText").textContent = langText("Браузер открыт. Подтверди вход, затем переключись обратно в окно Albion Scanner.", "Browser opened. Approve access, then switch back to Albion Scanner.");
   return;
  }
 } catch {}
 $("gateText").textContent = langText("Не удалось открыть браузер. Проверь, что в Windows выбран браузер по умолчанию, и повтори.", "Could not open the browser. Try again.");
};
$("retry").onclick = check;
$("logout").onclick = async () => {
 const res = await fetch("logout",{...options,body:"{}"}).catch(()=>null);
 if (!res?.ok) {$("status").textContent=langText("Не удалось выйти. Закрой приложение.","Could not sign out. Close the app.");return;}
 lock({state:"checking"});void check();
};
addEventListener("focus",check);
setInterval(() => { void check(); },3000);
$("query").disabled=true;
localize();
void check();
