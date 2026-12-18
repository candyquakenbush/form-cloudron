// SPDX-License-Identifier: AGPL-3.0-only
import { storage } from "./nextcloud.mjs";
import assert from "node:assert/strict";
const env = {
  NEXTCLOUD_URL: "https://example.invalid/nextcloud/",
  SHARE_TOKEN: "sample1",
  SHARE_PASSWORD: "test",
  FORM_KEY: "a".repeat(64),
};
let file,
  version = 0;
async function fake(url, opts) {
  assert.equal(
    url,
    "https://example.invalid/nextcloud/public.php/dav/files/sample1/form-v1.enc",
  );
  assert.equal(opts.redirect, "error");
  assert.equal(opts.headers["X-Requested-With"], "XMLHttpRequest");
  if (opts.method === "GET")
    return file
      ? new Response(file, {
          headers: { ETag: JSON.stringify(String(version)) },
        })
      : new Response(null, { status: 404 });
  if (file && opts.headers["If-Match"] !== JSON.stringify(String(version)))
    return new Response(null, { status: 412 });
  file = opts.body;
  version++;
  return new Response(null, { status: 201 });
}
const a = storage(env, fake),
  b = storage(env, fake);
assert.equal(await a.read(), null);
const data = {
  chat: [{ text: "private note" }],
  targets: [2100, 1900, 90],
  days: {},
};
const v = await a.write(data, null);
assert(!file.includes("private note"));
assert.deepEqual((await b.read()).data, data);
await assert.rejects(b.write(data, null), { status: 409 });
await b.write({ ...data, days: { sample: true } }, v.tag);
await assert.rejects(a.write(data, v.tag), { status: 409 });
assert((await a.read()).data.days.sample);
await assert.rejects(
  storage({ ...env, FORM_KEY: "b".repeat(64) }, fake).read(),
  { status: 502 },
);
file[12] ^= 1;
await assert.rejects(a.read(), { status: 502 });
console.log(
  "Encrypted storage, first write, stale updates, key and corruption checks passed",
);
