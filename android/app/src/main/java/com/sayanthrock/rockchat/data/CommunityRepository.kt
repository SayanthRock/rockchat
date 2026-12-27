package com.sayanthrock.rockchat.data

import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Communities (shared web/native model — field names must match web and
 * firestore.rules exactly, or every native write is permission-denied):
 *  - communities/{id}: name, description, photoURL, createdBy, members,
 *    admins, groupIds, groupRefs, createdAt, updatedAt
 *  - communities/{id}/announcements/{aid}: text, senderId, senderName,
 *    senderPhoto, createdAt
 *  - rooms/{groupId}.communityId is set by the group admin when a group
 *    joins a community, so community members may self-join that group
 *    (rules check both sides: groupIds on the community AND communityId
 *    on the room). Neither side alone grants access.
 *
 * Permission checks here mirror firestore.rules (Logic helpers); the
 * rules are the real enforcement. Global Admin = admins/{uid} doc (or
 * admin claim) and can do everything; normal users only their own.
 * No email/Gmail is ever written or shown.
 */
@Singleton
class CommunityRepository @Inject constructor(private val db: FirebaseFirestore) {

    private fun communities() = db.collection("communities")
    private fun community(id: String) = communities().document(id)
    private fun announcements(id: String) =
        community(id).collection("announcements")

    /** All communities a signed-in user may discover (rules: signed-in
     *  read, like channels); the UI splits mine / discover. Sorted
     *  newest first on-device so no composite index is needed. */
    fun observeCommunities(): Flow<List<Community>> = callbackFlow {
        val reg = communities().limit(200)
            .addSnapshotListener { snap, err ->
                if (err != null) close(err)
                else trySend(
                    (snap?.documents?.map { Community.from(it) }
                        ?: emptyList())
                        .sortedByDescending { it.createdAtMillis }
                )
            }
        awaitClose { reg.remove() }
    }

    fun observeCommunity(id: String): Flow<Community?> = callbackFlow {
        val reg = community(id).addSnapshotListener { snap, err ->
            if (err != null) close(err)
            else trySend(
                snap?.takeIf { it.exists() }?.let { Community.from(it) }
            )
        }
        awaitClose { reg.remove() }
    }

    /** Announcements, newest first. Rules: members/owner/global Admin. */
    fun observeAnnouncements(id: String): Flow<List<CommunityAnnouncement>> =
        callbackFlow {
            val reg = announcements(id)
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(100)
                .addSnapshotListener { snap, err ->
                    if (err != null) close(err)
                    else trySend(
                        snap?.documents?.map { CommunityAnnouncement.from(it) }
                            ?: emptyList()
                    )
                }
            awaitClose { reg.remove() }
        }

    /** Global Admin check: own admins/{uid} doc is readable by its owner
     *  (rules); clients can never create it. */
    suspend fun isGlobalAdmin(uid: String): Boolean = runCatching {
        uid.isNotBlank() &&
            db.collection("admins").document(uid).get().await().exists()
    }.getOrDefault(false)

    /** Public user docs for member names / the add-member picker.
     *  Only the public allowlist doc is read; never email/Gmail. */
    fun observeUsers(): Flow<List<UserProfile>> = callbackFlow {
        val reg = db.collection("users").limit(200)
            .addSnapshotListener { snap, err ->
                if (err != null) close(err)
                else trySend(
                    snap?.documents
                        ?.filter { it.getBoolean("deactivated") != true }
                        ?.map { UserProfile.from(it) } ?: emptyList()
                )
            }
        awaitClose { reg.remove() }
    }

    /** Groups/channels I belong to (candidates for "add my group"). */
    fun observeMyGroups(uid: String): Flow<List<Room>> = callbackFlow {
        val reg = db.collection("rooms")
            .whereArrayContains("members", uid)
            .addSnapshotListener { snap, err ->
                if (err != null) close(err)
                else trySend(
                    (snap?.documents?.map { Room.from(it) } ?: emptyList())
                        .filter { it.type == "group" || it.type == "channel" }
                        .sortedBy { it.title.lowercase() }
                )
            }
        awaitClose { reg.remove() }
    }

    /** Room docs for a community's groupIds. A group I cannot read yet
     *  (not a member, added from web without room.communityId) is simply
     *  absent from the map; the UI shows it as join-unavailable instead
     *  of faking a title. */
    suspend fun getRooms(ids: List<String>): Map<String, Room> {
        val out = mutableMapOf<String, Room>()
        ids.distinct().forEach { id ->
            runCatching {
                val doc = db.collection("rooms").document(id).get().await()
                if (doc.exists()) out[id] = Room.from(doc)
            }
        }
        return out
    }

    suspend fun createCommunity(
        myUid: String, name: String, description: String
    ): Result<String> = runCatching {
        Logic.validateCommunity(name, description)?.let { error(it) }
        val ref = communities().document()
        ref.set(
            mapOf(
                "name" to name.trim(),
                "description" to description.trim(),
                "photoURL" to "",
                "createdBy" to myUid,
                "members" to listOf(myUid),
                "admins" to listOf(myUid),
                "groupIds" to emptyList<String>(),
                "groupRefs" to emptyList<Map<String, String>>(),
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
        ref.id
    }

    /** Owner / global Admin only (rules enforce). */
    suspend fun updateCommunity(
        id: String, name: String, description: String
    ): Result<Unit> = runCatching {
        Logic.validateCommunity(name, description)?.let { error(it) }
        community(id).update(
            mapOf(
                "name" to name.trim(),
                "description" to description.trim(),
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
    }

    /** Owner / global Admin only. Announcements are deleted first
     *  (Firestore does not cascade), then the community doc. Groups
     *  themselves are never deleted; their room.communityId is cleared
     *  best-effort where the caller is also a group admin. */
    suspend fun deleteCommunity(target: Community): Result<Unit> =
        runCatching {
            val anns = announcements(target.id).limit(500).get().await()
            anns.documents.chunked(400).forEach { chunk ->
                val batch = db.batch()
                chunk.forEach { batch.delete(it.reference) }
                batch.commit().await()
            }
            target.groupIds.forEach { groupId ->
                runCatching {
                    db.collection("rooms").document(groupId)
                        .update("communityId", FieldValue.delete()).await()
                }
            }
            community(target.id).delete().await()
        }

    suspend fun joinCommunity(id: String, myUid: String): Result<Unit> =
        runCatching {
            community(id).update(
                mapOf(
                    "members" to FieldValue.arrayUnion(myUid),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
        }

    /** Leaving also drops community-admin rights in the same write. */
    suspend fun leaveCommunity(id: String, myUid: String): Result<Unit> =
        runCatching {
            community(id).update(
                mapOf(
                    "members" to FieldValue.arrayRemove(myUid),
                    "admins" to FieldValue.arrayRemove(myUid),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
        }

    /** Community admin / owner / global Admin (rules enforce). */
    suspend fun addMember(id: String, uid: String): Result<Unit> =
        runCatching {
            require(uid.isNotBlank()) { "Member is empty." }
            community(id).update(
                mapOf(
                    "members" to FieldValue.arrayUnion(uid),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
        }

    /** Removing a member also removes their community-admin rights.
     *  The owner can never be removed (rules keep owner in members). */
    suspend fun removeMember(id: String, uid: String): Result<Unit> =
        runCatching {
            community(id).update(
                mapOf(
                    "members" to FieldValue.arrayRemove(uid),
                    "admins" to FieldValue.arrayRemove(uid),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
        }

    /** Make/remove a community admin. Admins must already be members. */
    suspend fun setCommunityAdmin(
        id: String, uid: String, makeAdmin: Boolean
    ): Result<Unit> = runCatching {
        community(id).update(
            mapOf(
                "admins" to if (makeAdmin) FieldValue.arrayUnion(uid)
                else FieldValue.arrayRemove(uid),
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
    }

    /**
     * Add one of my groups/channels. Returns a warning string when the
     * group was linked but room.communityId could not be set (caller is
     * not a group admin), because then other community members cannot
     * self-join that group until its admin links it. Null = fully linked.
     */
    suspend fun addGroup(
        communityId: String, groupId: String
    ): Result<String?> = runCatching {
        // groupRefs is what the web UI lists; write it alongside groupIds
        // (title/photo from the room doc when readable) or a group added
        // from native is invisible on web.
        val roomDoc = runCatching {
            db.collection("rooms").document(groupId).get().await()
        }.getOrNull()
        val ref = mapOf(
            "id" to groupId,
            "title" to (roomDoc?.getString("title") ?: "Group").take(80),
            "photoURL" to (roomDoc?.getString("photoURL") ?: "")
        )
        community(communityId).update(
            mapOf(
                "groupIds" to FieldValue.arrayUnion(groupId),
                "groupRefs" to FieldValue.arrayUnion(ref),
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
        val linked = runCatching {
            db.collection("rooms").document(groupId)
                .update("communityId", communityId).await()
        }.isSuccess
        if (linked) null
        else "Group added, but you are not its admin, so community " +
            "members cannot self-join it yet. Its admin must link it."
    }

    suspend fun removeGroup(
        communityId: String, groupId: String
    ): Result<Unit> = runCatching {
        // Drop the matching groupRefs entry too (web lists groups from
        // groupRefs; a stale ref would keep showing a removed group).
        val current = community(communityId).get().await()
        @Suppress("UNCHECKED_CAST")
        val refs = (current.get("groupRefs") as? List<Map<String, Any?>>)
            ?.filter { it["id"] != groupId } ?: emptyList()
        community(communityId).update(
            mapOf(
                "groupIds" to FieldValue.arrayRemove(groupId),
                "groupRefs" to refs,
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
        // Best-effort unlink; only a group admin/global Admin can clear it.
        runCatching {
            val room = db.collection("rooms").document(groupId).get().await()
            if (room.getString("communityId") == communityId) {
                room.reference.update(
                    "communityId", FieldValue.delete()
                ).await()
            }
        }
    }

    /** Self-join a group that belongs to a community I am a member of
     *  (rules verify community members + groupIds + room.communityId).
     *  Channels keep their existing self-join. */
    suspend fun joinGroupRoom(roomId: String, myUid: String): Result<Unit> =
        runCatching {
            db.collection("rooms").document(roomId)
                .update("members", FieldValue.arrayUnion(myUid)).await()
        }

    /** Community admin / owner / global Admin only (rules enforce).
     *  Author name is the safe public name — never an email/Gmail. */
    suspend fun postAnnouncement(
        communityId: String, me: UserProfile, text: String
    ): Result<String> = runCatching {
        Logic.validateAnnouncement(text)?.let { error(it) }
        val ref = announcements(communityId).document()
        ref.set(
            mapOf(
                "text" to text.trim(),
                "senderId" to me.uid,
                "senderName" to Logic.safePublicName(
                    me.displayName, me.username
                ).take(80),
                "senderPhoto" to me.photoURL.take(500),
                "createdAt" to FieldValue.serverTimestamp()
            )
        ).await()
        ref.id
    }

    /** Author, community admin/owner, or global Admin (rules enforce). */
    suspend fun deleteAnnouncement(
        communityId: String, announcementId: String
    ): Result<Unit> = runCatching {
        announcements(communityId).document(announcementId).delete().await()
    }
}
