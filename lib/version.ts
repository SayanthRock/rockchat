export const APP_VERSION = "2.9.40";
// Embedded download APK version. It can lag the web version until a new
// TWA APK is built and signed with the original key; never claim the APK
// is the web version when it is not.
export const APK_VERSION = "2.9.39";
export const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID || process.env.VERCEL_GIT_COMMIT_SHA || "dev";
