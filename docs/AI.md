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
