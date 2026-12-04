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
  const google = get("account-google");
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
      if (typeof userEmail === "string" && userEmail.length > 0) {
        email.textContent = userEmail;
        signedIn.hidden = false;
        setStatus(result === "verified" ? messages.get(result) : "");
        return;
      }
      google.hidden = session.google !== true;
      anonymous.hidden = false;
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
