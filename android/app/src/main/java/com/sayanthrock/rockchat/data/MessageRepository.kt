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
        messages(roomId).document(clientMessageId)
            .set(data, SetOptions.merge()).await()
        chats.updateLastMessage(
            roomId,
            text.ifBlank { attachment?.name?.let { "📎 $it" } ?: "" }
        )
        clientMessageId
    }

    suspend fun edit(
        roomId: String, message: Message, myUid: String, newText: String
    ): Result<Unit> =
        runCatching {
            if (!Logic.canModifyOwnMessage(message.senderId, myUid)) {
                throw IllegalArgumentException(
                    "മറ്റൊരാളുടെ message edit ചെയ്യാൻ പറ്റില്ല."
                )
            }
            Logic.validateText(newText, false)?.let { throw IllegalArgumentException(it) }
            messages(roomId).document(message.id).update(
                mapOf(
                    "text" to newText.trim(),
                    "editedAt" to FieldValue.serverTimestamp()
                )
            ).await()
        }

    /** Sender deletes own message for everyone; a global admin may
     *  moderation-delete anyone's message (owner rule 2026-12-27).
     *  A normal user can never delete another person's message.
     *  Rules enforce the same; [isAdmin] only shows/allows the attempt,
     *  the server-side isAdmin() check is the real gate. Deleting also
     *  drops attachment + E2EE ciphertext fields, so an admin tombstoning
     *  a private E2EE DM removes the doc content without ever reading it. */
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

    suspend fun setTyping(roomId: String, uid: String, name: String, typing: Boolean) {
        runCatching {
            val ref = db.collection("rooms").document(roomId)
                .collection("typing").document(uid)
            // Web/rules shape is exactly {name, at}. The old native shape
            // {typing, updatedAt} was permission-denied by the rules, so
            // native typing never reached anyone.
            if (typing) ref.set(
                mapOf(
                    "name" to name.ifBlank { "ROCK CHAT" },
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
                    // Web shape {name, at}; fresh only, so a killed app's
                    // leftover typing doc does not show typing forever.
                    snap?.documents
                        ?.filter {
                            val at = it.getTimestamp("at")?.toDate()?.time ?: 0L
                            it.id != myUid &&
                                System.currentTimeMillis() - at in 0..7_000L
                        }
                        ?.map { it.id } ?: emptyList()
                )
            }
        awaitClose { reg.remove() }
    }
}
