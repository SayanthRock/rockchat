# ROCK CHAT Firebase — full fix

## Schema / privacy split
- `users/{uid}` — **public** profile only: displayName, photoURL, bio, username, online, lastSeen.
- `users/{uid}/private/profile` — **owner only**: email, blocked, fcmTokens, following, closeFriends, wallpaper, notifPrefs.
  The web client migrates legacy private fields out of the public doc on sign-in.
- `usernames/{username}` — claim doc (`uid`); create-only, so a handle cannot be taken over.
- `user_settings/{uid}` — owner-only settings (Android sync).
- `notifications/{uid}/items` — owner reads/marks read; **server creates** (Cloud Functions).
- `reports/{id}` — signed-in create; no client read (console/Admin review only).
- `statuses` / `highlights` — `closeOnly` + `audience[]` snapshot enforced in rules;
  client queries public / mine / audience separately (rules are not filters).
- `uploads/{id}` + `uploads/{id}/chunks/{nn}` — **free upload without Blaze**:
  files up to 5 MB split into base64 chunks in Firestore (Spark plan).
  Read scope by context: room members (channel preview included), story
  audience snapshot, any signed-in user for profile/feed photos. Type
  allowlist (no SVG/HTML), 5 MB / 10-chunk cap enforced in rules.
  Profile/story/feed images are compressed in the browser first.
  Larger files (up to 25 MB) still try Firebase Storage, which needs Blaze.
  Firestore free quota still applies (storage/reads/writes), and deleting a
  message/story does not yet delete its upload chunks.
- Channels are discoverable (read) and self-joinable (append own uid only);
  messages still require membership, channel posting is admin-only.
- Reactions / readBy / deletedFor / poll votes / post likes: a member can only
  change **their own** key/uid.

## Config in repo
- `firebase.json` (firestore + storage + functions + emulators)
- `firestore.indexes.json` (statuses public/mine/audience, rooms members+lastAt, calls callee)
- `firestore.rules`, `storage.rules`
- `functions/` — FCM sender on room messages (skips lobby/silent/blocked, prunes bad
  tokens, writes `notifications`) + hourly expired-status cleanup.
- `tests/rules.test.mjs` — emulator rules tests.

## Owner steps (cannot be done from code)
1. Publish rules + indexes: `firebase deploy --only firestore:rules,firestore:indexes,storage`
   (or paste `firestore.rules` in Console). **Publish after this PR merges and Vercel deploys**,
   so old clients are not broken by the public-field restriction.
2. Blaze is still required for Storage uploads over 5 MB and Cloud Functions deploy
   (`firebase deploy --only functions`). Project is on Spark until billing succeeds.
3. After deploy, two-account test: private fields invisible, close-friends status,
   channel join, username claim, push notification.

## Honest limits
- No end-to-end encryption; Firebase admins can read data.
- Storage read is any signed-in user (download URLs are tokenised); room-level
  storage ACLs would need signed URLs via Functions.
- Scheduled messages remain client-side until a server sender is deployed.

## Admin panel
- Admin = custom claim `admin: true` **or** an `admins/{uid}` document.
  Clients can never create/edit `admins` (rules deny) — bootstrap in Firebase
  Console (Firestore → create `admins/<your-uid>`) or via Admin SDK claim.
- Panel (rail 👑 Admin, admin accounts only): user/message/story/report/ban
  counts, reports (ban/dismiss), users (ban/unban), recent messages and
  stories (delete). All enforced in rules: non-admins cannot read reports,
  other rooms' messages, or write `bannedUsers`.
- Banned users are blocked by rules everywhere (`signedIn()` excludes
  `bannedUsers/{uid}`) and see a banned screen; admins are exempt.
- Admins still cannot read private profiles or ROCK AI history.

## Verified console state (2026-12-20)
- Plan: **Spark** (free Firestore uploads up to 5 MB work; Storage + Cloud Functions blocked until Blaze).
- Auth: **Email/Password + Google enabled**, 3 users, authorised domains OK.
- Firestore: **no composite indexes yet** — deploy `firestore.indexes.json`
  BEFORE publishing the new rules, otherwise the public/mine/audience status
  queries fail with "index required". Console will also offer one-click index
  creation from the error link.
- FCM: HTTP v1 + Web Push VAPID configured; `functions/` sender uses Admin SDK
  (FCM v1) and only needs Blaze to deploy.
