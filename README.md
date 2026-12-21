# ROCK CHAT ❤️

Connect Beyond Limits — a real-time messaging platform for Web (Android sync via the same Firebase backend).

**Live:** https://rockchat-sigma.vercel.app

## What works

- 🔐 Firebase Authentication — Google & Email/Password login, sign-up, password reset, logout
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
