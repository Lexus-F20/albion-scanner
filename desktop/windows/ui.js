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
let lang = navigator.language.startsWith("ru") ? "ru" : "en", items = {}, failed = false;
const lines = new Map(), label = () => lang === "en" ? en : ru;
const itemName = id => items[id][lang === "en" ? 1 : 0] || id;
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
  remove.onclick = () => {lines.delete(key);render();};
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
 $("status").textContent = failed ? label().failed : "";
 choices(); render();
}
$("language").onclick = () => { lang = lang === "en" ? "ru" : "en"; localize(); };
$("query").oninput = choices;
$("stock").onsubmit = event => {
 event.preventDefault();
 const id = $("item").value, quality = Number($("quality").value), quantity = Number($("count").value), key = id + "|" + quality;
 if (!Object.hasOwn(items,id) || !Number.isInteger(quality) || quality < 1 || quality > 5 || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000) return;
 if (!lines.has(key) && lines.size >= 100) { $("status").textContent = label().limit; return; }
 lines.set(key,{id,quality,quantity});
 $("status").textContent = label().added;
 render();
};
$("export").onclick = () => {
 if (!lines.size) return;
 const snapshot = {type:"albion-scanner-inventory",version:1,items:[...lines.values()]};
 const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:"application/json"}));
 const a = document.createElement("a");
 a.href = url; a.download = "albion-inventory.json";
 document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url),10000);
};
localize();
fetch("/items.json").then(res => { if (!res.ok) throw new Error(); return res.json(); }).then(data => {
 items = data;
 $("query").disabled = false;
 choices();
}).catch(() => {failed = true; $("status").textContent = label().failed;});
