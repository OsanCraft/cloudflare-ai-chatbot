# Ember

Ember is an AI chatbot built on Cloudflare Workers and Workers AI. The same Worker serves a responsive browser client and a small chat API. Use GPT-OSS 120B with high reasoning by default or choose Qwen 3.8 27B with extra-high reasoning, Llama 3.1 8B or Llama 3.3 70B, cancel a pending request, copy formatted answers, and resume a conversation from History.

## Install on your phone

Open [Ember](https://cloudflare-ai-chatbot.feonamusi.workers.dev/) and tap **Get the app**. On desktop, that button displays a QR code for your phone.

- **iPhone or iPad** — In Safari, choose Share → Add to Home Screen → Add. Enable Open as Web App if shown.
- **Android** — In Chrome, use the installation prompt or choose Add to Home screen → Install from the menu.

Install on the device where you want to keep your conversations. Chat history stays in each browser or installed app and does not sync between devices. After the first online visit, a service worker caches the interface for offline reading on supported browsers. It never caches chat API requests or answers. Sending a prompt requires internet access.

## Send a file

Tap the paperclip, paste a screenshot, or drop one file into the chat. Type a question or leave the message blank for a summary, then press Send. Ember selects the processing path automatically.

| Input | Processing |
| --- | --- |
| Typed message or UTF-8 text file | Selected text model, defaulting to GPT-OSS 120B. Text files can contain up to 12,000 characters and 64 KiB. |
| Photo or screenshot | The browser scales the image to a maximum side of 1,800 pixels and sends a JPEG to Qwen 3.8 27B. Images up to 20 MiB are supported. |
| Video up to 2 minutes and 80 MiB | The browser samples up to 12 timestamped frames and attempts to extract mono audio. Whisper transcribes available speech. Qwen 3.8 analyzes the frame sheet and transcript. |

Video sampling can miss brief events, small text and motion between frames. Audio decoding depends on the browser and codec. Use H.264/AAC MP4 for compatibility. Each video answer states whether a transcript was available.

If Qwen cannot complete visual analysis, Ember can retry with Gemma 4 26B. The reply identifies this fallback. Higher reasoning settings can increase latency and quota usage.

Files are processed only after you press Send. Prepared media and recent chat context go to Cloudflare. Local history keeps the filename, question and answer, without the file, image data or separate transcript. Reattach the file for questions that require another inspection.

## Try it locally

Use Node.js 22 or later and npm. No build or package installation is needed for the offline preview or tests.

```sh
git clone https://github.com/OsanCraft/cloudflare-ai-chatbot.git
cd cloudflare-ai-chatbot
npm test
npm run preview
```

Open [127.0.0.1:8795](http://127.0.0.1:8795). The preview uses the real request handler with simulated replies and a stub rate limiter. It never contacts a model. Press Ctrl+C to exit.

## Run with Workers AI and deploy

Sign in to a Cloudflare account with Workers AI access. The following scripts use Wrangler 4 via npx. The first run requires npm registry access.

```sh
npx wrangler@4 login
npm run check
npm run dev
```

Open the URL printed by Wrangler. Send a message and a follow-up, then stop the development server. The AI binding uses remote inference even during development and consumes account quota.

```sh
npm run deploy
```

Wrangler prints the deployed URL. This repository uses Cloudflare Workers Builds for production. Each push to `main` runs `npm test` from the repository root. Only a successful test run proceeds to `npm run deploy`. Branch preview builds are disabled. The Worker name in `wrangler.jsonc` must match the Cloudflare project name, `cloudflare-ai-chatbot`. Keep deployment credentials out of browser code.

## How it works

- The browser sends a JSON POST to `/api/chat` with a model alias (`pro`, `qwen`, `quick` or `deep`) and alternating user and assistant messages. Enter sends a message. Shift+Enter inserts a line break.
- The Worker checks the origin, body size, conversation structure and model. It adds its own system instruction and calls the [Workers AI binding](https://developers.cloudflare.com/workers-ai/configuration/bindings/). The Worker returns one JSON object with a `reply` field. The browser gently fades in each new answer after receiving the complete JSON response. Saved chats and reduced-motion mode display answers immediately.
- The browser keeps the 30 most recently updated chats in local storage. Anyone with access to the same browser profile can read them. Only recent context travels with each request. The app has no conversation database. Deleting a local chat does not affect Cloudflare's processing of earlier requests.
- The client restores the original prompt on cancellation or interruption. It renders model text using DOM text nodes, with basic support for bold, inline code and fenced code.

## Operational limits

The Worker accepts up to 64 KiB for text requests and 8 MiB for prepared attachment requests, 4,000 characters per prompt, 15 messages and 16,000 characters of conversation context. GPT-OSS 120B and Qwen 3.8 each have an 8,192-token generation budget, including reasoning. Gemma 4 has a 4,096-token budget and the Llama models each have a 1,024-token budget. The app only displays the final answer.

Deployment enables a public workers.dev endpoint. The [rate limiter](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) allows approximately 10 requests per minute per IP per Cloudflare location. Shared networks can hit this limit together. It does not enforce a global spending cap. Review [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) before sharing the URL. For a private deployment, restrict access with Cloudflare Access.

## Smoke test

Send “Remember the word apricot.” Then ask “Which word did I give you?” Verify each answer appears in full, open a new chat, and restore the first one through History. Repeat with each model. Automated tests use mocked bindings and do not verify account access or live model availability.
