# ROCK CHAT audit — 2026-12-20

## Fixed in this PR
- README no longer claims "UI prototype / not implemented" — it now lists what actually works and honest limits.
- `firestore.rules`: room `createdBy` is immutable and member count is capped on update (a member could previously rewrite the creator); `chatPrefs` and `aiRooms` delete no longer depends on `request.resource` (deletes could be denied).

## Checked, OK
- Live site returns 200; production deployment READY.
- `.env.example` lists all Firebase, VAPID and ROCK AI variables with no real values.
- `storage.rules`: authenticated read, own-folder write/delete, 25 MB, type allowlist, default deny.
- Firestore rules: member-only rooms/messages, channel admin-only posting, sender checks, attachment path/size checks, owner-only AI history, default deny.

## Known blockers (owner steps, not code)
1. Firebase Storage needs the Blaze plan (UPI AutoPay approval pending) + `storage.rules` published — voice notes/media uploads show an honest error until then.
2. `GEMINI_API_KEY` must be added in Vercel for ROCK AI chat/image (video needs billing-enabled Veo access).
3. FCM: VAPID key set in Vercel; actually sending push needs a trusted server sender.
4. No GitHub Actions CI (workflow-file write permission); Vercel preview build is the check. `docs/ci-workflow.yml.txt` can be added manually as `.github/workflows/ci.yml`.
5. Two-account test still needed: presence/typing/ticks, group, channel, poll, status, feed, DM call.

## Privacy notes for a future PR (would change queries, so not done here)
- `users/{uid}` is readable by any signed-in user, including `email`, `blocked`, `fcmTokens`, `closeFriends`. Split public profile fields from private fields.
- `statuses` with `closeOnly` are readable by any signed-in user at rules level (filtered client-side). Enforce in rules + query.
- Any room member can update `reactions`/`readBy`/`deletedFor`/`poll` for everyone; scope per-user keys in a future rules pass.

## Suggested repo description & topics (owner to apply in GitHub About)
Description: `ROCK CHAT — real-time messaging platform: Google/Email login, groups, channels, stories, calls and ROCK AI. Next.js + Firebase, deployed on Vercel.`
Topics: `messaging`, `chat-app`, `nextjs`, `firebase`, `firestore`, `typescript`, `react`, `webrtc`, `real-time`, `pwa`, `rock-chat`
