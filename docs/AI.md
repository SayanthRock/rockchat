# ROCK AI

ROCK AI is ROCK CHAT's own assistant room (Chat / Image / Video). It runs on a
provider API behind our server routes — the branding and experience are ours,
the model is the provider's. Keys are server-only and never reach the browser.

## Setup (owner, in Vercel — never send keys in chat)

Add ONE of these in Vercel → rockchat → Settings → Environment Variables, then redeploy:

- `GEMINI_API_KEY` — from Google AI Studio. Free tier available for chat
  (`gemini-3.5-flash-lite`) with daily limits. Image and video models have
  no free tier (checked Dec 2026) and need a paid/billing-enabled key.
- `OPENAI_API_KEY` — from OpenAI. Paid usage; no free tier for API.

Optional model overrides: `GEMINI_MODEL` (default `gemini-3.5-flash-lite`, free tier),
`GROQ_MODEL` (default `openai/gpt-oss-120b`, free tier),
`OPENROUTER_MODEL` (default `openrouter/free`, free router),
`GEMINI_IMAGE_MODEL` (default `gemini-3.1-flash-lite-image`, paid),
`GEMINI_VIDEO_MODEL` (default `veo-3.1-fast-generate-preview`, paid),
`OPENAI_MODEL` (default `gpt-5-mini`), `OPENAI_IMAGE_MODEL` (default `gpt-image-1`).

If both keys are set, Gemini is tried first and OpenAI is the fallback.
Without any key, ROCK AI shows an honest "setup needed" message.

## Also required after merge

Publish the updated `firestore.rules` in Firebase Console so each user's
private AI history (`aiRooms/{uid}/messages`) can save. Chat still works
without it; history just won't persist.

## Costs / limits

- Chat: free within Gemini free-tier daily limits; OpenAI is per-token paid.
- Image: paid only — Gemini image models have no free tier; OpenAI image is paid per image.
- Video (Veo): paid only, per second of video, and access depends on the key.
- Built-in rate limits per user: chat 20/min, image 5/min, video 2/min.
  These protect the owner's bill — raise them in `app/api/ai/*/route.ts` if needed.

## Routes

- `POST /api/ai` — chat (Malayalam/English), history up to 20 turns.
- `POST /api/ai/image` — image generation, returns a data URL.
- `POST /api/ai/video` — starts a Veo job, returns an operation name.
- `GET /api/ai/video?operation=…` — polls the job.
- `GET /api/ai/video/file?uri=…` — streams the finished video (key stays server-side).

All routes require a Firebase ID token (`Authorization: Bearer …`), verified
server-side before any provider call.

## Free AI options (choose any one, all server-only in Vercel)

1. **Gemini (recommended, free chat; paid image/video)** — Google AI Studio → Get API key → create key → Vercel env `GEMINI_API_KEY` → redeploy. Free chat tier has daily limits.
2. **Groq (chat, fast, free tier)** — console.groq.com → API Keys → create → Vercel env `GROQ_API_KEY` (optional `GROQ_MODEL`, default `openai/gpt-oss-120b`) → redeploy.
3. **OpenRouter (chat, free models)** — openrouter.ai → Keys → create → Vercel env `OPENROUTER_API_KEY` (optional `OPENROUTER_MODEL`, default `openrouter/free` router) → redeploy.

Fallback order for chat: Gemini → Groq → OpenRouter → OpenAI (paid).
Image needs a paid Gemini or OpenAI key. Video (Veo) needs a paid/billing Gemini key — no honest free image/video option is wired.
`GET /api/ai/status` (signed-in) reports which modes are configured as booleans only; keys never reach the browser.
If the live site says setup needed, the key is missing in Vercel production env or the deployment predates it — add the env var and redeploy production. Never send keys in chat or commit them.


Image: Gemini/OpenAI image are paid (free-tier quota is 0); ROCK AI falls back to the free Pollinations classic image API (no key, prompt sent to pollinations.ai, ~1 image/45s per IP). Video: Veo is paid-only; default model `veo-3.1-fast-generate-001` (the `-preview` IDs were retired and return model-not-found). Raw provider quota/permission/model errors are mapped to friendly Malayalam+English messages.

## Free public API + all languages (2026-12-21)

- Chat fallback order: Gemini (free key) → Groq (free key) → OpenRouter
  (free key) → **Pollinations free public text API** (`text.pollinations.ai`,
  no key/signup, worldwide) → OpenAI (paid). With no keys at all, chat still
  works through Pollinations; its anonymous tier is rate-limited per IP
  (~1 request/45s, daily cap) and prompts are sent to pollinations.ai.
  Optional `POLLINATIONS_API_KEY` / `POLLINATIONS_MODEL` envs raise limits.
- Image already falls back to Pollinations free. Video (Veo) stays paid —
  no real free public video API is claimed.
- Languages: ROCK AI detects and replies in the user's language/script,
  including transliteration (Manglish/Hinglish) and mixed messages. The
  🌍 Reply language picker (Auto + 30 languages, native names) forces a
  reply language and persists in localStorage.

## All free AI options (2026-12-21)

ROCK AI now tries every genuinely free provider below. The 🤖 Model picker
in the AI room lists them all; providers without a configured key show
"disabled — needs free key", no-key providers always work. Picking a model
tries it first, then falls back through the rest of the chain, so a limit
on one provider does not break chat. The server only accepts the
allowlisted `provider:model` values in `lib/ai-server.ts` — a client can
never make it call an arbitrary paid model. Keys stay server-only in
Vercel env; never send a key in chat or commit one.

### Chat — keyed free tiers (add any/all in Vercel, then redeploy)

| Provider | Env | Default model | Free limits (checked 2026-12-21) |
|---|---|---|---|
| Gemini | `GEMINI_API_KEY` | `gemini-3.5-flash-lite` | Free tier, per-project daily limits in AI Studio; free-tier prompts may be used to improve Google products |
| Groq | `GROQ_API_KEY` | `openai/gpt-oss-120b` | ~30 RPM, 1,000 req/day, 8K tokens/min, 200K tokens/day |
| OpenRouter | `OPENROUTER_API_KEY` | `openrouter/free` | `:free` models 20 RPM, 50 req/day (1,000/day after $10 lifetime credits) |
| Cloudflare Workers AI | `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | 10,000 Neurons/day shared with image, resets 00:00 UTC; hard stop, no surprise bill on Workers Free |
| Z.AI | `ZAI_API_KEY` | `glm-4.7-flash` | GLM Flash models priced $0; unpublished concurrency limits (often 1–2 at a time) |
| SambaNova | `SAMBANOVA_API_KEY` | `gpt-oss-120b` | No payment method = free: 20 RPM, 20 req/day, 200K tokens/day per model; models marked Preview/evaluation |
| Cohere | `COHERE_API_KEY` | `command-a-plus-05-2026` | Free trial key: 20 RPM, 1,000 calls/month total; trial keys are evaluation-only, not production/commercial |
| NVIDIA NIM | `NVIDIA_API_KEY` | `nvidia/nemotron-3.5-lightning-30b-a3b` | Free Developer Program key (phone verification), ~40 RPM reported; prototyping only, inputs may be recorded to improve NVIDIA products |

Model overrides: `GEMINI_MODEL`, `GROQ_MODEL`, `OPENROUTER_MODEL`,
`CLOUDFLARE_MODEL`, `ZAI_MODEL`, `SAMBANOVA_MODEL`, `COHERE_MODEL`,
`NVIDIA_MODEL` (picker choice wins over the env default).

### Chat — no key needed (prompts go to that provider)

| Provider | Model | Limits / honest catch |
|---|---|---|
| OVHcloud AI Endpoints | `gpt-oss-120b` / `gpt-oss-20b` / `Meta-Llama-3_3-70B-Instruct` | Anonymous 2 RPM per IP per model, EU-hosted; optional `OVH_API_KEY` (paid project) raises it |
| Pollinations Classic | `openai-fast` | Legacy anonymous API, ~1 request/45s per IP, ~100 text replies/day; optional `POLLINATIONS_API_KEY` |
| LLM7.io | `gpt-oss:20b` / `default` | Small unpublished free allowance, third-party gateway (prompts pass through it, provenance not guaranteed); optional `LLM7_API_KEY` |

Auto order: Gemini → Groq → OpenRouter → Cloudflare → Z.AI → SambaNova →
Cohere → NVIDIA → OVHcloud → Pollinations → LLM7 → OpenAI (paid, only if
`OPENAI_API_KEY` is set). Each provider gets a 20s timeout.

### Image

- **Cloudflare FLUX.1 schnell** (`@cf/black-forest-labs/flux-1-schnell`) —
  free within the same 10,000 Neurons/day pool (roughly 57–170 images/day
  depending on size/steps; arithmetic from Cloudflare's published rates).
- **Pollinations Sana** — no key, ≤768×768, small logo, ~1 image/45s per IP.
- Gemini / OpenAI image — paid, only if their keys are configured.
Auto order: Cloudflare → Gemini → OpenAI → Pollinations.

### Video — honest limit

No genuinely free recurring video API was found (checked 2026-12-21).
Video stays Veo via `GEMINI_API_KEY` and needs a paid/billing-enabled key;
the UI says so instead of faking a free option. Pollinations' keyed video
runs on prepaid/quest "Pollen" credit, which is a one-off reward, not a
free tier, so it is not wired as "free".

### Not wired — no longer genuinely free (Dec 2026)

- **Mistral** — free mode no longer includes API access (Nov 2026); API
  calls return 402 without pay-as-you-go credits.
- **Hugging Face Inference** — free accounts get no monthly inference
  credits since Oct/Nov 2026; purchase required.
- **GitHub Models** — fully retired 2026-07-30; inference endpoint gone.
- **Cerebras** — no permanent free tier; one-time $5/30-day trial credit
  requires adding a payment method.
- **OpenAI / Anthropic** — no recurring free API tier (OpenAI remains an
  optional paid fallback).

### Languages

Reply language picker now covers 59 languages plus Auto-detect: ROCK AI
detects and mirrors the user's language/script, including transliteration
(Manglish/Hinglish) and mixed messages, on every provider above.

## Voice (free, browser)

- 🎤 **Voice typing** in the ROCK AI composer uses the browser Web Speech
  API (`SpeechRecognition`) — free, no key, no server. Language follows the
  reply-language picker (Malayalam `ml-IN` included); Auto uses the device
  language. Works in Chrome/Android Chrome; browsers without it (some
  Safari/Firefox) show an honest fallback message and typing still works.
  Mic permission must be allowed in the browser.
- 🔊 **Voice reply** toggle + per-reply listen button use
  `speechSynthesis` with a device voice matching the reply language where
  available. If the device has no voice for that language, the browser
  default voice is used; if speech synthesis is unsupported, an honest
  message is shown. Nothing is uploaded by ROCK CHAT for voice; browser
  speech recognition may use the browser vendor's service.
