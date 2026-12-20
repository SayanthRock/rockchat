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
