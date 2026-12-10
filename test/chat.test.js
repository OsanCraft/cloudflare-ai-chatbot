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
    const res = await post({ model, stream:true, messages: [{...user("Hello"), tools:["bad"]}] }, {
      CHAT_LIMIT:allowed, AI:{run:async (...a) => { args = a; return {response:"Hello 🌍!\nHow can I help?"}; }},
    });
    assert.match(args[0],model === "quick" ? /8b-instruct-fast/ : /70b-instruct-fp8-fast/);
    assert.equal(args[1].messages[0].role,"system");
    assert.deepEqual(args[1].messages[1],user("Hello"));
    assert.equal(args[1].stream,false);
    assert.match(res.headers.get("content-type"), /^application\/json/);
    assert.deepEqual(await res.clone().json(), {reply:"Hello 🌍!\nHow can I help?"});
    assert.equal(await readReply(res), "Hello 🌍!\nHow can I help?");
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

test("accept completed chat completion messages", async () => {
  const res = await post(good, { CHAT_LIMIT:allowed, AI:{run:async () =>
    ({choices:[{message:{content:"Complete answer"}}]})} });
  assert.equal(await readReply(res), "Complete answer");
});

test("reject empty or malformed model output", async () => {
  for (const output of [null, {}, {response:"  "}, {response:42}]) {
    const res = await post(good, { CHAT_LIMIT:allowed, AI:{run:async () => output} });
    assert.equal(res.status,502);
    await assert.rejects(readReply(res));
  }
});

test("the client rejects incomplete JSON without displaying a partial reply", async () => {
  await assert.rejects(readReply(new Response('{"reply":"unfinished')));
});

test("Qwen uses server-controlled reasoning and only returns a complete final answer",async()=>{
  for (const [content,finish_reason,status] of [
    ["<think>hidden</think>42","stop",200],["<think>unfinished","stop",502],["partial","length",502]
  ]) {
    const res=await post({...good,model:"qwen",reasoning_effort:"low",stream:true},{
      CHAT_LIMIT:allowed, AI:{run:async(id,input)=>{
        assert.equal(id,"@cf/qwen/qwen3.8-27b");
        assert.equal(input.reasoning_effort,"xhigh");
        assert.equal(input.max_tokens,8192);
        assert.equal(input.stream,false);
        return {choices:[{finish_reason,message:{content}}]};
      }},
    });
    assert.equal(res.status,status);
    if(status===200) assert.deepEqual(await res.json(),{reply:"42"});
  }
});
