"use strict";
const $ = id => document.getElementById(id);
const input = new URLSearchParams(location.hash.slice(1));
const android = input.get("platform") === "android";
const en = input.get("lang") === "en";
const proof = input.get("p"), version = Number(input.get("v"));
const nativeWindows = !android && version >= 3;
const valid = /^[a-f0-9]{64}$/.test(proof || "") && (android || (Number.isSafeInteger(version) && version >= 2));
const t = (ru, english) => en ? english : ru;
document.documentElement.lang = en ? "en" : "ru";
document.querySelector("h1").textContent = android ? t("Вход в Albion Scanner на Android","Sign in to Albion Scanner on Android") : t("Подключение Albion Scanner для Windows","Connect Albion Scanner for Windows");
$("help").textContent = android ? t("Разрешай вход только если сам нажал «Войти» в приложении Albion Scanner. Сверь код из приложения.",
  "Only approve if you tapped Sign in inside Albion Scanner. Match the code shown in the app.") : t("Разрешай вход только если сам только что открыл Albion Scanner на своём компьютере. Сверь код с тем, что показан в EXE.",
  "Only approve if you just started Albion Scanner on your computer. Match the code shown in the app.");
$("login").textContent = t("Войти на сайте", "Sign in on the website");
$("login").href = (android || nativeWindows ? "/account/lite/?" : "/account/?") + (en ? "lang=en" : "lang=ru");
$("after").textContent = t("После входа вернись сюда и нажми «Разрешить доступ».","After signing in, come back here and click Allow access.");
$("approve").textContent = t("Разрешить доступ","Allow access");
$("returnApp").firstElementChild.textContent = t("Вернуться в приложение","Return to the app");
if (nativeWindows) {
  $("help").textContent = t("Сверь код с тем, что показан в окне Albion Scanner. Если код совпадает, разреши вход.", "Match the code in the Albion Scanner window before approving.");
  $("after").textContent = t("Если ты уже вошёл, сразу нажми «Разрешить доступ».", "If you are already signed in, choose Allow access.");
}
if (!valid) $("result").textContent = t("Открой эту страницу из приложения Albion Scanner.", "Open this page from the Albion Scanner app.");
else {
  if (android) {
    $("login").removeAttribute("target");
    $("login").href += "#android=" + proof;
  }
  if (nativeWindows) {
    $("login").removeAttribute("target");
    $("login").href += "#desktop=" + proof + "&v=" + version;
  }
  $("code").hidden = false;
  $("code").firstElementChild.textContent = t("Код:", "Code:");
  $("digits").textContent = proof.slice(0, 8).toUpperCase();
  $("approve").disabled = false;
}
$("approve").onclick = async () => {
  $("approve").disabled = true;
  let success = false;
  try {
    const response = await fetch(android ? "/api/android/approve" : "/api/desktop/approve", {method:"POST",
      headers:{"Content-Type":"application/json"}, body:JSON.stringify(android ? {proof} : {proof, version})});
    success = response.ok;
    $("returnApp").hidden = !android || !success;
    $("result").textContent = success
      ? nativeWindows
        ? t("Вход подтверждён. Переключись в окно Albion Scanner на панели задач: сканер откроется сам.", "Sign-in approved. Switch to the Albion Scanner window on your taskbar; the scanner opens automatically.")
        : t("Доступ разрешён. Вернись в приложение.","Access granted. Return to the app.")
      : response.status === 401 ? t("Сначала войди на сайте, затем повтори.","Sign in on the website, then try again.")
      : response.status === 426 ? t("Эта версия требует обновления.","This version needs an update.")
      : t("Подключение не удалось. Попробуй снова из приложения.","Could not connect. Try again from the app.");
  } catch { $("result").textContent = t("Не удалось связаться с сайтом.","Could not reach the website."); }
  finally { $("approve").disabled = success; }
};
