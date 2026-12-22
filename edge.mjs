// SPDX-License-Identifier: AGPL-3.0-only
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { codec } from "./seal.mjs";
import { createApp } from "./app.mjs";

function fail(status, message) {
  throw Object.assign(Error(message), { status });
}
export function encryptedStore(env, storage, feed = false) {
  const key = feed ? "wodboard" : "diary";
  const { seal, open } = codec(env, feed);
  return {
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
      return { tag: next };
    },
  };
}
export function makeDiary(env, storage, remote = fetch) {
  const route = createApp(
    env,
    encryptedStore(env, storage),
    encryptedStore(env, storage, true),
    remote,
  );
  return async (request) => {
    const url = new URL(request.url);
    const req = {
      url: url.pathname,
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
  "/sw.js",
  "/icon.svg",
  "/app.webmanifest",
  "/logo.png",
  "/LICENSE",
  "/source.tar.gz",
]);
const routes = new Set([
  "/login",
  "/logout",
  "/records",
  "/capabilities",
  "/coach",
  "/hevy",
  "/wodboard",
  "/wodboard/pair",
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
    if (pathname === "/app.webmanifest")
      response.headers.set("Content-Type", "application/manifest+json");
    return response;
  }
  if (pathname !== "/healthz" && !routes.has(pathname))
    return error(404, "Not found.");
  if (
    !env.DIARY ||
    !env.FORM_ACCESS ||
    env.FORM_ACCESS.length < 32 ||
    !/^[a-f0-9]{64}$/i.test(env.FORM_KEY || "") ||
    env.FORM_ACCESS === env.FORM_KEY
  )
    return error(
      503,
      "Set the access code and separate encryption key in Cloudflare.",
    );
  if (pathname === "/healthz") return Response.json({ ok: true });
  try {
    return await env.DIARY.get(env.DIARY.idFromName("personal-v1")).fetch(
      request,
    );
  } catch {
    return error(502, "Could not reach the diary. Check the Worker settings.");
  }
}
