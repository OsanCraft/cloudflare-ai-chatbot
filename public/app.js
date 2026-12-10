import { context, readReply } from "./chat.js";
import { checkFile, prepare } from "./media.js";

const $ = selector => document.querySelector(selector);
const input = $("textarea"), thread = $("#thread"), form = $("form");
const model = $("select"), send = $("#send"), dialog = $('dialog[aria-labelledby="title"]');
const storageKey = "ember.chats.v1";
let chats = [], current, running;
let selectedFile, previewURL;
const picker = $("#picker");
const defaults = {image:"Describe this image and explain any visible text.",
  video:"Summarize this video in chronological order and include any available speech.",
  text:"Summarize this text and extract its key points."};

function attach(file) {
  if (running) return;
  let kind;
  try { if (file) kind = checkFile(file); }
  catch (e) { notice(e.message); return; }
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewURL = null;
  selectedFile = file ? {file,kind} : null;
  picker.value = "";
  $("#attachment").hidden = !file;
  $("#thumbnail").hidden = kind !== "image";
  $("#thumbnail").removeAttribute("src");
  if (kind === "image") {
    previewURL = URL.createObjectURL(file);
    $("#thumbnail").src = previewURL;
  }
  const visual = kind === "image" || kind === "video";
  model.closest("label").hidden = visual;
  $("#auto-model").hidden = !visual;
  input.required = !file;
  input.placeholder = file ? "Ask about this " + kind + " (optional)" : "Ask Ember anything…";
  notice("");
  if (!file) return;
  $("#filename").textContent = file.name;
  $("#route").textContent = kind === "video" ? "Up to 12 frames + speech when available" :
    kind === "image" ? "Image analysis" : "Plain text · up to 12,000 characters";
}
function pick(files) {
  if (files.length > 1) return notice("Attach one file per message.");
  if (files.length) attach(files[0]);
}
$("#attach").onclick = () => picker.click();
$("#remove").onclick = () => attach(null);
picker.onchange = () => pick(picker.files);
document.addEventListener("paste",e => {
  if (e.clipboardData?.files.length) { e.preventDefault(); pick(e.clipboardData.files); }
});
document.addEventListener("dragover",e => {
  if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); form.classList.add("dragging"); }
});
document.addEventListener("dragleave",e => { if (!e.relatedTarget) form.classList.remove("dragging"); });
document.addEventListener("drop",e => {
  e.preventDefault();
  form.classList.remove("dragging");
  pick(e.dataTransfer.files);
});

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

// Animate only fresh replies. The full text is already available for copying.
function reveal(article) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !article.animate) return;
  const pieces = [];
  const groupSize = Math.max(2, Math.ceil(article.textContent.length / 300));
  for (const node of [...article.childNodes]) {
    if (node.nodeName === "BUTTON") continue;
    if (node.nodeType !== Node.TEXT_NODE) {
      pieces.push(node);
      continue;
    }
    const words = node.data.match(/\s+|\S+\s*/gu);
    if (!words) continue;
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < words.length; i += groupSize) {
      const span = document.createElement("span");
      span.textContent = words.slice(i, i + groupSize).join("");
      fragment.append(span);
      pieces.push(span);
    }
    node.replaceWith(fragment);
  }
  // Keep long answers readable without making the user wait for every word.
  const step = Math.min(95, 1800 / Math.max(1, pieces.length - 1));
  pieces.forEach((piece, i) => piece.animate([{opacity:0}, {opacity:1}], {
    duration: 540, delay: i * step, easing: "ease-out", fill: "backwards",
  }));
}

function openChat(chat) {
  running?.abort();
  running = null;
  attach(null);
  busy(false);
  current = chat;
  thread.replaceChildren();
  showThread(Boolean(chat));
  notice("");
  if (chat) {
    model.value = chat.model || "pro";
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
  $("#attach").disabled = $("#remove").disabled = value;
  input.required = !value && !selectedFile;
  thread.setAttribute("aria-busy", String(value));
}
form.onsubmit = async e => {
  e.preventDefault();
  if (running) return running.abort();
  if (!navigator.onLine) return;
  const original = input.value;
  const file = selectedFile;
  const prompt = original.trim() || (file ? defaults[file.kind] : "");
  if (!prompt) return input.focus();
  const controller = new AbortController();
  running = controller;
  const selected = model.value;
  const chat = current ?? { title: (original.trim() || file?.file.name || prompt).slice(0,70), messages: [] };
  const messages = context(chat.messages, prompt);
  notice("");
  showThread(true);
  busy(true);
  compose("");
  const fileLabel = file ? "[" + file.kind + " · " + file.file.name.slice(0,80) + "]\n" : "";
  const question = bubble("user", fileLabel + prompt);
  const reply = bubble("assistant", "Thinking…");
  scroll();
  let failure = "Connection interrupted. Send your message again.";
  const timeout = setTimeout(() => controller.abort("timeout"), file || ["pro","qwen"].includes(selected) ? 240000 : 120000);
  let preparing = Boolean(file);
  try {
    const attachment = file ? await prepare(file.file,controller.signal,text => {reply.textContent=text;}) : undefined;
    controller.signal.throwIfAborted();
    preparing = false;
    if (file) reply.textContent = file.kind === "video" ? "Analyzing video…" : "Reading " + file.kind + "…";
    const headers = { "Content-Type": "application/json" };
    if (attachment) headers["X-Ember-Attachment"] = "1";
    const result = await fetch("/api/chat", {
      method: "POST", headers,
      body: JSON.stringify({ model: selected, messages, attachment }), signal: controller.signal,
    });
    if (!result.ok) {
      failure = (await result.json()).error || failure;
      throw new Error("Chat request failed");
    }
    let meta;
    const answer = await readReply(result, value => { meta = value; });
    if (running !== controller) return;
    controller.signal.throwIfAborted();
    const follow = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 90;
    const note = (meta.fallback ? "Used " + meta.fallback + " because Qwen was unavailable.\n\n" : "") +
      (attachment?.kind === "video" ?
      "Analyzed " + attachment.frames + " sampled frames" + (meta.speech ? " and a speech transcript." : " only. No speech transcript available.") + "\n\n" : "");
    format(reply, note + answer);
    reveal(reply);
    chat.messages.push({role:"user",content:(fileLabel+prompt).slice(0,4000)}, {role:"assistant",content:note+answer});
    chat.model = selected;
    current = chat;
    chats = [chat, ...chats.filter(c => c !== chat)].slice(0, 30);
    save();
    if (follow) reply.scrollIntoView({ block: "nearest" });
  } catch (err) {
    if (running !== controller) return;
    question.remove();
    reply.remove();
    showThread(Boolean(current));
    compose(original);
    if (preparing) failure = err.message;
    if (controller.signal.reason === "timeout") failure = "Request timed out. Please retry.";
    notice(controller.signal.aborted && controller.signal.reason !== "timeout" ? "Stopped. Your prompt is ready to edit." : failure);
  } finally {
    clearTimeout(timeout);
    if (running === controller) {
      running = null;
      if (file && question.isConnected) attach(null);
      busy(false);
      if (!$("dialog[open]") && !matchMedia("(pointer: coarse)").matches) input.focus();
    }
  }
};
