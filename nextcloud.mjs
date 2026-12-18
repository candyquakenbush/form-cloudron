// SPDX-License-Identifier: AGPL-3.0-only
import { readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import {
  createHash,
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
function fail(status, message) {
  throw Object.assign(Error(message), { status });
}
const checkTag = (tag) =>
  typeof tag === "string" && /^"[^"\r\n]{1,200}"$/.test(tag);
export function storage(env, remote = fetch, programme = false) {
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

  if (programme || !env.NEXTCLOUD_URL) {
    const path = join(
      env.FORM_DATA_DIR,
      programme ? "wodboard.enc" : "form-v1.enc",
    );
    const version = (bytes) =>
      '"' + createHash("sha256").update(bytes).digest("hex") + '"';
    async function readLocal() {
      try {
        const bytes = await readFile(path);
        return { tag: version(bytes), data: open(bytes) };
      } catch (e) {
        if (e.code === "ENOENT") return null;
        throw e;
      }
    }
    async function writeLocal(data, tag) {
      if (
        programme
          ? !data?.programme
          : !Array.isArray(data?.chat) ||
            !data.days ||
            data.targets?.length !== 3 ||
            !data.targets.every((x) => Number.isFinite(x) && x > 0)
      )
        fail(400, "Import your records first.");
      if (((await readLocal())?.tag ?? null) !== tag)
        fail(409, "Another device changed the file.");
      const bytes = seal(JSON.stringify(data)),
        temp = path + "." + randomBytes(12).toString("hex");
      await writeFile(temp, bytes, { mode: 0o600, flag: "wx", flush: true });
      await rename(temp, path);
      return { tag: version(bytes) };
    }
    return { read: readLocal, write: writeLocal };
  }
  const base = new URL(env.NEXTCLOUD_URL);
  if (
    base.protocol !== "https:" ||
    base.search ||
    base.hash ||
    base.username ||
    base.password
  )
    throw Error("Use the HTTPS Nextcloud base URL.");
  const { SHARE_TOKEN: token, SHARE_PASSWORD: password } = env;
  if (
    !/^[a-zA-Z0-9_-]{6,200}$/.test(token || "") ||
    !password ||
    !/^[a-f0-9]{64}$/i.test(key || "")
  )
    throw Error("Check Nextcloud credentials and the encryption key.");
  const url =
    base.href.replace(/\/$/, "") +
    "/public.php/dav/files/" +
    token +
    "/form-v1.enc";
  const headers = {
    Authorization:
      "Basic " + Buffer.from("anonymous:" + password).toString("base64"),
    "X-Requested-With": "XMLHttpRequest",
  };
  async function call(method, extra = {}, body) {
    const r = await remote(url, {
      method,
      headers: { ...headers, ...extra },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if ([409, 412, 423].includes(r.status))
      fail(
        409,
        "Another device may have changed the file. Your local changes are still here.",
      );
    if (r.status === 404 && method === "GET") return null;
    if (!r.ok) fail(502, "Check Nextcloud access and folder permissions.");
    return r;
  }
  async function read() {
    const r = await call("GET");
    if (!r) return null;
    const tag = r.headers.get("etag");
    if (!checkTag(tag))
      fail(502, "Nextcloud did not provide a usable file version.");
    return { tag, data: open(Buffer.from(await r.arrayBuffer())) };
  }
  async function write(data, tag) {
    if (tag !== null && !checkTag(tag))
      fail(400, "A valid file version is required.");
    if (
      !Array.isArray(data?.chat) ||
      !data.days ||
      !data.targets?.every((x) => x > 0)
    )
      fail(400, "Import your records first.");
    const body = seal(JSON.stringify(data));
    const r = await call(
      "PUT",
      {
        "Content-Type": "application/octet-stream",
        ...(tag === null ? { "If-None-Match": "*" } : { "If-Match": tag }),
      },
      body,
    );
    const next = r.headers.get("etag");
    if (checkTag(next)) return { tag: next };
    const current = await read();
    if (!current || JSON.stringify(current.data) !== JSON.stringify(data))
      fail(409, "Check the remote file before retrying.");
    return { tag: current.tag };
  }
  return { read, write };
}
