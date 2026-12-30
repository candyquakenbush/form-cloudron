// SPDX-License-Identifier: AGPL-3.0-only
import { Buffer } from "node:buffer";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { syncHevy } from "./hevy.mjs";
import { codec } from "./seal.mjs";
import { createApp } from "./app.mjs";

function fail(status, message) {
  throw Object.assign(Error(message), { status });
}
export function encryptedStore(env, storage, feed = false) {
  const key = feed ? "wodboard" : "diary";
  const { seal, open } = codec(env, feed);
  // Only the read-only projections may share a decoded snapshot. Always check
  // the durable revision, including after writes from another request.
  let view;
  return {
    async readView() {
      const saved = await storage.get(key);
      if (!saved) return null;
      if (view?.tag !== saved.tag)
        view = { tag: saved.tag, data: open(Buffer.from(saved.body)) };
      return view;
    },
    async read() {
      const saved = await storage.get(key);
      return saved
        ? { tag: saved.tag, data: open(Buffer.from(saved.body)) }
        : null;
    },
    async write(data, tag) {
      if (
        feed
          ? !data?.programme
          : !data?.days ||
            !Array.isArray(data.chat) ||
            !Array.isArray(data.targets) ||
            data.targets.length !== 3 ||
            !data.targets.every((n) => Number.isFinite(n) && n > 0)
      )
        fail(400, "Import your records first.");
      const body = Uint8Array.from(seal(JSON.stringify(data)));
      if (body.length > 7500000) fail(413, "Diary too large. Export a backup.");
      const next = randomUUID();
      await storage.transaction(async (tx) => {
        const previous = await tx.get(key);
        if ((previous?.tag ?? null) !== tag)
          fail(409, "Another device changed the file.");
        await tx.put(key, { tag: next, body });
      });
      view = undefined;
      return { tag: next };
    },
  };
}
export function makeDiary(env, storage, remote = fetch) {
  const route = createApp(
    { ...env, pluginStore: storage },
    encryptedStore(env, storage),
    encryptedStore(env, storage, true),
    remote,
  );
  return async (request) => {
    const url = new URL(request.url);
    // Personal Hevy notifications are wake-ups only. Never trust submitted workout data.
    if (url.pathname === "/hevy-webhook") {
      if (request.method !== "POST" || url.origin !== env.FORM_ORIGIN || !env.HEVY_API_KEY)
        return error(403, "Unavailable");
      const token = request.headers.get("authorization")?.match(/^(?:Bearer )?([a-f0-9]{64})$/i)?.[1];
      if (!token) return error(401, "Unauthorised");
      const fingerprint = digest(token);
      const accepted = await storage.transaction(async tx => {
        const config = await tx.get("hevy-push");
        if (!config || config.digest !== fingerprint) return false;
        // Coalesce duplicate deliveries and acknowledge before calling Hevy.
        const now = Date.now();
        if (!(await tx.getAlarm())) await tx.setAlarm(now + 1000);
        await tx.put("hevy-push", {...config, received:now});
        return true;
      });
      return accepted ? info({ok:true}) : error(401, "Unauthorised");
    }
    const req = {
      url: url.pathname,
      date: url.searchParams.get("date"),
      method: request.method,
      headers: { ...Object.fromEntries(request.headers), host: url.host },
      setEncoding() {},
      async *[Symbol.asyncIterator]() {
        if (!request.body) return;
        const decoder = new TextDecoder();
        for await (const chunk of request.body)
          yield decoder.decode(chunk, { stream: true });
        yield decoder.decode();
      },
    };
    const headers = new Headers();
    let status = 200,
      body;
    await route(req, {
      setHeader: (k, v) => headers.set(k, v),
      writeHead(code, extra) {
        status = code;
        for (const [k, v] of Object.entries(extra)) headers.set(k, v);
      },
      end(value) {
        body = value;
      },
    });
    return new Response(body, { status, headers });
  };
}
const files = new Set([
  "/",
  "/manage/",
  "/chat/",
  "/chat/app.webmanifest",
  "/log/",
  "/log/app.webmanifest",
  "/sw.js",
  "/icon.svg",
  "/app.webmanifest",
  "/logo.png",
  "/LICENSE",
  "/source.tar.gz",
]);
const routes = new Set([
  "/dashboard",
  "/quick-meal",
  "/sync-hevy",
  "/hevy-push",
  "/hevy-webhook",
  "/setup",
  "/login",
  "/logout",
  "/records",
  "/capabilities",
  "/coach",
  "/hevy",
  "/wodboard",
  "/wodboard/pair",
  "/diary-plugin",
  "/diary-link",
]);
function error(status, message) {
  return Response.json(
    { error: message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
export async function serve(request, env) {
  const { pathname, origin, protocol } = new URL(request.url);
  if (protocol !== "https:" || (env.FORM_ORIGIN && origin !== env.FORM_ORIGIN))
    return error(403, "Invalid site address.");
  if (files.has(pathname) && ["GET", "HEAD"].includes(request.method)) {
    const asset = await env.ASSETS.fetch(request);
    const response = new Response(asset.body, asset);
    response.headers.set("Cache-Control", "no-cache");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    if (pathname === "/sw.js")
      response.headers.set("Content-Type", "text/javascript");
    if (pathname.endsWith(".webmanifest"))
      response.headers.set("Content-Type", "application/manifest+json");
    return response;
  }
  if (pathname !== "/healthz" && !routes.has(pathname))
    return error(404, "Not found.");
  if (!env.DIARY) return error(503, "Missing diary binding.");
  if (env.FORM_ACCESS !== undefined || env.FORM_KEY !== undefined) {
    if (
      !(env.FORM_ACCESS?.length >= 32) ||
      !/^[a-f0-9]{64}$/i.test(env.FORM_KEY || "") ||
      env.FORM_ACCESS === env.FORM_KEY
    )
      return error(503, "Check the existing Cloudflare secrets.");
    if (pathname === "/healthz") return Response.json({ ok: true });
    if (pathname === "/setup") return info({ mode: "legacy" });
  }
  try {
    return await env.DIARY.get(env.DIARY.idFromName("personal-v1")).fetch(
      request,
    );
  } catch {
    return error(502, "Could not reach the diary. Check the Worker settings.");
  }
}

const hex = /^[a-f0-9]{64}$/;
const random = () => randomBytes(32).toString("hex");
const digest = (value) => createHash("sha256").update(value).digest("hex");
function info(data, extra = {}) {
  return Response.json(data, {
    headers: { "Cache-Control": "no-store", ...extra },
  });
}

// One owner per deployment. Only the browser whose cookie fingerprint the
// administrator approved may initialise an empty store.
export function personalDiary(env, storage) {
  if (env.FORM_KEY) return makeDiary(env, storage);
  const origin = env.FORM_ORIGIN;
  let handle;
  return async (request) => {
    const path = new URL(request.url).pathname;
    const setup = path === "/setup";
    const account = await storage.get("owner-v1");
    if (account) {
      if (account.origin !== origin)
        return error(403, "Use the original diary address.");
      if (setup) {
        if (request.method !== "GET")
          return error(409, "Already set up. Sign in instead.");
        return info({ mode: "password", salt: account.salt });
      }
      if (path === "/healthz") return info({ ok: true });
      handle ??= makeDiary(
        {
          ...env,
          FORM_KEY: account.key,
          FORM_ACCESS: account.signing,
          passwordVerifier: account.verifier,
        },
        storage,
      );
      return handle(request);
    }
    if (!setup)
      return error(503, "Finish password setup on the approved device.");
    if ((await storage.get("diary")) || (await storage.get("wodboard")))
      return error(409, "Restore the original Cloudflare secrets.");
    const token = request.headers
      .get("cookie")
      ?.match(/(?:^|; *)__Host-tits-setup=([a-f0-9]{64})(?:;|$)/)?.[1];
    const id = token || random();
    const fingerprint = digest(origin + ":" + id);
    const approved = !!token && fingerprint === env.FORM_OWNER;
    if (request.method === "GET") {
      return info(
        approved
          ? { mode: "create", salt: digest("salt:" + id) }
          : { mode: "pending", fingerprint },
        token
          ? {}
          : {
              "Set-Cookie":
                "__Host-tits-setup=" +
                id +
                "; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400",
            },
      );
    }
    if (
      !approved ||
      request.method !== "POST" ||
      request.headers.get("origin") !== origin ||
      request.headers.get("content-type") !== "application/json" ||
      request.headers.get("sec-fetch-site") === "cross-site"
    )
      return error(403, "Use the approved browser.");
    let raw = "";
    for await (const part of request.body || []) {
      if (part.length > 512) return error(400, "Invalid setup.");
      raw += Buffer.from(part).toString();
      if (raw.length > 512) return error(400, "Invalid setup.");
    }
    let code;
    try {
      code = JSON.parse(raw)?.code;
    } catch {}
    if (typeof code !== "string" || !hex.test(code))
      return error(400, "Invalid setup.");
    const created = await storage.transaction(async (tx) => {
      if (
        (await tx.get("owner-v1")) ||
        (await tx.get("diary")) ||
        (await tx.get("wodboard"))
      )
        return false;
      await tx.put("owner-v1", {
        origin,
        key: random(),
        signing: random(),
        verifier: digest(code),
        salt: digest("salt:" + id),
      });
      return true;
    });
    if (!created) return error(409, "Already set up. Sign in instead.");
    return info(
      { ok: true },
      {
        "Set-Cookie":
          "__Host-tits-setup=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
      },
    );
  };
}

// Alarm failures are retried by Cloudflare. Only update status for the same subscription.
export async function hevyAlarm(env, storage, remote = fetch) {
  const config = await storage.get("hevy-push");
  if (!config) return;
  const mark = (status) => storage.transaction(async tx => {
    const current = await tx.get("hevy-push");
    if (current?.digest === config.digest)
      await tx.put("hevy-push", {...current, ...status});
  });
  try {
    const key = env.FORM_KEY || (await storage.get("owner-v1"))?.key;
    if (!key || !env.HEVY_API_KEY) throw Error("Missing configuration");
    const store = encryptedStore({...env, FORM_KEY:key}, storage);
    await syncHevy(env.HEVY_API_KEY, store, remote);
    await mark({checked:Date.now(), failed:false});
  } catch {
    await mark({failed:true});
    throw Error("Hevy refresh failed");
  }
}
