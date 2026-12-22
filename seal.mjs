// SPDX-License-Identifier: AGPL-3.0-only
import { Buffer } from "node:buffer";
import {
  createHash,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
function fail(status, message) {
  throw Object.assign(Error(message), { status });
}
export function codec(env, programme) {
  const key = env.FORM_KEY;
  if (!/^[a-f0-9]{64}$/i.test(key || ""))
    throw Error("Check the encryption key.");
  const bytes = Buffer.from(key, "hex");
  const secret = programme
    ? createHash("sha256").update("form-programme-v1").update(bytes).digest()
    : bytes;
  function seal(json) {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", secret, iv);
    return Buffer.concat([
      iv,
      cipher.update(json, "utf8"),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
  }
  function open(bytes) {
    try {
      const d = createDecipheriv("aes-256-gcm", secret, bytes.subarray(0, 12));
      d.setAuthTag(bytes.subarray(-16));
      return JSON.parse(
        Buffer.concat([
          d.update(bytes.subarray(12, -16)),
          d.final(),
        ]).toString(),
      );
    } catch {
      fail(502, "Could not unlock the records. Check the encryption key.");
    }
  }

  return { seal, open };
}
