import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import worker from "../src/worker.js";

const asset = path => readFileSync(new URL("../public" + path, import.meta.url));
test("GPT-OSS is the default and returns only the final answer", async () => {
  assert.match(asset("/index.html").toString(), /option value="pro" selected/);
  let call;
  const request = new Request("https://example.com/api/chat", {method:"POST",
    headers:{"content-type":"application/json"},
    body: JSON.stringify({ model:"pro", messages:[{role:"user",content:"Hello"}] })});
  const res = await worker.fetch(request, {
    CHAT_LIMIT:{limit:async()=>({success:true})},
    AI:{run:async (model,input)=>{
      call = {model,input};
      return {choices:[{message:{content:"Hello!",reasoning_content:"private"}}]};
    }},
  });
  assert.equal(call.model, "@cf/openai/gpt-oss-120b");
  assert.equal(call.input.stream,false);
  assert.equal(call.input.max_tokens,8192);
  assert.equal(call.input.reasoning_effort,"high");
  assert.deepEqual(await res.json(),{reply:"Hello!"});
});

test("standalone manifest points to valid install icons", () => {
  const manifest = JSON.parse(asset("/manifest.webmanifest"));
  assert.equal(manifest.display,"standalone");
  assert.equal(manifest.start_url,"/");
  for (const icon of [...manifest.icons, {src:"/ember-180.png",sizes:"180x180"}]) {
    const png = asset(icon.src);
    assert.equal(png.toString("ascii",1,4),"PNG");
    assert.equal(png.readUInt32BE(16)+"x"+png.readUInt32BE(20),icon.sizes);
  }
});

test("offline cache covers the app shell and bypasses API and third-party traffic", async () => {
  const listeners = {};
  const origin = "https://example.com";
  const self = {location:{origin}, addEventListener:(k,f)=>{listeners[k]=f;}, skipWaiting(){}};
  const entries = new Set();
  const cache = {addAll: paths => paths.forEach(path=>{
    assert.ok(asset(path === "/" ? "/index.html" : path).length);
    entries.add(origin+path);
  }), match:req=>entries.has(req.url) ? new Response("cached") : undefined};
  vm.runInNewContext(asset("/sw.js").toString(), {self, URL, Response,
    caches:{open:async()=>cache},fetch:async()=>{throw Error("offline");}});
  let ready;
  listeners.install({waitUntil:p=>{ready=p;}});
  await ready;
  function intercept(url,method) {
    let response;
    listeners.fetch({request:new Request(url,{method}),respondWith:p=>{response=p;}});
    return response;
  }
  assert.equal(await (await intercept(origin+"/","GET")).text(),"cached");
  assert.equal(intercept(origin+"/api/chat","POST"),undefined);
  assert.equal(intercept(origin+"/api/chat","GET"),undefined);
  assert.equal(intercept("https://other.example/app.js","GET"),undefined);
});
