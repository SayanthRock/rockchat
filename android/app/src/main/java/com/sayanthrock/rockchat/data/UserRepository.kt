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

@Singleton
class UserRepository @Inject constructor(private val db: FirebaseFirestore) {

    private fun userDoc(uid: String) = db.collection("users").document(uid)
    private fun privateDoc(uid: String) =
        userDoc(uid).collection("private").document("profile")
    private fun settingsDoc(uid: String) = db.collection("user_settings").document(uid)

    fun observeProfile(uid: String): Flow<UserProfile?> = callbackFlow {
        val reg = userDoc(uid).addSnapshotListener { snap, err ->
            if (err != null) close(err) else trySend(snap?.takeIf { it.exists() }
                ?.let { UserProfile.from(it) })
        }
        awaitClose { reg.remove() }
    }

    suspend fun getProfile(uid: String): UserProfile? =
        userDoc(uid).get().await().takeIf { it.exists() }?.let { UserProfile.from(it) }

    suspend fun getPrivateProfile(uid: String): PrivateProfile {
        val priv = privateDoc(uid).get().await().takeIf { it.exists() }
        val legacy = userDoc(uid).get().await().takeIf { it.exists() }
        return PrivateProfile.from(priv, legacy)
    }

    /** Creates/refreshes public + private profile docs after sign-in.
     *  Email and FCM tokens go ONLY to the private doc (target schema). */
    suspend fun ensureProfile(
        uid: String, displayName: String, email: String, photoURL: String
    ): Result<Unit> = runCatching {
        val existing = userDoc(uid).get().await()
        val public = mutableMapOf<String, Any>(
            "displayName" to displayName.ifBlank { existing.getString("displayName") ?: "" },
            "photoURL" to photoURL.ifBlank { existing.getString("photoURL") ?: "" },
            // PresenceRepository owns online/lastSeen (foreground +
            // not-deactivated gated). Only force offline for a deactivated
            // account here; never force online from profile creation.
            "lastSeen" to FieldValue.serverTimestamp(),
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (existing.getBoolean("deactivated") == true) {
            public["online"] = false
        }
        if (!existing.exists()) {
            public["username"] = ""
            public["bio"] = ""
            public["createdAt"] = FieldValue.serverTimestamp()
        }
        userDoc(uid).set(public, SetOptions.merge()).await()
        if (email.isNotBlank()) {
            privateDoc(uid).set(mapOf("email" to email), SetOptions.merge()).await()
        }
    }

    /**
     * Saves the public profile. A username change claims
     * usernames/{handle} in the same transaction (uniqueness enforced by
     * that document existing), releases the old claim, and fails honestly
     * when another user already owns the handle. Verified/deactivated/
     * profileViewsCount are never written here.
     */
    suspend fun updateProfile(
        uid: String, displayName: String, bio: String, photoURL: String, username: String,
        coverURL: String = "", instagramUsername: String = ""
    ): Result<Unit> = runCatching {
        require(displayName.isNotBlank()) { "Name cannot be empty." }
        val handle = Logic.normalizeUsername(username)
        Logic.validateUsername(handle)?.let { throw IllegalArgumentException(it) }
        val ig = Logic.normalizeInstagram(instagramUsername)
        require(Logic.validInstagram(ig)) {
            "Instagram username ശരിയല്ല. a-z, 0-9, . _ മാത്രം, പരമാവധി 30."
        }
        db.runTransaction { tx ->
            val userRef = userDoc(uid)
            val current = tx.get(userRef)
            val oldHandle = Logic.normalizeUsername(current.getString("username") ?: "")
            if (handle.isNotBlank() && handle != oldHandle) {
                val claimRef = db.collection("usernames").document(handle)
                val claim = tx.get(claimRef)
                if (claim.exists() && claim.getString("uid") != uid) {
                    throw IllegalStateException("ആ username വേറൊരാൾ ഉപയോഗിക്കുന്നു. വേറെ ഒന്ന് തിരഞ്ഞെടുക്കൂ.")
                }
                if (!claim.exists()) {
                    tx.set(claimRef, mapOf(
                        "uid" to uid,
                        "createdAt" to FieldValue.serverTimestamp()
                    ))
                }
            }
            if (oldHandle.isNotBlank() && oldHandle != handle) {
                val oldRef = db.collection("usernames").document(oldHandle)
                val oldClaim = tx.get(oldRef)
                if (oldClaim.exists() && oldClaim.getString("uid") == uid) {
                    tx.delete(oldRef)
                }
            }
            tx.set(userRef, mapOf(
                "displayName" to displayName.trim(),
                "bio" to bio.trim(),
                "instagramUsername" to ig,
                "photoURL" to photoURL.trim(),
                "coverURL" to coverURL.trim(),
                "username" to handle,
                "updatedAt" to FieldValue.serverTimestamp()
            ), SetOptions.merge())
            null
        }.await()
    }

    private suspend fun togglePrivateList(uid: String, field: String, value: String, on: Boolean) {
        privateDoc(uid).set(
            mapOf(field to if (on) FieldValue.arrayUnion(value)
            else FieldValue.arrayRemove(value)),
            SetOptions.merge()
        ).await()
    }

    suspend fun setMuted(uid: String, otherUid: String, muted: Boolean): Result<Unit> =
        runCatching {
            // Web reads mutedUsers, native read muted: write both so a
            // mute set on either platform hides on both.
            privateDoc(uid).set(
                mapOf(
                    "muted" to if (muted) FieldValue.arrayUnion(otherUid)
                    else FieldValue.arrayRemove(otherUid),
                    "mutedUsers" to if (muted) FieldValue.arrayUnion(otherUid)
                    else FieldValue.arrayRemove(otherUid)
                ),
                SetOptions.merge()
            ).await()
        }

    suspend fun setSavedPost(uid: String, postId: String, saved: Boolean): Result<Unit> =
        runCatching {
            if (saved) {
                // Same snapshot-map shape the web writes/reads.
                privateDoc(uid).set(
                    mapOf(
                        "savedPosts" to FieldValue.arrayUnion(
                            mapOf(
                                "id" to postId, "uid" to "", "name" to "Saved post",
                                "username" to "", "text" to "",
                                "savedAtMs" to System.currentTimeMillis()
                            )
                        )
                    ),
                    SetOptions.merge()
                ).await()
            } else {
                // Remove both shapes (id string and snapshot map).
                val current = (privateDoc(uid).get().await().get("savedPosts")
                    as? List<*>) ?: emptyList<Any>()
                val kept = current.filter { entry ->
                    when (entry) {
                        is String -> entry != postId
                        is Map<*, *> -> entry["id"] != postId
                        else -> true
                    }
                }
                privateDoc(uid).set(
                    mapOf("savedPosts" to kept), SetOptions.merge()
                ).await()
            }
        }

    suspend fun setFollowing(uid: String, otherUid: String, following: Boolean): Result<Unit> =
        runCatching { togglePrivateList(uid, "following", otherUid, following) }

    suspend fun setCloseFriend(uid: String, otherUid: String, close: Boolean): Result<Unit> =
        runCatching { togglePrivateList(uid, "closeFriends", otherUid, close) }

    /** Deactivate/reactivate own account (public flag, owner-writable). */
    suspend fun setDeactivated(uid: String, deactivated: Boolean): Result<Unit> =
        runCatching {
            val data = mutableMapOf<String, Any>(
                "deactivated" to deactivated,
                "updatedAt" to FieldValue.serverTimestamp()
            )
            // Deactivating goes offline at once. Reactivating does not force
            // online: the gated heartbeat does it while foregrounded.
            if (deactivated) data["online"] = false
            userDoc(uid).set(data, SetOptions.merge()).await()
        }

    fun observeSettings(uid: String): Flow<UserSettings> = callbackFlow {
        val reg = settingsDoc(uid).addSnapshotListener { snap, err ->
            if (err != null) close(err)
            else trySend(UserSettings.from(snap?.takeIf { it.exists() }))
        }
        awaitClose { reg.remove() }
    }

    suspend fun updateSettings(uid: String, settings: UserSettings): Result<Unit> =
        runCatching {
            settingsDoc(uid).set(
                mapOf(
                    "wallpaper" to settings.wallpaper,
                    "notifPrefs" to mapOf(
                        "enabled" to settings.notificationsEnabled,
                        "preview" to settings.messagePreview
                    ),
                    "updatedAt" to FieldValue.serverTimestamp()
                ), SetOptions.merge()
            ).await()
        }

    /** Set/remove own profile music (null removes the field). */
    suspend fun setProfileMusic(uid: String, music: ProfileMusic?): Result<Unit> =
        runCatching {
            val data = mutableMapOf<String, Any>(
                "updatedAt" to FieldValue.serverTimestamp()
            )
            data["profileMusic"] = music?.toMap() ?: FieldValue.delete()
            userDoc(uid).set(data, SetOptions.merge()).await()
        }

    suspend fun setBlocked(uid: String, otherUid: String, blocked: Boolean): Result<Unit> =
        runCatching { togglePrivateList(uid, "blocked", otherUid, blocked) }
}
