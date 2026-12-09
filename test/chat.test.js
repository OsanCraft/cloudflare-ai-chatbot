import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { context, readReply } from "../public/chat.js";

const url = "https://ember.example/api/chat";
const user = content => ({ role: "user", content });
const assistant = content => ({ role: "assistant", content });
const good = { model: "quick", messages: [user("Hello")] };
const allowed = { limit: async () => ({success:true}) };
const post = (data, env = {}, extra = {}) => worker.fetch(new Request(url, {
  method: "POST", headers: {"content-type":"application/json", ...extra},
  body: typeof data === "string" ? data : JSON.stringify(data),
}), env);

test("restrict endpoint, method, origin and content type", async () => {
  assert.equal((await worker.fetch(new Request(url+"/bad"),{})).status,404);
  assert.equal((await worker.fetch(new Request(url),{})).status,405);
  assert.equal((await post(good,{}, {origin:"https://other.example"})).status,403);
  assert.equal((await post(good,{}, {"content-type":"text/plain"})).status,415);
});

test("reject malformed JSON and oversized UTF-8 bodies without a length header", async () => {
  assert.equal((await post("{")).status,400);
  assert.equal((await post("💬".repeat(17000))).status,413);
});

test("reject model overrides, system messages and invalid turn sequences", async () => {
  for (const data of [null,{...good,model:"other"}, ...[
    [], [user("  ")], [user("x".repeat(4001))], [{role:"system",content:"x"}],
    [user("a"),assistant("b")], [user("a"),user("b"),user("c")],
    Array.from({length:17},(_,i) => i%2 ? assistant("a") : user("b")),
  ].map(messages=>({...good,messages}))]) assert.equal((await post(data)).status,400);
});

test("only approved models and fields reach inference", async () => {
  for (const model of ["quick","deep"]) {
    let args;
    const res = await post({ model, messages: [{...user("Hello"), tools:["bad"]}] }, {
      CHAT_LIMIT:allowed, AI:{run:async (...a) => { args = a; return new Response("data: [DONE]\n\n").body; }},
    });
    assert.match(args[0],model === "quick" ? /8b-instruct-fast/ : /70b-instruct-fp8-fast/);
    assert.equal(args[1].messages[0].role,"system");
    assert.deepEqual(args[1].messages[1],user("Hello"));
    assert.equal(args[1].stream,true);
    assert.match(res.headers.get("content-type"),/text\/event-stream/);
    assert.equal(await res.text(),"data: [DONE]\n\n");
  }
});

test("rate limiting runs before inference", async () => {
  let key, called = false;
  const res = await post(good, {
    CHAT_LIMIT:{limit:async data => { key = data.key; return {success:false}; }},
    AI:{run:()=>{ called = true; }},
  }, {"CF-Connecting-IP":"192.0.2.1"});
  assert.equal(key,"192.0.2.1");
  assert.equal(res.status,429);
  assert.equal(called,false);
  assert.equal(res.headers.get("retry-after"),"60");
});

test("provider failures do not expose internal details", async () => {
  const res = await post(good,{ CHAT_LIMIT:allowed, AI:{run:async()=>{ throw Error("private"); }} });
  assert.equal(res.status,503);
  assert.doesNotMatch(await res.text(),/private/);
});

test("retain only complete recent turns within both limits", () => {
  const history = Array.from({length:10},(_,i)=>[user(String(i)),assistant("answer")]).flat();
  const latest = context(history,"next");
  assert.equal(latest.length,15);
  assert.deepEqual(latest[0],user("3"));
  assert.deepEqual(context([user("old"),assistant("old"),user("x".repeat(4000)),assistant("a".repeat(8000))],"q".repeat(4000)).length,3);
});

test("decode fragmented UTF-8, CRLF, metadata and both streaming formats", async () => {
  const raw = ': ping\r\ndata: {"response":"🌍"}\r\n\r\ndata: {"choices":[{"delta":{"content":"!"}}]}\n\ndata: [DONE]';
  const bytes = new TextEncoder().encode(raw);
  const stream = new ReadableStream({start(c){ for (const b of bytes) c.enqueue(Uint8Array.of(b)); c.close(); }});
  let text = "";
  await readReply(stream,token=>{text+=token;});
  assert.equal(text,"🌍!");
});

test("empty, failed and truncated streams are never saved as complete", async () => {
  for (const data of ["[DONE]",'{"error":"failed"}','{"response":"partial"}',"malformed"]) {
    await assert.rejects(readReply(new Response("data: "+data+"\n\n").body,()=>{}));
  }
});
