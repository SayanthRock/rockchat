# ROCK CHAT — Connect Beyond Limits

Chat, call, story and ROCK AI — free, for everyone.

Website and application are one: same logo, title, description, screens and data. Install from the website (PWA) or use the Android APK (Android 5.0 and above).

**Live:** https://rockchat-sigma.vercel.app

## What works

- 🔐 Firebase Authentication — Google login only, logout
- 💬 Firestore real-time messaging — lobby, DMs, groups, channels, Saved Messages
- WhatsApp-style: presence/last seen, typing, read receipts ✓✓, reply, reactions, edit, delete for me/everyone, forward, star, pin/archive/mute, search, status, voice notes, 1-1 WebRTC audio/video calls
- Telegram-style: channels, @username, chat folders, polls, scheduled & silent messages
- Instagram-style: stories, highlights, feed posts/reels, like/comment, follow, close friends
- ✨ ROCK AI: chat / image / video modes, all-languages replies, free-model picker (Gemini/Groq/OpenRouter/Cloudflare/SambaNova/Cohere/NVIDIA/Z.AI + no-key OVHcloud/Pollinations/LLM7), private history — see docs/AI.md
- 👤 Profiles & contacts, block/unblock, ⚙️ Settings & Privacy, wallpaper/themes
- 📎 Image/Video/File sharing — free upload up to 5 MB via Firestore chunks (no Blaze), larger up to 25 MB via Firebase Storage (Blaze plan)
- 🖼️ Real profile photo beside names in chat header/list, contacts, stories and feed (initials fallback)
- 🔔 FCM push registration — needs `NEXT_PUBLIC_FIREBASE_VAPID_KEY`; sending needs a trusted server sender

Honest limits: messages are **not end-to-end encrypted**. Scheduled messages send while the app is open. Calls use STUN only (some networks may need TURN).

## Run locally

```bash
npm install
cp .env.example .env.local   # fill Firebase web config; AI keys are server-only
npm run dev
```

## Build / lint

```bash
npm run lint
npm run build
```

## Deploy

Vercel (Next.js preset). Set every variable in `.env.example` in Vercel → Settings → Environment Variables, then redeploy. Add your domain to Firebase Console → Authentication → Settings → Authorised domains.

## Firebase

Publish `firestore.rules` and `storage.rules` in Firebase Console after every merge that changes them. Never put Firebase Admin credentials or service-account private keys in browser env vars or in this repo.

See `docs/AUDIT.md` for the latest audit, known blockers and suggested repo description/topics.

## Open source

ROCK CHAT is **open source** under the [MIT License](LICENSE) — free for
everyone to use, study, modify and share. Copyright (c) 2026 Sayanth S
(SayanthRock).

Repository: https://github.com/SayanthRock/rockchat
Live app: https://rockchat-app.vercel.app

### Contributing

1. Fork the repo and create a branch from `main`.
2. Copy `.env.example` to `.env.local` and fill in your own Firebase web
   config. **Never commit secrets** — API keys, service-account files and
   passwords belong in Vercel/Firebase environment settings only, never in
   code, commits or issues.
3. Run `npm install`, then `npm run lint` and `npm run build` before
   opening a pull request.
4. Keep existing options working, describe what you changed, and note how
   you tested it (a phone test is the real verdict for signed-in flows).

Issues and pull requests are welcome. Please do not post personal data,
tokens or screenshots containing secrets in issues.
