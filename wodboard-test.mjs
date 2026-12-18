// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { week, readDay } from "./extension/week.mjs";
const sunday = week(new Date("2027-03-27T23:30:00Z"));
assert(!sunday.sunday);
assert(week(new Date("2027-06-05T23:30:00Z")).sunday);
assert.deepEqual(
  week(new Date("2027-03-28T11:00Z")).dates,
  week(new Date("2027-03-29T11:00Z")).dates,
);
assert.equal(week(new Date("2023-12-31T10:00Z")).dates[0], "2024-01-01");
const input = { value: "31/12/2023", focus() {}, click() {} };
const box = {
  innerText: "Earlier",
  querySelector: () => true,
  querySelectorAll: () => [{ innerText: "WOD" }, { innerText: "Row" }],
};
globalThis.location = { pathname: "/programming" };
globalThis.document = {
  querySelector: (s) =>
    s === "#date-input"
      ? input
      : s === "#program-container"
        ? box
        : s.startsWith("#select2")
          ? { innerText: "CrossFit" }
          : {
              click() {
                input.value = "01/01/2024";
                box.innerText = "WOD Row";
              },
            },
};
globalThis.setTimeout = (cb) => queueMicrotask(cb);
assert.equal((await readDay("2024-01-01", "CrossFit")).text, "WOD\nRow");
assert((await readDay("2024-01-01", "Other")).error);
input.value = "31/12/2023";
assert.equal(await readDay("2024-01-01", "CrossFit"), null);
const state = {
  config: {
    origin: "https://form.example.invalid",
    key: "test",
    type: "CrossFit",
  },
};
let alarm,
  start,
  posted,
  closed = 0;
globalThis.chrome = {
  storage: {
    local: {
      get: async () => state,
      set: async (v) => Object.assign(state, v),
      setAccessLevel: async () => {},
    },
  },
  runtime: {
    onStartup: { addListener: (f) => (start = f) },
    onMessage: { addListener() {} },
    onInstalled: { addListener() {} },
  },
  alarms: {
    get: async () => true,
    onAlarm: { addListener: (f) => (alarm = f) },
  },
  action: { setBadgeText: async () => {} },
  tabs: {
    create: async () => ({ id: 3 }),
    get: async () => ({
      status: "complete",
      url: "https://www.wodboard.com/programming",
    }),
    reload: async () => {},
    remove: async () => closed++,
  },
  scripting: {
    executeScript: async ({ args: [key, type] }) => [
      {
        result:
          key === week(new Date()).dates[3] ? null : { key, type, text: "Row" },
      },
    ],
  },
};
globalThis.fetch = async (url, opts) => {
  assert.equal(opts.credentials, "omit");
  assert.equal(url, state.config.origin + "/wodboard");
  posted = JSON.parse(opts.body).days;
  return { ok: true, json: async () => ({ accepted: posted.length }) };
};
await import("./extension/worker.js");
await start();
assert.equal(posted.length, 6);
assert.match(state.status, /6\/7/);
await alarm();
assert.equal(closed, 1);
state.next = 0;
await alarm();
assert.equal(closed, 2);
console.log(
  "Sunday rollover, calendar, stale content, partial weeks, startup and retries passed",
);
