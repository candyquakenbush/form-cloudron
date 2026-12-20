// SPDX-License-Identifier: AGPL-3.0-only
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { timingSafeEqual, createHash, createHmac } from "node:crypto";
import { handler } from "./api.mjs";
import { storage } from "./nextcloud.mjs";
const env = process.env,
  origin = env.FORM_ORIGIN;
if (
  !origin ||
  new URL(origin).origin !== origin ||
  !origin.startsWith("https://") ||
  !env.FORM_ACCESS ||
  env.FORM_ACCESS.length < 32
)
  throw Error("Set HTTPS origin and a random 32+ character access code.");
const api = handler(),
  store = storage(env);
const feed = storage(env, fetch, true),
  uploadKey = createHmac("sha256", env.FORM_ACCESS)
    .update("wodboard-write-v1:" + origin)
    .digest("hex");
let uploads = Promise.resolve();
const hash = (s) => createHash("sha256").update(s).digest();
const equal = (a, b) => timingSafeEqual(hash(a), hash(b));
const sign = (expires) =>
  expires +
  "." +
  createHmac("sha256", env.FORM_ACCESS)
    .update(origin + expires)
    .digest("hex");
const assets = {
  "/": "index.html",
  "/app.webmanifest": "app.webmanifest",
  "/icon.svg": "icon.svg",
  "/sw.js": "sw.js",
};
const types = [
  "text/html",
  "application/manifest+json",
  "image/svg+xml",
  "text/javascript",
];
let failures = [],
  queue = Promise.resolve();
export const server = createServer(async (req, res) => {
  const path = req.url;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  function send(status, value) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  }
  async function json(max) {
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > max) throw Error();
    }
    return JSON.parse(raw);
  }
  try {
    if (path === "/healthz") return send(200, { ok: true });
    if (
      req.method === "GET" &&
      ["/source.tar.gz", "/LICENSE", "/logo.png"].includes(path)
    ) {
      const body = readFileSync(new URL("." + path, import.meta.url));
      res.writeHead(200, {
        "Content-Type":
          path === "/LICENSE"
            ? "text/plain; charset=utf-8"
            : path === "/logo.png"
              ? "image/png"
              : "application/gzip",
      });
      return res.end(body);
    }
    if (req.method === "GET" && Object.hasOwn(assets, path)) {
      const bytes = readFileSync(
        new URL("./public/" + assets[path], import.meta.url),
      );
      res.writeHead(200, {
        "Content-Type":
          types[Object.keys(assets).indexOf(path)] + "; charset=utf-8",
      });
      return res.end(bytes);
    }
    if (path === "/wodboard" && req.method === "POST") {
      if (
        req.headers.host !== new URL(origin).host ||
        req.headers["content-type"] !== "application/json" ||
        !equal(req.headers.authorization || "", "Bearer " + uploadKey)
      )
        return send(403, {});
      const days = await json(200000)
        .then((x) => x?.days)
        .catch(() => null);
      if (!Array.isArray(days) || !days.length || days.length > 7)
        return send(400, {});
      const additions = {};
      for (const d of days) {
        if (
          typeof d?.key !== "string" ||
          !/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(d.key) ||
          !(Math.abs(Date.parse(d.key) - Date.now()) < 9 * 86400000) ||
          new Date(d.key).toISOString().slice(0, 10) !== d.key ||
          additions[d.key] ||
          typeof d.text !== "string" ||
          !d.text.trim() ||
          d.text.length > 20000 ||
          typeof d.type !== "string" ||
          !d.type.trim() ||
          d.type.length > 100
        )
          return send(400, {});
        additions[d.key] = { type: d.type, text: d.text };
      }
      const pending = uploads.then(async () => {
        const prev = await feed.read();
        const programme = { ...prev?.data.programme, ...additions };
        for (const k of Object.keys(programme))
          if (Date.parse(k) < Date.now() - 28 * 86400000) delete programme[k];
        await feed.write(
          { programme, updated: Date.now(), count: days.length },
          prev?.tag ?? null,
        );
      });
      uploads = pending.catch(() => {});
      await pending;
      return send(200, { accepted: days.length });
    }
    if (
      req.headers.host !== new URL(origin).host ||
      req.headers["sec-fetch-site"] === "cross-site" ||
      (req.method !== "GET" &&
        (req.headers.origin !== origin ||
          req.headers["content-type"] !== "application/json"))
    )
      return send(403, {});
    const cookie = (value, ttl) =>
      res.setHeader(
        "Set-Cookie",
        "__Host-form=" +
          value +
          "; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
          ttl,
      );
    if (path === "/login" && req.method === "POST") {
      failures = failures.filter((t) => Date.now() - t < 60000);
      if (failures.length >= 10)
        return send(429, { error: "Wait a minute before trying again." });
      const { code } = await json(1024);
      if (typeof code !== "string" || !equal(code, env.FORM_ACCESS)) {
        failures.push(Date.now());
        return send(401, { error: "Check your Tits access code." });
      }
      cookie(sign(Date.now() + 30 * 86400000), 2592000);
      return send(200, { ok: true });
    }
    const token =
        req.headers.cookie?.match(/(?:^|; *)__Host-form=([^;]+)/)?.[1] || "",
      expiry = Number(token.split(".")[0]);
    if (!expiry || expiry <= Date.now() || !equal(token, sign(expiry)))
      return send(401, { error: "Connect to Tits again." });
    if (path === "/wodboard/pair" && req.method === "POST")
      return send(200, { uploadKey });
    if (path === "/wodboard" && req.method === "GET")
      return send(200, (await feed.read())?.data || { programme: {} });
    if (path === "/logout" && req.method === "POST") {
      cookie("", 0);
      return send(200, {});
    }
    if (path === "/records" && req.method === "GET")
      return send(200, await store.read());
    if (path === "/records" && req.method === "PUT") {
      const { data, tag } = await json(6000000);
      const pending = queue.then(async () => {
        const existing = await store.read();
        if ((existing?.tag ?? null) !== tag)
          throw Object.assign(Error("Changes detected on another device."), {
            status: 409,
          });
        return store.write(data, tag);
      });
      queue = pending.catch(() => {});
      return send(200, await pending);
    }
    if (["/coach", "/hevy", "/capabilities"].includes(path))
      return await api(req, res);
    send(404, {});
  } catch (e) {
    send(e.status || 502, {
      error: e.status ? e.message : "Connection failed. Check server settings.",
    });
  }
}).listen(Number(env.PORT || 3000), env.PORT === "0" ? "127.0.0.1" : "0.0.0.0");
