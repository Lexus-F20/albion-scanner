(() => {
  "use strict";
  const cap = window.Capacitor;
  if (cap?.getPlatform?.() !== "android") return;
  // This app loads the Android bridge directly without bundling @capacitor/core.
  const client = cap.Plugins?.AlbionAccount;
  if (!client || typeof client.prepare !== "function") return;
  const en = LANG === "en";
  const lang = en ? "en" : "ru";
  const t = (ru, english) => en ? english : ru;
  const nav = document.querySelector("[data-account-nav]");
  const link = nav.querySelector("[data-account-link]");
  const logout = nav.querySelector("[data-account-logout]");
  const status = nav.querySelector("[data-account-status]");
  let signed = false, started = false, checking = false, epoch = 0;
  nav.hidden = false;
  const dialog = document.createElement("dialog");
  dialog.id = "android-account-dialog";
  dialog.className = "panel";
  dialog.style.width = "min(30rem, calc(100% - 1rem))";
  dialog.style.color = "var(--text)";
  dialog.setAttribute("data-no-i18n", "");
  dialog.setAttribute("aria-labelledby", "android-account-heading");
  const heading = document.createElement("h2");
  heading.id = "android-account-heading";
  heading.textContent = t("Подтверди вход в браузере", "Approve sign-in in your browser");
  const code = document.createElement("p");
  const note = document.createElement("p");
  note.textContent = t("Код на albionscan.online должен совпасть. Пароль вводится только на сайте. После подтверждения нажми «Вернуться в приложение».",
    "Match the code on albionscan.online. Only enter your password on the site. After approval, tap Return to the app.");
  const open = document.createElement("button"), cancel = document.createElement("button");
  open.className = "btn primary";
  cancel.className = "btn ghost";
  open.textContent = t("Открыть вход", "Open sign-in");
  cancel.textContent = t("Закрыть", "Close");
  dialog.append(heading, code, note, open, document.createTextNode(" "), cancel);
  document.body.append(dialog);

  const update = () => {
    link.textContent = signed ? t("Аккаунт","Account") : t("Войти","Sign in");
    logout.hidden = !signed;
    logout.textContent = t("Выйти","Sign out");
  };
  const error = () => { status.textContent = t("Не удалось проверить вход. Попробуй ещё раз.","Could not check sign-in. Please try again."); };
  const check = async () => {
    if (checking) return;
    checking = true;
    const run = epoch;
    try {
      const current = await client.check();
      if (run !== epoch) return;
      if (current.state === "offline") { if (signed || started) error(); return; }
      signed = current.state === "ready";
      update();
      if (signed) {
        started = false;
        status.textContent = "";
        if (dialog.open) dialog.close();
      } else if (started) {
        status.textContent = t("Ожидаю подтверждение в браузере.", "Waiting for approval in the browser.");
      } else status.textContent = "";
    } catch { if (run === epoch) error(); }
    finally { checking = false; }
  };
  for (const entry of document.querySelectorAll("[data-account-link]")) {
    entry.addEventListener("click", async event => {
      event.preventDefault();
      try {
        if (signed) { await client.openPortal({lang}); return; }
        const data = await client.prepare();
        if (!/^[0-9A-F]{8}$/.test(data.code || "")) return error();
        code.textContent = t("Код: ", "Code: ") + data.code;
        if (!dialog.open) dialog.showModal();
      } catch { error(); }
    });
  }
  open.addEventListener("click", async () => {
    open.disabled = true;
    try { await client.begin({lang}); started = true; }
    catch {
      note.textContent = t("Не удалось открыть браузер. Попробуй ещё раз.","Could not open the browser. Try again.");
    } finally { open.disabled = false; }
  });
  cancel.addEventListener("click", () => dialog.close());
  logout.addEventListener("click", async () => {
    epoch++;
    logout.disabled = true;
    try {
      await client.signOut();
      signed = false;
      started = false;
      update();
      status.textContent = t("Ты вышел из приложения.", "You signed out of the app.");
      link.focus();
    } catch { error(); }
    finally { logout.disabled = false; }
  });
  update();
  void check();
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void check(); });
  setInterval(() => { if (!document.hidden && (started || signed)) void check(); }, 12000);
})();
