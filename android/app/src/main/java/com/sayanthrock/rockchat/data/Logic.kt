package com.sayanthrock.rockchat.data

import java.util.UUID

/** Pure logic shared by repositories and unit tests (no Android/Firebase types). */
object Logic {
    const val MAX_TEXT = 2000
    const val MAX_ATTACHMENT_BYTES = 25L * 1024 * 1024

    /** Idempotent send: the client-generated id is the Firestore document id,
     *  so a retried send overwrites the same doc instead of duplicating. */
    fun newClientMessageId(): String = UUID.randomUUID().toString().replace("-", "")

    fun validateText(text: String, hasAttachment: Boolean): String? = when {
        text.length > MAX_TEXT -> "Message is too long (max $MAX_TEXT characters)."
        text.isBlank() && !hasAttachment -> "Message is empty."
        else -> null
    }

    fun validateEmail(email: String): String? =
        if (email.contains("@") && email.substringAfter("@").contains(".")) null
        else "Enter a valid email address."

    fun validatePassword(password: String): String? =
        if (password.length >= 6) null else "Password must be at least 6 characters."

    /** Display title for a room: explicit title, else other members, else fallback. */
    fun roomTitle(room: Room, myUid: String, memberNames: Map<String, String>): String {
        if (room.title.isNotBlank()) return room.title
        if (room.type == "saved") return "Saved messages"
        if (room.type == "lobby") return "Lobby"
        val others = room.members.filter { it != myUid }
            .mapNotNull { memberNames[it]?.takeIf { n -> n.isNotBlank() } }
        return when {
            others.isNotEmpty() -> others.joinToString(", ")
            room.type == "channel" -> "Channel"
            room.type == "group" -> "Group"
            else -> "Chat"
        }
    }

    /** Dedupe by id keeping the newest copy, sorted oldest -> newest. */
    fun dedupeMessages(messages: List<Message>): List<Message> =
        messages.groupBy { it.id }
            .values.map { copies -> copies.maxByOrNull { it.createdAtMillis }!! }
            .sortedBy { it.createdAtMillis }

    fun unreadCount(messages: List<Message>, myUid: String): Int =
        messages.count { it.senderId != myUid && myUid !in it.readBy && !it.deletedEveryone }

    val allowedMimePrefixes = listOf("image/", "video/", "audio/")
    val allowedMimeExact = setOf(
        "application/pdf", "text/plain", "application/zip",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )

    fun validateAttachment(mimeType: String?, sizeBytes: Long): String? = when {
        sizeBytes <= 0L -> "File is empty or its size is unknown."
        sizeBytes > MAX_ATTACHMENT_BYTES -> "File is larger than 25 MB."
        mimeType == null -> "Unknown file type."
        allowedMimePrefixes.any { mimeType.startsWith(it) } -> null
        mimeType in allowedMimeExact -> null
        else -> "File type $mimeType is not allowed."
    }

    /** Storage path per shared schema. kind: images|videos|documents|voice */
    fun storagePath(roomId: String, kind: String, fileName: String, stamp: Long): String {
        val safe = fileName.replace(Regex("[^A-Za-z0-9._-]"), "_").take(80)
            .ifBlank { "file" }
        return "conversations/$roomId/$kind/$stamp-$safe"
    }

    fun attachmentKind(mimeType: String?): String = when {
        mimeType == null -> "documents"
        mimeType.startsWith("image/") -> "images"
        mimeType.startsWith("video/") -> "videos"
        mimeType.startsWith("audio/") -> "voice"
        else -> "documents"
    }

    // ---- Public-profile privacy helpers ----
    // A user's email/Gmail must never appear in the UI (owner rule), even if
    // a legacy profile doc stored the email as the display name or in a bio.
    private val emailPattern = Regex("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}")

    fun looksLikeEmail(value: String): Boolean =
        emailPattern.matches(value.trim())

    /** Name safe to show for another user: never an email address. */
    fun safePublicName(displayName: String, username: String = ""): String {
        val name = displayName.trim()
        if (name.isNotBlank() && !looksLikeEmail(name)) return redactEmails(name)
        val handle = username.trim().removePrefix("@")
        if (handle.isNotBlank() && !looksLikeEmail(handle) && "@" !in handle) return handle
        return "ROCK CHAT"
    }

    /** Username safe to show (without @), or "" when it is not a real handle. */
    fun safePublicUsername(username: String): String {
        val handle = username.trim().removePrefix("@")
        return if (handle.isBlank() || "@" in handle || looksLikeEmail(handle)) "" else handle
    }

    /** Removes any email address embedded in public free text (e.g. bio). */
    fun redactEmails(text: String): String =
        emailPattern.replace(text, "").replace(Regex(" {2,}"), " ").trim()

    // ---- Presence (online / last seen) ----
    // Web heartbeat writes users/{uid}.online + lastSeen every 30s while the
    // page is visible and sets online=false on hide/logout, but web trusts
    // the boolean alone: a crashed/killed client stays "online" forever.
    // Native keeps the same fields/heartbeat and additionally treats a
    // heartbeat older than 90s (3 missed web beats) as offline, so the
    // green dot never lies. There is no hide-online setting in the shared
    // schema; if one is added it must gate these fields at write time.
    const val PRESENCE_HEARTBEAT_MS = 30_000L
    const val PRESENCE_STALE_MS = 90_000L

    fun isOnlineNow(online: Boolean, lastSeenMillis: Long, nowMillis: Long): Boolean {
        if (!online) return false
        // Legacy docs may have online=true with no lastSeen yet; match web
        // and trust the boolean until a heartbeat timestamp exists.
        if (lastSeenMillis <= 0L) return true
        return nowMillis - lastSeenMillis <= PRESENCE_STALE_MS
    }

    /** "Online now", "Last seen 5m ago" or "Offline" (never an email). */
    fun presenceLabel(online: Boolean, lastSeenMillis: Long, nowMillis: Long): String {
        if (isOnlineNow(online, lastSeenMillis, nowMillis)) return "Online now"
        if (lastSeenMillis <= 0L) return "Offline"
        val diff = (nowMillis - lastSeenMillis).coerceAtLeast(0L)
        val mins = diff / 60_000L
        val ago = when {
            mins < 1L -> "just now"
            mins < 60L -> "${mins}m ago"
            mins < 60L * 24L -> "${mins / 60L}h ago"
            else -> "${mins / (60L * 24L)}d ago"
        }
        return "Last seen $ago"
    }

    /** Deterministic DM room id (same pair always maps to one room). */
    fun dmRoomId(a: String, b: String): String =
        listOf(a, b).sorted().joinToString("_")
}
