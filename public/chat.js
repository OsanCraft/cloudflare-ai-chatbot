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

export async function readReply(response, onMetadata) {
  const data = await response.json();
  if (typeof data?.reply !== "string" || !data.reply.trim()) {
    throw new Error("Missing reply");
  }
  onMetadata?.({speech:data.speech, fallback:data.fallback});
  return data.reply;
}
