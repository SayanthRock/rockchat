package com.sayanthrock.rockchat.data

import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Broadcast list, shared web/native schema:
 * users/{uid}/broadcastLists/{id} {name, memberUids, createdAt, updatedAt}.
 * A broadcast is NOT a group: the same text is delivered as separate
 * individual 1-1 DMs (deterministic DM room per recipient).
 *
 * HONEST E2EE LIMIT: native 1-1 DM text has no E2EE yet and Firestore
 * rules deny plaintext DM text (confirmed in PR #232). This repository
 * therefore never writes a plaintext DM. Until a web-compatible native
 * E2EE encryptor exists (Logic.NATIVE_DM_E2EE_READY), every otherwise
 * eligible recipient is reported as SKIPPED for E2EE-not-ready, never as
 * sent. List create/edit/delete work fully. The rules for the
 * broadcastLists path are owned by the web broadcast PR; this native PR
 * does not edit firestore.rules.
 */
data class BroadcastList(
    val id: String = "",
    val name: String = "",
    val memberUids: List<String> = emptyList(),
    val createdAtMillis: Long = 0L,
    val updatedAtMillis: Long = 0L
)

enum class BroadcastStatus { SENT, SKIPPED, FAILED }

data class BroadcastRecipientResult(
    val uid: String,
    val name: String,
    val status: BroadcastStatus,
    val reason: String = ""
)

data class BroadcastSummary(val results: List<BroadcastRecipientResult>) {
    val sent: Int get() = results.count { it.status == BroadcastStatus.SENT }
    val skipped: Int get() = results.count { it.status == BroadcastStatus.SKIPPED }
    val failed: Int get() = results.count { it.status == BroadcastStatus.FAILED }
}

@Singleton
class BroadcastRepository @Inject constructor(
    private val db: FirebaseFirestore,
    private val chats: ChatRepository,
    private val messages: MessageRepository
) {
    private fun lists(uid: String) =
        db.collection("users").document(uid).collection("broadcastLists")

    /** My broadcast lists, most recently updated first, live. Errors close
     *  the flow; the UI shows them (e.g. rules not published yet). */
    fun observeLists(uid: String): Flow<List<BroadcastList>> = callbackFlow {
        val reg = lists(uid).addSnapshotListener { snap, err ->
            if (err != null) close(err)
            else trySend(
                (snap?.documents?.map { doc ->
                    BroadcastList(
                        id = doc.id,
                        name = doc.getString("name") ?: "",
                        memberUids = (doc.get("memberUids") as? List<*>)
                            ?.filterIsInstance<String>()
                            ?.map { it.trim() }
                            ?.filter { it.isNotBlank() }
                            ?.distinct() ?: emptyList(),
                        createdAtMillis =
                            doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L,
                        updatedAtMillis =
                            doc.getTimestamp("updatedAt")?.toDate()?.time ?: 0L
                    )
                } ?: emptyList()).sortedWith(
                    compareByDescending<BroadcastList> { it.updatedAtMillis }
                        .thenBy { it.name.lowercase() }
                )
            )
        }
        awaitClose { reg.remove() }
    }

    suspend fun createList(
        myUid: String, name: String, memberUids: List<String>
    ): Result<String> = runCatching {
        Logic.validateBroadcastList(name, memberUids, myUid)?.let {
            throw IllegalArgumentException(it)
        }
        val ref = lists(myUid).document()
        ref.set(
            mapOf(
                "name" to name.trim(),
                "memberUids" to cleanMembers(memberUids, myUid),
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
        ref.id
    }

    suspend fun updateList(
        myUid: String, listId: String, name: String, memberUids: List<String>
    ): Result<Unit> = runCatching {
        require(listId.isNotBlank()) { "Broadcast list കണ്ടില്ല." }
        Logic.validateBroadcastList(name, memberUids, myUid)?.let {
            throw IllegalArgumentException(it)
        }
        // Merge keeps the original createdAt; only name/members/updatedAt move.
        lists(myUid).document(listId).set(
            mapOf(
                "name" to name.trim(),
                "memberUids" to cleanMembers(memberUids, myUid),
                "updatedAt" to FieldValue.serverTimestamp()
            ), SetOptions.merge()
        ).await()
    }

    suspend fun deleteList(myUid: String, listId: String): Result<Unit> =
        runCatching {
            require(listId.isNotBlank()) { "Broadcast list കണ്ടില്ല." }
            lists(myUid).document(listId).delete().await()
        }

    private fun cleanMembers(memberUids: List<String>, myUid: String): List<String> =
        memberUids.map { it.trim() }
            .filter { it.isNotBlank() && it != myUid }
            .distinct()

    /**
     * Send [text] to every member of [list] as an individual 1-1 DM.
     * Per-recipient outcome is reported honestly: blocked-by-me,
     * deactivated, private-not-approved and (today) E2EE-not-ready
     * recipients are SKIPPED with the reason; a fetch/write error is
     * FAILED; SENT is only reported after the DM write succeeds.
     * Whether a recipient blocked me cannot be read (their private doc),
     * so no such claim is made. If my own blocked list cannot be loaded,
     * the whole send aborts instead of ignoring blocks.
     */
    suspend fun sendBroadcast(
        me: UserProfile, list: BroadcastList, text: String
    ): Result<BroadcastSummary> = runCatching {
        Logic.validateText(text, false)?.let {
            throw IllegalArgumentException(it)
        }
        val members = cleanMembers(list.memberUids, me.uid)
        require(members.isNotEmpty()) { "ഈ list-ൽ ആളുകളില്ല." }
        val blockedByMe = loadMyBlocked(me.uid)
        val results = members.map { uid ->
            try {
                val doc = db.collection("users").document(uid).get().await()
                val recipient =
                    if (doc.exists()) UserProfile.from(doc) else null
                val name = recipient?.let {
                    Logic.safePublicName(it.displayName, it.username)
                } ?: "ROCK CHAT user"
                val skip = Logic.broadcastSkipReason(me.uid, recipient, blockedByMe)
                if (skip != null) {
                    BroadcastRecipientResult(
                        uid, name, BroadcastStatus.SKIPPED, skip
                    )
                } else {
                    // Only reachable once native DM E2EE is real
                    // (Logic.NATIVE_DM_E2EE_READY): reuse the existing
                    // deterministic DM room + message send path, one
                    // individual DM per recipient, never a group.
                    sendOneDm(me, uid, text)
                    BroadcastRecipientResult(uid, name, BroadcastStatus.SENT)
                }
            } catch (e: Exception) {
                BroadcastRecipientResult(
                    uid, "ROCK CHAT user", BroadcastStatus.FAILED,
                    e.message ?: "അയക്കാൻ പറ്റിയില്ല."
                )
            }
        }
        BroadcastSummary(results)
    }

    private suspend fun loadMyBlocked(myUid: String): Set<String> {
        val doc = db.collection("users").document(myUid)
            .collection("private").document("profile").get().await()
        return (doc.get("blocked") as? List<*>)
            ?.filterIsInstance<String>()?.toSet() ?: emptySet()
    }

    private suspend fun sendOneDm(me: UserProfile, otherUid: String, text: String) {
        val roomId = chats.createOrGetDm(me.uid, otherUid).getOrThrow()
        // Never store a Gmail as the sender name (owner rule).
        val sender = me.copy(
            displayName = Logic.safePublicName(me.displayName, me.username)
        )
        messages.send(roomId, sender, text).getOrThrow()
    }
}
