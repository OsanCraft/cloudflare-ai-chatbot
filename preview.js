// Local UI smoke tests only. No Cloudflare credentials or network needed.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import worker from "./src/worker.js";

const types = { "/index.html":"text/html", "/app.js":"text/javascript", "/chat.js":"text/javascript",
  "/media.js":"text/javascript", "/style.css":"text/css", "/ember.svg":"image/svg+xml", "/phone.svg":"image/svg+xml",
  "/manifest.webmanifest":"application/manifest+json", "/install.js":"text/javascript",
  "/sw.js":"text/javascript", "/ember-180.png":"image/png", "/ember-192.png":"image/png",
  "/ember-512.png":"image/png" };
const env = {
  CHAT_LIMIT: { limit: async () => ({success:true}) },
  AI: { run: async (_, {messages,audio}) => {
    if (audio) return {text:"Simulated speech"};
    if (Array.isArray(messages.at(-1).content)) return {response:"Local preview: simulated visual analysis."};
    return { response: `**Local preview** — simulated answer to “${messages.at(-1).content}” on turn ${messages.length / 2}.` };
  }},
};
const origin = "http://127.0.0.1:8795";
createServer(async (req, res) => {
  const url = new URL(req.url, origin);
  const path = url.pathname === "/" ? "/index.html" : url.pathname;
  if (Object.hasOwn(types,path)) {
    res.setHeader("Content-Type", types[path]+"; charset=utf-8");
    return res.end(await readFile(new URL("./public"+path, import.meta.url)));
  }
  const request = new Request(url, {method:req.method, headers:req.headers,
    body:req.method === "POST" ? Readable.toWeb(req) : undefined, duplex:"half"});
  const result = await worker.fetch(request,env);
  res.writeHead(result.status,Object.fromEntries(result.headers));
  res.end(await result.text());
}).listen(8795,"127.0.0.1", () => console.log("Simulated chat at "+origin));
