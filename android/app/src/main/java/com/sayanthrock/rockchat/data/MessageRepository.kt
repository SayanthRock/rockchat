package com.sayanthrock.rockchat.data

import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class MessageRepository @Inject constructor(
    private val db: FirebaseFirestore,
    private val chats: ChatRepository
) {
    private fun messages(roomId: String) =
        db.collection("rooms").document(roomId).collection("messages")

    /** Latest [limit] messages, oldest -> newest, live. */
    fun observeMessages(roomId: String, limit: Long = 100): Flow<List<Message>> =
        callbackFlow {
            val reg = messages(roomId)
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(limit)
                .addSnapshotListener { snap, err ->
                    if (err != null) close(err)
                    else trySend(
                        Logic.dedupeMessages(
                            snap?.documents?.map { Message.from(roomId, it) } ?: emptyList()
                        )
                    )
                }
            awaitClose { reg.remove() }
        }

    /** One page older than [beforeMillis] (pagination). */
    suspend fun loadOlder(
        roomId: String, beforeMillis: Long, limit: Long = 50
    ): Result<List<Message>> = runCatching {
        val snap = messages(roomId)
            .whereLessThan(
                "createdAt",
                com.google.firebase.Timestamp(beforeMillis / 1000, 0)
            )
            .orderBy("createdAt", Query.Direction.DESCENDING)
            .limit(limit)
            .get().await()
        Logic.dedupeMessages(snap.documents.map { Message.from(roomId, it) })
    }

    /**
     * Idempotent send: [clientMessageId] is the document id, so retrying with
     * the same id cannot create a duplicate. Returns the message id.
     */
    suspend fun send(
        roomId: String,
        sender: UserProfile,
        text: String,
        attachment: Attachment? = null,
        replyTo: String = "",
        silent: Boolean = false,
        topicId: String = "",
        clientMessageId: String = Logic.newClientMessageId()
    ): Result<String> = runCatching {
        Logic.validateText(text, attachment != null)?.let {
            throw IllegalArgumentException(it)
        }
        val data = mutableMapOf<String, Any>(
            "text" to text.trim(),
            "senderId" to sender.uid,
            "senderName" to Logic.safePublicName(sender.displayName, sender.username),
            "senderPhoto" to sender.photoURL,
            "replyTo" to replyTo,
            "reactions" to emptyMap<String, String>(),
            "readBy" to listOf(sender.uid),
            "deletedFor" to emptyList<String>(),
            "deletedEveryone" to false,
            "forwarded" to false,
            "silent" to silent,
            "createdAt" to FieldValue.serverTimestamp()
        )
        if (attachment != null) data["attachment"] = attachment.toMap()
        if (topicId.isNotBlank()) data["topicId"] = topicId
        // Slow mode (web parity): a non-admin group member must stamp
        // rooms/{id}/slowMode/{uid}.lastAt in the SAME batch, or
        // firestore.rules denies the message create. Creator, group
        // admins and the global Admin are exempt, exactly as in rules.
        val roomDoc = if (roomId == "lobby") null else runCatching {
            db.collection("rooms").document(roomId).get().await()
        }.getOrNull()
        val slowSecs = roomDoc?.getLong("slowModeSeconds") ?: 0L
        val slowExempt = roomDoc == null || roomDoc.getString("type") != "group" ||
            slowSecs <= 0L || roomDoc.getString("createdBy") == sender.uid ||
            sender.uid in ((roomDoc.get("admins") as? List<*>)
                ?.filterIsInstance<String>() ?: emptyList()) ||
            runCatching {
                db.collection("admins").document(sender.uid).get().await().exists()
            }.getOrDefault(false)
        if (slowExempt) {
            messages(roomId).document(clientMessageId)
                .set(data, SetOptions.merge()).await()
        } else {
            val batch = db.batch()
            batch.set(
                messages(roomId).document(clientMessageId), data, SetOptions.merge()
            )
            batch.set(
                db.collection("rooms").document(roomId)
                    .collection("slowMode").document(sender.uid),
                mapOf("lastAt" to FieldValue.serverTimestamp())
            )
            batch.commit().await()
        }
        chats.updateLastMessage(
            roomId,
            text.ifBlank { attachment?.name?.let { "📎 $it" } ?: "" }
        )
        if (topicId.isNotBlank()) runCatching {
            db.collection("rooms").document(roomId).collection("topics")
                .document(topicId).update(
                    mapOf(
                        "lastMessage" to text.ifBlank {
                            attachment?.name?.let { "📎 $it" } ?: ""
                        }.take(120),
                        "lastAt" to FieldValue.serverTimestamp()
                    )
                ).await()
        }
        // Group bot keyword reply (free, client-triggered): plain group
        // text only. Bot messages are never sent through here, so bots
        // never trigger bots. First matching bot, once (deterministic id).
        if (attachment == null && text.isNotBlank() &&
            roomDoc?.getString("type") == "group"
        ) {
            runCatching {
                triggerKeywordBot(
                    roomId, sender, clientMessageId, text.trim(), topicId,
                    roomDoc.getString("title") ?: ""
                )
            }
        }
        clientMessageId
    }

    /** Edit is sender-only, even for a global admin. */
    suspend fun edit(
        roomId: String, message: Message, myUid: String, newText: String
    ): Result<Unit> =
        runCatching {
            if (!Logic.canModifyOwnMessage(message.senderId, myUid)) {
                throw IllegalArgumentException(
                    "മറ്റൊരാളുടെ message edit ചെയ്യാൻ പറ്റില്ല."
                )
            }
            val messageId = message.id
            Logic.validateText(newText, false)?.let { throw IllegalArgumentException(it) }
            messages(roomId).document(messageId).update(
                mapOf(
                    "text" to newText.trim(),
                    "editedAt" to FieldValue.serverTimestamp()
                )
            ).await()
        }

    /** Sender deletes own message for everyone; a global admin may
     *  moderation-delete anyone's message (tombstone only). A normal
     *  user can never delete another person's message. Rules enforce
     *  the same; [isAdmin] only shows/allows the attempt. Deleting also
     *  drops attachment + E2EE ciphertext fields, so an admin
     *  tombstoning a private E2EE DM removes the content unread. */
    suspend fun deleteForEveryone(
        roomId: String, message: Message, myUid: String, isAdmin: Boolean = false
    ): Result<Unit> =
        runCatching {
            if (!Logic.canDeleteContent(message.senderId, myUid, isAdmin)) {
                throw IllegalArgumentException(
                    "മറ്റൊരാളുടെ message delete ചെയ്യാൻ പറ്റില്ല. " +
                        "നിങ്ങളുടെ message മാത്രമേ delete ചെയ്യാൻ പറ്റൂ."
                )
            }
            messages(roomId).document(message.id).update(
                mapOf(
                    "deletedEveryone" to true,
                    "text" to "",
                    "attachment" to FieldValue.delete(),
                    "e2ee" to FieldValue.delete(),
                    "replyTo" to FieldValue.delete(),
                    "poll" to FieldValue.delete(),
                    "editedAt" to FieldValue.serverTimestamp()
                )
            ).await()
        }

    // ---- Group topics ----
    private fun topics(roomId: String) =
        db.collection("rooms").document(roomId).collection("topics")

    /** Live group topics, oldest first. General is not a document. */
    fun observeTopics(roomId: String): Flow<List<GroupTopic>> = callbackFlow {
        val reg = topics(roomId)
            .orderBy("createdAt", Query.Direction.ASCENDING)
            .limit(50)
            .addSnapshotListener { snap, err ->
                if (err != null) trySend(emptyList())
                else trySend(
                    snap?.documents?.map { GroupTopic.from(it) } ?: emptyList()
                )
            }
        awaitClose { reg.remove() }
    }

    /** Any group member may create a topic with a custom typed name. */
    suspend fun createTopic(
        roomId: String, uid: String, title: String
    ): Result<String> = runCatching {
        val clean = title.trim().take(60)
        require(clean.isNotEmpty()) { "Topic പേര് type ചെയ്യൂ." }
        val ref = topics(roomId).document()
        ref.set(
            mapOf(
                "title" to clean,
                "createdBy" to uid,
                "closed" to false,
                "lastMessage" to "",
                "createdAt" to FieldValue.serverTimestamp(),
                "lastAt" to FieldValue.serverTimestamp()
            )
        ).await()
        ref.id
    }

    suspend fun renameTopic(
        roomId: String, topicId: String, title: String
    ): Result<Unit> = runCatching {
        val clean = title.trim().take(60)
        require(clean.isNotEmpty()) { "Topic പേര് type ചെയ്യൂ." }
        topics(roomId).document(topicId).update("title", clean).await()
    }

    suspend fun setTopicClosed(
        roomId: String, topicId: String, closed: Boolean
    ): Result<Unit> = runCatching {
        topics(roomId).document(topicId).update("closed", closed).await()
    }

    // ---- Group bots (free, client-triggered; no Blaze/Functions) ----
    private fun bots(roomId: String) =
        db.collection("rooms").document(roomId).collection("bots")

    fun observeBots(roomId: String): Flow<List<GroupBot>> = callbackFlow {
        val reg = bots(roomId)
            .orderBy("createdAt", Query.Direction.ASCENDING)
            .limit(20)
            .addSnapshotListener { snap, err ->
                if (err != null) trySend(emptyList())
                else trySend(
                    snap?.documents?.map { GroupBot.from(it) } ?: emptyList()
                )
            }
        awaitClose { reg.remove() }
    }

    suspend fun fetchBots(roomId: String): List<GroupBot> = runCatching {
        bots(roomId).orderBy("createdAt", Query.Direction.ASCENDING)
            .limit(20).get().await().documents.map { GroupBot.from(it) }
    }.getOrDefault(emptyList())

    /** Group-admin only (rules enforce). Create or update a bot. */
    suspend fun saveBot(
        roomId: String, uid: String, botId: String, name: String,
        welcomeText: String, keyword: String, keywordReply: String
    ): Result<Unit> = runCatching {
        val cleanName = name.trim().take(40)
        require(cleanName.isNotEmpty()) { "Bot പേര് വേണം." }
        require(!Logic.looksLikeEmail(cleanName)) {
            "Bot പേരായി email ഉപയോഗിക്കാൻ പറ്റില്ല."
        }
        val cleanWelcome = welcomeText.trim().take(500)
        val cleanKeyword = keyword.trim().take(40)
        val cleanReply = keywordReply.trim().take(500)
        require(cleanWelcome.isNotEmpty() || cleanReply.isNotEmpty()) {
            "Welcome message അല്ലെങ്കിൽ keyword reply ഒന്ന് വേണം."
        }
        require(cleanKeyword.isEmpty() == cleanReply.isEmpty()) {
            "Keyword-ഉം അതിന്റെ reply-യും രണ്ടും വേണം."
        }
        require(
            cleanKeyword.isEmpty() ||
                cleanKeyword.matches(Regex("[A-Za-z0-9][A-Za-z0-9 _-]{0,39}"))
        ) { "Keyword English അക്ഷരം/അക്കം മാത്രം (space, -, _ ആകാം)." }
        if (botId.isBlank()) {
            bots(roomId).add(
                mapOf(
                    "name" to cleanName,
                    "welcomeText" to cleanWelcome,
                    "keyword" to cleanKeyword,
                    "keywordReply" to cleanReply,
                    "enabled" to true,
                    "createdBy" to uid,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
        } else {
            bots(roomId).document(botId).update(
                mapOf(
                    "name" to cleanName,
                    "welcomeText" to cleanWelcome,
                    "keyword" to cleanKeyword,
                    "keywordReply" to cleanReply,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
        }
    }

    suspend fun setBotEnabled(
        roomId: String, botId: String, enabled: Boolean
    ): Result<Unit> = runCatching {
        bots(roomId).document(botId).update(
            mapOf(
                "enabled" to enabled,
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
    }

    suspend fun deleteBot(roomId: String, botId: String): Result<Unit> =
        runCatching { bots(roomId).document(botId).delete().await() }

    /** Welcome every enabled bot once per joiner (deterministic doc id;
     *  a repeat create is denied by rules and ignored here). */
    suspend fun triggerWelcomeBots(
        roomId: String, myUid: String, joinerUid: String,
        joinerName: String, groupTitle: String
    ) {
        val name = Logic.botPublicName(joinerName)
        fetchBots(roomId).filter { it.enabled && it.welcomeText.isNotBlank() }
            .forEach { bot ->
                runCatching {
                    messages(roomId)
                        .document("bot_${bot.id}_welcome_$joinerUid")
                        .set(
                            mapOf(
                                "text" to Logic.fillBotTemplate(
                                    bot.welcomeText, name, groupTitle
                                ),
                                "senderId" to "bot:${bot.id}",
                                "senderName" to bot.name,
                                "senderPhoto" to "",
                                "readBy" to listOf(myUid),
                                "createdAt" to FieldValue.serverTimestamp(),
                                "botId" to bot.id,
                                "botKind" to "welcome",
                                "botForUid" to joinerUid,
                                "botForName" to name,
                                "botTriggerId" to ""
                            )
                        ).await()
                }
            }
    }

    private suspend fun triggerKeywordBot(
        roomId: String, sender: UserProfile, triggerId: String,
        triggerText: String, topicId: String, groupTitle: String
    ) {
        val bot = Logic.firstKeywordBot(
            fetchBots(roomId), triggerText,
            enabled = { it.enabled },
            keyword = { it.keyword },
            reply = { it.keywordReply }
        ) ?: return
        val name = Logic.botPublicName(sender.displayName, sender.username)
        val data = mutableMapOf<String, Any>(
            "text" to Logic.fillBotTemplate(bot.keywordReply, name, groupTitle),
            "senderId" to "bot:${bot.id}",
            "senderName" to bot.name,
            "senderPhoto" to "",
            "readBy" to listOf(sender.uid),
            "createdAt" to FieldValue.serverTimestamp(),
            "botId" to bot.id,
            "botKind" to "keyword",
            "botForUid" to sender.uid,
            "botForName" to name,
            "botTriggerId" to triggerId
        )
        if (topicId.isNotBlank()) data["topicId"] = topicId
        runCatching {
            messages(roomId).document("bot_${bot.id}_$triggerId")
                .set(data).await()
        }
    }

    suspend fun deleteForMe(roomId: String, messageId: String, uid: String): Result<Unit> =
        runCatching {
            messages(roomId).document(messageId).update(
                "deletedFor", FieldValue.arrayUnion(uid)
            ).await()
        }

    /** Stores each user's selected emoji under their uid, matching the web client and Firestore rules. */
    suspend fun toggleReaction(
        roomId: String, message: Message, uid: String, emoji: String
    ): Result<Unit> = runCatching {
        val selected = message.reactions.any { (currentEmoji, users) ->
            currentEmoji == emoji && uid in users
        }
        messages(roomId).document(message.id)
            .update("reactions.$uid", if (selected) FieldValue.delete() else emoji).await()
    }

    suspend fun markRead(roomId: String, messageIds: List<String>, uid: String) {
        messageIds.forEach { id ->
            runCatching {
                // Rules allow readBy only; a deliveredBy field in the
                // same update denied the whole read receipt.
                messages(roomId).document(id).update(
                    "readBy", FieldValue.arrayUnion(uid)
                ).await()
            }
        }
    }

    // No deliveredBy in the shared schema/rules: writing it is denied.
    // Read receipts (readBy) are the delivered/read signal, as on web.
    suspend fun markDelivered(roomId: String, messageIds: List<String>, uid: String) {
        // Intentionally no write; see above.
    }

    suspend fun setTyping(roomId: String, uid: String, name: String, typing: Boolean) {
        runCatching {
            val ref = db.collection("rooms").document(roomId)
                .collection("typing").document(uid)
            // Shared web schema: typing/{uid} = {name, at} only.
            if (typing) ref.set(
                mapOf(
                    "name" to Logic.safePublicName(name).take(80),
                    "at" to FieldValue.serverTimestamp()
                )
            ).await()
            else ref.delete().await()
        }
    }

    /** Uids (excluding me) currently typing in the room. */
    fun observeTyping(roomId: String, myUid: String): Flow<List<String>> = callbackFlow {
        val reg = db.collection("rooms").document(roomId).collection("typing")
            .addSnapshotListener { snap, err ->
                if (err != null) close(err)
                else trySend(
                    snap?.documents
                        ?.filter {
                        it.id != myUid &&
                            (it.getTimestamp("at")?.toDate()?.time ?: 0L) >
                            System.currentTimeMillis() - 6_000L
                    }
                        ?.map { it.id } ?: emptyList()
                )
            }
        awaitClose { reg.remove() }
    }
}
