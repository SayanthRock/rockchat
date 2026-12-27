# ROCK CHAT Play Store (real native app)

Website and native Android app are one product: same Firebase project
(`rockchat-app`), same accounts/data, package `com.sayanthrock.rockchat`.
The TWA download APK only opens the website; this native app in `android/`
is the real app. Play Store upload needs a signed **AAB**
(`bundleRelease`), not an APK. The Android CI workflow now builds both:
APK for direct install testing, AAB for Play Console.

## Signed build (owner secrets, GitHub Settings only - never in chat)

Actions -> Android APK -> Run workflow -> signed = true. Required secrets:
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
`ANDROID_KEY_PASSWORD`, `GOOGLE_SERVICES_JSON_BASE64`.
Use the original key (`c578a150...`) so existing installs update in place.
Artifact: `rockchat-apk-aab` with APK + AAB + SHA-256 files.

## Play Store blockers (honest)

- Play Console developer account is a one-time paid registration; under the
  free-only rule this is NOT done automatically. Owner decision needed.
- Privacy policy URL, Data safety form, content rating, store listing,
  screenshots, closed testing (new personal accounts) are required.
- targetSdk 35 now; raise when Play requires the next API level.

## Website/native parity gaps to close before Play release

1. Native voice/video/group call (WebRTC + free TURN, call privacy/DND,
   blocked-caller gate, smallest PiP) - not in native yet.
2. Native 1-1 DM E2EE text send (web WebCrypto compatible key backup) -
   until then native DM text send is blocked honestly, never plaintext.
   Broadcast send depends on this too.
3. Native Zaps, native profile-photo like/comment, group slow mode.
4. Publish current Firestore rules, then two-phone test: Google login,
   DM/group, call, story, ROCK AI voice, notifications.

No fake/placeholder UI: a missing option stays absent or truthfully
labelled until it really works.
