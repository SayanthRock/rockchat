# Options audit (2026-12-21, ~01:40 IST)

Checked main after PR #14 (`app/page.tsx` 86 buttons + `components/RockAi.tsx`,
firestore.rules, globals.css). No TODO/placeholder/alert controls found.
All options are wired to real Firebase/Vercel paths: login/logout
(Google+GitHub+email+reset; GitHub needs the provider enabled in
Firebase Console → Authentication → Sign-in method with a GitHub
OAuth app — until then the button shows an honest enable-it message), Home/stories/personal, lobby/DM/groups/channels
(join/preview/admin-post), typing/presence/last-seen/read ticks,
reply/react/star/forward/edit/delete-me/delete-everyone, pin/mute/archive/
folders, search, polls+vote, scheduled (client-side while app open),
silent send, status 24h/close-friends/highlights, feed post/like/comment/
follow, profile/username/settings/theme system-dark-light/accent/logo/
wallpaper/notifications/block/report, Admin panel (reports/ban/delete),
WebRTC 1-1 voice/video calls, ROCK AI chat (free Gemini live-ready) /
image (free Pollinations fallback) / video (paid Veo).

Fixed in this PR:
- Messages + AI history loaded the OLDEST 300/100 only — new messages
  disappeared once a room passed the limit. Now newest-first, reversed.
- Settings form reset every ~30 s while typing (presence heartbeat
  snapshot overwrote the form). Form now initialises once.
- Mobile: chat list was display:none with no way to switch chats.
  ☰ All-chats button opens the list as an overlay; tapping a chat closes it.
- Typing indicator wrote to Firestore on every keystroke (lag/quota).
  Now throttled to one write per 2.5 s.
- Home "online now" excluded yourself (showed 0 while online); story
  rail duplicated your own story next to "Your story".
- Brand logo was a dead href="#" link; now goes Home.
- Story videos rendered as broken images; now a video player.
- Feed comment box: Enter now sends the comment.

Known blockers (honest errors in UI, not fake success):
- Photo/file/voice/story uploads: Firebase Storage needs Blaze +
  storage.rules published.
- ROCK AI video: Veo is paid/billing only. Groq/OpenRouter free
  fallbacks are in code but their keys are not in Vercel yet.
- Push sending: FCM token registration works; functions/ sender needs
  Blaze deploy.
- Calls: STUN only; some networks need TURN.
- No guest mode by design: sign-in required (privacy).
- Login errors are now friendly Malayalam+English (wrong password,
  weak password, email in use, network, provider not enabled,
  Vercel domain not in Firebase Authorized domains); popup-blocked
  Google/GitHub login falls back to redirect sign-in.
