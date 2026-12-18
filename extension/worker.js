// SPDX-License-Identifier: AGPL-3.0-only
import { week, readDay } from "./week.mjs";
const url = "https://www.wodboard.com/programming",
  store = chrome.storage.local;
const ready = store.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
let running = false;
async function run(force = false) {
  if (running) return;
  running = true;
  let tab, config;
  const paired = async () =>
    JSON.stringify((await store.get("config")).config) ===
    JSON.stringify(config);
  const report = async (message, badge) => {
    if (!(await paired())) return;
    await store.set({
      status: new Date().toLocaleString("en-GB") + " · " + message,
    });
    await chrome.action.setBadgeText({ text: badge });
  };
  try {
    await ready;
    const state = await store.get(["config", "next", "monday"]);
    config = state.config;
    const { dates, sunday } = week(new Date());
    if (
      !config ||
      (!force && state.monday === dates[0] && Date.now() < state.next)
    )
      return;
    await store.set({ monday: dates[0], next: Date.now() + 3600000 });
    await report("Checking WodBoard…", "…");
    tab = await chrome.tabs.create({ url, active: false });
    const days = [];
    let problem = "";
    for (const key of dates) {
      if (!(await paired())) return;
      let loaded = false;
      for (let n = 0; n < 40; n++) {
        await new Promise((r) => setTimeout(r, 500));
        const t = await chrome.tabs.get(tab.id);
        if (t.active) {
          problem = "Check paused while the tab is in use.";
          break;
        }
        if (t.status === "complete" && t.url === url) {
          loaded = true;
          break;
        }
        if (t.status === "complete" && t.url && t.url !== url) break;
      }
      if (!loaded) {
        problem ||= "Check your WodBoard sign-in in Chrome.";
        break;
      }
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: readDay,
        args: [key, config.type],
      });
      if (result?.error) {
        problem = result.error;
        break;
      }
      if (result) days.push(result);
      else if (key !== dates.at(-1)) await chrome.tabs.reload(tab.id);
    }
    if (!(await paired())) return;
    if (!days.length)
      return await report(
        problem || "No programming found yet. Retrying in an hour.",
        "!",
      );
    const r = await fetch(config.origin + "/wodboard", {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + config.key,
      },
      body: JSON.stringify({ days }),
      signal: AbortSignal.timeout(15000),
    });
    if (r.status === 403)
      return await report("Disconnect and pair with Form again.", "!");
    if (!r.ok || (await r.json()).accepted !== days.length) throw Error();
    const full = days.length === 7;
    await store.set({
      next: Date.now() + 3600000 * (full ? (sunday ? 4 : 24) : sunday ? 1 : 4),
    });
    await report(
      days.length +
        "/7 days sent for " +
        dates[0] +
        ". " +
        (problem || (full ? "" : "Missing days will be checked again.")),
      full ? "" : String(days.length),
    );
  } catch {
    if (config)
      await report("Check WodBoard and Form connections. Will retry.", "!");
  } finally {
    running = false;
    if (tab)
      try {
        const t = await chrome.tabs.get(tab.id);
        if (
          !t.active &&
          (t.url === url ||
            t.url?.startsWith("https://www.wodboard.com/users/sign_in"))
        )
          await chrome.tabs.remove(tab.id);
      } catch {}
  }
}
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg === "run" && sender.url === chrome.runtime.getURL("popup.html"))
    void run(true);
});
chrome.runtime.onStartup.addListener(() => run());
chrome.runtime.onInstalled.addListener(() => run());
chrome.alarms.onAlarm.addListener(() => run());
chrome.alarms.get("programme").then((a) => {
  if (!a) return chrome.alarms.create("programme", { periodInMinutes: 30 });
});
