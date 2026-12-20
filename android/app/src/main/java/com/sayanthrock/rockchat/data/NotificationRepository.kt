package com.sayanthrock.rockchat.data

import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class NotificationRepository @Inject constructor(private val db: FirebaseFirestore) {

    fun observeNotifications(uid: String): Flow<List<AppNotification>> = callbackFlow {
        val reg = db.collection("notifications")
            .whereEqualTo("recipientId", uid)
            .orderBy("createdAt", Query.Direction.DESCENDING)
            .limit(100)
            .addSnapshotListener { snap, err ->
                if (err != null) close(err)
                else trySend(snap?.documents?.map { AppNotification.from(it) }
                    ?: emptyList())
            }
        awaitClose { reg.remove() }
    }

    suspend fun markRead(notificationId: String): Result<Unit> = runCatching {
        db.collection("notifications").document(notificationId)
            .update("read", true).await()
    }

    /** Registers this device's FCM token in users/{uid}/private/profile only. */
    suspend fun registerFcmToken(uid: String): Result<String> = runCatching {
        val token = FirebaseMessaging.getInstance().token.await()
        registerToken(uid, token)
        token
    }

    suspend fun registerToken(uid: String, token: String) {
        db.collection("users").document(uid)
            .collection("private").document("profile")
            .set(mapOf("fcmTokens" to FieldValue.arrayUnion(token)), SetOptions.merge())
            .await()
    }

    suspend fun unregisterToken(uid: String, token: String) {
        runCatching {
            db.collection("users").document(uid)
                .collection("private").document("profile")
                .set(
                    mapOf("fcmTokens" to FieldValue.arrayRemove(token)),
                    SetOptions.merge()
                ).await()
        }
    }
}
