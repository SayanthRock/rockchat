package com.sayanthrock.rockchat.data

import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Presence on users/{uid}.online/lastSeen only, exactly like the web client.
 *
 * Online is written ONLY while all three hold: a signed-in session is bound,
 * the app is in the foreground, and the account is known not deactivated.
 * Backgrounding, deactivation and logout stop the heartbeat FIRST and then
 * write offline, so a late beat can never flip the user back online.
 * A force-killed app cannot write anything; readers cover that with the
 * stale-heartbeat check in [Logic.isOnlineNow].
 */
@Singleton
class PresenceRepository @Inject constructor(private val db: FirebaseFirestore) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var heartbeat: Job? = null
    // Serializes presence writes so an offline write can never land after a
    // newer online beat (or the other way round) on a fast toggle.
    private val writeMutex = Mutex()

    @Volatile private var sessionUid: String? = null
    @Volatile private var foreground: Boolean = false
    // Unknown until the profile doc loads; never show online before that.
    @Volatile private var allowed: Boolean = false

    suspend fun setOnline(uid: String, online: Boolean) {
        writeMutex.withLock { writePresence(uid, online) }
    }

    private suspend fun writePresence(uid: String, online: Boolean) {
        runCatching {
            // Web parity: presence lives only on users/{uid}.online/lastSeen.
            // There is no presence/{uid} rules match, so writing there was
            // permission-denied and (same try block) stopped the users write,
            // leaving native users never online in Contacts.
            db.collection("users").document(uid).set(
                mapOf(
                    "online" to online,
                    "lastSeen" to FieldValue.serverTimestamp()
                ), SetOptions.merge()
            ).await()
        }
    }

    /** Bind the signed-in user. Presence stays off until [setAllowed]. */
    fun bindSession(uid: String) {
        if (sessionUid == uid) return
        stopHeartbeat()
        sessionUid = uid
        allowed = false
        refresh()
    }

    /** Profile loaded: deactivated accounts are never online. */
    fun setAllowed(uid: String, isAllowed: Boolean) {
        if (sessionUid != uid) sessionUid = uid
        allowed = isAllowed
        refresh()
    }

    /** Activity onStart/onStop. Background = offline immediately. */
    fun setForeground(isForeground: Boolean) {
        if (foreground == isForeground) return
        foreground = isForeground
        refresh()
    }

    /**
     * Logout: stop the heartbeat first, write offline while still signed in
     * (rules need auth), then unbind. Call before Firebase sign-out.
     */
    suspend fun clearSession() {
        val uid = sessionUid
        stopHeartbeat()
        sessionUid = null
        allowed = false
        if (uid != null) setOnline(uid, false)
    }

    private fun refresh() {
        val uid = sessionUid
        if (uid != null && foreground && allowed) {
            startHeartbeat(uid)
        } else {
            stopHeartbeat()
            if (uid != null) {
                scope.launch {
                    writeMutex.withLock {
                        // Skip if we came back online while queued.
                        if (sessionUid == uid && !(foreground && allowed)) {
                            writePresence(uid, false)
                        }
                    }
                }
            }
        }
    }

    /** Refreshes lastSeen every 30s (same cadence as web) while in use. */
    private fun startHeartbeat(uid: String) {
        if (heartbeat?.isActive == true) return
        heartbeat = scope.launch {
            while (isActive) {
                // Re-check the gates on every beat: a beat queued before
                // background/logout/deactivate must not write online again.
                if (sessionUid != uid || !foreground || !allowed) break
                writeMutex.withLock {
                    if (sessionUid == uid && foreground && allowed) {
                        writePresence(uid, true)
                    }
                }
                delay(30_000)
            }
        }
    }

    private fun stopHeartbeat() {
        heartbeat?.cancel()
        heartbeat = null
    }
}
