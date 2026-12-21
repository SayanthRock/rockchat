# Full check after PR #43 (2026-12-21 night IST)

User asked: check the whole app like a real chatting app, every option
working properly, full experience, usable for a long time.

Checked: live site 200, /api/ai/status signed-out 401 (expected), 115
buttons in app/page.tsx all wired, no TODO/alert/dead href="#"/empty
onClick. Existing options preserved; image-preview zoom was explicitly
stopped by the user and was NOT added.

Real long-term gaps found and fixed:
- History stopped at the newest 300 messages with no way to see older
  ones. Now "Load older messages" adds 300 at a time; auto-scroll only
  fires on a genuinely new last message, not when loading older.
- No date separators. Now Today / Yesterday / date (IST) separators.
- Typed drafts were lost when switching chats. Drafts now save per room
  on this device, restore on return, clear on send/schedule, and show
  "Draft: ..." in the chat list.
- No unread indication in the chat list. Rooms with a newer last
  message than last opened on this device show a blue dot + bold
  preview (muted rooms excluded; first run baselines existing chats so
  everything does not look unread).

Honest limits unchanged: Blaze for >5 MB files/FCM sender, TURN for
calls on some networks, paid Veo video, optional free AI keys absent
except Gemini, Android app not compiled/device-tested.
