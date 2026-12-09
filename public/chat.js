// Keep complete exchanges so a context window always starts with a user.
export function context(history, prompt) {
  const messages = [{ role: "user", content: prompt }];
  let budget = 16000 - prompt.length;
  for (let i = history.length - 2; i >= 0 && messages.length < 15; i -= 2) {
    const user = history[i], assistant = history[i + 1];
    const size = user.content.length + assistant.content.length;
    if (size > budget || assistant.content.length > 8000) break;
    budget -= size;
    messages.unshift(user, assistant);
  }
  return messages;
}

export async function readReply(body, append) {
  let pending = "", received = false, complete = false;
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += done ? "\n" : value;
      const lines = pending.split("\n");
      pending = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") {
          if (!received) throw new Error("Empty response");
          return;
        }
        const event = JSON.parse(data);
        if (event.error || event.errors?.length) throw new Error("Inference error");
        const choice = event.choices?.[0];
        const token = event.response ?? choice?.delta?.content;
        if (typeof token === "string" && token) {
          received = true;
          append(token);
        }
        if (choice?.finish_reason || event.finish_reason) complete = true;
      }
      if (done) break;
    }
    if (!received || !complete) throw new Error("Incomplete response");
  } finally {
    await reader.cancel().catch(() => {});
  }
}
