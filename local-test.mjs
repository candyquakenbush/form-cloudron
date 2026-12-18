// SPDX-License-Identifier: AGPL-3.0-only
import { storage } from "./nextcloud.mjs";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "form-test-"));
try {
  const env = { FORM_KEY: "a".repeat(64), FORM_DATA_DIR: dir };
  const db = storage(env);
  assert.equal(await db.read(), null);
  const data = {
    chat: [{ text: "example entry" }],
    days: {},
    targets: [2100, 1900, 90],
  };
  const v = await db.write(data, null);
  assert.deepEqual((await storage(env).read()).data, data);
  assert(!readFileSync(join(dir, "form-v1.enc")).includes("example entry"));
  await db.write({ ...data, chat: [] }, v.tag);
  await assert.rejects(db.write(data, v.tag), { status: 409 });
  console.log("Local restart, encryption and conflict tests passed");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
