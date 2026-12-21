# Full check after PR #39 — 2026-12-21 night IST

Second full check at the user's request after PR #39 merged; this pass
audited areas the previous pass did not: message edit/schedule, group and
channel creation, status posting, polls, feed posts/comments, highlights,
join/add-member.

## Verified

- Live https://rockchat-sigma.vercel.app returns 200; main is the PR #39
  merge. `/api/ai/status` signed-out returns 401, as expected.
- Open PRs: only #26 (draft, docs-only Android compile result), untouched.
- No firestore.rules change needed for these fixes.

## Fixed in this PR

- Double-tap / double-Enter could create duplicates before the first
  request finished: scheduled message, message edit, group, channel,
  status, poll, feed post, comment, and Highlight. A shared busy-action
  guard now blocks re-entry until the first attempt finishes; normal
  message send already cleared the composer first and was safe.
- Joining a room or adding a member who is already a member no longer
  duplicates them in the local member list.

## Honest blockers (unchanged)

- Files over 5 MB (non-photo) need Firebase Storage/Blaze; free upload up
  to 5 MB works via Firestore chunks.
- Calls are STUN-only (no TURN); AI video (Veo) is paid only; FCM sender
  needs Blaze/Cloud Functions.
- Optional free AI keys absent except Gemini; no-key fallbacks work.
  Groq key transfer was stopped by the user — not resumed.
- Android app not compiled/device-tested; PR #26 draft untouched.
- Signed-in two-account phone test still needed. If a specific problem
  remains on the phone, a screenshot will pinpoint it faster than another
  code-only pass.
