# ROCK CHAT Firebase — full fix

## Schema / privacy split
- `users/{uid}` — **public** profile only: displayName, photoURL, bio, username, online, lastSeen.
- `users/{uid}/private/profile` — **owner only**: email, blocked, fcmTokens, following, closeFriends, wallpaper, notifPrefs.
  The web client migrates legacy private fields out of the public doc on sign-in.
- `usernames/{username}` — claim doc (`uid`); create-only, so a handle cannot be taken over.
- `user_settings/{uid}` — owner-only settings (Android sync).
- `notifications/{uid}/items` — owner reads/marks read; **server creates** (Cloud Functions).
- `reports/{id}` — signed-in create; no client read (console/Admin review only).
- `statuses` / `highlights` — `closeOnly` + `audienceCount` only; the audience
  list itself is never on the document (a viewer could read the whole
  close-friends list from it). Each viewer gets one
  `audienceGrants/{kind}_{docId}_{viewerUid}` doc that only that viewer and
  the owner can read; clients query public / mine / legacy-audience / my
  grants separately (rules are not filters). Legacy docs that still carry
  `audience[]` are migrated by the owner's app on load (grants created,
  list deleted). New docs with a non-empty `audience[]` are rejected.
- `uploads/{id}` + `uploads/{id}/chunks/{nn}` — **free upload without Blaze**:
  files up to 5 MB split into base64 chunks in Firestore (Spark plan).
  Read scope by context: room members (channel preview included), story
  audience grants, any signed-in user for profile/feed photos. Type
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
- E2EE covers 1-1 DM text only; group/Lobby/files/old messages are not
  encrypted, and Firebase admins can read non-E2EE data.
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
- Auth (2026-12-20 snapshot): Email/Password + Google were enabled then.
  Since 2026-12-22 login is **Google only**; Email/Password and Anonymous
  providers are disabled. Do not re-add them.
- Firestore: **no composite indexes yet** — deploy `firestore.indexes.json`
  BEFORE publishing the new rules, otherwise the public/mine/audience status
  queries fail with "index required". Console will also offer one-click index
  creation from the error link.
- FCM: HTTP v1 + Web Push VAPID configured; `functions/` sender uses Admin SDK
  (FCM v1) and only needs Blaze to deploy.

## Chatting-app Firebase audit (2026-12-29, Spark free only)

Checked against main v2.9.76. Free-only: no card, no Blaze.

| Area | State |
| --- | --- |
| Auth | Google only; authorised domains rockchat-app + rockchat-sigma. Email/Password + Anonymous disabled. |
| Firestore rules | In repo, catch-all deny, no public access. **Published Console rules are still the 2026-12-26 version** — owner must publish latest main `firestore.rules` (see owner step below) or newer protections are not server-live. |
| Firestore indexes | `firestore.indexes.json` covers statuses (public/mine/audience), rooms members+lastAt, calls callee/caller+createdAt, messages collection-group createdAt, reports createdAt. Indexes must be deployed/published in Console too. |
| Offline cache | Web now uses persistent multi-tab Firestore cache (v2.9.77): loaded chats readable offline, writes queue. |
| Uploads / Storage | Free Firestore-chunk upload 5 MB/file, 1 GiB total. Firebase Storage (`storage.rules` ready, 25 MB) needs Blaze — not provisioned, not used for the free path. |
| Push (FCM) | Native token + `functions/` sender exist; web token registration added v2.9.77 (permission already granted only, token on private profile). **Sending still needs Cloud Functions = Blaze**, so on Spark push is not delivered. VAPID key lives in Vercel env only. |
| App Check | Optional init added v2.9.77, off unless `NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY` is set in Vercel env. Console registration + monitoring first; enforcement OFF until metrics are clean or real users could be locked out. |
| Remote Config | Not used. Admin flags already live in Firestore (`/admin-control`); adding Remote Config now would duplicate that. Free, but needs Console setup if ever wanted. |
| Crashlytics | Native Android added v3.3.34 (free on Spark, only with real `google-services.json`). Web Crashlytics needs Blaze — not enabled. |
| Performance | Native only, already present. |
| Analytics | GA4 with consent banner (see `docs/ANALYTICS.md`); Firebase Analytics SDK is not loaded, no chat/user data sent. |
| Backups / TTL | Scheduled Firestore backups, PITR and export need Blaze. Firestore TTL policies (statuses/disappearing cleanup) are a Console/gcloud setting, not repo code; hourly cleanup Function also needs Blaze. In-app data download exists. |
| Quotas | Spark: 1 GiB stored, 50k reads / 20k writes / 20k deletes per day. Chunk uploads and presence/typing are the main consumers; caps must stop, never bill. |

### Owner step (one thing, in Firebase Console)
Publish the latest main rules + indexes: Firestore → Rules → paste the
whole current `firestore.rules` from GitHub main → Publish; then
Firestore → Indexes → create any missing index from
`firestore.indexes.json`. Until this is done, merged rules fixes are not
live on the server. Do not turn group slow mode on before this publish.
