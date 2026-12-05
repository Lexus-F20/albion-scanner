/// <reference path="../pb_data/types.d.ts" />

// Opt in only on the private production service. No credential lives in the code.
onBootstrap((e) => {
  e.next();
  const key = $os.getenv("PB_RESEND_SMTP_KEY");
  if (!key) return;
  if (!/^re_[A-Za-z0-9_-]{16,190}$/.test(key) ||
      !/^[\x21-\x7e]{32}$/.test($os.getenv("PB_SETTINGS_KEY"))) {
    throw new Error("SMTP requires a Resend sending key and encrypted settings.");
  }

  // Resend supports both ports with implicit TLS; restrict the override to those two.
  const port = Number($os.getenv("PB_RESEND_SMTP_PORT") || "465");
  if (port !== 465 && port !== 2465) throw new Error("Invalid Resend TLS port.");

  const settings = e.app.settings();
  const smtp = settings.smtp;
  const meta = settings.meta;
  const from = "no-reply@notify.albionscan.online";
  const appURL = "https://albionscan.online";
  if (smtp.enabled && smtp.host === "smtp.resend.com" && smtp.port === port &&
      smtp.username === "resend" && smtp.password === key && smtp.tls &&
      meta.senderName === "Albion Scanner" && meta.senderAddress === from &&
      meta.appName === "Albion Scanner" && meta.appURL === appURL) return;

  smtp.enabled = true;
  smtp.host = "smtp.resend.com";
  smtp.port = port;
  smtp.username = "resend";
  smtp.password = key;
  smtp.tls = true;
  meta.appName = "Albion Scanner";
  meta.appURL = appURL;
  meta.senderName = "Albion Scanner";
  meta.senderAddress = from;
  try {
    e.app.save(settings);
  } catch {
    // Don't expose the settings payload or credential on configuration errors.
    throw new Error("Could not save encrypted SMTP settings.");
  }
});
