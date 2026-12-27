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
            "reactions" to emptyMap<String, String>(),
            "readBy" to listOf(sender.uid),
            "deletedFor" to emptyList<String>(),
            "deletedEveryone" to false,
            "forwarded" to false,
            "silent" to silent,
            "createdAt" to FieldValue.serverTimestamp()
        )
        if (attachment != null) data["attachment"] = attachment.toMap()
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
        clientMessageId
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
