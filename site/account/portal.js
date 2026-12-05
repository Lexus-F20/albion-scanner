(() => {
  "use strict";

  try {
    const theme = JSON.parse(localStorage.getItem("theme"));
    if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  } catch {
    // The operating system's preference still applies if local storage is unavailable.
  }

  const get = id => document.getElementById(id);
  const status = get("account-status");
  const anonymous = get("account-anonymous");
  const signedIn = get("account-signed-in");
  const email = get("account-email");
  const logout = get("account-logout");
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
    status.textContent = message;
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
  function selectMode(mode, focus = false) {
    pbMode = mode;
    const pass = mode === "password";
    const needsPassword = mode === "login" || pass;
    const [title, button, hint] = labels[mode];
    get("account-pb-title").textContent = title;
    get("account-pb-email").hidden = pass;
    get("account-pb-password").hidden = !needsPassword;
    get("account-pb-confirm").hidden = !pass;
    get("account-pb-hint").hidden = !hint;
    get("account-pb-hint").textContent = hint;
    pbEmail.required = !pass;
    pbPassword.required = needsPassword;
    pbPassword.minLength = pass ? 12 : 0;
    pbPassword.autocomplete = pass ? "new-password" : "current-password";
    pbConfirm.required = pass;
    pbPassword.value = pbConfirm.value = "";
    pbSubmit.textContent = button;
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
        location.replace("/account/?result=verified");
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
        email.textContent = userEmail;
        signedIn.hidden = false;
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
    setStatus("Выполняем выход…");
    try {
      const response = await fetch("/api/account/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
      });
      if (!response.ok || (await response.json()).ok !== true) throw new Error("logout");
      location.replace("/account/");
    } catch {
      logout.disabled = false;
      setStatus("Не удалось выйти. Попробуй ещё раз.");
    }
  });

  setStatus("Проверяем доступность входа…");
  loadSession();
})();
