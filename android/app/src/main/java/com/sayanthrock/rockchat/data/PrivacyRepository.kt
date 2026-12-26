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
 * Account privacy + follow, shared web/native data model:
 *  - users/{uid}.accountPrivacy: 'public' | 'private' (default public)
 *  - users/{uid}.profilePicVisibility: 'everyone' | 'friends'
 *  - users/{uid}.followers: approved follower uids (public array)
 *  - followRequests/{targetUid}_{requesterUid}:
 *      {targetUid, requesterUid, status:'pending', createdAt}
 *  - existing model kept: users/{me}/private/profile.following
 *
 * Accept adds the requester to the target's followers array and deletes the
 * request (the acceptor cannot write the requester's private doc or their
 * follows edge — rules allow only the follower to create that edge; the
 * requester self-syncs private following + edge when they next load, and
 * native lists/counts union the followers array with edges so an accepted
 * requester is visible immediately).
 * Every call is runCatching: if Firestore rules are not published yet the
 * UI shows a note instead of crashing.
 */
@Singleton
class PrivacyRepository @Inject constructor(private val db: FirebaseFirestore) {

    private fun userDoc(uid: String) = db.collection("users").document(uid)
    private fun privateDoc(uid: String) =
        userDoc(uid).collection("private").document("profile")
    private fun requestDoc(targetUid: String, requesterUid: String) =
        db.collection("followRequests")
            .document(Logic.followRequestId(targetUid, requesterUid))

    suspend fun updatePrivacy(
        uid: String, accountPrivacy: String, profilePicVisibility: String
    ): Result<Unit> = runCatching {
        userDoc(uid).set(
            mapOf(
                "accountPrivacy" to
                    if (accountPrivacy == "private") "private" else "public",
                "profilePicVisibility" to
                    if (profilePicVisibility == "friends") "friends" else "everyone",
                "updatedAt" to FieldValue.serverTimestamp()
            ), SetOptions.merge()
        ).await()
    }

    /** Public target: instant follow. Private target: creates a request. */
    suspend fun follow(meUid: String, target: UserProfile): Result<Boolean> =
        runCatching {
            require(meUid.isNotBlank() && target.uid.isNotBlank() && meUid != target.uid)
            if (target.accountPrivacy == "private" &&
                !Logic.isApprovedFollower(meUid, target)
            ) {
                requestDoc(target.uid, meUid).set(
                    mapOf(
                        "targetUid" to target.uid,
                        "requesterUid" to meUid,
                        "status" to "pending",
                        "createdAt" to FieldValue.serverTimestamp()
                    )
                ).await()
                true // requested, not yet following
            } else {
                val batch = db.batch()
                batch.set(
                    userDoc(target.uid),
                    mapOf("followers" to FieldValue.arrayUnion(meUid)),
                    SetOptions.merge()
                )
                batch.set(
                    privateDoc(meUid),
                    mapOf("following" to FieldValue.arrayUnion(target.uid)),
                    SetOptions.merge()
                )
                batch.set(
                    db.collection("follows").document("${meUid}_${target.uid}"),
                    mapOf(
                        "followerId" to meUid,
                        "followingId" to target.uid,
                        "createdAt" to FieldValue.serverTimestamp()
                    )
                )
                batch.commit().await()
                false
            }
        }

    suspend fun unfollow(meUid: String, targetUid: String): Result<Unit> =
        runCatching {
            val batch = db.batch()
            batch.set(
                userDoc(targetUid),
                mapOf("followers" to FieldValue.arrayRemove(meUid)),
                SetOptions.merge()
            )
            batch.set(
                privateDoc(meUid),
                mapOf("following" to FieldValue.arrayRemove(targetUid)),
                SetOptions.merge()
            )
            batch.delete(
                db.collection("follows").document("${meUid}_$targetUid")
            )
            batch.commit().await()
        }

    /** Cancel my outgoing request, or reject an incoming one. */
    suspend fun deleteRequest(targetUid: String, requesterUid: String): Result<Unit> =
        runCatching { requestDoc(targetUid, requesterUid).delete().await() }

    /** Accept: approved follower relation + delete the request, atomically. */
    suspend fun acceptRequest(meUid: String, requesterUid: String): Result<Unit> =
        runCatching {
            val batch = db.batch()
            batch.set(
                userDoc(meUid),
                mapOf("followers" to FieldValue.arrayUnion(requesterUid)),
                SetOptions.merge()
            )
            batch.delete(requestDoc(meUid, requesterUid))
            batch.commit().await()
        }

    suspend fun hasPendingRequest(targetUid: String, requesterUid: String): Boolean =
        runCatching { requestDoc(targetUid, requesterUid).get().await().exists() }
            .getOrDefault(false)

    /** My private following list (existing model), empty on any failure. */
    suspend fun myFollowing(meUid: String): List<String> = runCatching {
        val doc = privateDoc(meUid).get().await()
        (doc.get("following") as? List<*>)?.filterIsInstance<String>() ?: emptyList()
    }.getOrDefault(emptyList())

    /** Keep my private following + follows edge in sync after an accepted
     *  request (only I, the follower, may create my edge). */
    suspend fun syncMyFollowing(meUid: String, targetUid: String) {
        runCatching {
            privateDoc(meUid).set(
                mapOf("following" to FieldValue.arrayUnion(targetUid)),
                SetOptions.merge()
            ).await()
        }
        runCatching {
            val edge = db.collection("follows").document("${meUid}_$targetUid")
            if (!edge.get().await().exists()) {
                edge.set(
                    mapOf(
                        "followerId" to meUid,
                        "followingId" to targetUid,
                        "createdAt" to FieldValue.serverTimestamp()
                    )
                ).await()
            }
        }
    }

    /** Incoming pending requests for me. Errors close the flow; the UI
     *  catches and shows the rules-publish note. */
    fun observeIncomingRequests(uid: String): Flow<List<FollowRequest>> =
        callbackFlow {
            val reg = db.collection("followRequests")
                .whereEqualTo("targetUid", uid)
                .addSnapshotListener { snap, err ->
                    if (err != null) close(err)
                    else trySend(
                        snap?.documents?.map { FollowRequest.from(it) }
                            ?.filter { it.status == "pending" }
                            ?.sortedByDescending { it.createdAtMillis }
                            ?: emptyList()
                    )
                }
            awaitClose { reg.remove() }
        }
}
