// SPDX-License-Identifier: AGPL-3.0-only
// Only the administrator can configure destinations and credentials.
export const flashRoute = "qwen/qwen3.7-flash+google/gemini-2.5-flash-lite";

export function configured(env) {
  const list = [];
  function add(id, name, model, url, key, images = true) {
    if (!key) return;
    if (!model || !/^[a-zA-Z0-9][a-zA-Z0-9._:/@+-]{0,155}$/.test(model))
      throw Error("Check the model identifier for " + name);
    list.push({ id, name, model, url, key, images });
  }
  add(
    "api",
    "OpenAI",
    env.OPENAI_MODEL || "gpt-5.4-mini",
    "https://api.openai.com/v1/responses",
    env.OPENAI_API_KEY,
  );
  add(
    "anthropic",
    "Claude",
    env.ANTHROPIC_MODEL || "claude-haiku-5-5",
    "https://api.anthropic.com/v1/messages",
    env.ANTHROPIC_API_KEY,
  );
  add(
    "gemini",
    "Gemini",
    env.GEMINI_MODEL || "gemini-3.8-flash",
    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    env.GEMINI_API_KEY,
  );
  add(
    "openrouter",
    "OpenRouter",
    env.OPENROUTER_MODEL,
    "https://openrouter.ai/api/v1/chat/completions",
    env.OPENROUTER_API_KEY,
    env.OPENROUTER_IMAGES === "true",
  );
  if (env.COMPATIBLE_URL) {
    const url = new URL(env.COMPATIBLE_URL);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !url.pathname.endsWith("/chat/completions")
    )
      throw Error(
        "Set COMPATIBLE_URL to the full HTTPS chat completions endpoint.",
      );
    if (!env.COMPATIBLE_API_KEY)
      throw Error("Set the dedicated COMPATIBLE_API_KEY.");
    add(
      "compatible",
      "Custom · " + url.hostname,
      env.COMPATIBLE_MODEL,
      url.href,
      env.COMPATIBLE_API_KEY,
      env.COMPATIBLE_IMAGES === "true",
    );
  }
  return list;
}
export function describe({ id, name, model, images }) {
  return { id, name, model, images };
}
export async function complete(
  remote,
  service,
  instructions,
  format,
  prompt,
  image,
) {
  const { id, model, url, key } = service;
  const headers = { "Content-Type": "application/json" };
  let body;
  if (id === "anthropic") {
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
    const content = [{ type: "text", text: prompt }];
    if (image)
      content.unshift({
        type: "image",
        source: {
          type: "base64",
          media_type: "image/jpeg",
          data: image.split(",")[1],
        },
      });
    body = {
      model,
      system: instructions,
      max_tokens: 2400,
      messages: [{ role: "user", content }],
      output_config: { format: { type: "json_schema", schema: format.schema } },
    };
  } else {
    headers.Authorization = "Bearer " + key;
    if (id === "api") {
      const content = [{ type: "input_text", text: prompt }];
      if (image) content.push({ type: "input_image", image_url: image });
      body = {
        model,
        store: false,
        instructions,
        input: [{ role: "user", content }],
        text: { format },
        max_output_tokens: 1600,
      };
    } else {
      const content = image
        ? [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: image } },
          ]
        : prompt;
      body = {
        model,
        messages: [
          {
            role: "system",
            content:
              instructions + " JSON schema: " + JSON.stringify(format.schema),
          },
          { role: "user", content },
        ],
        max_tokens: 3000,
      };
      if (id === "openrouter" && model === flashRoute) {
        delete body.model;
        body.models = flashRoute.split("+");
        body.reasoning = { enabled: false };
        body.response_format = { type: "json_schema", json_schema: {
          name: format.name, strict: true, schema: format.schema,
        }};
        body.plugins = [{ id: "response-healing" }];
      }
      if (id === "gemini") body.response_format = { type: "json_object" };
      if (id === "openrouter" && model === "qwen/qwen3.5-flash-02-23") {
        body.reasoning = { enabled: false };
        body.response_format = { type: "json_object" };
        body.plugins = [{ id: "response-healing" }];
      }
    }
  }
  const r = await remote(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
    redirect: "error",
  });
  if (!r.ok) {
    const reason =
      {
        400: "Check the model and input format.",
        401: "Check the server API key.",
        402: "Check available credit.",
        403: "Check model permissions.",
        404: "Check the model or endpoint.",
        429: "Check quota and rate limits.",
      }[r.status] || "Request unsuccessful.";
    throw Object.assign(
      Error(service.name + " · " + reason + " (HTTP " + r.status + ")"),
      {
        safe: true,
        status: r.status >= 400 && r.status < 600 ? r.status : 502,
      },
    );
  }
  const data = await r.json();
  let text;
  if (id === "api") {
    const part = data.output
      ?.find((m) => m.type === "message")
      ?.content?.find(
        (c) => c.type === "refusal" || typeof c.text === "string",
      );
    if (data.status !== "incomplete")
      text =
        part?.type === "refusal"
          ? JSON.stringify({ reply: part.refusal })
          : part?.text;
  } else if (id === "anthropic") {
    if (data.stop_reason === "end_turn")
      text = data.content
        ?.filter((c) => c.type === "text")
        .map((c) => c.text)
        .join("");
  } else {
    const choice = data.choices?.[0];
    if (choice?.finish_reason === "stop") text = choice.message?.content;
  }
  if (typeof text !== "string")
    throw Object.assign(
      Error(service.name + " did not finish a usable reply."),
      { safe: true, status: 502 },
    );
  return { text, servedBy: id === "openrouter" && model === flashRoute &&
    flashRoute.split("+").includes(data.model) ? data.model : undefined };
}
