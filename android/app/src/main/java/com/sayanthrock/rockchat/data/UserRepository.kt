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
            "online" to true,
            "lastSeen" to FieldValue.serverTimestamp(),
            "updatedAt" to FieldValue.serverTimestamp()
        )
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

    suspend fun updateProfile(
        uid: String, displayName: String, bio: String, photoURL: String, username: String,
        coverURL: String = ""
    ): Result<Unit> = runCatching {
        require(displayName.isNotBlank()) { "Name cannot be empty." }
        userDoc(uid).set(
            mapOf(
                "displayName" to displayName.trim(),
                "bio" to bio.trim(),
                "photoURL" to photoURL.trim(),
                "coverURL" to coverURL.trim(),
                "username" to username.trim().removePrefix("@").lowercase(),
                "updatedAt" to FieldValue.serverTimestamp()
            ), SetOptions.merge()
        ).await()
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

    suspend fun setBlocked(uid: String, otherUid: String, blocked: Boolean): Result<Unit> =
        runCatching {
            privateDoc(uid).set(
                mapOf(
                    "blocked" to if (blocked) FieldValue.arrayUnion(otherUid)
                    else FieldValue.arrayRemove(otherUid)
                ), SetOptions.merge()
            ).await()
        }
}
