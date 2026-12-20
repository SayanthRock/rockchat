# Options audit (2026-12-20)

Checked main (`app/page.tsx`, 71 buttons, no TODO/placeholder controls found):
login/logout (Google+email), lobby/DM/groups/channels, typing/presence/read
ticks, reply/react/edit/delete/forward/star/pin/archive/mute, search,
polls, scheduled (client-side while app open), status/stories/feed/follow/
close-friends, profile/settings/wallpaper/notifications, ROCK AI chat/image/video,
WebRTC 1-1 calls (STUN only; some networks need TURN).

Known blockers (honest errors in UI, not fake success):
- Photo/file/voice/story uploads: Firebase Storage needs Blaze + storage.rules.
- ROCK AI: needs a free/paid API key in Vercel env + redeploy (see docs/AI.md).
- Push sending: FCM token registration works; a trusted sender is still needed.
- No guest mode by design: sign-in required (privacy); guest entry is not faked.

UI fixes in this PR: AI mode-button contrast (white-on-white), icon colour
inheritance, focus rings, disabled states, mobile back-button visibility,
composer font size (iOS zoom), reduced-motion, bubble wrapping.
