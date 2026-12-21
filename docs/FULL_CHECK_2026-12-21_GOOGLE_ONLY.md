# Full check 2026-12-21 (evening) + Google-only login

Verified: live rockchat-sigma.vercel.app 200; /api/ai/status signed-out 401 (expected);
107 buttons in app/page.tsx + 7 in ROCK AI, all with onClick; no TODO/alert/dead href.
Open PRs before this: only #26 (Android docs draft, untouched). Groq key transfer not resumed.

## Changes
- Login is Google only: Email/Password form, signup, forgot-password and GitHub
  login button/code removed (owner request). Existing Google accounts unaffected;
  accounts created only with email/password or GitHub can no longer sign in here.
- Incoming ringing call no longer overwrites an active/outgoing call.
- Call signalling/candidate listeners are unsubscribed on cleanup (no leaks,
  no stale 'Call ended' notices after hanging up locally).
- Feed comment listeners are tracked and unsubscribed on sign-out/user change.
- Deleted/inaccessible free-upload media now shows 'unavailable' instead of
  'Loading…' forever.

## Honest blockers (unchanged)
Files >5 MB need Firebase Storage/Blaze; calls STUN-only (no TURN); AI video
Veo paid only; FCM sender/Cloud Functions need Blaze; optional free AI keys
absent except Gemini (no-key fallbacks work); Android not compiled/device-tested;
signed-in two-account phone test still needed. No firestore.rules change, so no
rules publish needed for this PR.

## Also in this PR (owner follow-ups, same evening)
- Story viewer: tap Your story / any person / any status item to open it full
  screen with photo/video/text, name, time, Previous/Next through everyone's
  viewable stories (close-friends rules still enforced).
- DM photo upload fix: phone photos are always compressed (1600px, then
  1024px) to fit the free 5 MB Firestore upload instead of failing on
  Storage/Blaze; empty Android MIME types are inferred from the extension.
- Admin access clear UI: Admin entry always visible (rail + Home Explore).
  Non-admins see exactly why access is missing, their UID and a Copy button;
  admins see counts, search and labelled sections. Admin is still granted
  only in Firebase Console (admins/{uid} or claim), never from the client.
