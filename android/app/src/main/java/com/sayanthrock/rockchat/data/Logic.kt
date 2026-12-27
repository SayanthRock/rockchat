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

    /** Username handle: lowercase letters/digits/underscore, 3-30 chars.
     *  Matches the usernames/{username} Firestore rule exactly. */
    fun normalizeUsername(raw: String): String =
        raw.trim().removePrefix("@").lowercase()

    fun validateUsername(raw: String): String? {
        val handle = normalizeUsername(raw)
        if (handle.isEmpty()) return null // blank = no username, allowed
        return if (handle.matches(Regex("[a-z0-9_]{3,30}"))) null
        else "Username: 3-30 characters, only a-z, 0-9 and _."
    }

    /** Profile-view counting is deduped on-device per viewer per day, so no
     *  viewer identity is ever written to Firestore (count only). */
    fun shouldCountProfileView(lastCountedDay: Long, today: Long): Boolean =
        lastCountedDay != today
    // ---- Account privacy (shared web/native model) ----
    /** followRequests document id for a target/requester pair. */
    fun followRequestId(targetUid: String, requesterUid: String): String =
        "${targetUid}_$requesterUid"

    /** Approved follower = uid in the owner's public followers array. */
    fun isApprovedFollower(viewerUid: String, owner: UserProfile): Boolean =
        viewerUid.isNotBlank() && viewerUid in owner.followers

    /** Profile photo: everyone, or friends-only (approved followers + self). */
    fun canSeeProfilePic(viewerUid: String, owner: UserProfile): Boolean =
        viewerUid == owner.uid ||
            owner.profilePicVisibility != "friends" ||
            isApprovedFollower(viewerUid, owner)

    /** Private account locked for a viewer who is not an approved follower. */
    fun isPrivateLocked(viewerUid: String, owner: UserProfile): Boolean =
        owner.accountPrivacy == "private" && viewerUid != owner.uid &&
            !isApprovedFollower(viewerUid, owner)

    // ---- Presence (shared web/native heartbeat model) ----
    // Web beats every 30s while visible, native every 30s while foregrounded.
    // A killed/crashed client cannot write offline, so readers must not trust
    // the boolean alone: online only with a heartbeat inside this window.
    const val PRESENCE_STALE_MS = 120_000L

    fun isOnlineNow(
        owner: UserProfile?, nowMillis: Long = System.currentTimeMillis()
    ): Boolean {
        if (owner == null || owner.deactivated || !owner.online) return false
        if (owner.lastSeenMillis <= 0L) return false
        val age = nowMillis - owner.lastSeenMillis
        return age in -PRESENCE_STALE_MS..PRESENCE_STALE_MS
    }

    /** Feed/story content gate: private authors only for approved followers
     *  (and self); deactivated authors for nobody else. An author profile
     *  that has not loaded (or no longer exists) is hidden, never shown to
     *  everyone by default. */
    fun canSeeAuthorContent(
        viewerUid: String, authorUid: String, author: UserProfile?
    ): Boolean {
        if (authorUid.isBlank()) return false
        if (viewerUid == authorUid) return true
        if (author == null) return false
        if (author.deactivated) return false
        return !isPrivateLocked(viewerUid, author)
    }

    /** Story expiry: explicit expiresAt, else createdAt + 24h for legacy
     *  docs. No timestamps at all = not a live story. */
    fun storyExpiresAtMillis(createdAtMillis: Long, expiresAtMillis: Long): Long =
        when {
            expiresAtMillis > 0L -> expiresAtMillis
            createdAtMillis > 0L -> createdAtMillis + 24L * 3600 * 1000
            else -> 0L
        }

    fun isStoryLive(
        createdAtMillis: Long, expiresAtMillis: Long,
        nowMillis: Long = System.currentTimeMillis()
    ): Boolean {
        val expiry = storyExpiresAtMillis(createdAtMillis, expiresAtMillis)
        return expiry > nowMillis
    }

    /** Followers/following ids live in more than one place (approved
     *  followers array, follows edges in web followingId and legacy native
     *  targetId shapes, private following list). Lists and counts must use
     *  the same union or they disagree. */
    fun unionFollowIds(vararg sources: List<String>): List<String> =
        sources.flatMap { it }.map { it.trim() }
            .filter { it.isNotBlank() }.distinct()

    /** Deterministic DM room id (same pair always maps to one room). */
    fun dmRoomId(a: String, b: String): String =
        listOf(a, b).sorted().joinToString("_")

    // ---- Communities (shared web/native model) ----
    // Roles: owner (creator) > community admin (adminIds) > member.
    // The global Admin (admins/{uid} doc / admin claim, checked in rules)
    // can do everything in every community; a normal user only their own.
    // These helpers mirror firestore.rules so the UI never offers an
    // action the rules would deny.
    const val MAX_COMMUNITY_NAME = 80
    const val MAX_COMMUNITY_DESCRIPTION = 500
    const val MAX_ANNOUNCEMENT = 2000

    fun validateCommunity(name: String, description: String): String? = when {
        name.trim().isEmpty() -> "Community name cannot be empty."
        name.trim().length > MAX_COMMUNITY_NAME ->
            "Community name is too long (max $MAX_COMMUNITY_NAME characters)."
        looksLikeEmail(name) || emailPattern.containsMatchIn(name) ->
            "Community name cannot be an email address."
        description.trim().length > MAX_COMMUNITY_DESCRIPTION ->
            "Description is too long (max $MAX_COMMUNITY_DESCRIPTION characters)."
        else -> null
    }

    fun validateAnnouncement(text: String): String? = when {
        text.trim().isEmpty() -> "Announcement cannot be empty."
        text.trim().length > MAX_ANNOUNCEMENT ->
            "Announcement is too long (max $MAX_ANNOUNCEMENT characters)."
        else -> null
    }

    fun isCommunityOwner(uid: String, community: Community): Boolean =
        uid.isNotBlank() && uid == community.ownerId

    fun isCommunityAdmin(uid: String, community: Community): Boolean =
        uid.isNotBlank() && uid in community.adminIds

    fun isCommunityMember(uid: String, community: Community): Boolean =
        uid.isNotBlank() &&
            (uid in community.memberIds || isCommunityOwner(uid, community))

    /** Add/remove members and groups, make/remove community admins,
     *  post announcements: community admin, owner, or global Admin. */
    fun canManageCommunity(
        uid: String, community: Community, isGlobalAdmin: Boolean
    ): Boolean = isGlobalAdmin || isCommunityOwner(uid, community) ||
        isCommunityAdmin(uid, community)

    /** Edit name/description and delete the community: owner or global
     *  Admin only (a community admin cannot). */
    fun canEditCommunity(
        uid: String, community: Community, isGlobalAdmin: Boolean
    ): Boolean = isGlobalAdmin || isCommunityOwner(uid, community)

    fun canSeeCommunityContent(
        uid: String, community: Community, isGlobalAdmin: Boolean
    ): Boolean = isGlobalAdmin || isCommunityMember(uid, community)

    fun canPostAnnouncement(
        uid: String, community: Community, isGlobalAdmin: Boolean
    ): Boolean = canManageCommunity(uid, community, isGlobalAdmin)

    /** Delete an announcement: its author, a community admin/owner, or
     *  the global Admin. Never another normal member's announcement. */
    fun canDeleteAnnouncement(
        uid: String, community: Community,
        announcement: CommunityAnnouncement, isGlobalAdmin: Boolean
    ): Boolean = uid.isNotBlank() &&
        (uid == announcement.authorId ||
            canManageCommunity(uid, community, isGlobalAdmin))

    /** The owner cannot leave (delete the community instead); a member or
     *  community admin can. The global Admin need not join to manage. */
    fun canLeaveCommunity(uid: String, community: Community): Boolean =
        isCommunityMember(uid, community) &&
            !isCommunityOwner(uid, community)

    /** Role label for a member row; "" for a plain member. */
    fun communityRoleLabel(uid: String, community: Community): String = when {
        isCommunityOwner(uid, community) -> "Owner"
        isCommunityAdmin(uid, community) -> "Admin"
        else -> ""
    }
}
