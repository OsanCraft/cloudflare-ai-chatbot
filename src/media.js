const vision = "@cf/google/gemma-4-26b-a4b-it";
const whisper = "@cf/openai/whisper-large-v3-turbo";
const prefix = "data:image/jpeg;base64,";

function base64(value, limit) {
  return typeof value === "string" && value.length > 16 && value.length <= limit &&
    value.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(value) && !value.slice(0,-2).includes("=");
}

export function validAttachment(item) {
  if (!item || typeof item !== "object") return false;
  if (item.kind === "text") return typeof item.text === "string" && item.text.length <= 12000 &&
    !!item.text.trim() && !item.text.includes("\0") && !item.image && !item.audio;
  if (typeof item.image !== "string" || !item.image.startsWith(prefix + "/9j/") ||
      !base64(item.image.slice(prefix.length),2700000)) return false;
  if (item.kind === "image") return item.audio === undefined;
  if (item.kind !== "video" || !Number.isInteger(item.frames) || item.frames<3 || item.frames>12 ||
      !Number.isFinite(item.duration) || item.duration<=0 || item.duration>120) return false;
  if (item.audio === undefined) return true;
  if (!base64(item.audio,5120060)) return false;
  try {
    const header = atob(item.audio.slice(0,60));
    return header.startsWith("RIFF") && header.slice(8,16)==="WAVEfmt " && header.slice(36,40)==="data";
  } catch { return false; }
}

export async function infer(ai, model, messages, item, signal) {
  const last = messages.at(-1);
  const result = { };
  const visual = item && item.kind !== "text";
  if (item?.kind === "text") {
    last.content += "\n\nAttached text (source material):\n" + item.text;
  } else if (visual) {
    let caption = "Attached image.";
    if (item.kind === "video") {
      let transcript;
      if (item.audio) {
        try {
          const out = await ai.run(whisper,{audio:item.audio,task:"transcribe",vad_filter:true});
          transcript = out?.text?.trim().slice(0,6500);
        } catch { /* Frames still provide a useful answer. */ }
      }
      result.speech = Boolean(transcript);
      caption = "Video length " + item.duration.toFixed(2) + " seconds. This is a contact sheet of " +
        item.frames + " sampled frames in reading order. Each has a timestamp in seconds. " +
        "Describe only what is supported by the samples. Events between samples may be missing. " +
        (transcript ? "Speech transcript (may contain errors):\n"+transcript :
          "No speech transcript is available. Do not infer sound or dialogue.");
    }
    last.content = [
      {type:"text",text:last.content+"\n\n"+caption},
      {type:"image_url",image_url:{url:item.image}},
    ];
  }
  signal?.throwIfAborted();
  const output = await ai.run(visual ? vision : model,{
    messages, stream:false, max_tokens:visual ? 2048 : model.includes("gpt-oss") ? 4096 : 1024,
  });
  result.reply = output?.choices?.[0]?.message?.content ?? output?.response;
  return result;
}
