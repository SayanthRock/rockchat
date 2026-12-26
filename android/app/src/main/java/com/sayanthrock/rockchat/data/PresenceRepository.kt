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
    private var heartbeatUid: String? = null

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

    /**
     * Refreshes online/lastSeen every 30s (same cadence as web) while the
     * app is foregrounded. Idempotent for the same uid so lifecycle
     * start/stop cycles never stack duplicate heartbeats.
     */
    fun startHeartbeat(scope: CoroutineScope, uid: String) {
        if (heartbeat?.isActive == true && heartbeatUid == uid) return
        stopHeartbeat()
        heartbeatUid = uid
        heartbeat = scope.launch(Dispatchers.IO) {
            while (isActive) {
                setOnline(uid, true)
                delay(Logic.PRESENCE_HEARTBEAT_MS)
            }
        }
    }

    fun stopHeartbeat() {
        heartbeat?.cancel()
        heartbeat = null
        heartbeatUid = null
    }

    /** Stop first (so no beat can flip it back), then mark offline. */
    suspend fun goOffline(uid: String) {
        stopHeartbeat()
        setOnline(uid, false)
    }
}
