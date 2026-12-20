# ROCK CHAT Android

Native Android app (Kotlin + Compose + Hilt + Firebase), package
`com.sayanthrock.rockchat`, sharing the web app's Firebase project
(`rockchat-app`) and schema.

Full setup, owner console steps, schema contract, and honest gaps:
see [`../docs/ANDROID.md`](../docs/ANDROID.md).

Quick start:

1. Put the Firebase `google-services.json` (for `com.sayanthrock.rockchat`)
   at `app/google-services.json` — gitignored, never commit it.
2. Open this folder in Android Studio (JDK 17, SDK 35) and sync, or:
   `gradle wrapper --gradle-version 8.9 && ./gradlew assembleDebug`
3. `./gradlew testDebugUnitTest` runs the pure-logic unit tests.
