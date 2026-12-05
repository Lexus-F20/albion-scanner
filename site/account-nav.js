(() => {
  "use strict";

  // The canonical web origin is the only one with an account session. Do not
  // make account API requests from the legacy domain, previews or Android.
  const webOrigin = "https://albionscan.online";
  const lang = typeof LANG !== "undefined" && LANG === "en" ? "en" : "ru";
  const accountURL = new URL("/account/", webOrigin);
  accountURL.searchParams.set("lang", lang);
  const links = [...document.querySelectorAll("[data-account-link]")];
  links.forEach(link => { link.href = accountURL.href; });
  if (location.origin !== webOrigin || !links.length) return;

  const copy = lang === "en" ? {
    signIn: "Sign in", account: "Account", logout: "Sign out",
    busy: "Signing out…", done: "Signed out.", failed: "Could not sign out. Try again.",
  } : {
    signIn: "Войти", account: "Аккаунт", logout: "Выйти",
    busy: "Выполняем выход…", done: "Ты вышел из аккаунта.", failed: "Не удалось выйти. Попробуй ещё раз.",
  };
  const nav = [...document.querySelectorAll("[data-account-nav]")].map(root => ({
    root, link: root.querySelector("[data-account-link]"),
    logout: root.querySelector("[data-account-logout]"), status: root.querySelector("[data-account-status]"),
  }));

  let signedIn = false, signingOut = false, pendingCheck;
  const render = () => {
    for (const {root, link, logout} of nav) {
      root.setAttribute("data-no-i18n", "");
      link.textContent = signedIn ? copy.account : copy.signIn;
      if (!signedIn && document.activeElement === logout) link.focus({ preventScroll: true });
      logout.textContent = copy.logout;
      logout.hidden = !signedIn;
      logout.disabled = signingOut;
      root.hidden = false;
    }
  };
  const setStatus = (source, message) => {
    for (const {status} of nav) status.textContent = status === source ? message : "";
  };
  const request = (path, method, signal) => fetch("/api/account/" + path, {
    method, signal, credentials: "same-origin", cache: "no-store", redirect: "error",
  });
  const refresh = async () => {
    if (pendingCheck || signingOut) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    pendingCheck = controller;
    try {
      const response = await request("session", "GET", controller.signal);
      if (!response.ok) return;
      const session = await response.json();
      if (controller.signal.aborted) return;
      signedIn = session.configured === true && typeof session.user?.email === "string" && session.user.email.length > 0;
      render();
    } catch {
      // A network failure should not hide guest tools or falsely report a logout.
    } finally {
      clearTimeout(timeout);
      if (pendingCheck === controller) pendingCheck = undefined;
    }
  };

  for (const {link, logout, status} of nav) {
    logout.addEventListener("click", async () => {
      if (!signedIn || signingOut) return;
      const restoreFocus = document.activeElement === logout;
      signingOut = true;
      pendingCheck?.abort();
      pendingCheck = undefined;
      render();
      setStatus(status, copy.busy);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await request("logout", "POST", controller.signal);
        if (!response.ok || (await response.json()).ok !== true) throw new Error("logout");
        signedIn = false;
        setStatus(status, copy.done);
      } catch {
        setStatus(status, copy.failed);
      } finally {
        clearTimeout(timeout);
        signingOut = false;
        render();
        if (restoreFocus && document.activeElement === document.body) {
          (signedIn ? logout : link).focus({ preventScroll: true });
        }
      }
    });
  }

  render();
  refresh();
  window.addEventListener("pageshow", event => { if (event.persisted) refresh(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
})();
