# ROCK CHAT phases

## Phase 1 (this PR)
- Google + Email/Password login, sign-up, password reset
- Profiles: users/{uid} displayName, photoURL, bio, email (only if user opts in), blocked[]
- Contacts search, DM rooms rooms/{uid_uid} members[2], lobby kept
- Settings & Privacy: name/photo/bio, show-email toggle, block/unblock, delete own messages
- Firestore rules updated — MUST publish new firestore.rules in Firebase Console after merge, otherwise profiles/DMs/delete will be denied.

## Phase 2 blockers (honest)
- Image/Video/File: needs Firebase Storage enabled in Console (Build > Storage > Get started) + storage.rules published. Not verified enabled; do not fake upload.
- FCM push: needs Web Push VAPID key pair (Project settings > Cloud Messaging > Web Push certificates) + service worker + token storage. Do not invent VAPID key.
- Android sync: no Android code in this repo. Same backend schema above is the contract; Android app must use same Firebase project rockchat-app, users/rooms/messages schema.
- GitHub Actions CI: workflow file prepared at docs/ci-workflow.yml.txt; connector may lack workflow write permission, user may need to add .github/workflows/ci.yml manually.

## Phase 2 (this PR)
- Image/Video/File sharing via Firebase Storage: attach button, 25 MB limit,
  image/video/PDF/text/ZIP only, upload progress %, image/video preview,
  download link, attachment saved on the message. Needs Storage enabled in
  Console + storage.rules published; upload errors say so honestly.
- FCM web push: service worker, Enable notifications in Settings, token saved
  to users/{uid}.fcmTokens, foreground + background notifications. Needs
  NEXT_PUBLIC_FIREBASE_VAPID_KEY in Vercel; without it Settings shows setup needed.
- Sending actual push messages still needs a trusted sender (Cloud Function /
  server with Admin SDK) — the web client only registers tokens, by design.
- Android sync contract: docs/ANDROID_SYNC.md (same project + schema).
- GitHub Actions CI: .github/workflows/ci.yml attempted; docs/ci-workflow.yml.txt kept as fallback.
- After merge: publish updated firestore.rules + storage.rules in Firebase Console.
