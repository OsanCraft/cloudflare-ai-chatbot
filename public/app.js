import { context, readReply } from "./chat.js";

const $ = selector => document.querySelector(selector);
const input = $("textarea"), thread = $("#thread"), form = $("form");
const model = $("select"), send = $("#send"), dialog = $("dialog");
const storageKey = "ember.chats.v1";
let chats = [], current, running;

// A family of rippled rings gives the welcome artwork its woven surface.
function drawEmber() {
  const ctx = $("canvas").getContext("2d");
  ctx.translate(450, 280);
  ctx.rotate(-0.28);
  const color = ctx.createLinearGradient(-200,-180,190,220);
  color.addColorStop(0, "#ffac39");
  color.addColorStop(.45, "#ff651a");
  color.addColorStop(1, "#e3340b");
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.globalAlpha = .77;
  for (let i = 0; i < 116; i++) {
    const phase = 2 * Math.PI * i / 116;
    ctx.beginPath();
    for (let j = 0; j <= 360; j++) {
      const a = 2 * Math.PI * j / 360;
      const r = 152 + 66 * Math.sin(phase + 2 * a) + 18 * Math.sin(3 * a - phase);
      const x = 1.19 * r * Math.cos(a) + 45 * Math.cos(phase);
      const y = .94 * r * Math.sin(a) + 43 * Math.sin(phase);
      ctx.lineTo(x,y);
    }
    ctx.closePath();
    ctx.stroke();
  }
}
drawEmber();

function notice(text) { $("#notice").textContent = text; }
try {
  const data = JSON.parse(localStorage.getItem(storageKey) || "[]");
  if (Array.isArray(data)) chats = data.filter(chat => Array.isArray(chat?.messages) &&
    chat.messages.length && chat.messages.every(m => ["user","assistant"].includes(m?.role) && typeof m.content === "string"));
} catch { notice("Chat history is unavailable in this browser."); }

function save() {
  try { localStorage.setItem(storageKey, JSON.stringify(chats)); }
  catch { notice("Couldn’t save history. Your browser storage may be full."); }
}

function resize() {
  input.rows = 2;
  input.rows = Math.min(7, Math.max(2, Math.ceil((input.scrollHeight - 2) / 25.5)));
}
function compose(text) {
  input.value = text;
  resize();
  input.focus();
}
function showThread(active) {
  $("#intro").hidden = $("#ideas").hidden = active;
  thread.hidden = !active;
  $("main").classList.toggle("active", active);
}
function scroll() { thread.scrollTop = thread.scrollHeight; }
function bubble(role, text) {
  const article = document.createElement("article");
  article.className = role;
  article.textContent = text;
  thread.append(article);
  return article;
}
function button(title, action) {
  const element = document.createElement("button");
  element.textContent = title;
  element.onclick = action;
  return element;
}

// Never interpolate model output into HTML.
function format(article, text) {
  article.replaceChildren();
  for (const [i, chunk] of text.split("```").entries()) {
    if (i % 2) {
      const pre = document.createElement("pre");
      pre.textContent = chunk.replace(/^[\w+#.-]*\r?\n/, "").trimEnd();
      article.append(pre);
      continue;
    }
    for (const part of chunk.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g)) {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        const bold = document.createElement("strong");
        bold.textContent = part.slice(2,-2);
        article.append(bold);
      } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        const code = document.createElement("code");
        code.textContent = part.slice(1,-1);
        article.append(code);
      } else article.append(part);
    }
  }
  const copy = button("Copy", async () => {
    try { await navigator.clipboard.writeText(text); copy.textContent = "Copied"; }
    catch { copy.textContent = "Select text to copy"; }
    setTimeout(() => { copy.textContent = "Copy"; }, 1800);
  });
  article.append(copy);
}

function openChat(chat) {
  running?.abort();
  running = null;
  busy(false);
  current = chat;
  thread.replaceChildren();
  showThread(Boolean(chat));
  notice("");
  if (chat) {
    model.value = chat.model;
    for (const m of chat.messages) {
      const article = bubble(m.role, m.content);
      if (m.role === "assistant") format(article, m.content);
    }
  }
  dialog.close();
  compose("");
  scroll();
}
function history() {
  const list = $("#list");
  list.replaceChildren();
  if (!chats.length) list.textContent = "No saved chats yet.";
  for (const chat of chats) {
    const row = document.createElement("div");
    row.className = "entry";
    const remove = button("Delete", () => {
      if (!confirm("Delete this chat from this browser?")) return;
      chats = chats.filter(c => c !== chat);
      save();
      if (current === chat) openChat(null);
      else history();
    });
    row.append(button(chat.title, () => openChat(chat)), remove);
    list.append(row);
  }
  if (!dialog.open) dialog.showModal();
}
$("#history").onclick = history;
$("#close").onclick = () => dialog.close();
$("#new").onclick = () => openChat(null);
for (const chip of document.querySelectorAll("[data-prompt]")) {
  chip.onclick = () => compose(chip.dataset.prompt.replace("\\n","\n") + input.value);
}
input.oninput = resize;
input.onkeydown = e => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!running) form.requestSubmit();
  }
};
function busy(value) {
  send.classList.toggle("stop", value);
  send.title = value ? "Stop generating" : "Send message";
  send.setAttribute("aria-label", send.title);
  input.readOnly = model.disabled = value;
  input.required = !value;
  thread.setAttribute("aria-busy", String(value));
}
form.onsubmit = async e => {
  e.preventDefault();
  if (running) return running.abort();
  const prompt = input.value.trim();
  if (!prompt) return input.focus();
  const controller = new AbortController();
  running = controller;
  const selected = model.value;
  const chat = current ?? { title: prompt.slice(0,70), messages: [] };
  const messages = context(chat.messages, prompt);
  notice("");
  showThread(true);
  busy(true);
  compose("");
  const question = bubble("user", prompt);
  const reply = bubble("assistant", "Thinking…");
  scroll();
  let answer = "", failure = "Connection interrupted. Send your message again.";
  const timeout = setTimeout(() => controller.abort("timeout"), 90000);
  try {
    const result = await fetch("/api/chat", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: selected, messages }), signal: controller.signal,
    });
    if (!result.ok) {
      failure = (await result.json()).error || failure;
      throw new Error("Chat request failed");
    }
    await readReply(result.body, token => {
      if (running !== controller) return;
      const follow = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 90;
      answer += token;
      reply.textContent = answer;
      if (follow) scroll();
    });
    if (running !== controller) return;
    controller.signal.throwIfAborted();
    const follow = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 90;
    format(reply, answer);
    chat.messages.push(messages.at(-1), {role:"assistant",content:answer});
    chat.model = selected;
    current = chat;
    chats = [chat, ...chats.filter(c => c !== chat)].slice(0, 30);
    save();
    if (follow) scroll();
  } catch {
    if (running !== controller) return;
    question.remove();
    reply.remove();
    showThread(Boolean(current));
    compose(prompt);
    notice(controller.signal.aborted && controller.signal.reason !== "timeout" ? "Stopped. Your prompt is ready to edit." : failure);
  } finally {
    clearTimeout(timeout);
    if (running === controller) {
      running = null;
      busy(false);
      if (!dialog.open) input.focus();
    }
  }
};
