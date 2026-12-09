const install = document.querySelector("#install");
const guide = document.querySelector("#install-help");
const standalone = matchMedia("(display-mode: standalone)");
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const android = /Android/.test(navigator.userAgent);
let promptEvent;
function update() {
  install.hidden = standalone.matches || Boolean(navigator.standalone);
  document.querySelector("#offline").hidden = navigator.onLine;
}
function instructions() {
  document.querySelector("#scan").hidden = ios || android ||
    location.origin !== "https://cloudflare-ai-chatbot.feonamusi.workers.dev";
  document.querySelector("#android-guide").hidden = ios;
  document.querySelector("#ios-guide").hidden = android;
  guide.showModal();
}
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  promptEvent = event;
});
install.onclick = async () => {
  if (!promptEvent || (!android && !ios)) return instructions();
  const event = promptEvent;
  promptEvent = null;
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === "accepted") install.hidden = true;
  } catch { instructions(); }
};
document.querySelector("#dismiss").onclick = () => guide.close();
window.addEventListener("appinstalled", () => { install.hidden = true; guide.close(); });
standalone.addEventListener("change", update);
window.addEventListener("online", update);
window.addEventListener("offline", update);
update();

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
    .catch(() => console.warn("Offline mode unavailable."));
}
