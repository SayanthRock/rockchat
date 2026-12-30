# Android compile check (CI)

First compile test 2026-12-21: local Gradle daemon could not run in the agent environment (daemon socket intercepted), and the GitHub integration cannot push workflow files (403). Static Kotlin analysis found no syntax errors; all errors were unresolved AndroidX/Firebase/Compose dependencies expected without a full Gradle dependency resolve. XML resources parse OK. google-services.json is NOT required to compile (plugin applies only when the file exists) and must never be committed.

Missing in repo: android/gradlew, android/gradlew.bat, android/gradle/wrapper/gradle-wrapper.jar (only properties exist). Generate once: cd android && gradle wrapper --gradle-version 8.9, then commit those three files (not google-services.json).

Owner: copy workflow in checklist to .github/workflows/android-compile.yml in GitHub web UI for real CI compile.
