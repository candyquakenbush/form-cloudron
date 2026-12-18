// SPDX-License-Identifier: AGPL-3.0-only
import { request } from "node:http";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
const access = randomBytes(32).toString("hex");
Object.assign(process.env, {
  FORM_ORIGIN: "https://form.example.invalid",
  FORM_ACCESS: access,
  FORM_KEY: randomBytes(32).toString("hex"),
  NEXTCLOUD_URL: "https://example.invalid",
  SHARE_TOKEN: "testshare",
  SHARE_PASSWORD: "test",
  PORT: 0,
  OPENAI_API_KEY: "",
  HEVY_API_KEY: "",
});
const { server } = await import("./start.mjs");
if (!server.listening)
  await new Promise((ok, fail) =>
    server.once("listening", ok).once("error", fail),
  );
function test(path, body, cookie = "", origin = process.env.FORM_ORIGIN) {
  return new Promise((resolve, reject) => {
    const r = request(
      {
        host: "127.0.0.1",
        port: server.address().port,
        path,
        method: body ? "POST" : "GET",
        headers: {
          host: "form.example.invalid",
          origin,
          cookie,
          "content-type": "application/json",
        },
      },
      (res) => {
        res.resume();
        res.on("end", () =>
          resolve([res.statusCode, res.headers["set-cookie"]?.[0]]),
        );
      },
    );
    r.on("error", reject);
    r.end(body ? JSON.stringify(body) : undefined);
  });
}
try {
  for (const p of ["/records", "/coach", "/hevy", "/capabilities"])
    assert.equal((await test(p))[0], 401);
  for (const p of [
    "/",
    "/healthz",
    "/logo.png",
    "/LICENSE",
    "/sw.js",
    "/icon.svg",
    "/app.webmanifest",
  ])
    assert.equal((await test(p))[0], 200);
  assert.equal((await test("/login", { code: "bad" }))[0], 401);
  assert.equal(
    (await test("/login", { code: access }, "", "https://other.invalid"))[0],
    403,
  );
  const [status, cookie] = await test("/login", { code: access });
  assert.equal(status, 200);
  assert.match(cookie, /Secure; HttpOnly; SameSite=Strict/);
  assert.equal((await test("/capabilities", null, cookie))[0], 200);
  assert.equal(
    (await test("/capabilities", null, cookie.replace("=", "=1")))[0],
    401,
  );
  console.log("Sign-in, restricted endpoints and public app shell passed");
} finally {
  server.close();
}
