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

## Gemini key removed

The owner's Google Gemini / AI Studio key was not working and was removed
from Vercel env (`GEMINI_API_KEY` value cleared in production, preview and
development on 2026-12-23; the Vercel connector has no env-delete tool, so
the empty entry remains but is inactive). Gemini is not wired in code and
not shown in the model picker.

## Optional free keys (owner, Vercel env only — never chat)

Groq, OpenRouter, Cloudflare Workers AI, SambaNova, Cohere trial, NVIDIA
and Z.AI free tiers are supported if a key is added later; the picker only
shows them when configured. No card/paid activation is needed for the
default no-key setup.

## Routes

- `POST /api/ai` — chat, history up to 20 turns, reply-language aware.
- `POST /api/ai/image` — free image generation, returns a data URL.
- `GET /api/ai/status` — signed-in; provider readiness booleans only.

All routes require a Firebase ID token, verified server-side. Built-in
rate limits per user: chat 20/min, image 5/min.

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
