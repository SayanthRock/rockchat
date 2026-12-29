# End-to-end encryption (DM text)

Added at the user's request after the "Not end-to-end encrypted" banner.

## How it works

- WebCrypto ECDH P-256 key pair per account **per device**. The private key
  stays in that browser's localStorage (`rock-e2ee-{uid}`); only the public
  key is published as `e2eePublicKey` on the public profile.
- 1-1 DM text messages (including story replies, scheduled DM sends (encrypted at schedule time, never stored as plaintext),
  forwards into a DM, attachment captions, and edits) are encrypted with a
  derived AES-GCM-256 key before writing to Firestore. Firestore stores
  `text: "🔒"` plus `e2ee: { v, iv, ct }`; the room preview shows
  "🔒 Encrypted message".
- If the other person has not opened the updated app yet (no public key),
  sending is blocked with a clear message instead of silently sending
  plaintext.
- Normal reply quotes inside a DM are reduced to "🔒" so quoted text does
  not leak; story quotes stay readable because stories are not encrypted.
- Starred copies of encrypted messages store only "🔒 Encrypted message".

## Honest limits

- **DM text only.** Lobby, groups, channels, Saved Messages, attachments /
  voice notes / story media, polls, and messages sent before this change
  are not end-to-end encrypted. The banner says which case applies.
- **Per-device key, with backup.** Opening the account on a new
  browser/phone creates a new key pair and republishes the public key;
  older encrypted messages cannot be decrypted on the new device unless
  the passphrase-encrypted backup code from Settings → Encryption key
  backup is restored there (PBKDF2 + AES-GCM; code + passphrase together
  can read encrypted DMs, so keep both secret, never in chat). The backup
  can be downloaded as `rockchat-dm-key-backup.json` (the passphrase is
  not in the file) and restored from that file or by pasting the code;
  creating one asks for the passphrase twice. Clearing browser storage
  loses the private key if no backup was made. Native Android has no DM
  key yet, so backup setup/restore is on the website; the native data
  export explains this and never exports view-once/Zap/disappearing.
- Private key in localStorage is readable by any script running on the
  site origin (XSS would compromise it); it is never sent to Firestore.
- Metadata (who, when, room, reactions, read receipts) is not encrypted.
- Admin can delete encrypted messages but cannot read their text.

## Required after merge

Publish the updated `firestore.rules` in Firebase Console
(project `rockchat-app`) — it allows `e2eePublicKey` on the public profile
and the `e2ee` field on messages. Until published, publishing the public
key and sending encrypted DM text will be permission-denied.
