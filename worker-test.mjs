// SPDX-License-Identifier: AGPL-3.0-only
// Run with workerd test test-worker.jsonc. This is a separate local namespace.
import app, { Diary } from "./worker.mjs";
import { complete, configured } from "./providers.mjs";
export { Diary };
export default {
  async test(ctrl, env) {
    const origin = "https://test.example.invalid";
    // Construct the real provider request under workerd without sending it.
    const [router] = configured({
      OPENROUTER_MODEL: "openrouter/free",
      OPENROUTER_API_KEY: "test-only",
    });
    const simulated = await complete(
      async (url, options) => {
        const request = new Request(url, options);
        if (request.redirect !== "error") throw Error("Unsafe provider redirect");
        return Response.json({
          choices: [{ finish_reason: "stop", message: { content: "ok" } }],
        });
      },
      router,
      "test",
      { schema: {} },
      "sample",
    );
    if (simulated.text !== "ok") throw Error("Provider request");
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
    const status = async (promise) => {
      const r = await promise;
      await r.text();
      return r.status;
    };
    const proof = { code: "a".repeat(64) };
    if ((await status(send("/setup", "POST", proof))) !== 403)
      throw Error("anonymous setup");
    cookie = "__Host-tits-setup=" + "b".repeat(64);
    if ((await (await send("/setup")).json()).mode !== "create")
      throw Error("approval");
    const results = await Promise.all([
      send("/setup", "POST", proof),
      send("/setup", "POST", proof),
    ]);
    await Promise.all(results.map((r) => r.text()));
    if (
      results
        .map((r) => r.status)
        .sort()
        .join() !== "200,409"
    )
      throw Error("setup race " + results.map((r) => r.status));
    cookie = "";
    const login = await send("/login", "POST", proof);
    if (login.status !== 200) throw Error("login " + login.status);
    await login.text();
    cookie = login.headers.get("set-cookie").split(";")[0];
    const data = { days: {}, chat: [{ text: "sample" }], targets: [1, 2, 3] };
    const tag = (await (await send("/records")).json())?.tag ?? null;
    const saved = await send("/records", "PUT", { tag, data });
    await saved.text();
    if (saved.status !== 200) throw Error("save " + saved.status);
    const read = await (await send("/records")).json();
    if (read.data.chat[0].text !== "sample") throw Error("read");
    if ((await status(send("/records", "PUT", { tag, data }))) !== 409)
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
    const {secret}=await (await send("/hevy-push","POST",{action:"enable"})).json();
    const hook=await app.fetch(new Request(origin+"/hevy-webhook",{method:"POST",headers:{authorization:secret}}),env);
    if(hook.status!==200) throw Error("Hevy alarm scheduling "+hook.status);
    await send("/hevy-push","POST",{action:"disable"});
  },
};
