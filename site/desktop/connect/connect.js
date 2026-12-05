"use strict";
const $ = id => document.getElementById(id);
const input = new URLSearchParams(location.hash.slice(1));
const en = input.get("lang") === "en";
const proof = input.get("p"), version = Number(input.get("v"));
const valid = /^[a-f0-9]{64}$/.test(proof || "") && Number.isSafeInteger(version) && version >= 2;
const t = (ru, english) => en ? english : ru;
document.documentElement.lang = en ? "en" : "ru";
document.querySelector("h1").textContent = t("Подключение Albion Scanner для Windows","Connect Albion Scanner for Windows");
$("help").textContent = t("Разрешай вход только если сам только что открыл Albion Scanner на своём компьютере. Сверь код с тем, что показан в EXE.",
  "Only approve if you just started Albion Scanner on your computer. Match the code shown in the app.");
$("login").textContent = t("Войти на сайте", "Sign in on the website");
$("login").href = "/account/?" + (en ? "lang=en" : "lang=ru");
$("after").textContent = t("После входа вернись сюда и нажми «Разрешить доступ».","After signing in, come back here and click Allow access.");
$("approve").textContent = t("Разрешить доступ","Allow access");
if (!valid) $("result").textContent = t("Открой эту страницу из EXE.", "Open this page from the Windows app.");
else {
  $("code").hidden = false;
  $("code").firstElementChild.textContent = t("Код:", "Code:");
  $("digits").textContent = proof.slice(0, 8).toUpperCase();
  $("approve").disabled = false;
}
$("approve").onclick = async () => {
  $("approve").disabled = true;
  let success = false;
  try {
    const response = await fetch("/api/desktop/approve", {method:"POST",
      headers:{"Content-Type":"application/json"}, body:JSON.stringify({proof, version})});
    success = response.ok;
    $("result").textContent = success
      ? t("Доступ разрешён. Вернись в приложение.","Access granted. Return to the app.")
      : response.status === 401 ? t("Сначала войди на сайте, затем повтори.","Sign in on the website, then try again.")
      : response.status === 426 ? t("Эта версия требует обновления.","This version needs an update.")
      : t("Подключение не удалось. Попробуй снова из приложения.","Could not connect. Try again from the app.");
  } catch { $("result").textContent = t("Не удалось связаться с сайтом.","Could not reach the website."); }
  finally { $("approve").disabled = success; }
};
