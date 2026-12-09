const models = new Map([
  ["pro", "@cf/openai/gpt-oss-120b"],
  ["quick", "@cf/meta/llama-3.1-8b-instruct-fast"],
  ["deep", "@cf/meta/llama-3.3-70b-instruct-fp8-fast"],
]);
const system = {
  role: "system",
  content: "You are Ember, a helpful assistant. Answer directly in the user's language. Be specific, admit uncertainty, and use fenced code blocks for code. You have no browsing or tool access.",
};

function error(status, message, headers = {}) {
  return Response.json({ error: message }, {
    status, headers: { "Cache-Control": "no-store", ...headers },
  });
}

// Enforce the cap even when a request omits Content-Length.
async function parseBody(request) {
  const max = 65536;
  if (Number(request.headers.get("content-length")) > max) throw new RangeError();
  if (!request.body) throw new SyntaxError();
  const reader = request.body.getReader();
  const bytes = new Uint8Array(max);
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (size + value.byteLength > max) {
      await reader.cancel();
      throw new RangeError();
    }
    bytes.set(value, size);
    size += value.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
}

function valid(messages) {
  return Array.isArray(messages) && messages.length <= 15 && messages.length % 2 === 1 &&
    messages.every((item, i) => item?.role === (i % 2 ? "assistant" : "user") &&
      typeof item.content === "string" && item.content.trim() &&
      item.content.length <= (i % 2 ? 8000 : 4000)) &&
    messages.reduce((n, m) => n + m.content.length, 0) <= 16000;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/chat") return error(404, "No such endpoint.");
    if (request.method !== "POST") return error(405, "Use POST.", { Allow: "POST" });
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return error(403, "Origin blocked.");
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
      return error(415, "Send JSON.");
    let payload;
    try {
      payload = await parseBody(request);
    } catch (e) {
      return e instanceof RangeError ? error(413, "Request too large.") : error(400, "Invalid JSON.");
    }
    if (!models.has(payload?.model) || !valid(payload.messages))
      return error(400, "Check the model and conversation length.");

    try {
      const key = request.headers.get("CF-Connecting-IP") || "local";
      const { success } = await env.CHAT_LIMIT.limit({ key });
      if (!success) return error(429, "Too many requests. Try again in a minute.", { "Retry-After": "60" });
      const messages = [system, ...payload.messages.map(({ role, content }) => ({ role, content }))];
      const result = await env.AI.run(models.get(payload.model), {
        messages, stream: false, max_tokens: payload.model === "pro" ? 4096 : 1024,
      });
      const reply = result?.choices?.[0]?.message?.content ?? result?.response;
      if (typeof reply !== "string" || !reply.trim()) {
        return error(502, "No final answer received. Try a shorter question or another model.");
      }
      return Response.json({ reply }, { headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      } });
    } catch {
      return error(503, "This model is unavailable. Retry or select another model.");
    }
  },
};
