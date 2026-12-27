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
            "senderName" to sender.displayName,
            "senderPhoto" to sender.photoURL,
            "replyTo" to replyTo,
            "reactions" to emptyMap<String, List<String>>(),
            "readBy" to listOf(sender.uid),
            "deliveredBy" to listOf(sender.uid),
            "deletedFor" to emptyList<String>(),
            "deletedEveryone" to false,
            "forwarded" to false,
            "silent" to silent,
            "createdAt" to FieldValue.serverTimestamp()
        )
        if (attachment != null) data["attachment"] = attachment.toMap()
        if (topicId.isNotBlank()) data["topicId"] = topicId
        messages(roomId).document(clientMessageId)
            .set(data, SetOptions.merge()).await()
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
        clientMessageId
    }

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

    suspend fun edit(roomId: String, messageId: String, newText: String): Result<Unit> =
        runCatching {
            Logic.validateText(newText, false)?.let { throw IllegalArgumentException(it) }
            messages(roomId).document(messageId).update(
                mapOf(
                    "text" to newText.trim(),
                    "editedAt" to FieldValue.serverTimestamp()
                )
            ).await()
        }

    suspend fun deleteForEveryone(roomId: String, messageId: String): Result<Unit> =
        runCatching {
            messages(roomId).document(messageId).update(
                mapOf(
                    "deletedEveryone" to true,
                    "text" to "",
                    "editedAt" to FieldValue.serverTimestamp()
                )
            ).await()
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
                messages(roomId).document(id).update(
                    mapOf(
                        "readBy" to FieldValue.arrayUnion(uid),
                        "deliveredBy" to FieldValue.arrayUnion(uid)
                    )
                ).await()
            }
        }
    }

    suspend fun markDelivered(roomId: String, messageIds: List<String>, uid: String) {
        messageIds.forEach { id ->
            runCatching {
                messages(roomId).document(id)
                    .update("deliveredBy", FieldValue.arrayUnion(uid)).await()
            }
        }
    }

    suspend fun setTyping(roomId: String, uid: String, typing: Boolean) {
        runCatching {
            val ref = db.collection("rooms").document(roomId)
                .collection("typing").document(uid)
            if (typing) ref.set(
                mapOf("typing" to true, "updatedAt" to FieldValue.serverTimestamp()),
                SetOptions.merge()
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
                        ?.filter { it.id != myUid && it.getBoolean("typing") == true }
                        ?.map { it.id } ?: emptyList()
                )
            }
        awaitClose { reg.remove() }
    }
}
