package com.sayanthrock.rockchat.data

import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

/** Presence in presence/{uid} plus users/{uid}.online/lastSeen for web parity. */
@Singleton
class PresenceRepository @Inject constructor(private val db: FirebaseFirestore) {
    private var heartbeat: Job? = null

    suspend fun setOnline(uid: String, online: Boolean) {
        runCatching {
            db.collection("presence").document(uid).set(
                mapOf(
                    "online" to online,
                    "lastSeen" to FieldValue.serverTimestamp(),
                    "platform" to "android"
                ), SetOptions.merge()
            ).await()
            db.collection("users").document(uid).set(
                mapOf(
                    "online" to online,
                    "lastSeen" to FieldValue.serverTimestamp()
                ), SetOptions.merge()
            ).await()
        }
    }

    /** Refreshes lastSeen every 45s while the app is in use. */
    fun startHeartbeat(scope: CoroutineScope, uid: String) {
        stopHeartbeat()
        heartbeat = scope.launch(Dispatchers.IO) {
            while (isActive) {
                setOnline(uid, true)
                delay(45_000)
            }
        }
    }

    fun stopHeartbeat() {
        heartbeat?.cancel()
        heartbeat = null
    }
}
