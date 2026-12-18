// SPDX-License-Identifier: AGPL-3.0-only
const el = (id) => document.getElementById(id);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const origin = tab.url?.startsWith("https://") ? new URL(tab.url).origin : "";
el("site").textContent = origin || "Open Form over HTTPS.";
el("pair").disabled = !origin;
async function render() {
  const { config, status } = await chrome.storage.local.get([
    "config",
    "status",
  ]);
  el("setup").hidden = !!config;
  el("paired").hidden = !config;
  el("destination").textContent = config
    ? config.type + " → " + config.origin
    : "";
  el("status").textContent = status || "";
}
chrome.storage.onChanged.addListener(render);
await render();
el("pair").onclick = async () => {
  const type = el("kind").value.trim();
  try {
    if (
      !type ||
      !(await chrome.permissions.request({ origins: [origin + "/*"] }))
    )
      throw Error();
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [origin],
      func: async (expected) => {
        if (
          location.origin !== expected ||
          !document.querySelector('meta[name="form-programme"]')
        )
          return;
        const r = await fetch("/wodboard/pair", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
          redirect: "error",
        });
        if (r.ok) return (await r.json()).uploadKey;
      },
    });
    if (!/^[a-f0-9]{64}$/.test(result)) throw Error();
    await chrome.storage.local.set({ config: { type, origin, key: result } });
    chrome.runtime.sendMessage("run");
  } catch {
    el("status").textContent =
      "Open Form 0.3 or later, sign in and allow access to that site.";
  }
};
el("run").onclick = () => chrome.runtime.sendMessage("run");
el("off").onclick = async () => {
  const { config } = await chrome.storage.local.get("config");
  await chrome.storage.local.clear();
  await chrome.action.setBadgeText({ text: "" });
  if (config)
    await chrome.permissions.remove({ origins: [config.origin + "/*"] });
};
