# Full check after PR #35 — 2026-12-21

User reported a problem after phone-testing PR #35 (Google-only login,
story viewer, DM photo upload, clear Admin UI).

Verified: live site 200; Vercel production Ready on PR #35 merge
`4c0576a`; no runtime errors; `/api/ai/status` signed-out 401 expected;
108 buttons in `app/page.tsx` + 7 in ROCK AI, all wired; no
TODO/alert/dead `href="#"`; no Email/GitHub login code left. Open PRs:
only #26 draft (untouched). Groq key transfer not resumed.

Fixes in this PR:
- Android empty-MIME picker fix extended from DM upload to profile
  photo, story and feed photo (previously rejected or upload type
  empty, which Firestore rules deny). SVG still blocked everywhere.
- Story/feed photos compress again at 1024px if still over the free
  5 MB limit (same as DM); story video over 5 MB gets a clear message
  instead of a Storage/Blaze failure.
- Transparent PNGs compress onto white instead of black JPEG.
- Admin "Copy my UID" no longer crashes where `navigator.clipboard`
  is unavailable.
- Legacy messages/statuses/posts/comments/highlights without a `text`
  field no longer crash search, reply, star or Admin lists.
- Story viewer index clamps if the story list shrinks while open.

Honest blockers unchanged: >5 MB non-photo files need Storage/Blaze;
calls STUN-only (no TURN); AI video Veo paid only; FCM sender needs
Blaze; optional free AI keys absent except Gemini (no-key fallbacks
work); Android not compiled/device-tested. Signed-in phone test still
needed after merge. No firestore.rules change, so no rules publish.
