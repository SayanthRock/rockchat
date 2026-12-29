# ROCK AI

ROCK AI is ROCK CHAT's own assistant room (Chat / Image). It runs on free
provider APIs behind our server routes — the branding and experience are
ours, the model is the provider's. No key is required and no paid route is
wired. Keys, if ever added, are server-only in Vercel env and never reach
the browser or chat.

## Free models (live-tested 2026-12-23)

Tested with Malayalam, English, Hindi, Tamil, Telugu and Kannada prompts
(reply in the same language/script, plain text, no emoji/stars):

1. **Gemma 4 26B via Kilo Gateway** (`kilo-auto/small`, no key) — best
   multilingual quality, about 1.3–2.2s. Default (Auto).
2. **Qwen3-30B via Free.ai** (`qwen3-8b`, no key) — good Malayalam and all
   tested languages, about 1.1–2.8s.
3. **Nemotron 3 Nano Omni via Kilo** (free) — works, Malayalam weaker.
4. **OVHcloud anonymous** Qwen3.5-9B / Gemma 4 26B / GPT-OSS 120B — real
   free route, 2 requests/min/IP/model; rate-limited (429) in tests from a
   shared IP, kept as fallback.
5. **Pollinations Classic** Nemotron Lightning (no key) — 100 replies/day/IP;
   daily limit was reached in tests, kept as fallback. Image (Sana) verified
   working with HTTP 200.
6. **AI Horde Gemma 4 E4B** (anonymous) — correct Malayalam, slow volunteer
   queue (about 44s in test). Last-resort fallback.
7. **flm auto** (anonymous) — Malayalam/Hindi/Tamil/Telugu answered, slow
   (15–35s), Kannada poor. Last-resort fallback.

Rejected in tests: Kilo Nemotron 3 Ultra 550B (60s timeout), Kilo
Nemotron Lightning/Flint/Intellect (empty/disconnect/rate-limit), LLM7
(free allowance exhausted, token now needed), Hugging Face router (401
without token), GrexLabs (Cloudflare error), DuckDuckGo chat (418).

Fallback chain: Kilo Gemma → Free.ai Qwen → OVH → Pollinations → keyed free
tiers if configured → AI Horde → flm. Each provider gets one retry for
transient disconnects/empty replies; rate-limit errors move on immediately.
Deadline about 55s, then a clear Malayalam+English error.

Honest note: this is the best free open-source setup we verified; it is not
honestly "world number one" overall versus paid frontier models, and the UI
does not claim that. There is no free Muse/Claude API route for ROCK CHAT
(Anthropic API is paid; Claude for Open Source application had no decision
as of 2026-12-23), so no Muse label is used.

## Gemini (free key, server only)

Gemini is wired server-side through `lib/gemini.ts` using
`GEMINI_API_KEY` (also accepts `GOOGLE_GENERATIVE_AI_API_KEY` or
`GOOGLE_AI_API_KEY` as an alias; optional `GEMINI_MODEL` override). The key
never reaches the browser; the server sends it as the `x-goog-api-key`
header. The env value is read at request time (not cached at build time),
and wrapping quotes, a `Bearer ` prefix, BOMs and stray whitespace/newlines
pasted into the Vercel dashboard are stripped; a value with inner spaces or
markup, an empty string or a placeholder like `your_api_key` counts as not
configured rather than breaking requests. Model candidates are `GEMINI_MODEL`
(if set), then `gemini-2.5-flash`, `gemini-2.0-flash` and
`gemini-2.5-flash-lite`, so a retired model name falls through to the next
one. If the key is missing, out of quota, or the call fails, the AI Compose
route falls back to ROCK AI's free no-key chain so the feature still works
at no cost.

On deploy the signed-in status check (`GET /api/ai/status`) verifies the key
with Google (cached 5 minutes per server instance) before reporting Gemini
as ready: a revoked key or a key with the Generative Language API disabled
reports `gemini: false` and is hidden from the ROCK AI model picker; quota,
5xx and network errors keep it listed. Video routes (`/api/ai/video`,
`/api/ai/video/file`) use the same normalized key check instead of reading
the raw env var.

Gemini powers two things:

- **ROCK AI chat** — shown in the model picker as
  "Google Gemini 2.5 Flash (free key)" / "Flash Lite", and included in the
  keyed-provider group of the Auto chain when the key is configured.
- **AI Compose** (`POST /api/ai/compose`) — the sparkle button in every
  chat composer: smart replies (3 suggested replies), rewrite draft, and
  chat summary.

## AI Compose

In any chat the composer's sparkle button opens AI Compose. It sends the
last few messages (or the current draft) plus the auth token to
`POST /api/ai/compose`, which asks Gemini for JSON
(`{"items": [...]}`) and cleans every item with `cleanAiText` (plain text,
same language/script as the conversation, no emoji or markdown). Actions:

- `replies` — 3 short suggested replies; tapping one puts it in the draft.
- `rewrite` — rewrites the current draft; "Use this" replaces the draft.
- `summarize` — 2–4 sentence summary of the chat.

Signed-in only, 20 requests/min per user. Inputs are validated and clamped
(messages 15 × 800 chars, draft 2000 chars, chat title 80 chars).

## Optional free keys (owner, Vercel env only — never chat)

Groq, OpenRouter, Cloudflare Workers AI, SambaNova, Cohere trial, NVIDIA
and Z.AI free tiers are supported if a key is added later; the picker only
shows them when configured. No card/paid activation is needed for the
default no-key setup.

## Routes

- `POST /api/ai` — chat, history up to 20 turns, reply-language aware.
- `POST /api/ai/compose` — in-chat AI Compose (smart replies, rewrite, summarize).
- `POST /api/ai/image` — free image generation, returns a data URL.
- `GET /api/ai/status` — signed-in; provider readiness booleans only.

All routes require a Firebase ID token, verified server-side. Built-in
rate limits per user: chat 20/min, compose 20/min, image 5/min.

## Voice typing (one tap, no key) — v2.9.15

Tapping the mic uses browser speech recognition when available. Browsers
without it (many realme / in-app browsers) automatically record a short
clip instead and send it to `POST /api/ai/transcribe` (signed-in, 20/min,
8 MB cap). No user setup, no model picker.

Provider chain, live-tested 2026-12-25 with Malayalam + English clips:

1. AharAPI Whisper large-v3-turbo — no key/signup, ~1s warm. Malayalam
   needs the `language=ml` hint (sent automatically); English still
   transcribes correctly with that hint.
2. OVHcloud AI Endpoints whisper-large-v3-turbo — anonymous; queued/slow
   in tests (timed out at 45-90s), so it is only a short-timeout fallback.
3. Groq Whisper — only if the owner set `GROQ_API_KEY` in Vercel env.

Pollinations audio now requires an API key (401 without one), so it is
not used. Audio is forwarded for transcription only, never stored.
Honest limit: AharAPI is a third-party free gateway, not a major
provider; reliability/privacy are weaker than a paid STT API.
