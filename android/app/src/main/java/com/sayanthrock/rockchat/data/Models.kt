package com.sayanthrock.rockchat.data

import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentSnapshot

/**
 * Models for the shared ROCK CHAT schema (same Firebase project as web).
 * Target schema (web privacy split, implemented in parallel):
 *  - users/{uid}                 public: displayName, username, photoURL, bio,
 *                                online, lastSeen, createdAt, updatedAt
 *  - users/{uid}/private/profile email, blocked, following, closeFriends, fcmTokens
 *  - user_settings/{uid}         wallpaper, notifPrefs
 * Legacy fields (email/fcmTokens on users/{uid}) are tolerated on read.
 */

/** Profile music: owner's favourite part (startSec..endSec, 3-60s) of a
 *  copyright-safe song — Jamendo Creative Commons or owner's own upload. */
data class ProfileMusic(
    val title: String = "",
    val artist: String = "",
    val streamUrl: String = "",
    val pageUrl: String = "",
    val startSec: Int = 0,
    val endSec: Int = 30,
    val source: String = "jamendo" // jamendo | own
) {
    fun toMap(): Map<String, Any> = mapOf(
        "title" to title.take(200), "artist" to artist.take(200),
        "streamUrl" to streamUrl.take(1000), "pageUrl" to pageUrl.take(1000),
        "startSec" to startSec, "endSec" to endSec, "source" to source
    )
    companion object {
        fun from(raw: Any?): ProfileMusic? {
            @Suppress("UNCHECKED_CAST")
            val m = raw as? Map<String, Any?> ?: return null
            val url = m["streamUrl"] as? String ?: return null
            if (url.isBlank()) return null
            val start = (m["startSec"] as? Number)?.toInt() ?: 0
            val end = (m["endSec"] as? Number)?.toInt() ?: (start + 30)
            return ProfileMusic(
                title = m["title"] as? String ?: "Song",
                artist = m["artist"] as? String ?: "",
                streamUrl = url,
                pageUrl = m["pageUrl"] as? String ?: "",
                startSec = start, endSec = end,
                source = if (m["source"] == "own") "own" else "jamendo"
            )
        }
    }
}

data class UserProfile(
    val uid: String = "",
    val displayName: String = "",
    val username: String = "",
    val photoURL: String = "",
    val coverURL: String = "",
    val profileMusic: ProfileMusic? = null,
    val bio: String = "",
    // Admin-granted only (rules: owner can never write this).
    val verified: Boolean = false,
    val deactivated: Boolean = false,
    // Count only; viewer identity is never stored (privacy-safe).
    val profileViewsCount: Long = 0L,
    val profileFrame: String = "",
    val frameAnimated: Boolean = false,
    // Call privacy (public so a caller can gate before calling).
    val callWho: String = "everyone",
    val doNotDisturb: Boolean = false,
    // Birthday month-day only ("MM-DD"), present only if user opted to share.
    val birthdayMonthDay: String = "",
    // Shared privacy model (web + native): defaults keep old docs public.
    val accountPrivacy: String = "public", // public | private
    val profilePicVisibility: String = "everyone", // everyone | friends
    val followers: List<String> = emptyList(),
    val online: Boolean = false,
    val lastSeenMillis: Long = 0L
) {
    companion object {
        fun from(doc: DocumentSnapshot): UserProfile = UserProfile(
            uid = doc.id,
            displayName = doc.getString("displayName") ?: "",
            username = doc.getString("username") ?: "",
            photoURL = doc.getString("photoURL") ?: "",
            coverURL = doc.getString("coverURL") ?: "",
            profileMusic = ProfileMusic.from(doc.get("profileMusic")),
            bio = doc.getString("bio") ?: "",
            verified = doc.getBoolean("verified") ?: false,
            deactivated = doc.getBoolean("deactivated") ?: false,
            profileViewsCount = doc.getLong("profileViewsCount") ?: 0L,
            profileFrame = doc.getString("profileFrame") ?: "",
            frameAnimated = doc.getBoolean("frameAnimated") ?: false,
            callWho = when {
                doc.getString("callWho") == "nobody" || doc.getString("callPrivacy") == "nobody" -> "nobody"
                doc.getString("callWho") == "following" || doc.getString("callPrivacy") == "following" -> "following"
                else -> "everyone"
            },
            doNotDisturb = (doc.getBoolean("doNotDisturb") ?: false) || (doc.getBoolean("dnd") ?: false),
            birthdayMonthDay = doc.getString("birthdayMonthDay") ?: "",
            accountPrivacy = if (doc.getString("accountPrivacy") == "private")
                "private" else "public",
            profilePicVisibility =
                if (doc.getString("profilePicVisibility") == "friends")
                    "friends" else "everyone",
            followers = (doc.get("followers") as? List<*>)
                ?.filterIsInstance<String>() ?: emptyList(),
            online = doc.getBoolean("online") ?: false,
            lastSeenMillis = doc.getTimestamp("lastSeen")?.toDate()?.time ?: 0L
        )
    }
}

data class PrivateProfile(
    val email: String = "",
    val blocked: List<String> = emptyList(),
    val muted: List<String> = emptyList(),
    val savedPosts: List<String> = emptyList(),
    val following: List<String> = emptyList(),
    val closeFriends: List<String> = emptyList(),
    val fcmTokens: List<String> = emptyList()
) {
    companion object {
        @Suppress("UNCHECKED_CAST")
        fun from(doc: DocumentSnapshot?, legacy: DocumentSnapshot?): PrivateProfile {
            fun list(d: DocumentSnapshot?, field: String): List<String> =
                (d?.get(field) as? List<*>)?.filterIsInstance<String>() ?: emptyList()
            return PrivateProfile(
                email = doc?.getString("email") ?: legacy?.getString("email") ?: "",
                blocked = list(doc, "blocked"),
                // Web writes mutedUsers, native wrote muted: one mute list.
                muted = (list(doc, "muted") + list(doc, "mutedUsers")).distinct(),
                // Web saves a snapshot map, older native saved the id
                // string: read the id from either shape.
                savedPosts = ((doc?.get("savedPosts") as? List<*>) ?: emptyList<Any>())
                    .mapNotNull { entry ->
                        when (entry) {
                            is String -> entry
                            is Map<*, *> -> entry["id"] as? String
                            else -> null
                        }
                    }.distinct(),
                following = list(doc, "following"),
                closeFriends = list(doc, "closeFriends"),
                fcmTokens = list(doc, "fcmTokens").ifEmpty { list(legacy, "fcmTokens") }
            )
        }
    }
}

data class UserSettings(
    val wallpaper: String = "",
    val notificationsEnabled: Boolean = true,
    val messagePreview: Boolean = true
) {
    companion object {
        fun from(doc: DocumentSnapshot?): UserSettings {
            @Suppress("UNCHECKED_CAST")
            val prefs = doc?.get("notifPrefs") as? Map<String, Any?> ?: emptyMap()
            return UserSettings(
                wallpaper = doc?.getString("wallpaper") ?: "",
                notificationsEnabled = prefs["enabled"] as? Boolean ?: true,
                messagePreview = prefs["preview"] as? Boolean ?: true
            )
        }
    }
}

data class Room(
    val id: String = "",
    val type: String = "dm", // dm | group | channel | saved | lobby
    val members: List<String> = emptyList(),
    val admins: List<String> = emptyList(),
    // public = discoverable + direct join; private (incl. legacy) =
    // invite request + group-admin approval. Enforced in firestore.rules.
    val groupVisibility: String = "private",
    val description: String = "",
    val title: String = "",
    val photoURL: String = "",
    val coverURL: String = "",
    val createdBy: String = "",
    // Community this group/channel belongs to (set by the group admin when
    // the group is added to a community; "" = not in a community).
    val communityId: String = "",
    val groupStatusPermission: String = "everyone",
    val slowModeSeconds: Long = 0L,
    val lastMessage: String = "",
    val lastAtMillis: Long = 0L
) {
    companion object {
        fun from(doc: DocumentSnapshot): Room {
            @Suppress("UNCHECKED_CAST")
            val members = (doc.get("members") as? List<*>)?.filterIsInstance<String>()
                ?: emptyList()
            @Suppress("UNCHECKED_CAST")
            val admins = (doc.get("admins") as? List<*>)?.filterIsInstance<String>()
                ?: emptyList()
            return Room(
                id = doc.id,
                type = doc.getString("type") ?: "dm",
                members = members,
                admins = admins,
                groupVisibility = if (doc.getString("groupVisibility") == "public")
                    "public" else "private",
                description = doc.getString("description") ?: "",
                title = doc.getString("title") ?: "",
                photoURL = doc.getString("photoURL") ?: "",
                coverURL = doc.getString("coverURL") ?: "",
                createdBy = doc.getString("createdBy") ?: "",
                communityId = doc.getString("communityId") ?: "",
                groupStatusPermission =
                    doc.getString("groupStatusPermission") ?: "everyone",
                slowModeSeconds = doc.getLong("slowModeSeconds") ?: 0L,
                lastMessage = doc.getString("lastMessage") ?: "",
                lastAtMillis = doc.getTimestamp("lastAt")?.toDate()?.time ?: 0L
            )
        }
    }
}

/**
 * communities/{communityId} — shared web/native community model.
 * Firestore fields (web + firestore.rules): createdBy, members, admins,
 * groupIds, groupRefs, photoURL. The ownerId/memberIds/adminIds property
 * names below are native-only; from() maps the shared field names (with
 * the old native-only names as a read fallback). Announcements live in
 * communities/{id}/announcements with senderId/senderName/senderPhoto.
 * No email/Gmail is ever stored on a community doc.
 */
data class Community(
    val id: String = "",
    val name: String = "",
    val description: String = "",
    val ownerId: String = "",
    val memberIds: List<String> = emptyList(),
    val adminIds: List<String> = emptyList(),
    val groupIds: List<String> = emptyList(),
    val createdAtMillis: Long = 0L,
    val updatedAtMillis: Long = 0L
) {
    companion object {
        fun from(doc: DocumentSnapshot): Community {
            fun strings(field: String): List<String> =
                (doc.get(field) as? List<*>)?.filterIsInstance<String>()
                    ?: emptyList()
            return Community(
                id = doc.id,
                name = doc.getString("name") ?: "",
                description = doc.getString("description") ?: "",
                ownerId = doc.getString("createdBy")
                    ?: doc.getString("ownerId") ?: "",
                memberIds = strings("members").ifEmpty { strings("memberIds") },
                adminIds = strings("admins").ifEmpty { strings("adminIds") },
                groupIds = strings("groupIds"),
                createdAtMillis =
                    doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L,
                updatedAtMillis =
                    doc.getTimestamp("updatedAt")?.toDate()?.time ?: 0L
            )
        }
    }
}

/** communities/{communityId}/announcements/{announcementId} */
data class CommunityAnnouncement(
    val id: String = "",
    val text: String = "",
    val authorId: String = "",
    val authorName: String = "",
    val authorPhoto: String = "",
    val createdAtMillis: Long = 0L
) {
    companion object {
        fun from(doc: DocumentSnapshot): CommunityAnnouncement =
            CommunityAnnouncement(
                id = doc.id,
                text = doc.getString("text") ?: "",
                authorId = doc.getString("senderId")
                    ?: doc.getString("authorId") ?: "",
                authorName = doc.getString("senderName")
                    ?: doc.getString("authorName") ?: "",
                authorPhoto = doc.getString("senderPhoto")
                    ?: doc.getString("authorPhoto") ?: "",
                createdAtMillis =
                    doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L
            )
    }
}

data class Attachment(
    val name: String = "",
    val url: String = "",
    val type: String = "",
    val size: Long = 0L,
    val path: String = ""
) {
    fun toMap(): Map<String, Any> = mapOf(
        "name" to name, "url" to url, "type" to type, "size" to size, "path" to path
    )

    companion object {
        fun from(raw: Any?): Attachment? {
            @Suppress("UNCHECKED_CAST")
            val m = raw as? Map<String, Any?> ?: return null
            return Attachment(
                name = m["name"] as? String ?: "",
                url = m["url"] as? String ?: "",
                type = m["type"] as? String ?: "",
                size = (m["size"] as? Number)?.toLong() ?: 0L,
                path = m["path"] as? String ?: ""
            )
        }
    }
}

data class Message(
    val id: String = "",
    val roomId: String = "",
    val text: String = "",
    val senderId: String = "",
    val senderName: String = "",
    val senderPhoto: String = "",
    val attachment: Attachment? = null,
    val replyTo: String = "",
    val reactions: Map<String, List<String>> = emptyMap(),
    val readBy: List<String> = emptyList(),
    val deliveredBy: List<String> = emptyList(),
    val deletedFor: List<String> = emptyList(),
    val deletedEveryone: Boolean = false,
    val editedAtMillis: Long = 0L,
    val forwarded: Boolean = false,
    val silent: Boolean = false,
    val poll: Map<String, Any?>? = null,
    val pinned: Boolean = false,
    val topicId: String = "",
    val botId: String = "",
    val botKind: String = "",
    val zap: Boolean = false,
    val viewOnce: Boolean = false,
    val expiresAtMillis: Long = 0L,
    val hasE2ee: Boolean = false,
    val createdAtMillis: Long = 0L,
    val pending: Boolean = false
) {
    companion object {
        fun from(roomId: String, doc: DocumentSnapshot): Message {
            @Suppress("UNCHECKED_CAST")
            fun strings(field: String): List<String> =
                (doc.get(field) as? List<*>)?.filterIsInstance<String>() ?: emptyList()
            @Suppress("UNCHECKED_CAST")
            val rawReactions = doc.get("reactions") as? Map<String, Any?> ?: emptyMap()
            val reactionUsers = mutableMapOf<String, MutableSet<String>>()
            rawReactions.forEach { (key, value) ->
                when (value) {
                    is String -> reactionUsers.getOrPut(value) { mutableSetOf() }.add(key)
                    is List<*> -> value.filterIsInstance<String>().forEach { uid ->
                        reactionUsers.getOrPut(key) { mutableSetOf() }.add(uid)
                    }
                }
            }
            rawReactions.forEach { (uid, value) ->
                if (value is String) {
                    reactionUsers.values.forEach { it.remove(uid) }
                    reactionUsers.getOrPut(value) { mutableSetOf() }.add(uid)
                }
            }
            val reactions = reactionUsers.mapValues { (_, users) -> users.toList() }
            @Suppress("UNCHECKED_CAST")
            val poll = doc.get("poll") as? Map<String, Any?>
            val created: Timestamp? = doc.getTimestamp("createdAt")
            return Message(
                id = doc.id,
                roomId = roomId,
                text = doc.getString("text") ?: "",
                senderId = doc.getString("senderId") ?: "",
                senderName = doc.getString("senderName") ?: "",
                senderPhoto = doc.getString("senderPhoto") ?: "",
                attachment = Attachment.from(doc.get("attachment")),
                replyTo = doc.getString("replyTo") ?: "",
                reactions = reactions,
                readBy = strings("readBy"),
                deliveredBy = strings("deliveredBy"),
                deletedFor = strings("deletedFor"),
                deletedEveryone = doc.getBoolean("deletedEveryone") ?: false,
                editedAtMillis = doc.getTimestamp("editedAt")?.toDate()?.time ?: 0L,
                forwarded = doc.getBoolean("forwarded") ?: false,
                silent = doc.getBoolean("silent") ?: false,
                poll = poll,
                pinned = doc.getBoolean("pinned") ?: false,
                topicId = doc.getString("topicId") ?: "",
                botId = doc.getString("botId") ?: "",
                botKind = doc.getString("botKind") ?: "",
                zap = doc.getBoolean("zap") ?: false,
                viewOnce = doc.getBoolean("viewOnce") ?: false,
                expiresAtMillis = doc.getLong("expiresAtMs") ?: 0L,
                hasE2ee = doc.get("e2ee") != null,
                // Server timestamp is null until acked; treat as "now" + pending.
                createdAtMillis = created?.toDate()?.time ?: System.currentTimeMillis(),
                pending = created == null || doc.metadata.hasPendingWrites()
            )
        }
    }
}

data class AppNotification(
    val id: String = "",
    val recipientId: String = "",
    val type: String = "",
    val title: String = "",
    val body: String = "",
    val roomId: String = "",
    val senderId: String = "",
    val read: Boolean = false,
    val createdAtMillis: Long = 0L
) {
    companion object {
        fun from(doc: DocumentSnapshot): AppNotification = AppNotification(
            id = doc.id,
            recipientId = doc.getString("recipientId") ?: "",
            type = doc.getString("type") ?: "",
            // Follow items (web + native) carry actorName, not title/body.
            title = doc.getString("title") ?: doc.getString("actorName") ?: "",
            body = doc.getString("body") ?: "",
            // Server items nest roomId under data; client follow items are flat.
            roomId = doc.getString("roomId")
                ?: (doc.get("data") as? Map<*, *>)?.get("roomId") as? String ?: "",
            senderId = doc.getString("senderId") ?: doc.getString("actorId")
                ?: (doc.get("data") as? Map<*, *>)?.get("senderId") as? String ?: "",
            read = doc.getBoolean("read") ?: false,
            createdAtMillis = doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L
        )
    }
}

/** followRequests/{targetUid}_{requesterUid} — shared web/native model. */
data class FollowRequest(
    val id: String = "",
    val targetUid: String = "",
    val requesterUid: String = "",
    val status: String = "pending",
    val createdAtMillis: Long = 0L
) {
    companion object {
        fun from(doc: DocumentSnapshot): FollowRequest = FollowRequest(
            id = doc.id,
            targetUid = doc.getString("targetUid") ?: "",
            requesterUid = doc.getString("requesterUid") ?: "",
            status = doc.getString("status") ?: "pending",
            createdAtMillis = doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L
        )
    }
}

/** rooms/{roomId}/topics/{topicId} — group topic, shared web/native model.
 *  Messages with no topicId belong to the built-in General topic. */
data class GroupTopic(
    val id: String = "",
    val title: String = "",
    val createdBy: String = "",
    val closed: Boolean = false,
    val lastMessage: String = "",
    val createdAtMillis: Long = 0L
) {
    companion object {
        fun from(doc: DocumentSnapshot): GroupTopic = GroupTopic(
            id = doc.id,
            title = doc.getString("title") ?: "",
            createdBy = doc.getString("createdBy") ?: "",
            closed = doc.getBoolean("closed") ?: false,
            lastMessage = doc.getString("lastMessage") ?: "",
            createdAtMillis = doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L
        )
    }
}

/** rooms/{roomId}/bots/{botId} — group bot, shared web/native model.
 *  welcomeText/keywordReply may contain {name} and {group}; rules
 *  validate the exact rendered text. Free + client-triggered. */
data class GroupBot(
    val id: String = "",
    val name: String = "",
    val welcomeText: String = "",
    val keyword: String = "",
    val keywordReply: String = "",
    val enabled: Boolean = false,
    val createdBy: String = "",
    val createdAtMillis: Long = 0L
) {
    companion object {
        fun from(doc: DocumentSnapshot): GroupBot = GroupBot(
            id = doc.id,
            name = doc.getString("name") ?: "",
            welcomeText = doc.getString("welcomeText") ?: "",
            keyword = doc.getString("keyword") ?: "",
            keywordReply = doc.getString("keywordReply") ?: "",
            enabled = doc.getBoolean("enabled") ?: false,
            createdBy = doc.getString("createdBy") ?: "",
            createdAtMillis = doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L
        )
    }
}
