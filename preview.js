// Local UI smoke tests only. No Cloudflare credentials or network needed.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import worker from "./src/worker.js";

const types = { "/index.html":"text/html", "/app.js":"text/javascript", "/chat.js":"text/javascript",
  "/style.css":"text/css", "/ember.svg":"image/svg+xml" };
const env = {
  CHAT_LIMIT: { limit: async () => ({success:true}) },
  AI: { run: async (_, {messages}) => {
    const words = ("**Local preview** — this is a simulated reply. You sent “" +
      messages.at(-1).content + "” on turn " + messages.length / 2 + ".").split(" ");
    return new ReadableStream({
      async pull(controller) {
        await new Promise(resolve => setTimeout(resolve, 65));
        const frame = words.length ? JSON.stringify({response:words.shift()+" "}) : "[DONE]";
        controller.enqueue(new TextEncoder().encode("data: " + frame + "\n\n"));
        if (frame === "[DONE]") controller.close();
      },
    });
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
  const output = Readable.fromWeb(result.body);
  res.on("close", () => output.destroy());
  output.pipe(res);
}).listen(8795,"127.0.0.1", () => console.log("Simulated chat at "+origin));
