(() => {
  "use strict";
  const origin = location.origin;
  const locale = () => document.documentElement.lang === "en";
  const localPost = async (path, body = {}) => fetch("/_desktop/" + path, {
    method: "POST", cache: "no-store", headers: {"Content-Type":"application/json"}, body: JSON.stringify(body),
  });
  const postOpen = async url => {
    try {
      if (!(await localPost("external", {url})).ok) throw Error();
    } catch { alert(locale() ? "Could not open this link in the browser." : "Не удалось открыть ссылку в браузере."); }
  };
  document.addEventListener("click", event => {
    const link = event.target.closest?.("a[href]");
    if (!link || link.hasAttribute("download")) return;
    const url = new URL(link.href, location.href);
    if (!/^https?:$/.test(url.protocol)) return;
    if (url.origin === origin) { if (link.target === "_blank") link.removeAttribute("target"); return; }
    event.preventDefault();
    void postOpen(url.href);
  }, true);
  async function check() {
    try {
      const result = await fetch("/_desktop/state", {cache:"no-store"});
      if (!result.ok || (await result.json()).state !== "ready") location.replace("/_desktop/sign-in");
    } catch { location.replace("/_desktop/sign-in"); }
  }
  window.addEventListener("pageshow", check);
  setInterval(check, 8000);
  document.addEventListener("DOMContentLoaded", () => {
    const bar = document.getElementById("desktop-tools");
    if (!bar) return;
    const update = () => {
      const en = locale();
      bar.querySelector("strong").textContent = en ? "Windows app · Albion Online Data Project" : "Windows-приложение · Albion Online Data Project";
      bar.querySelector("a").textContent = en ? "Download official AODP client" : "Скачать официальный клиент AODP";
      bar.querySelector("[data-desktop-legacy]").textContent = en ? "Windows v2 drafts" : "Черновики Windows v2";
      bar.querySelector("button").textContent = en ? "Sign out" : "Выйти из аккаунта";
    };
    new MutationObserver(update).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
    update();
    bar.querySelector("button").onclick = async () => {
      try { if ((await localPost("logout")).ok) location.replace("/_desktop/sign-in"); }
      catch { alert(locale()?"Could not sign out. Close the app.":"Не удалось выйти. Закрой приложение."); }
    };
  });
})();
