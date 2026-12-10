import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import {checkFile, prepare, timesFor, wav} from "../public/media.js";

const image = "data:image/jpeg;base64," + Buffer.from([255,216,255,...Array(50).fill(1),255,217]).toString("base64");
const audio = Buffer.from(wav(new Float32Array(160))).toString("base64");
const video = {kind:"video",image,audio,frames:8,duration:4};
async function submit(attachment, {transcript="Good morning", allow=true, busy=false}={}) {
  const calls = [];
  const response = await worker.fetch(new Request("https://example.org/api/chat",{
    method:"POST", headers:{"content-type":"application/json","X-Ember-Attachment":"1"},
    body:JSON.stringify({model:"pro",messages:[{role:"user",content:"Explain"}],attachment}),
  }),{
    CHAT_LIMIT:{limit:async()=>({success:allow})},
    AI:{run:async(model,input)=>{
      calls.push({model,input});
      if (busy && model.includes("qwen")) throw Error("Busy");
      if (model.includes("whisper")) {
        if (!transcript) throw Error("No transcript");
        return {text:transcript};
      }
      return {choices:[{message:{content:"Done"}}]};
    }},
  });
  return {calls,status:response.status,body:await response.json()};
}

test("detect files and reject oversize or unknown input",()=>{
  assert.equal(checkFile(new File(["a"],"x.mov")),"video");
  assert.equal(checkFile(new File(["a"],"x",{type:"image/png"})),"image");
  assert.throws(()=>checkFile(new File(["a"],"file.exe")));
  assert.throws(()=>checkFile({type:"video/mp4",name:"a.mp4",size:81*1024*1024}));
  assert.throws(()=>timesFor(121));
  assert.throws(()=>timesFor(NaN));
  assert.deepEqual(timesFor(2),[.25,.75,1.25,1.75]);
  assert.equal(timesFor(120).length,12);
});

test("plain text stays on the selected language model",async()=>{
  const file = new File(["Report 123"],"notes.txt");
  const {calls} = await submit(await prepare(file,new AbortController().signal));
  assert.match(calls[0].model,/gpt-oss-120b/);
  assert.match(calls[0].input.messages.at(-1).content,/Report 123/);
  await assert.rejects(prepare(new File(["a".repeat(12001)],"x.txt"),new AbortController().signal));
});

test("photos switch to vision and use one inline image",async()=>{
  const {calls,body} = await submit({kind:"image",image});
  assert.equal(calls.length,1);
  assert.match(calls[0].model,/qwen3[.]8-27b/);
  assert.equal(calls[0].input.messages.at(-1).content[1].image_url.url,image);
  assert.equal(calls[0].input.stream,false);
  assert.equal(calls[0].input.reasoning_effort,"xhigh");
  assert.deepEqual(body,{reply:"Done"});
});

test("video merges the frame sheet with transcribed speech",async()=>{
  const {calls,body} = await submit(video);
  assert.match(calls[0].model,/whisper/);
  assert.equal(calls[0].input.audio,audio);
  assert.match(calls[1].model,/qwen3[.]8-27b/);
  assert.match(calls[1].input.messages.at(-1).content[0].text,/8 sampled frames.*\nGood morning/);
  assert.equal(body.speech,true);
});

test("missing audio or transcription failure is explicit",async()=>{
  for(const clip of [video,{...video,audio:undefined}]){
    const {calls,body} = await submit(clip,{transcript:null});
    assert.equal(body.speech,false);
    assert.match(calls.at(-1).input.messages.at(-1).content[0].text,/No speech transcript/);
  }
});

test("reject remote URLs, malformed attachments and rate-limited media before inference",async()=>{
  for(const bad of [null,{kind:"image",image:"https://example.org"},{...video,frames:20},
    {...video,audio:"not audio"},{kind:"text",text:" "},{kind:"audio",image}]){
    const result = await submit(bad);
    assert.equal(result.status,400);
    assert.equal(result.calls.length,0);
  }
  const limited=await submit(video,{allow:false});
  assert.equal(limited.status,429);
  assert.equal(limited.calls.length,0);
});

test("vision fallback is disclosed and reuses the transcript",async()=>{
  const {calls,body} = await submit(video,{busy:true});
  assert.equal(calls.length,3);
  assert.match(calls[2].model,/gemma-4/);
  assert.equal(calls[2].input.stream,false);
  assert.equal(calls[2].input.reasoning_effort,undefined);
  assert.equal(body.fallback,"Gemma 4");
  assert.equal(body.speech,true);
});
