# ROCK AI

ROCK AI is ROCK CHAT's own assistant room (Chat / Image / Video). It runs on a
provider API behind our server routes — the branding and experience are ours,
the model is the provider's. Keys are server-only and never reach the browser.

## Setup (owner, in Vercel — never send keys in chat)

Add ONE of these in Vercel → rockchat → Settings → Environment Variables, then redeploy:

- `GEMINI_API_KEY` — from Google AI Studio. Free tier available for chat/image
  with daily limits; video (Veo) needs a paid/billing-enabled key.
- `OPENAI_API_KEY` — from OpenAI. Paid usage; no free tier for API.

Optional model overrides: `GEMINI_MODEL` (default `gemini-2.5-flash`),
`GEMINI_IMAGE_MODEL` (default `gemini-2.5-flash-image`),
`GEMINI_VIDEO_MODEL` (default `veo-3.0-generate-preview`),
`OPENAI_MODEL` (default `gpt-5-mini`), `OPENAI_IMAGE_MODEL` (default `gpt-image-1`).

If both keys are set, Gemini is tried first and OpenAI is the fallback.
Without any key, ROCK AI shows an honest "setup needed" message.

## Also required after merge

Publish the updated `firestore.rules` in Firebase Console so each user's
private AI history (`aiRooms/{uid}/messages`) can save. Chat still works
without it; history just won't persist.

## Costs / limits

- Chat: free within Gemini free-tier daily limits; OpenAI is per-token paid.
- Image: Gemini free tier is limited per day; OpenAI image is paid per image.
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
