(() => {
  "use strict";

  try {
    const theme = JSON.parse(localStorage.getItem("theme"));
    if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  } catch {
    // The operating system's preference still applies if local storage is unavailable.
  }

  const english = {
    "Аккаунт | Albion Scanner": "Account | Albion Scanner",
    "Аккаунт Albion Scanner": "Albion Scanner account",
    "Вход не нужен, чтобы пользоваться сканером.": "You can use the scanner without an account.",
    "Войти по почте и паролю": "Sign in with email and password",
    "Создать аккаунт": "Create an account",
    "Восстановить пароль": "Reset password",
    "При регистрации подтверди почту по ссылке из письма, затем создай пароль. Восстановить пароль тоже можно по почте.": "Use the email link to verify your address and create a password. You can also reset your password by email.",
    "Пароль вводится только на нашей странице входа login.albionscan.online. Аккаунт Google не нужен.": "Only enter your password on our login page, login.albionscan.online. You do not need a Google account.",
    "Пробный вход по приглашению. Аккаунт Google не нужен.": "Invite-only trial. You do not need a Google account.",
    "Войти": "Sign in",
    "Вход по почте": "Sign in with email",
    "Электронная почта": "Email address",
    "Пароль": "Password",
    "Повтори пароль": "Confirm password",
    "Вы вошли как": "Signed in as",
    "Открыть «Мой рынок»": "Open My Market",
    "Выйти из аккаунта": "Sign out",
    "Закупки и синхронизация": "Shopping lists and sync",
    "Вход не меняет сохранённые в браузере списки. Синхронизация по коду остаётся в разделе «Мой рынок», в том числе в Android.": "Signing in does not change lists saved in your browser. Sync by code is still available in My Market, including on Android.",
    "Перейти в «Мой рынок»": "Go to My Market",
    "Облегчённый вход для медленного интернета": "Lightweight sign-in for a slow connection",
    "Вернуться в сканер": "Back to the scanner",
    "Вход выполнен.": "Signed in.",
    "Сначала подтверди почту по ссылке из письма, затем войди снова.": "Verify your email address using the link in your inbox, then sign in again.",
    "Не удалось подтвердить запрос на вход. Начни вход заново.": "Could not verify the sign-in request. Please start again.",
    "Время на вход истекло. Начни вход заново.": "Your sign-in request expired. Please start again.",
    "Не удалось войти. Попробуй ещё раз.": "Could not sign in. Try again.",
    "Вход отменён. Можешь попробовать снова.": "Sign-in cancelled. You can try again.",
    "Создание аккаунта": "Create an account",
    "Получить ссылку": "Get a link",
    "Задай пароль по ссылке из письма.": "Set your password using the link in the email.",
    "Восстановление пароля": "Reset password",
    "Если аккаунт есть, отправим письмо для сброса пароля.": "If you have an account, we will send a password reset email.",
    "Новый пароль": "New password",
    "Сохранить пароль": "Save password",
    "Используй не менее 12 символов.": "Use at least 12 characters.",
    "Пароли не совпадают.": "The passwords do not match.",
    "Пожалуйста, подожди…": "Please wait…",
    "Не удалось выполнить запрос. Попробуй ещё раз.": "Could not complete the request. Try again.",
    "Пароль сохранён. Теперь можно войти.": "Password saved. You can now sign in.",
    "Если адрес подходит для входа, письмо придёт в течение нескольких минут. Проверь «Спам».": "If the address is eligible, the email will arrive in a few minutes. Check your spam folder.",
    "Не удалось связаться с сервисом входа. Попробуй ещё раз.": "Could not reach the sign-in service. Try again.",
    "Вход пока недоступен. Сканером можно пользоваться без аккаунта.": "Sign-in is not available yet. You can use the scanner without an account.",
    "Не удалось проверить вход. Обнови страницу или продолжи без аккаунта.": "Could not check your sign-in status. Reload the page or continue without an account.",
    "Личные загрузки": "Private downloads",
    "Установщики доступны только владельцу сайта.": "Only the site owner can download these installers.",
    "Скачать APK для Android": "Download Android APK",
    "Скачать EXE для Windows": "Download Windows EXE",
    "Статистика регистраций": "Registration statistics",
    "Общее число аккаунтов, подтверждённая почта и регистрации за последние семь суток.": "Total accounts, verified email addresses and registrations over the past seven days.",
    "Всего зарегистрировано": "Total registrations",
    "Подтвердили почту": "Verified email",
    "Зарегистрировались за семь суток": "Registered over seven days",
    "Обновить цифры": "Refresh counts",
    "Проверяю статистику…": "Checking registration statistics…",
    "Нет доступа к статистике.": "Registration statistics are not available to this account.",
    "Статистика временно недоступна.": "Registration statistics are temporarily unavailable.",
    "Выполняем выход…": "Signing out…",
    "Не удалось выйти. Попробуй ещё раз.": "Could not sign out. Try again.",
    "Проверяем доступность входа…": "Checking sign-in availability…",
    "Вход временно недоступен.": "Sign-in is temporarily unavailable.",
    "Вход не настроен.": "Sign-in is not set up.",
    "Не найдено.": "Not found.",
    "Не удалось войти. Проверь почту, пароль и ссылку подтверждения.": "Could not sign in. Check your email, password and verification link.",
    "Недопустимый источник.": "Invalid request origin.",
    "Проверь адрес почты.": "Check the email address.",
    "Проверь поля формы.": "Check the fields.",
    "Проверь ссылку и пароль: от 12 символов, не больше 71 байта; оба поля должны совпадать.": "Check the link and password. Use at least 12 characters, no more than 71 bytes, and make both fields match.",
    "Слишком много попыток. Попробуй через 15 минут.": "Too many attempts. Try again in 15 minutes.",
    "Слишком много попыток. Попробуй через минуту.": "Too many attempts. Try again in a minute.",
    "Ссылка истекла или уже использована. Запроси новую.": "This link expired or has already been used. Request a new one."
  };
  const langParam = new URLSearchParams(location.search).get("lang");
  let lang = langParam;
  if (lang !== "en" && lang !== "ru") {
    try { lang = JSON.parse(localStorage.getItem("lang")); } catch {}
    if (lang !== "en" && lang !== "ru") lang = (navigator.language || "ru").toLowerCase().startsWith("ru") ? "ru" : "en";
  }
  const translate = text => lang === "en" && Object.hasOwn(english, text) ? english[text] : text;
  const get = id => document.getElementById(id);
  const staticNodes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (Object.hasOwn(english, node.nodeValue.trim())) staticNodes.push([node, node.nodeValue]);
  }
  const androidProof = new URLSearchParams(location.hash.slice(1)).get("android");
  const androidReturn = /^[a-f0-9]{64}$/.test(androidProof || "")
    ? () => "/desktop/connect/#platform=android&lang=" + lang + "&p=" + androidProof : null;
  const desktopHash = new URLSearchParams(location.hash.slice(1));
  const desktopProof = desktopHash.get("desktop"), desktopVersion = Number(desktopHash.get("v"));
  const appReturn = androidReturn || (/^[a-f0-9]{64}$/.test(desktopProof || "") &&
    Number.isSafeInteger(desktopVersion) && desktopVersion >= 3 && desktopVersion <= 100000
    ? () => "/desktop/connect/#lang=" + lang + "&p=" + desktopProof + "&v=" + desktopVersion : null);
  const viewURL = result => "/account/?lang=" + lang + (result ? "&result=" + result : "");
  get("account-lite").href = "/account/lite/?lang=" + lang + (appReturn ? location.hash : "");
  const languageButton = get("account-language");
  let statusSource = "";
  const status = get("account-status");
  const anonymous = get("account-anonymous");
  const signedIn = get("account-signed-in");
  const email = get("account-email");
  const logout = get("account-logout");
  const stats = get("account-registration-stats"), statRows = get("registration-totals");
  const refreshStats = get("registration-refresh"), statInfo = get("registration-status");
  let lastStats = null, statsMessage = "", statsRequest = 0;
  function showStats() {
    statRows.hidden = lastStats === null;
    statInfo.textContent = translate(statsMessage);
    statInfo.hidden = !statsMessage;
    if (!lastStats) {
      for (const id of ["registration-total", "registration-verified", "registration-recent"]) get(id).textContent = "";
      return;
    }
    const number = new Intl.NumberFormat(lang);
    get("registration-total").textContent = number.format(lastStats.total);
    get("registration-verified").textContent = number.format(lastStats.verified);
    get("registration-recent").textContent = number.format(lastStats.last7Days);
  }
  async function loadStats() {
    if (stats.hidden || refreshStats.disabled) return;
    const run = ++statsRequest;
    refreshStats.disabled = true;
    lastStats = null; statsMessage = "Проверяю статистику…"; showStats();
    try {
      const response = await fetch("/api/account/registration-stats", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
      });
      if (run !== statsRequest) return;
      if (response.status === 403) {
        statsMessage = "Нет доступа к статистике.";
      } else {
        const values = response.ok && await response.json();
        if (run !== statsRequest) return;
        if (!values || ![values.total, values.verified, values.last7Days].every(v => Number.isSafeInteger(v) && v >= 0) ||
            values.verified > values.total || values.last7Days > values.total) throw new Error("unavailable");
        lastStats = values; statsMessage = "";
      }
    } catch { if (run === statsRequest) statsMessage = "Статистика временно недоступна."; }
    finally { if (run === statsRequest) { refreshStats.disabled = false; showStats(); } }
  }
  refreshStats.addEventListener("click", loadStats);
  stats.addEventListener("toggle", () => { if (stats.open && !lastStats) void loadStats(); });
  const messages = new Map([
    ["verified", "Вход выполнен."],
    ["unverified", "Сначала подтверди почту по ссылке из письма, затем войди снова."],
    ["invalid", "Не удалось подтвердить запрос на вход. Начни вход заново."],
    ["expired", "Время на вход истекло. Начни вход заново."],
    ["failed", "Не удалось войти. Попробуй ещё раз."],
    ["cancelled", "Вход отменён. Можешь попробовать снова."],
  ]);
  const result = new URLSearchParams(location.search).get("result");

  const setStatus = message => {
    statusSource = message;
    status.textContent = translate(message);
    status.hidden = !message;
  };

  const pbForm = get("account-pb-form");
  const pbBox = get("account-pocketbase");
  const pbEmail = get("pb-email"), pbPassword = get("pb-password"), pbConfirm = get("pb-confirm");
  const pbSubmit = get("account-pb-submit");
  let pbMode = "login";
  let code = new URLSearchParams(location.hash.slice(1)).get("code") || "";
  if (code.length > 1024 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(code)) code = "";

  const labels = {
    login: ["Вход по почте", "Войти", ""],
    signup: ["Создание аккаунта", "Получить ссылку", "Задай пароль по ссылке из письма."],
    reset: ["Восстановление пароля", "Получить ссылку", "Если аккаунт есть, отправим письмо для сброса пароля."],
    password: ["Новый пароль", "Сохранить пароль", "Используй не менее 12 символов."],
  };
  function renderLabels(mode) {
    const [title, button, hint] = labels[mode];
    get("account-pb-title").textContent = translate(title);
    get("account-pb-hint").hidden = !hint;
    get("account-pb-hint").textContent = translate(hint);
    pbSubmit.textContent = translate(button);
  }

  function applyLanguage() {
    document.documentElement.lang = lang;
    document.title = translate("Аккаунт | Albion Scanner");
    for (const [node, original] of staticNodes) {
      if (node.isConnected) node.nodeValue = original.replace(original.trim(), translate(original.trim()));
    }
    languageButton.textContent = lang === "en" ? "RU" : "EN";
    languageButton.setAttribute("aria-label", lang === "en" ? "Русская версия" : "English version");
    setStatus(statusSource);
    renderLabels(pbMode);
    showStats();
  }

  languageButton.addEventListener("click", () => {
    lang = lang === "en" ? "ru" : "en";
    try { localStorage.setItem("lang", JSON.stringify(lang)); } catch {}
    applyLanguage();
  });

  function selectMode(mode, focus = false) {
    pbMode = mode;
    const pass = mode === "password";
    const needsPassword = mode === "login" || pass;
    renderLabels(mode);
    get("account-pb-email").hidden = pass;
    get("account-pb-password").hidden = !needsPassword;
    get("account-pb-confirm").hidden = !pass;
    pbEmail.required = !pass;
    pbPassword.required = needsPassword;
    pbPassword.minLength = pass ? 12 : 0;
    pbPassword.autocomplete = pass ? "new-password" : "current-password";
    pbConfirm.required = pass;
    pbPassword.value = pbConfirm.value = "";
    for (const control of pbBox.querySelectorAll("[data-mode]")) {
      control.setAttribute("aria-pressed", String(control.dataset.mode === mode));
    }
    if (focus) (pass ? pbPassword : pbEmail).focus();
  }
  for (const button of pbBox.querySelectorAll("[data-mode]")) {
    button.addEventListener("click", () => {
      if (pbSubmit.disabled) return;
      setStatus("");
      selectMode(button.dataset.mode, true);
    });
  }
  pbForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (pbSubmit.disabled) return;
    const action = pbMode;
    if (action === "password" && pbPassword.value !== pbConfirm.value) {
      setStatus("Пароли не совпадают.");
      pbConfirm.focus();
      return;
    }
    const input = action === "password" ? { token: code, password: pbPassword.value, passwordConfirm: pbConfirm.value } :
      action === "login" ? { email: pbEmail.value, password: pbPassword.value } : { email: pbEmail.value };
    pbSubmit.disabled = true;
    setStatus("Пожалуйста, подожди…");
    try {
      const response = await fetch("/api/account/" + action, {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      const reply = await response.json();
      if (!response.ok || reply?.ok !== true) {
        setStatus(reply?.error || "Не удалось выполнить запрос. Попробуй ещё раз.");
        return;
      }
      if (action === "login") {
        location.replace(appReturn ? appReturn() : viewURL("verified"));
      } else if (action === "password") {
        code = "";
        selectMode("login", true);
        setStatus("Пароль сохранён. Теперь можно войти.");
      } else {
        setStatus("Если адрес подходит для входа, письмо придёт в течение нескольких минут. Проверь «Спам».");
      }
    } catch {
      setStatus("Не удалось связаться с сервисом входа. Попробуй ещё раз.");
    } finally { pbSubmit.disabled = false; }
  });

  if (location.search || location.hash) {
    try {
      history.replaceState(null, "", "/account/");
    } catch {
      // The portal is still usable if the browser blocks history changes.
    }
  }

  const installers = get("account-installers");
  let installerRequest = 0;
  async function loadInstallers() {
    const run = ++installerRequest;
    try {
      const response = await fetch("/api/installers", { credentials: "same-origin", cache: "no-store", redirect: "error" });
      if (!response.ok) return;
      const data = await response.json();
      if (run !== installerRequest || !Array.isArray(data.ready)) return;
      for (const kind of ["android", "windows"]) get("installer-" + kind).hidden = !data.ready.includes(kind);
      installers.hidden = !["android", "windows"].some(kind => data.ready.includes(kind));
    } catch { /* Do not show any links when the owner check is unavailable. */ }
  }

  const loadSession = async () => {
    try {
      const response = await fetch("/api/account/session", {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
      });
      if (!response.ok) throw new Error("session");
      const session = await response.json();
      if (session?.configured !== true) {
        setStatus("Вход пока недоступен. Сканером можно пользоваться без аккаунта.");
        return;
      }
      const userEmail = session.user?.email;
      if (typeof userEmail === "string" && userEmail.length > 0 && !(code && session.mode === "pocketbase")) {
        if (appReturn && session.mode === "pocketbase") { location.replace(appReturn()); return; }
        email.textContent = userEmail;
        signedIn.hidden = false;
        stats.hidden = session.mode !== "pocketbase";
        if (session.mode === "pocketbase") void loadInstallers();
        setStatus(result === "verified" ? messages.get(result) : "");
        return;
      }
      if (session.mode === "pocketbase") {
        pbBox.hidden = false;
        selectMode(code ? "password" : "login", Boolean(code));
      } else {
        anonymous.hidden = false;
      }
      setStatus(result === "verified" ? "" : messages.get(result) ?? "");
    } catch {
      setStatus("Не удалось проверить вход. Обнови страницу или продолжи без аккаунта.");
    }
  };

  logout.addEventListener("click", async () => {
    logout.disabled = true;
    ++installerRequest; installers.hidden = true;
    ++statsRequest; refreshStats.disabled = false;
    lastStats = null; statsMessage = ""; showStats();
    setStatus("Выполняем выход…");
    try {
      const response = await fetch("/api/account/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
      });
      if (!response.ok || (await response.json()).ok !== true) throw new Error("logout");
      location.replace(viewURL());
    } catch {
      logout.disabled = false;
      void loadInstallers();
      setStatus("Не удалось выйти. Попробуй ещё раз.");
    }
  });

  applyLanguage();
  setStatus("Проверяем доступность входа…");
  loadSession();
})();
