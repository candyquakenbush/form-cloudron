// SPDX-License-Identifier: AGPL-3.0-only
import {editorHTML} from "./render-shell.mjs";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { storage } from "./nextcloud.mjs";
import { createApp } from "./app.mjs";
const env = process.env;
const dynamic = createApp(env, storage(env), storage(env, fetch, true));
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
export const server = createServer(async (req, res) => {
  const path = req.url;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  try {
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
      const bytes = path==="/"?editorHTML():readFileSync(
        new URL("./public/" + assets[path], import.meta.url),
      );
      res.writeHead(200, {
        "Content-Type":
          types[Object.keys(assets).indexOf(path)] + "; charset=utf-8",
      });
      return res.end(bytes);
    }
    return await dynamic(req, res);
  } catch {
    res.writeHead(500);
    res.end();
  }
}).listen(Number(env.PORT || 3000), env.PORT === "0" ? "127.0.0.1" : "0.0.0.0");
