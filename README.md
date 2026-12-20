# ROCK CHAT Web

Premium responsive messaging with real Firebase Google Login and Firestore real-time messages.

## Implemented
- Firebase Auth Google sign-in / sign-out (no fake login)
- Firestore real-time room `rooms/lobby/messages` via onSnapshot, addDoc, serverTimestamp
- Authenticated users only; secure `firestore.rules` (sender uid must match, no edit/delete)
- Honest setup screen when Firebase env vars are missing

## Setup (required before login works)
1. Firebase Console: create/open project, add a **Web app**, copy its public web config.
2. Authentication > Sign-in method > enable **Google**. Add your Vercel domain under Authentication > Settings > Authorized domains.
3. Firestore Database > create database, then publish `firestore.rules` (Firestore > Rules).
4. Vercel: import this GitHub repo (Next.js preset), add env vars from `.env.example` with the Web config values, then deploy/redeploy.
5. Local: copy `.env.example` to `.env.local`, fill values, `npm install`, `npm run dev`.

Never put Firebase Admin / service-account private keys in browser env vars. The NEXT_PUBLIC_ web config is public by design; security comes from Auth + Firestore Rules.

## Build
```bash
npm install
npm run build
```
