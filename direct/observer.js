// Runs in Chrome's isolated world. Never type, click or read the composer.
(() => {
  if (globalThis.__museReplies || window !== top) return;
  globalThis.__museReplies = true;
  let url,
    enabled = false,
    observer,
    timer,
    last = "",
    inFlight = false,
    dirty = false;
  function snapshot() {
    const rows = [...document.querySelectorAll("[data-message-id]")]
      .filter((e) => !e.parentElement?.closest("[data-message-id]"))
      .slice(-20);
    return rows.flatMap((e) => {
      const role =
        e.dataset.messageRole ||
        e.dataset.messageAuthorRole ||
        e.dataset.role ||
        "";
      const id = e.dataset.messageId;
      if (/^(assistant|agent|muse)$/i.test(role)) {
        const text = (e.innerText || e.textContent || "").trim();
        if (!text) return [];
        return [{ id, kind: "reply", size: text.length }];
      }
      if (!/^(user|human)$/i.test(role)) return [];
      const state = deliveryState(e);
      const kind = state === "failed" || state === "delivered" ? state : "user";
      return [{ id, kind, size: 0 }];
    });
  }
  async function scan(force = false) {
    if (!chrome.runtime?.id) {
      observer?.disconnect();
      clearInterval(pulse);
      return;
    }
    if (inFlight) {
      dirty = true;
      return;
    }
    const href = location.href;
    if (url !== href) {
      url = href;
      last = "";
      enabled = false;
      observer?.disconnect();
    }
    if (!/^https:\/\/muse\.ai\/thread\/[\da-f-]{36}$/.test(href)) return;
    inFlight = true;
    try {
      const rows = enabled ? snapshot() : [];
      const sig = JSON.stringify(rows);
      if (!force && enabled && sig === last) return;
      const response = await chrome.runtime.sendMessage({
        href,
        rows,
        attached: enabled,
      });
      if (location.href !== href) {
        dirty = true;
        return;
      }
      if (!response?.ok) {
        last = "";
        return;
      }
      if (response.watch && !enabled) {
        enabled = true;
        observer = new MutationObserver(schedule);
        observer.observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: [
            "data-message-role",
            "data-message-id",
            "data-delivery-status",
            "role",
            "aria-label",
            "data-role",
            "data-message-author-role",
          ],
        });
        dirty = true;
      } else if (!response.watch) {
        enabled = false;
        observer?.disconnect();
      }
      last = sig;
    } catch {
      last = "";
    } finally {
      inFlight = false;
      if (dirty) {
        dirty = false;
        schedule();
      }
    }
  }
  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void scan();
    }, 180);
  }
  const pulse = setInterval(() => void scan(true), 15000);
  addEventListener("pageshow", schedule);
  addEventListener("popstate", schedule);
  globalThis.navigation?.addEventListener("navigatesuccess", schedule);
  void scan(true);
})();
