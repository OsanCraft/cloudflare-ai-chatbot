// Keep the original file on the device. Only send the prepared input on submit.
export function kindOf(file) {
  const mime = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  if (mime.startsWith("image/") && !mime.includes("svg")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("text/") || /\.(txt|md|json|csv|log|js|ts|py|cpp|java|sql|yaml|yml)$/.test(name)) return "text";
  if (/\.(jpe?g|png|webp|heic|avif|gif)$/.test(name)) return "image";
  if (/\.(mp4|m4v|mov|webm)$/.test(name)) return "video";
  throw Error("Choose a photo, video, or plain text file.");
}

export function checkFile(file) {
  const kind = kindOf(file);
  if (!file.size) throw Error("That file is empty.");
  const mb = kind === "video" ? 80 : kind === "image" ? 20 : 0.0625;
  if (file.size > mb * 1048576) throw Error(kind === "text" ?
    "Choose a text file under 64 KB." : "Choose a " + kind + " under " + mb + " MB.");
  return kind;
}

export function timesFor(duration) {
  if (!Number.isFinite(duration) || duration <= 0 || duration > 120)
    throw Error("Choose a playable video up to 2 minutes long.");
  const n = Math.min(12, Math.max(3, Math.ceil(duration * 2)));
  return Array.from({length:n}, (_,i) => duration * (i + 0.5) / n);
}

function canvas(width,height) {
  const target = document.createElement("canvas");
  target.width = width;
  target.height = height;
  const ctx = target.getContext("2d", {alpha:false});
  ctx.fillStyle = "#fff";
  ctx.fillRect(0,0,width,height);
  return ctx;
}
function jpeg(ctx) {
  for (const quality of [.89,.73,.55]) {
    const url = ctx.canvas.toDataURL("image/jpeg",quality);
    if (url.startsWith("data:image/jpeg;base64,") && url.length <= 2700000) return url;
  }
  throw Error("This image is too complex. Try a smaller crop.");
}

function waitFor(element, event, signal) {
  signal.throwIfAborted();
  return new Promise((resolve,reject) => {
    const end = err => {
      clearTimeout(timer);
      element.removeEventListener(event,ok);
      element.removeEventListener("error",fail);
      signal.removeEventListener("abort",fail);
      if (err) reject(err); else resolve();
    };
    const ok = () => end();
    const fail = () => end(Error("Cannot decode this video. Try an MP4 with H.264 video and AAC audio."));
    const timer = setTimeout(fail,12000);
    element.addEventListener(event,ok);
    element.addEventListener("error",fail);
    signal.addEventListener("abort",fail);
  });
}

export function wav(samples) {
  const length = samples.length * 2;
  const bytes = new Uint8Array(44 + length);
  const view = new DataView(bytes.buffer);
  for (const [at,s] of [[0,"RIFF"],[8,"WAVEfmt "],[36,"data"]]) bytes.set(new TextEncoder().encode(s),at);
  for (const [at,n] of [[4,length+36],[16,16],[24,16000],[28,32000],[40,length]]) view.setUint32(at,n,true);
  for (const [at,n] of [[20,1],[22,1],[32,2],[34,16]]) view.setUint16(at,n,true);
  for (let i=0;i<samples.length;i++) view.setInt16(44+i*2,Math.min(1,Math.max(-1,samples[i]))*32767,true);
  return bytes;
}

async function speech(file, signal) {
  const ctx = new OfflineAudioContext(1,1,16000);
  const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
  signal.throwIfAborted();
  const samples = new Float32Array(Math.min(decoded.length,120*16000));
  for (let j=0; j<decoded.numberOfChannels; j++) {
    const data = decoded.getChannelData(j);
    for (let i=0;i<samples.length;i++) samples[i] += data[i]/decoded.numberOfChannels;
  }
  if (!samples.some(x=>Math.abs(x)>.003)) return undefined;
  const bytes = wav(samples);
  const chunks = [];
  for (let i=0;i<bytes.length;i+=24576)
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
  return chunks.join("");
}

async function videoInput(file, url, signal, progress) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    const ready = waitFor(video,"loadedmetadata",signal);
    video.src = url;
    await ready;
    const times = timesFor(video.duration);
    if (!video.videoWidth || !video.videoHeight) throw Error("This file has no playable video track.");
    const portrait = video.videoHeight > video.videoWidth;
    const columns = portrait ? Math.min(4,times.length) : 3;
    const w = portrait ? 350 : 512, h = portrait ? 512 : 304;
    const ctx = canvas(w*columns,(h+30)*Math.ceil(times.length/columns));
    const scale = Math.min(w/video.videoWidth,h/video.videoHeight);
    const dw = video.videoWidth*scale, dh = video.videoHeight*scale;
    ctx.fillStyle = "#161616";
    ctx.font = "bold 21px sans-serif";
    for (const [i,time] of times.entries()) {
      progress("Reading frame " + (i+1) + " of " + times.length + "…");
      const ready = waitFor(video,"seeked",signal);
      video.currentTime = time;
      await ready;
      const x = (i%columns)*w, y = Math.floor(i/columns)*(h+30);
      ctx.drawImage(video,x+(w-dw)/2,y+(h-dh)/2,dw,dh);
      ctx.fillText(time.toFixed(2)+" s",x+8,y+h+22);
    }
    const image = jpeg(ctx);
    progress("Checking for speech…");
    const audio = await speech(file,signal).catch(()=>undefined);
    signal.throwIfAborted();
    return {kind:"video",image,audio,frames:times.length,duration:video.duration};
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}

export async function prepare(file,signal,progress) {
  const kind = checkFile(file);
  if (kind === "text") {
    let text;
    try { text = new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()); }
    catch { throw Error("Save this text file as UTF-8 and try again."); }
    if (text.includes("\0") || !text.trim() || text.length>12000)
      throw Error("Choose a plain text file with 1–12,000 characters.");
    return {kind,text};
  }
  const url = URL.createObjectURL(file);
  try {
    if (kind === "video") return await videoInput(file,url,signal,progress);
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { throw Error("Couldn’t read that photo. Try JPEG, PNG or WebP."); }
    signal.throwIfAborted();
    const scale = Math.min(1,1800/Math.max(img.naturalWidth,img.naturalHeight));
    const ctx = canvas(Math.max(1,Math.round(img.naturalWidth*scale)),Math.max(1,Math.round(img.naturalHeight*scale)));
    ctx.drawImage(img,0,0,ctx.canvas.width,ctx.canvas.height);
    return {kind,image:jpeg(ctx)};
  } finally { URL.revokeObjectURL(url); }
}
