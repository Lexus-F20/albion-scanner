"use strict";

(() => {
  const script = document.currentScript;
  // Preserve the choice from the previous scanner-only switch.
  const key = "scan-funnel-off";
  const browserOptOut = navigator.globalPrivacyControl === true ||
    navigator.doNotTrack === "1" || window.doNotTrack === "1";
  let storageAvailable = true;
  let optedOut = true;
  try { optedOut = localStorage.getItem(key) === "1"; }
  catch { storageAvailable = false; }

  for (const link of document.querySelectorAll(".site-privacy-link")) {
    // The main app switches language in-place; update the destination when it changes.
    const update = () => { link.href = document.documentElement.lang === "en" ? "/en/privacy/" : "/privacy/"; };
    update();
    new MutationObserver(update).observe(document.documentElement, { attributeFilter: ["lang"] });
  }

  const toggle = document.getElementById("privacy-analytics");
  if (toggle) {
    const status = document.getElementById("privacy-status");
    const show = message => { status.textContent = status.dataset[message]; };
    toggle.checked = !browserOptOut && storageAvailable && !optedOut;
    toggle.disabled = browserOptOut || !storageAvailable;
    show(browserOptOut ? "browser" : storageAvailable ? "ready" : "unavailable");
    toggle.addEventListener("change", () => {
      try {
        if (toggle.checked) localStorage.removeItem(key);
        else localStorage.setItem(key, "1");
        show("saved");
      } catch {
        toggle.checked = false;
        toggle.disabled = true;
        show("unavailable");
      }
    });
  }

  const token = script?.dataset.analyticsToken;
  if (window.Capacitor || browserOptOut || !storageAvailable || optedOut || !/^[a-f0-9]{32}$/i.test(token || "")) return;
  const beacon = document.createElement("script");
  beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
  beacon.crossOrigin = "anonymous";
  beacon.referrerPolicy = "no-referrer";
  beacon.dataset.cfBeacon = JSON.stringify({ token });
  document.body.append(beacon);
})();
