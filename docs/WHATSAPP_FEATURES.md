# ROCK CHAT — WhatsApp-like options

Audit of main before this PR: Google/Email login, icon-only logout, lobby + DM,
contacts search, block/unblock, delete own message, file attach, push enable,
settings (name/photo URL/bio/show email), ROCK AI. Everything below was missing
and is added here with real Firestore/WebRTC behaviour (no fake toggles).

| Option | How it works |
|---|---|
| Login / Logout | Visible Login buttons; Logout labelled in rail, mobile nav and Settings; sets presence offline |
| Presence | `users.online` heartbeat + `lastSeen`; DM header + contacts show online / last seen (IST) |
| Typing | `rooms/{id}/typing/{uid}`, shown in header, auto-expires |
| Read receipts | `readBy[]`; ✓ sent, blue ✓✓ read |
| Reply/quote, reactions, edit own, delete for me / everyone, forward, star | Message action row; rules enforce sender-only edit/delete-everyone |
| Pin / archive / mute | Per-user `users/{uid}/chatPrefs/{roomId}`; chat list with search + archived view |
| Search | Chats (title/last message) and messages in the open chat |
| Groups | Create in Contacts (name + members), add members in group header |
| Status | Text status, 24h expiry, delete own |
| Profile photo | Upload (Storage) or Photo URL |
| Notifications | Message/group/status toggles + existing FCM push enable |
| Blocked list | Settings (existing) kept |
| Wallpaper/theme | Presets saved on profile, applied to message area |
| Voice notes | MediaRecorder → Storage upload → audio player. Needs Blaze Storage + storage.rules; honest error otherwise |
| Calls | WebRTC 1-1 audio/video in DMs, Firestore signalling (`calls/` + ICE subcollections), incoming accept/reject. STUN only — some NATs need a TURN server for reliability |

## Owner steps after merge
1. Publish the updated `firestore.rules` (required for typing/reactions/groups/status/calls/prefs).
2. Publish updated `storage.rules` (adds `audio/*` for voice notes) once Firebase Storage is enabled (Blaze).
3. Test on two accounts: presence/typing/ticks, group, status, and a DM call.

## Telegram options (same PR)
Channels (admin-only posting, join/subscribe, discover in Contacts), @username
(unique check + search), Saved Messages (private room), chat folders
(All/Personal/Groups/Channels/Work/Family + per-chat folder), polls with live
vote %, scheduled messages (client-side: sends while app is open — no server
sender yet, stated in UI), silent send flag, edit history shown honestly
(previous text kept), Bots: ROCK AI bot works; third-party bot API does not
exist yet and is labelled as such (no fake BotFather).

## Instagram options (same PR)
Stories (text + photo/video via Storage, honest Blaze blocker), close-friends-only
stories, highlights (save own story), Feed posts/reels (text works now, photo/video
needs Storage), like + comments, follow/unfollow, close friends list.
