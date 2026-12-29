package com.sayanthrock.rockchat

import com.sayanthrock.rockchat.data.Community
import com.sayanthrock.rockchat.data.CommunityAnnouncement
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.Message
import com.sayanthrock.rockchat.data.Room
import com.sayanthrock.rockchat.data.UserProfile
import com.sayanthrock.rockchat.ui.RockAiVoice
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LogicTest {

    @Test
    fun clientMessageIdsAreUniqueAndDocSafe() {
        val a = Logic.newClientMessageId()
        val b = Logic.newClientMessageId()
        assertNotEquals(a, b)
        assertTrue(a.matches(Regex("[0-9a-f]{32}")))
    }

    @Test
    fun dedupeKeepsNewestCopySorted() {
        val old = Message(id = "1", text = "old", createdAtMillis = 100)
        val newer = Message(id = "1", text = "new", createdAtMillis = 200)
        val other = Message(id = "2", text = "x", createdAtMillis = 150)
        val result = Logic.dedupeMessages(listOf(newer, other, old))
        assertEquals(listOf("2", "1"), result.map { it.id })
        assertEquals("new", result.last().text)
    }

    @Test
    fun roomTitlePrefersTitleThenOtherMembers() {
        val dm = Room(id = "a_b", type = "dm", members = listOf("me", "you"))
        assertEquals("You Name", Logic.roomTitle(dm, "me", mapOf("you" to "You Name")))
        assertEquals("Chat", Logic.roomTitle(dm, "me", emptyMap()))
        val group = dm.copy(type = "group", title = "Family")
        assertEquals("Family", Logic.roomTitle(group, "me", emptyMap()))
        val saved = Room(id = "saved_me", type = "saved", members = listOf("me"))
        assertEquals("Saved messages", Logic.roomTitle(saved, "me", emptyMap()))
    }

    @Test
    fun validationRules() {
        assertNull(Logic.validateText("hello", false))
        assertTrue(Logic.validateText("", false) != null)
        assertNull(Logic.validateText("", true))
        assertTrue(Logic.validateText("x".repeat(2001), false) != null)
        assertNull(Logic.validateEmail("a@b.com"))
        assertTrue(Logic.validateEmail("nope") != null)
        assertTrue(Logic.validatePassword("12345") != null)
        assertNull(Logic.validateAttachment("image/png", 1024))
        assertTrue(Logic.validateAttachment("application/x-msdownload", 1024) != null)
        assertTrue(Logic.validateAttachment("image/png", 26L * 1024 * 1024) != null)
    }

    @Test
    fun storagePathsAndDmIds() {
        assertEquals(
            "conversations/r1/images/123-my_photo.png",
            Logic.storagePath("r1", "images", "my photo.png", 123)
        )
        assertEquals("images", Logic.attachmentKind("image/jpeg"))
        assertEquals("voice", Logic.attachmentKind("audio/ogg"))
        assertEquals("documents", Logic.attachmentKind("application/pdf"))
        assertEquals(Logic.dmRoomId("b", "a"), Logic.dmRoomId("a", "b"))
    }

    @Test
    fun publicProfileNeverShowsEmail() {
        assertEquals("Sayanth", Logic.safePublicName("Sayanth", "sayanth"))
        // Legacy doc with the Gmail stored as the display name: fall back to
        // the username, never the email itself.
        assertEquals("sayanth", Logic.safePublicName("someone@gmail.com", "sayanth"))
        assertEquals("ROCK CHAT", Logic.safePublicName("someone@gmail.com", ""))
        assertEquals("ROCK CHAT", Logic.safePublicName("", "someone@gmail.com"))
        assertEquals("", Logic.safePublicUsername("someone@gmail.com"))
        assertEquals("sayanth", Logic.safePublicUsername("@sayanth"))
        assertEquals("Hello there", Logic.redactEmails("Hello someone@gmail.com there"))
        assertTrue(Logic.looksLikeEmail(" someone@gmail.com "))
    }

    @Test
    fun usernameValidationMatchesRules() {
        assertNull(Logic.validateUsername(""))
        assertNull(Logic.validateUsername("@sayanth_rock1"))
        assertEquals("sayanth", Logic.normalizeUsername(" @Sayanth "))
        assertTrue(Logic.validateUsername("ab") != null)
        assertTrue(Logic.validateUsername("bad-name") != null)
        assertTrue(Logic.validateUsername("a".repeat(31)) != null)
    }

    @Test
    fun profileViewCountsOncePerDay() {
        assertTrue(Logic.shouldCountProfileView(-1L, 100L))
        assertTrue(!Logic.shouldCountProfileView(100L, 100L))
        assertTrue(Logic.shouldCountProfileView(99L, 100L))
    }

    @Test
    fun accountPrivacyAndProfilePicRules() {
        val publicOwner = UserProfile(uid = "owner")
        assertEquals("public", publicOwner.accountPrivacy)
        assertEquals("everyone", publicOwner.profilePicVisibility)
        assertTrue(Logic.canSeeProfilePic("stranger", publicOwner))
        assertTrue(!Logic.isPrivateLocked("stranger", publicOwner))

        val friendsPic = publicOwner.copy(
            profilePicVisibility = "friends", followers = listOf("friend")
        )
        assertTrue(Logic.canSeeProfilePic("owner", friendsPic))
        assertTrue(Logic.canSeeProfilePic("friend", friendsPic))
        assertTrue(!Logic.canSeeProfilePic("stranger", friendsPic))

        val privateOwner = publicOwner.copy(
            accountPrivacy = "private", followers = listOf("friend")
        )
        assertTrue(Logic.isPrivateLocked("stranger", privateOwner))
        assertTrue(!Logic.isPrivateLocked("friend", privateOwner))
        assertTrue(!Logic.isPrivateLocked("owner", privateOwner))
        assertEquals(
            "owner_stranger", Logic.followRequestId("owner", "stranger")
        )
    }

    @Test
    fun presenceNeedsFreshHeartbeatAndActiveAccount() {
        val now = 100_000_000L
        val online = UserProfile(
            uid = "u", online = true, lastSeenMillis = now - 30_000
        )
        assertTrue(Logic.isOnlineNow(online, now))
        // Killed app: boolean stays true, heartbeat goes stale -> offline.
        assertTrue(!Logic.isOnlineNow(
            online.copy(lastSeenMillis = now - Logic.PRESENCE_STALE_MS - 1), now
        ))
        // Deactivated is never online, however fresh the heartbeat.
        assertTrue(!Logic.isOnlineNow(online.copy(deactivated = true), now))
        assertTrue(!Logic.isOnlineNow(online.copy(online = false), now))
        assertTrue(!Logic.isOnlineNow(online.copy(lastSeenMillis = 0L), now))
        assertTrue(!Logic.isOnlineNow(null, now))
        assertTrue(Logic.presenceLabel(online, now) == "🟢 Online now")
        assertTrue(
            Logic.presenceLabel(
                online.copy(online = false, lastSeenMillis = now - 5 * 60_000L),
                now
            ) == "Last seen 5m ago"
        )
        assertTrue(
            Logic.presenceLabel(
                online.copy(online = false, lastSeenMillis = now - 3 * 3_600_000L),
                now
            ) == "Last seen 3h ago"
        )
        assertTrue(Logic.presenceLabel(null, now) == "Offline")
    }

    @Test
    fun authorContentGatePrivateAndDeactivated() {
        val private = UserProfile(
            uid = "author", accountPrivacy = "private",
            followers = listOf("friend")
        )
        assertTrue(Logic.canSeeAuthorContent("author", "author", private))
        assertTrue(Logic.canSeeAuthorContent("friend", "author", private))
        assertTrue(!Logic.canSeeAuthorContent("stranger", "author", private))
        val deactivated = UserProfile(uid = "author", deactivated = true)
        assertTrue(!Logic.canSeeAuthorContent("stranger", "author", deactivated))
        assertTrue(Logic.canSeeAuthorContent("author", "author", deactivated))
        // Not loaded / deleted author doc: hidden, own content still shown.
        assertTrue(!Logic.canSeeAuthorContent("stranger", "author", null))
        assertTrue(Logic.canSeeAuthorContent("author", "author", null))
        assertTrue(!Logic.canSeeAuthorContent("stranger", "", null))
        val public = UserProfile(uid = "author")
        assertTrue(Logic.canSeeAuthorContent("stranger", "author", public))
    }

    @Test
    fun storyExpiryExplicitLegacyAndMissing() {
        val day = 24L * 3600 * 1000
        assertTrue(Logic.isStoryLive(1000L, 2000L, 1500L))
        assertTrue(!Logic.isStoryLive(1000L, 2000L, 2000L))
        // Legacy doc without expiresAt: createdAt + 24h.
        assertTrue(Logic.isStoryLive(1000L, 0L, 1000L + day - 1))
        assertTrue(!Logic.isStoryLive(1000L, 0L, 1000L + day))
        assertTrue(!Logic.isStoryLive(0L, 0L, 1000L))
    }

    @Test
    fun followUnionDedupesAllSources() {
        assertEquals(
            listOf("a", "b", "c"),
            Logic.unionFollowIds(listOf("a", "b"), listOf("b", "c"), listOf("", " a "))
        )
    }

    @Test
    fun profileMusicTrimClampsToFavouritePart() {
        assertEquals(10 to 40, Logic.clampProfileMusicTrim(10, 40, 180))
        assertEquals(0 to 3, Logic.clampProfileMusicTrim(0, 1, 180))
        assertEquals(0 to 60, Logic.clampProfileMusicTrim(0, 300, 180))
        assertEquals(177 to 180, Logic.clampProfileMusicTrim(179, 200, 180))
    }

    @Test
    fun broadcastListValidationAndSkipReasons() {
        assertNull(Logic.validateBroadcastList("Family", listOf("a", "b"), "me"))
        assertTrue(Logic.validateBroadcastList("", listOf("a"), "me") != null)
        assertTrue(Logic.validateBroadcastList("Family", listOf("me"), "me") != null)
        assertTrue(
            Logic.validateBroadcastList("x".repeat(61), listOf("a"), "me") != null
        )
        assertTrue(Logic.broadcastSkipReason("me", null, emptySet()) != null)
        assertTrue(
            Logic.broadcastSkipReason(
                "me", UserProfile(uid = "a", deactivated = true), emptySet()
            )!!.contains("deactivated")
        )
        assertTrue(
            Logic.broadcastSkipReason(
                "me", UserProfile(uid = "a"), setOf("a")
            )!!.contains("block")
        )
        assertTrue(
            Logic.broadcastSkipReason(
                "me",
                UserProfile(uid = "a", accountPrivacy = "private"),
                emptySet()
            )!!.contains("Private")
        )
        // HONEST E2EE LIMIT: an otherwise eligible public recipient is still
        // skipped (never reported sent) until native DM E2EE is real.
        assertTrue(!Logic.NATIVE_DM_E2EE_READY)
        assertTrue(
            Logic.broadcastSkipReason("me", UserProfile(uid = "a"), emptySet())!!
                .contains("E2EE")
        )
        assertTrue(
            Logic.broadcastSkipReason(
                "me",
                UserProfile(
                    uid = "a", accountPrivacy = "private",
                    followers = listOf("me")
                ),
                emptySet()
            )!!.contains("E2EE")
        )
    }

    @Test
    fun unreadCountIgnoresOwnReadAndDeleted() {
        val messages = listOf(
            Message(id = "1", senderId = "you", readBy = listOf("you")),
            Message(id = "2", senderId = "you", readBy = listOf("you", "me")),
            Message(id = "3", senderId = "me", readBy = listOf("me")),
            Message(id = "4", senderId = "you", deletedEveryone = true)
        )
        assertEquals(1, Logic.unreadCount(messages, "me"))
    }

    @Test
    fun malayalamGirlVoiceScoresFirst() {
        val girl = RockAiVoice.scoreVoice("Sobhana", "ml-IN", 400)
        val male = RockAiVoice.scoreVoice("Midhun", "ml-IN", 400)
        val english = RockAiVoice.scoreVoice("Google US English", "en-US", 400)
        assertTrue(girl > male)
        assertTrue(male > english)
        assertTrue(RockAiVoice.hasMalayalamScript("ഹലോ"))
        assertEquals("ഹലോ", RockAiVoice.cleanForSpeech("**ഹലോ**"))
    }

    @Test
    fun communityRolesOwnerAdminMemberGlobalAdmin() {
        val community = Community(
            id = "c1", name = "Family", ownerId = "owner",
            memberIds = listOf("owner", "admin", "member"),
            adminIds = listOf("owner", "admin"),
            groupIds = listOf("g1")
        )
        // Owner and community admin manage; plain member and outsider do not.
        assertTrue(Logic.canManageCommunity("owner", community, false))
        assertTrue(Logic.canManageCommunity("admin", community, false))
        assertTrue(!Logic.canManageCommunity("member", community, false))
        assertTrue(!Logic.canManageCommunity("outsider", community, false))
        // Global Admin can do everything, even without joining.
        assertTrue(Logic.canManageCommunity("boss", community, true))
        assertTrue(Logic.canEditCommunity("boss", community, true))
        assertTrue(Logic.canSeeCommunityContent("boss", community, true))
        // Edit/delete: owner or global Admin only, not community admin.
        assertTrue(Logic.canEditCommunity("owner", community, false))
        assertTrue(!Logic.canEditCommunity("admin", community, false))
        assertTrue(!Logic.canEditCommunity("member", community, false))
        // Announcements: admin/owner/global post; member only reads.
        assertTrue(Logic.canPostAnnouncement("admin", community, false))
        assertTrue(!Logic.canPostAnnouncement("member", community, false))
        assertTrue(Logic.canSeeCommunityContent("member", community, false))
        assertTrue(!Logic.canSeeCommunityContent("outsider", community, false))
        // Delete announcement: author or manager, never another member.
        val ann = CommunityAnnouncement(id = "a1", authorId = "admin")
        assertTrue(Logic.canDeleteAnnouncement("admin", community, ann, false))
        assertTrue(Logic.canDeleteAnnouncement("owner", community, ann, false))
        assertTrue(Logic.canDeleteAnnouncement("boss", community, ann, true))
        assertTrue(!Logic.canDeleteAnnouncement("member", community, ann, false))
        assertTrue(!Logic.canDeleteAnnouncement("outsider", community, ann, false))
        // Leave: member/admin yes, owner no, outsider no.
        assertTrue(Logic.canLeaveCommunity("member", community))
        assertTrue(Logic.canLeaveCommunity("admin", community))
        assertTrue(!Logic.canLeaveCommunity("owner", community))
        assertTrue(!Logic.canLeaveCommunity("outsider", community))
        assertEquals("Owner", Logic.communityRoleLabel("owner", community))
        assertEquals("Admin", Logic.communityRoleLabel("admin", community))
        assertEquals("", Logic.communityRoleLabel("member", community))
    }

    @Test
    fun communityValidationNeverEmail() {
        assertNull(Logic.validateCommunity("Family", "Our people"))
        assertTrue(Logic.validateCommunity("", "") != null)
        assertTrue(Logic.validateCommunity("x".repeat(81), "") != null)
        assertTrue(Logic.validateCommunity("someone@gmail.com", "") != null)
        assertTrue(Logic.validateCommunity("Family", "x".repeat(501)) != null)
        assertNull(Logic.validateAnnouncement("Hello everyone"))
        assertTrue(Logic.validateAnnouncement("  ") != null)
        assertTrue(Logic.validateAnnouncement("x".repeat(2001)) != null)
    }

    @Test
    fun cleanAiTextRemovesEmojiAndMarkdown() {
        assertEquals("ഹായ് സുഖമാണോ", Logic.cleanAiText("ഹായ് 😊 **സുഖമാണോ** ⭐✨"))
        assertEquals(
            "one two family flag keycap 1 skin check",
            Logic.cleanAiText("one 🔥 two ❤️‍🔥 family 👨‍👩‍👧‍👦 flag 🇮🇳 keycap 1️⃣ skin 👍🏽 check ✅")
        )
        assertEquals("Hello bold ital", Logic.cleanAiText("Hello :-) <3 **bold** *ital*"))
        assertEquals("", Logic.cleanAiText("😀😀"))
        assertEquals(
            "മലയാളം മറുപടി. രണ്ടാമത്തെ വരി.",
            Logic.cleanAiText("മലയാളം മറുപടി. രണ്ടാമത്തെ വരി.")
        )
    }

    @Test
    fun pinnedPostsFirstAndOwnerOnlyPin() {
        val posts = listOf("new" to false, "old-pinned" to true, "mid" to false, "newer-pinned" to true)
        assertEquals(
            listOf("old-pinned", "newer-pinned", "new", "mid"),
            Logic.pinnedFirst(posts) { it.second }.map { it.first }
        )
        assertTrue(Logic.canPinPost("me", "me"))
        assertTrue(!Logic.canPinPost("me", "other"))
        assertTrue(!Logic.canPinPost("", ""))
    }

    @Test
    fun onlySenderCanEditMessage() {
        assertTrue(Logic.canModifyOwnMessage("me", "me"))
        assertTrue(!Logic.canModifyOwnMessage("other", "me"))
        assertTrue(!Logic.canModifyOwnMessage("", "me"))
        assertTrue(!Logic.canModifyOwnMessage("me", ""))
    }

    @Test
    fun ownerOrAdminCanDeleteContentNormalUserCannot() {
        assertTrue(Logic.canDeleteContent("me", "me", isAdmin = false))
        assertTrue(!Logic.canDeleteContent("other", "me", isAdmin = false))
        assertTrue(Logic.canDeleteContent("other", "admin", isAdmin = true))
        assertTrue(Logic.canDeleteContent("admin", "admin", isAdmin = true))
        assertTrue(!Logic.canDeleteContent("", "admin", isAdmin = true))
        assertTrue(!Logic.canDeleteContent("other", "", isAdmin = true))
    }

    @Test
    fun groupBotTemplateAndFirstKeywordBot() {
        assertEquals(
            "Welcome Sayanth to Friends!",
            Logic.fillBotTemplate("Welcome {name} to {group}!", "Sayanth", "Friends")
        )
        assertEquals("ROCK CHAT user", Logic.botPublicName("someone@gmail.com", ""))
        assertEquals("sayanth", Logic.botPublicName("someone@gmail.com", "sayanth"))
        val bots = listOf(
            Triple(false, "hello", "off bot"),
            Triple(true, "hello bot", "first reply"),
            Triple(true, "hello", "second reply")
        )
        val picked = Logic.firstKeywordBot(
            bots, "Hello Bot please",
            enabled = { it.first }, keyword = { it.second }, reply = { it.third }
        )
        assertEquals("first reply", picked?.third)
        assertEquals(
            null,
            Logic.firstKeywordBot(
                bots, "unrelated",
                enabled = { it.first }, keyword = { it.second }, reply = { it.third }
            )
        )
    }
}
