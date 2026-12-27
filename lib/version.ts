export const APP_VERSION = "2.9.56";
// The downloadable TWA APK is still v2.9.39 until it is rebuilt and
// re-signed with the original key; never label it with the web version.
export const APK_VERSION = "2.9.39";
export const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID || process.env.VERCEL_GIT_COMMIT_SHA || "dev";
