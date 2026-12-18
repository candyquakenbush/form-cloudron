// SPDX-License-Identifier: AGPL-3.0-only
export function week(now) {
  const date = new Date(
    now.toLocaleDateString("sv-SE", { timeZone: "Europe/London" }) +
      "T12:00:00Z",
  );
  const sunday = date.getUTCDay() === 0;
  date.setUTCDate(date.getUTCDate() + 1 - date.getUTCDay());
  return {
    sunday,
    dates: Array.from({ length: 7 }, (_, i) =>
      new Date(+date + i * 86400000).toISOString().slice(0, 10),
    ),
  };
}
export async function readDay(key, type) {
  const q = (s) => document.querySelector(s),
    pause = () => new Promise((r) => setTimeout(r, 350));
  const selected = () =>
    q("#date-input")
      ?.value.split("/")
      .reverse()
      .map((x) => x.padStart(2, "0"))
      .join("-");
  const box = () => q("#program-container");
  const matches = () =>
    q("#select2-class_type_id-container")?.innerText.trim().toLowerCase() ===
    type.toLowerCase();
  if (location.pathname !== "/programming" || !selected())
    return { error: "Sign in to WodBoard in Chrome." };
  if (!matches())
    return { error: "Check the class name and default class on WodBoard." };
  const old = box()?.innerText;
  const current = selected() === key;
  if (!current) {
    const [y, m, d] = key.split("-").map(Number);
    const cell = () =>
      q(
        'button[data-pika-year="' +
          y +
          '"][data-pika-month="' +
          (m - 1) +
          '"][data-pika-day="' +
          d +
          '"]',
      );
    const input = q("#date-input");
    input.focus();
    input.click();
    await pause();
    if (!cell()) {
      q(key > selected() ? ".pika-next" : ".pika-prev")?.click();
      await pause();
    }
    if (!cell()) return { error: "Cannot select a date on WodBoard." };
    cell().click();
  }
  for (let i = 0; i < 9; i++) {
    await pause();
    const text = box()?.innerText;
    if (
      selected() !== key ||
      !text ||
      (!current && old === text) ||
      !box().querySelector("h3") ||
      !box().querySelector("li")
    )
      continue;
    await pause();
    if (matches() && selected() === key && box()?.innerText === text) {
      const blocks = Array.from(box().querySelectorAll("h3,li"))
        .map((x) => x.innerText.trim())
        .filter(Boolean);
      if (blocks.length > 1) return { key, type, text: blocks.join("\n") };
    }
  }
  return null;
}
