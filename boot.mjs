// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const env = process.env,
  dir = env.FORM_DATA_DIR || "/app/data";
const optional = [
  "OPENAI_MODEL",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_MODEL",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "OPENROUTER_API_KEY",
  "OPENROUTER_MODEL",
  "OPENROUTER_IMAGES",
  "COMPATIBLE_URL",
  "COMPATIBLE_API_KEY",
  "COMPATIBLE_MODEL",
  "COMPATIBLE_IMAGES",
];
const path = join(dir, "config.json");
const random = () => randomBytes(32).toString("hex");
try {
  writeFileSync(
    path,
    JSON.stringify(
      {
        FORM_ACCESS: random(),
        FORM_KEY: random(),
        NEXTCLOUD_URL: "",
        SHARE_TOKEN: "",
        SHARE_PASSWORD: "",
        OPENAI_API_KEY: "",
        ...Object.fromEntries(optional.map((k) => [k, ""])),
        HEVY_API_KEY: "",
      },
      null,
      2,
    ) + "\n",
    { mode: 0o600, flag: "wx" },
  );
} catch (err) {
  if (err.code !== "EEXIST") throw err;
}
const config = JSON.parse(readFileSync(path, "utf8"));
for (const name of optional) {
  const value = config[name] ?? "";
  if (
    typeof value !== "string" &&
    !(name.endsWith("_IMAGES") && typeof value === "boolean")
  )
    throw Error("Invalid setting " + name);
  env[name] = String(value).trim();
}
for (const name of [
  "FORM_ACCESS",
  "FORM_KEY",
  "NEXTCLOUD_URL",
  "SHARE_TOKEN",
  "SHARE_PASSWORD",
  "OPENAI_API_KEY",
  "HEVY_API_KEY",
]) {
  if (typeof config[name] !== "string")
    throw Error("Missing config entry " + name);
  env[name] = config[name];
}
if (
  [env.NEXTCLOUD_URL, env.SHARE_TOKEN, env.SHARE_PASSWORD].filter(Boolean)
    .length % 3
)
  throw Error("Complete all three Nextcloud settings or leave them all blank");
env.FORM_DATA_DIR = dir;
env.FORM_ORIGIN = env.CLOUDRON_APP_ORIGIN || env.FORM_ORIGIN || "";
env.PORT = "3000";
await import("./start.mjs");
