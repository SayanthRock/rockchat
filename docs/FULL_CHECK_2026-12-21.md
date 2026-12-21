# Full check — 2026-12-21

- Live: rockchat-sigma.vercel.app 200; Vercel production Ready (PR #29 merge), no runtime errors found.
- AI status endpoint correctly requires sign-in (401 signed out).
- 108 buttons in app/page.tsx + 4 in ROCK AI: all have onClick handlers; no TODO/alert/dead href found.
- Fixes in this PR: Admin state now clears if claim/doc removed (was sticky true); scheduled messages cannot double-send on overlapping ticks; incoming-call query ordered newest first (existing callee+createdAt index).
- Honest blockers unchanged: Firebase Storage/Functions need Blaze (uploads/voice notes/FCM sender), GitHub Login provider/OAuth not enabled in consoles, calls STUN-only (no TURN), AI video Veo paid only, optional free AI keys absent except Gemini (no-key fallbacks work), Android not compiled/device-tested, signed-in two-account phone test still needed.
