# ROCK CHAT Android

Native Android app in `android/`, same Firebase project as web (`rockchat-app`),
same Firestore/Storage schema — messages sync between web and Android with no
separate server. Package / applicationId: **`com.sayanthrock.rockchat`**
(the spec's bare "rockchat" is not a valid unique package; register exactly
this one in Firebase).

## What is wired

- Auth: email login / sign-up / password reset, Google sign-in via Credential
  Manager, auth-state navigation. No mock auth.
- Repositories: `AuthenticationRepository`, `UserRepository` (public
  `users/{uid}` + private `users/{uid}/private/profile` + `user_settings/{uid}`),
  `ChatRepository` (rooms `members array-contains`, deterministic DM ids, groups,
  saved), `MessageRepository` (latest-100 listener, older-page pagination,
  idempotent send with client message id as doc id, edit / delete-for-me /
  delete-for-everyone, reactions, read/delivered ticks, typing),
  `NotificationRepository` (listener, mark read, FCM token → private profile),
  `PresenceRepository` (`presence/{uid}` + `users.online/lastSeen` heartbeat),
  `StorageRepository` (image/video/document/voice upload with progress,
  cancellation, MIME/size validation to `conversations/{roomId}/…`).
- Room cache (rooms + latest messages, trimmed), WorkManager sync worker
  (6-hour periodic + one-time, network constraint), FCM service (token refresh,
  notification display, tap opens the room), Hilt DI, Compose UI
  (auth → rooms → chat → profile/settings → notifications).
- Legacy fields tolerated on read (`email`/`fcmTokens` on `users/{uid}`), so it
  works before and after the web privacy-split migration.

## Not in Android yet (honest gaps, no fake UI)

- Voice/video calls, status/stories, channels browsing, polls UI (poll data is
  modelled), in-app audio recording (voice files can be attached), image
  rendering inline (attachment name + URL shown). These need their own phases.

## Owner steps (Firebase Console, project `rockchat-app`)

1. **Add Android app**: Project settings → Add app → Android → package name
   exactly `com.sayanthrock.rockchat`. Download `google-services.json` and put
   it at `android/app/google-services.json`. It is gitignored — never commit it.
   (The google-services Gradle plugin is applied only when this file exists, so
   the repo configures/compiles without it; Firebase calls fail honestly until
   it is added, and Google sign-in reports "not configured".)
2. **SHA fingerprints for Google sign-in**: in the Android app settings add
   SHA-1 and SHA-256 for your debug keystore and your release keystore:
   `keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey`
   (debug password is `android`). Re-download `google-services.json` after
   adding them.
3. **Auth providers**: Email/Password and Google are already enabled for web —
   the same providers serve Android. Nothing to enable.
4. **Storage / Functions need Blaze**: the project is on Spark, so attachment
   uploads will fail with an honest in-app error until the project is upgraded
   to Blaze and Storage is initialised. Text chat, presence, typing, reactions
   and notifications documents work on Spark. FCM sending still needs a sender
   (Cloud Functions on Blaze, or another trusted sender) — the app registers
   tokens and displays pushes, but nothing sends them yet.
5. **Rules**: publish the repo's `firestore.rules` / `storage.rules` (web and
   Android share them). Composite indexes Firestore asks for (rooms
   `members` + `lastAt`, notifications `recipientId` + `createdAt`) must be
   created from the console link in the first error, if prompted.

## Build

No Gradle wrapper jar is committed (binary; the push path is UTF-8 only).
Generate it once, or just open `android/` in Android Studio and let it sync:

```bash
cd android
gradle wrapper --gradle-version 8.9   # one-time, needs a local Gradle
./gradlew assembleDebug               # APK: app/build/outputs/apk/debug/
./gradlew testDebugUnitTest           # pure-logic unit tests
```

Requires JDK 17 and Android SDK 35. Versions: AGP 8.7.3, Kotlin 2.0.21,
Compose BOM 2024.12.01, Hilt 2.52 (KSP), Firebase BOM 33.7.0, Room 2.6.1,
WorkManager 2.9.1, Credential Manager 1.3.0 + googleid 1.1.1.

## Verification status

This phase was written without an Android SDK, device, or
`google-services.json` in the build environment, so **it has not been compiled
or run yet**. Kotlin was syntax-checked by eye. First real check: Android
Studio sync + `assembleDebug`, then a two-account device test (sign up on
Android + web, DM both ways, typing, read ticks, reaction, edit/delete,
notification token present in `users/{uid}/private/profile`).

## Release APK (GitHub / Komi)

CI: `.github/workflows/android.yml` — PR/push compile-checks (unsigned,
artifact only); `workflow_dispatch` with `signed=true` builds the signed
release APK + `.sha256` artifact after verifying the signature. Publishing
a GitHub Release (tag `android-vX.Y.Z`) is a separate manual step after a
phone test; Komi Store then auto-indexes it.

Signing secrets (repo Actions secrets, never commit):
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`,
`GOOGLE_SERVICES_JSON_BASE64`. The first release keystore is PERMANENT:
updates and Komi auto-update require the same key, and Google sign-in is
bound to its SHA fingerprints. Back it up in a password manager + offline.

minSdk is 26 (adaptive icon only; Android 5-7 dropped). First APK is
text-chat only: no calls/stories/channels yet.

## Core-Telecom incoming calls (v3.3.30-native)

Incoming calls are added to Android Telecom with Jetpack Core-Telecom
(`androidx.core:core-telecom`, self-managed, `MANAGE_OWN_CALLS`) and the
ringtone is played by a `phoneCall`-typed foreground service, so Android 17
background-audio muting does not silence the ring. An FCM data message with
`type=call`, `callId`, `callerName`, `caller`, `video` starts the ring;
Decline writes `status: "rejected"` to the Firestore call doc (same as web),
Answer opens the app and stops the ring session.

Honest limits: native call media (WebRTC audio/video) is not built yet —
live calling is on web, native Calls is history + call privacy. The call
push sender (Cloud Functions) needs Blaze, so until a sender exists the
ring path is exercised only when such a push arrives. Android 17 device
test still needed.
