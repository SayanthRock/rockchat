# Full check after PR #33 (2026-12-21 evening IST)

- Live rockchat-sigma.vercel.app 200; Vercel production Ready (PR #33 merge 49a26fc); no runtime errors.
- /api/ai/status signed-out 401 expected.
- 107 buttons app/page.tsx + 7 ROCK AI, all onClick; no TODO/alert/dead href.
- Profile photo beside name, free upload 5 MB Firestore chunks, story media, AI voice mic/TTS verified in code; signed-in phone test still needed.
- Fix: deleting own message for everyone / own feed post / replacing profile photo now deletes free-upload chunks+meta (quota cleanup). Story upload kept on story delete because Highlights may share it.
- Blockers honest: >5 MB Storage/Blaze, GitHub Login console, TURN, Veo paid, FCM sender/Functions Blaze, Android compile/device, optional free AI keys absent except Gemini (Groq transfer not resumed).
