"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const query = new URLSearchParams(location.search);
  const en = query.get("lang") === "en" || (!query.has("lang") && /^en\b/i.test(navigator.language));
  const lang = en ? "en" : "ru";
  const t = (ru, english) => en ? english : ru;
  const s = new URLSearchParams(location.hash.slice(1));
  const valid = value => /^[a-f0-9]{64}$/.test(value || "");
  const version = Number(s.get("v"));
  const app = valid(s.get("android"))
    ? new URLSearchParams({platform:"android", lang, p:s.get("android")})
    : valid(s.get("desktop")) && Number.isSafeInteger(version) && version >= 3 && version <= 100000
      ? new URLSearchParams({lang, p:s.get("desktop"), v:String(version)}) : null;
  const form = $("signin"), button = $("submit"), status = $("status");
  const regular = $("regular");
  regular.href = "/account/?lang=" + lang + (app ? location.hash : "");
  document.documentElement.lang = lang;
  for (const [id, ru, english] of [
    ["heading","Облегчённый вход","Lightweight sign-in"],
    ["intro","Войди с почтой и паролем. Google не нужен.","Sign in with email and password. Google is not required."],
    ["email-label","Электронная почта","Email address"],
    ["password-label","Пароль","Password"],
    ["submit","Войти","Sign in"],
    ["regular","Полная страница аккаунта и восстановление пароля","Full account page and password recovery"],
  ]) $(id).textContent = t(ru, english);
  document.title = $("heading").textContent + " | Albion Scanner";
  if (location.hash) try { history.replaceState(null, "", "/account/lite/?lang=" + lang); } catch {}
  const onlineError = () => t("Не удалось связаться с сервером входа. Проверь соединение и попробуй снова.", "Could not reach the sign-in server. Check your connection and try again.");
  const finish = () => {
    $("password").value = "";
    if (app) { location.replace("/desktop/connect/#" + app.toString()); return; }
    form.hidden = true;
    status.textContent = t("Ты вошёл в аккаунт.", "You are signed in.");
    regular.textContent = t("Открыть личный кабинет", "Open your account");
  };
  const request = (path, init = {}) => fetch("/api/account/" + path, {
    credentials:"same-origin", cache:"no-store", redirect:"error", signal:typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(10000) : undefined, ...init,
  });
  let started = false, done = false;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled || done) return;
    started = true;
    button.disabled = true;
    status.textContent = t("Входим…", "Signing in…");
    try {
      const response = await request("login", {method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({email:$("email").value.trim(), password:$("password").value})});
      if (response.ok && (await response.json()).ok === true) { done = true; finish(); return; }
      status.textContent = response.status === 401
        ? t("Не удалось войти. Проверь почту, пароль и подтверждение аккаунта.", "Could not sign in. Check your email, password and account verification.")
        : response.status === 429
          ? t("Слишком много попыток. Попробуй через 15 минут.", "Too many attempts. Try again in 15 minutes.")
          : onlineError();
    } catch { status.textContent = onlineError(); }
    finally { button.disabled = done; }
  });
  button.disabled = false;
  // A slow status check must not block form entry or override its result.
  void request("session").then(r => r.ok ? r.json() : null).then(result => {
    if (!started && typeof result?.user?.email === "string" && result.user.email.length > 0) { done = true; finish(); }
  }).catch(() => {});
})();
