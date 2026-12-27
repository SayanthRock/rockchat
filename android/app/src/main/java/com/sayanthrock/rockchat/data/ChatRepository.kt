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
class ChatRepository @Inject constructor(private val db: FirebaseFirestore) {

    private fun rooms() = db.collection("rooms")

    /** Rooms the user is a member of, most recent first. */
    fun observeRooms(uid: String): Flow<List<Room>> = callbackFlow {
        val reg = rooms()
            .whereArrayContains("members", uid)
            .orderBy("lastAt", Query.Direction.DESCENDING)
            .addSnapshotListener { snap, err ->
                if (err != null) close(err)
                else trySend(snap?.documents?.map { Room.from(it) } ?: emptyList())
            }
        awaitClose { reg.remove() }
    }

    /** Discoverable public groups only (rules deny listing private groups). */
    fun observePublicGroups(): Flow<List<Room>> = callbackFlow {
        val reg = rooms()
            .whereEqualTo("type", "group")
            .whereEqualTo("groupVisibility", "public")
            .limit(50)
            .addSnapshotListener { snap, err ->
                if (err != null) close(err)
                else trySend(snap?.documents?.map { Room.from(it) } ?: emptyList())
            }
        awaitClose { reg.remove() }
    }

    suspend fun joinPublicGroup(roomId: String, uid: String): Result<Unit> =
        runCatching {
            rooms().document(roomId)
                .update("members", FieldValue.arrayUnion(uid)).await()
            Unit
        }

    /** Private group: invite room id only creates my own request. */
    suspend fun requestPrivateGroupJoin(
        roomId: String, uid: String, name: String
    ): Result<Unit> = runCatching {
        rooms().document(roomId).collection("joinRequests").document(uid).set(
            mapOf(
                "uid" to uid,
                "name" to name.ifBlank { "ROCK CHAT user" }.take(80),
                "createdAt" to FieldValue.serverTimestamp()
            )
        ).await()
        Unit
    }

    fun observeJoinRequests(roomId: String): Flow<List<Pair<String, String>>> =
        callbackFlow {
            val reg = rooms().document(roomId).collection("joinRequests")
                .addSnapshotListener { snap, err ->
                    if (err != null) close(err)
                    else trySend(snap?.documents?.map {
                        it.id to (it.getString("name") ?: "User")
                    } ?: emptyList())
                }
            awaitClose { reg.remove() }
        }

    suspend fun decideJoinRequest(
        roomId: String, uid: String, approve: Boolean
    ): Result<Unit> = runCatching {
        val batch = db.batch()
        if (approve) {
            batch.update(
                rooms().document(roomId),
                "members", FieldValue.arrayUnion(uid)
            )
        }
        batch.delete(
            rooms().document(roomId).collection("joinRequests").document(uid)
        )
        batch.commit().await()
        Unit
    }

    suspend fun setGroupVisibility(
        roomId: String, visibility: String
    ): Result<Unit> = runCatching {
        require(visibility in setOf("public", "private"))
        rooms().document(roomId).update("groupVisibility", visibility).await()
        Unit
    }

    suspend fun getRoom(roomId: String): Room? =
        rooms().document(roomId).get().await()
            .takeIf { it.exists() }?.let { Room.from(it) }

    /** Deterministic DM id, created once; safe to call repeatedly. */
    suspend fun createOrGetDm(myUid: String, otherUid: String): Result<String> =
        runCatching {
            require(myUid != otherUid) { "You cannot DM yourself; use Saved messages." }
            val id = Logic.dmRoomId(myUid, otherUid)
            val ref = rooms().document(id)
            if (!ref.get().await().exists()) {
                ref.set(
                    mapOf(
                        "type" to "dm",
                        "members" to listOf(myUid, otherUid),
                        "title" to "",
                        "createdBy" to myUid,
                        "lastMessage" to "",
                        "lastAt" to FieldValue.serverTimestamp(),
                        "createdAt" to FieldValue.serverTimestamp()
                    )
                ).await()
            }
            id
        }

    suspend fun createGroup(
        myUid: String, title: String, memberUids: List<String>,
        type: String = "group", groupVisibility: String = "private"
    ): Result<String> = runCatching {
        require(title.isNotBlank()) { "Group name cannot be empty." }
        require(type in setOf("group", "channel")) { "Type must be group or channel." }
        require(groupVisibility in setOf("public", "private"))
        val members = (memberUids + myUid).distinct()
        val ref = rooms().document()
        val data = mutableMapOf<String, Any>(
            "type" to type,
            "members" to members,
            "title" to title.trim().take(80),
            "description" to "",
            "photoURL" to "",
            "coverURL" to "",
            "createdBy" to myUid,
            "lastMessage" to "",
            "lastAt" to FieldValue.serverTimestamp(),
            "createdAt" to FieldValue.serverTimestamp()
        )
        if (type == "group") {
            data["admins"] = listOf(myUid)
            data["groupVisibility"] = groupVisibility
        }
        ref.set(data).await()
        ref.id
    }

    suspend fun ensureSavedRoom(uid: String): Result<String> = runCatching {
        val id = "saved_$uid"
        val ref = rooms().document(id)
        if (!ref.get().await().exists()) {
            ref.set(
                mapOf(
                    "type" to "saved",
                    "members" to listOf(uid),
                    "title" to "Saved messages",
                    "createdBy" to uid,
                    "lastMessage" to "",
                    "lastAt" to FieldValue.serverTimestamp(),
                    "createdAt" to FieldValue.serverTimestamp()
                )
            ).await()
        }
        id
    }

    /** Group cover set/remove. Rules allow creator/group admins/global admin only. */
    suspend fun updateGroupCover(roomId: String, coverURL: String): Result<Unit> =
        runCatching {
            rooms().document(roomId).update("coverURL", coverURL).await()
            Unit
        }

    suspend fun updateLastMessage(roomId: String, preview: String) {
        runCatching {
            rooms().document(roomId).set(
                mapOf(
                    "lastMessage" to preview.take(200),
                    "lastAt" to FieldValue.serverTimestamp()
                ), SetOptions.merge()
            ).await()
        }
    }
}
