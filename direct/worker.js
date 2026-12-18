// config.js is private to the service worker. Only the local receiver knows
// which agent conversation, if any, should be notified.
importScripts("config.js");
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    !sender.tab ||
    sender.tab.incognito ||
    sender.url !== msg?.href ||
    !/^https:\/\/muse\.ai\/thread\/[\da-f-]{36}$/.test(sender.url)
  )
    return;
  fetch("http://127.0.0.1:19374/observe", {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + profileKey,
    },
    body: JSON.stringify({
      chat: sender.url.split("/").pop(),
      rows: msg.rows,
      attached: msg.attached,
      tab: sender.tab.id,
      version: chrome.runtime.getManifest().version,
    }),
    signal: AbortSignal.timeout(3500),
  })
    .then((r) => (r.ok ? r.json() : { ok: false }))
    .then(reply, () => reply({ ok: false }));
  return true;
});
async function attach() {
  const tabs = await chrome.tabs.query({ url: "https://muse.ai/*" });
  for (const tab of tabs)
    if (!tab.incognito && !tab.discarded && tab.id)
      await chrome.scripting
        .executeScript({ target: { tabId: tab.id }, files: ["observer.js"] })
        .catch(() => {});
}
chrome.runtime.onInstalled.addListener(attach);
chrome.runtime.onStartup.addListener(attach);
chrome.action.onClicked.addListener(attach);
