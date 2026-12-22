// SPDX-License-Identifier: AGPL-3.0-only
// Run with workerd test test-worker.jsonc. This is a separate local namespace.
import app, { Diary } from "./worker.mjs";
export { Diary };
export default {
  async test(ctrl, env) {
    const origin = "https://test.example.invalid";
    let cookie = "";
    const send = (path, method = "GET", body) =>
      app.fetch(
        new Request(origin + path, {
          method,
          headers: { origin, cookie, "content-type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        }),
        env,
      );
    const login = await send("/login", "POST", { code: env.FORM_ACCESS });
    if (login.status !== 200) throw Error("login " + login.status);
    cookie = login.headers.get("set-cookie").split(";")[0];
    const data = { days: {}, chat: [{ text: "sample" }], targets: [1, 2, 3] };
    const tag = (await (await send("/records")).json())?.tag ?? null;
    const saved = await send("/records", "PUT", { tag, data });
    if (saved.status !== 200) throw Error("save " + saved.status);
    const read = await (await send("/records")).json();
    if (read.data.chat[0].text !== "sample") throw Error("read");
    if ((await send("/records", "PUT", { tag, data })).status !== 409)
      throw Error("conflict");
    const uploadKey = (await (await send("/wodboard/pair", "POST", {})).json())
      .uploadKey;
    const key = new Date().toISOString().slice(0, 10);
    const uploaded = await app.fetch(
      new Request(origin + "/wodboard", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + uploadKey,
        },
        body: JSON.stringify({
          days: [{ key, type: "Sample", text: "Test workout" }],
        }),
      }),
      env,
    );
    if (
      uploaded.status !== 200 ||
      (await (await send("/wodboard")).json()).programme[key].text !==
        "Test workout"
    )
      throw Error("feed");
  },
};
