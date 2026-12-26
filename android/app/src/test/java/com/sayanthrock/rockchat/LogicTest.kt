package com.sayanthrock.rockchat

import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.Message
import com.sayanthrock.rockchat.data.Room
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertFalse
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
    fun presenceOnlineNowAndStaleThreshold() {
        val now = 1_000_000_000L
        // Fresh heartbeat (web/native beat every 30s) = online now.
        assertTrue(Logic.isOnlineNow(true, now - 30_000, now))
        assertTrue(Logic.isOnlineNow(true, now - Logic.PRESENCE_STALE_MS, now))
        // Crashed/killed client: boolean still true but heartbeat stale.
        assertFalse(Logic.isOnlineNow(true, now - Logic.PRESENCE_STALE_MS - 1, now))
        assertFalse(Logic.isOnlineNow(false, now, now))
        // Legacy doc without lastSeen: trust the boolean, like web.
        assertTrue(Logic.isOnlineNow(true, 0L, now))
        assertFalse(Logic.isOnlineNow(false, 0L, now))
        // Clock skew (lastSeen slightly in the future) stays online.
        assertTrue(Logic.isOnlineNow(true, now + 5_000, now))
    }

    @Test
    fun presenceLabels() {
        val now = 1_000_000_000L
        assertEquals("Online now", Logic.presenceLabel(true, now - 10_000, now))
        assertEquals(
            "Last seen just now",
            Logic.presenceLabel(false, now - 20_000, now)
        )
        assertEquals(
            "Last seen 5m ago",
            Logic.presenceLabel(true, now - 5 * 60_000, now)
        )
        assertEquals(
            "Last seen 3h ago",
            Logic.presenceLabel(false, now - 3 * 60 * 60_000, now)
        )
        assertEquals(
            "Last seen 2d ago",
            Logic.presenceLabel(false, now - 2 * 24 * 60 * 60_000, now)
        )
        assertEquals("Offline", Logic.presenceLabel(false, 0L, now))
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
}
