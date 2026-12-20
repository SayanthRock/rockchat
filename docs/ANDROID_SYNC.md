# ROCK CHAT Android + Website synchronization

There is no Android code in this repository yet. Android and Web sync by using the
same Firebase project (`rockchat-app`) and the same schema — no separate server.

## Shared schema
- `users/{uid}` (public): displayName, photoURL, bio, username, online, lastSeen
- `users/{uid}/private/profile` (owner only): email, blocked[], fcmTokens[],
  following[], closeFriends[], wallpaper, notifPrefs
- `rooms/lobby/messages/{id}` and `rooms/{uid_uid}/messages/{id}` (DM, members[2]):
  text (0-2000, empty only with attachment), senderId, senderName, senderPhoto,
  attachment {name,url,type,size,path} optional, createdAt (server timestamp)
- Storage: `uploads/{uid}/{timestamp}-{filename}`, max 25 MB,
  image/video/PDF/text/ZIP only (see storage.rules)

## Android app must
1. Use the same Firebase project and Google/Email Auth providers.
2. Read/write the schema above; publish the same firestore.rules/storage.rules.
3. Register its FCM token into `users/{uid}/private/profile.fcmTokens` (arrayUnion).
4. Never embed Firebase Admin/service-account keys in the app.
