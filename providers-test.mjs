// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { configured } from "./providers.mjs";
process.env.FORM_ORIGIN = "https://form.example.invalid";
const { handler } = await import("./api.mjs");
const env = {
  OPENAI_API_KEY: "key-open",
  ANTHROPIC_API_KEY: "key-claude",
  GEMINI_API_KEY: "key-google",
  OPENROUTER_API_KEY: "key-router",
  OPENROUTER_MODEL: "test/test",
  COMPATIBLE_API_KEY: "key-compatible",
  COMPATIBLE_MODEL: "sandbox",
  COMPATIBLE_URL: "https://custom.example.invalid/v1/chat/completions",
};
let calls = [],
  response = "ok";
async function mock(url, options) {
  const body = JSON.parse(options.body);
  calls.push({ url, ...options, body });
  if (response === "rate")
    return Response.json(
      { error: { message: "key-sensitive" } },
      { status: 429 },
    );
  const text =
    response === "invalid"
      ? "bad"
      : JSON.stringify({
          reply: "Reply",
          meal: { title: "Toast", cal: 110, pro: 4 },
          log: "sample",
          wurq: "test",
          unexpected: true,
        });
  const result = url.includes("anthropic")
    ? { content: [{ type: "text", text }], stop_reason: "end_turn" }
    : url.includes("openai.com")
      ? {
          output: [
            { type: "message", content: [{ type: "output_text", text }] },
          ],
        }
      : {
          choices: [
            {
              finish_reason: response === "cut" ? "length" : "stop",
              message: { content: text },
            },
          ],
        };
  return Response.json(result);
}
const serve = handler(env, mock);
async function run(provider, extra = {}, fn = serve) {
  let status, value;
  await fn(
    {
      url: provider ? "/coach" : "/capabilities",
      method: provider ? "POST" : "GET",
      headers: {
        origin: process.env.FORM_ORIGIN,
        "content-type": "application/json",
      },
      setEncoding() {},
      async *[Symbol.asyncIterator]() {
        yield JSON.stringify({
          text: "test",
          summary: { day: "today" },
          provider,
          ...extra,
        });
      },
    },
    {
      writeHead(s) {
        status = s;
      },
      end(v) {
        value = JSON.parse(v);
      },
    },
  );
  return { status, value };
}
assert.deepEqual(configured({}), []);
const options = (await run()).value;
assert.equal(options.providers.length, 5);
assert(!JSON.stringify(options).includes("key-"));
assert(!JSON.stringify(options).includes("/chat/completions"));
const image = "data:image/jpeg;base64,AABB";
for (const [id, host, key] of [
  ["api", "api.openai.com", "key-open"],
  ["anthropic", "api.anthropic.com", "key-claude"],
  ["gemini", "generativelanguage.googleapis.com", "key-google"],
  ["openrouter", "openrouter.ai", "key-router"],
  ["compatible", "custom.example.invalid", "key-compatible"],
]) {
  const p = options.providers.find((x) => x.id === id);
  const result = await run(id, {
    model: p.model,
    url: "https://wrong.invalid",
    image: p.images ? image : null,
  });
  assert.equal(result.status, 200);
  assert.equal(result.value.meal.pro, 4);
  assert.equal(result.value.wurq, "test");
  assert(!result.value.unexpected);
  const c = calls.at(-1);
  assert.equal(new URL(c.url).hostname, host);
  assert.equal(c.redirect, "error");
  assert.equal(c.body.model, p.model);
  assert.equal(
    c.headers["x-api-key"] || c.headers.Authorization.replace("Bearer ", ""),
    key,
  );
  assert.equal(JSON.stringify(c.body).includes("AABB"), p.images);
  assert(!JSON.stringify(c.body).includes("key-"));
}
assert.equal((await run("compatible", { image })).status, 400);
assert.equal((await run("anthropic", { model: "different" })).status, 400);
assert.equal((await run("wrong")).status, 400);
assert.equal(
  (await run("api", {}, handler({ GEMINI_API_KEY: "sample" }, mock))).status,
  400,
);
assert.equal(calls.length, 5);
response = "rate";
const failed = await run("gemini");
assert.equal(failed.status, 429);
assert(!JSON.stringify(failed).includes("key-sensitive"));
assert.equal(calls.length, 6);
response = "invalid";
assert.equal((await run("anthropic")).status, 502);
response = "cut";
assert.equal((await run("compatible")).status, 502);
for (const url of [
  "http://custom.invalid/chat/completions",
  "https://x:y@custom.invalid/chat/completions",
  "https://custom.invalid/chat/completions?key=a",
])
  assert.throws(() => configured({ ...env, COMPATIBLE_URL: url }));
console.log(
  "Five provider routes, model checks, photos, no fallback and error redaction passed",
);
response = "ok";
calls.length = 0;
const routerOnly = handler(
  {
    OPENROUTER_API_KEY: "test-only",
    OPENROUTER_MODEL: "example/vision",
    OPENROUTER_IMAGES: "true",
  },
  mock,
);
const available = (await run(null, {}, routerOnly)).value;
assert.deepEqual(
  available.providers.map((p) => p.id),
  ["openrouter"],
);
assert.equal((await run("api", {}, routerOnly)).status, 400);
for (const attachment of [null, image]) {
  const answer = await run("openrouter", { image: attachment }, routerOnly);
  assert.equal(answer.status, 200);
  assert.equal(answer.value.meal.title, "Toast");
  assert.equal(answer.value.wurq, "test");
}
assert.equal(calls.length, 2);
assert(
  calls.every(
    (c) =>
      c.url === "https://openrouter.ai/api/v1/chat/completions" &&
      c.body.model === "example/vision",
  ),
);
assert.equal(calls[1].body.messages[1].content[1].image_url.url, image);
console.log("OpenRouter alone, text and image requests passed");
assert.equal(calls[0].body.reasoning, undefined);
assert.equal(calls[0].body.response_format, undefined);
const flash = handler(
  { ...env, OPENROUTER_MODEL: "qwen/qwen3.5-flash-02-23", OPENROUTER_IMAGES: "true" },
  mock,
);
for (const attachment of [null, image]) {
  const answer = await run("openrouter", { image: attachment }, flash);
  assert.equal(answer.status, 200);
  const { body } = calls.at(-1);
  assert.deepEqual(body.reasoning, { enabled: false });
  assert.deepEqual(body.response_format, { type: "json_object" });
  assert.deepEqual(body.plugins, [{ id: "response-healing" }]);
}
response = "invalid";
assert.equal((await run("openrouter", {}, flash)).status, 502);
console.log("Qwen Flash structured requests and invalid reply handling passed");
