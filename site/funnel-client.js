"use strict";

// Only a short-lived stage mask is kept in the tab. No ID is sent or saved.
function createScanFunnel({ now, storage, allowed, send }) {
  const key = "scan-funnel-v1", duration = 30 * 60 * 1000;
  let memory;
  const bits = { opened: 1, started: 2, found: 4, added: 8, empty: 16, failed: 32 };
  return function track(event, scanSession) {
    try {
      if (!allowed() || !Object.hasOwn(bits, event)) return;
      const t = now();
      const last = memory || JSON.parse(storage.getItem(key) || "null");
      const fresh = last && Number.isFinite(last.touched) && t >= last.touched && t - last.touched < duration;
      const state = fresh ? last : { touched: t, startedAt: t, day: new Date(t).toISOString().slice(0, 10), mask: 0 };
      if (scanSession != null && state.startedAt !== scanSession) return;
      const prior = event === "opened" ? 0 : event === "started" ? 1 : event === "added" ? 4 : 2;
      if (prior && !(state.mask & prior)) return;
      state.touched = t;
      const repeated = !!(state.mask & bits[event]);
      state.mask |= bits[event];
      memory = state;
      try { storage.setItem(key, JSON.stringify(state)); } catch {}
      if (!repeated) void Promise.resolve(send({ event, day: state.day })).catch(() => {});
      return state.startedAt;
    } catch { /* Analytics must not affect the scanner. */ }
  };
}

const funnelOptOutKey = "scan-funnel-off";
function funnelOptedOut() {
  try { return localStorage.getItem(funnelOptOutKey) === "1"; }
  catch { return true; }
}
const scanFunnel = createScanFunnel({
  now: Date.now,
  storage: {
    getItem: key => { try { return sessionStorage.getItem(key); } catch { return null; } },
    setItem: (key, value) => sessionStorage.setItem(key, value),
  },
  allowed: () => ["https://albionscan.online", "https://albion-scanner.alexromanov432.workers.dev"].includes(location.origin) &&
    !window.Capacitor && !funnelOptedOut() && navigator.globalPrivacyControl !== true && navigator.doNotTrack !== "1" &&
    window.doNotTrack !== "1",
  send: data => fetch("/api/scan-funnel/event", {
    method: "POST", headers: { "Content-Type": "application/json" },
    credentials: "omit", referrerPolicy: "no-referrer", keepalive: true, body: JSON.stringify(data),
  }),
});

if (typeof document !== "undefined") {
  const toggle = document.getElementById("scan-funnel-opt-out");
  if (toggle) {
    toggle.checked = funnelOptedOut();
    toggle.addEventListener("change", () => {
      try {
        if (toggle.checked) localStorage.setItem(funnelOptOutKey, "1");
        else localStorage.removeItem(funnelOptOutKey);
      } catch { toggle.checked = true; }
    });
  }
}
