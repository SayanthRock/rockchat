package com.sayanthrock.rockchat.call

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.telecom.CallAttributesCompat
import androidx.core.telecom.CallControlScope
import androidx.core.telecom.CallsManager
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration
import com.sayanthrock.rockchat.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.util.concurrent.ConcurrentHashMap

/**
 * Jetpack Core-Telecom incoming-call layer.
 *
 * Android 17 mutes a ringtone started from the background unless a
 * qualifying foreground service is running. Incoming ROCK CHAT calls are
 * therefore added to Telecom through [CallsManager] (self-managed,
 * MANAGE_OWN_CALLS) and the ringtone is played by
 * [IncomingCallForegroundService], a phoneCall-typed foreground service,
 * instead of from a bare background context.
 *
 * Honest limit: native call media (WebRTC audio/video) is not built yet —
 * native Calls is still history + call privacy, and live calling is on
 * web. This layer makes the incoming ring reach the user through Telecom;
 * Decline really rejects the Firestore call doc (status "rejected", the
 * same value web writes), and Answer opens the app and stops the ring
 * session without pretending media connected.
 */
object CoreTelecomCalls {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val sessions = ConcurrentHashMap<String, CallControlScope>()
    // Calls claimed for ringing, claimed atomically before any async work
    // so a duplicate push cannot start a second ring/session, and a second
    // different call cannot overwrite the first call's notification.
    private val ringing = ConcurrentHashMap.newKeySet<String>()
    private val listeners = ConcurrentHashMap<String, ListenerRegistration>()
    // Calls the user answered: a later Telecom disconnect must not turn
    // them into a Firestore "rejected".
    private val answered = ConcurrentHashMap.newKeySet<String>()

    /** Register once per process; safe to call again. */
    fun register(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        runCatching {
            CallsManager(context.applicationContext).registerAppWithTelecom(
                CallsManager.CAPABILITY_BASELINE or
                    CallsManager.CAPABILITY_SUPPORTS_VIDEO_CALLING
            )
        }
    }

    /**
     * Add an incoming call to Telecom and start ringing.
     * Called from the FCM service for data messages with type=call.
     *
     * The push payload alone is never trusted: the Firestore call doc must
     * exist, be addressed to the signed-in user, still be ringing, and be
     * fresh (web stops ringing after 60s), and the caller must not be
     * blocked / the user must not be on do-not-disturb. A stale, replayed,
     * wrong-account or already-ended call therefore never rings, and the
     * shown name/video come from the verified doc, not the payload. A
     * status listener stops the ring at once when the caller cancels or
     * the call is answered/rejected on another device.
     */
    fun onIncomingCall(
        context: Context,
        callId: String,
        callerName: String,
        callerUid: String,
        video: Boolean,
    ) {
        if (callId.isBlank() || !ringing.add(callId)) return
        if (ringing.size > 1) { ringing.remove(callId); return } // busy: keep first call
        val appContext = context.applicationContext
        val me = FirebaseAuth.getInstance().currentUser?.uid
        if (me == null) { ringing.remove(callId); return }
        val db = FirebaseFirestore.getInstance()
        val callRef = db.collection("calls").document(callId)
        callRef.get().addOnSuccessListener { snap ->
            val createdMs = snap.getTimestamp("createdAt")?.toDate()?.time
            val caller = snap.getString("caller") ?: ""
            val ok = snap.exists()
                && snap.getString("callee") == me
                && snap.getString("status") == "ringing"
                && caller.isNotBlank() && caller != me
                && (callerUid.isBlank() || callerUid == caller)
                && createdMs != null
                && System.currentTimeMillis() - createdMs in -60_000..60_000
            if (!ok) { ringing.remove(callId); return@addOnSuccessListener }
            // Blocked caller / do-not-disturb set after the call was created
            // must not ring either (rules check these only at create time).
            db.collection("users").document(me)
                .collection("private").document("profile").get()
                .addOnSuccessListener { priv ->
                    @Suppress("UNCHECKED_CAST")
                    val blocked = (priv.get("blocked") as? List<String>) ?: emptyList()
                    if (caller in blocked) { ringing.remove(callId); return@addOnSuccessListener }
                    db.collection("users").document(me).get()
                        .addOnSuccessListener { userDoc ->
                            if (userDoc.getBoolean("dnd") == true
                                || userDoc.getBoolean("doNotDisturb") == true) {
                                ringing.remove(callId); return@addOnSuccessListener
                            }
                            startRinging(
                                appContext, callId,
                                snap.getString("callerName")?.ifBlank { callerName }
                                    ?: callerName,
                                caller,
                                snap.getBoolean("video") ?: video,
                            )
                        }
                        .addOnFailureListener { ringing.remove(callId) }
                }
                .addOnFailureListener { ringing.remove(callId) }
        }.addOnFailureListener { ringing.remove(callId) }
    }

    private fun startRinging(
        appContext: Context, callId: String,
        callerName: String, callerUid: String, video: Boolean,
    ) {
        if (callId !in ringing) return
        register(appContext)
        // Stop ringing immediately if the call ends anywhere else.
        listeners[callId] = FirebaseFirestore.getInstance()
            .collection("calls").document(callId)
            .addSnapshotListener { snap, _ ->
                if (snap != null && snap.exists()
                    && snap.getString("status") != "ringing"
                    && callId !in answered) {
                    stopRinging(appContext, callId)
                }
            }
        // Ring inside the phoneCall foreground service (Android 17 rule).
        IncomingCallForegroundService.start(appContext, callId, callerName, video)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val attributes = CallAttributesCompat(
            displayName = callerName.ifBlank { "ROCK CHAT" },
            address = Uri.fromParts("rockchat", callerUid.ifBlank { callId }, null),
            direction = CallAttributesCompat.DIRECTION_INCOMING,
            callType = if (video) CallAttributesCompat.CALL_TYPE_VIDEO_CALL
            else CallAttributesCompat.CALL_TYPE_AUDIO_CALL,
        )
        scope.launch {
            runCatching {
                CallsManager(appContext).addCall(
                    attributes,
                    onAnswer = { answer(appContext, callId) },
                    onDisconnect = { decline(appContext, callId) },
                    onSetActive = { },
                    onSetInactive = { },
                ) {
                    sessions[callId] = this
                }
            }
            // addCall returns when the Telecom session ends.
            stopRinging(appContext, callId)
        }
    }

    /** Stop ring/session/listener without writing anything to Firestore. */
    private fun stopRinging(context: Context, callId: String) {
        listeners.remove(callId)?.remove()
        ringing.remove(callId)
        IncomingCallForegroundService.stop(context, callId)
        disconnectSession(callId)
    }

    /** Answer: open the app, stop ringing. Media itself is not native yet. */
    fun answer(context: Context, callId: String) {
        answered.add(callId)
        listeners.remove(callId)?.remove()
        ringing.remove(callId)
        IncomingCallForegroundService.stop(context, callId)
        runCatching {
            context.startActivity(
                Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    putExtra("incomingCallId", callId)
                }
            )
        }
        disconnectSession(callId)
    }

    /** Decline: reject the real Firestore call doc, same as web. */
    fun decline(context: Context, callId: String) {
        val wasAnswered = answered.remove(callId)
        listeners.remove(callId)?.remove()
        ringing.remove(callId)
        IncomingCallForegroundService.stop(context, callId)
        if (!wasAnswered &&
            FirebaseAuth.getInstance().currentUser != null && callId.isNotBlank()) {
            // Only a still-ringing call may become rejected: a call answered
            // on web/another device must never be rejected by this timeout
            // or a late Telecom disconnect.
            val ref = FirebaseFirestore.getInstance()
                .collection("calls").document(callId)
            runCatching {
                FirebaseFirestore.getInstance().runTransaction { tx ->
                    val snap = tx.get(ref)
                    if (snap.exists() && snap.getString("status") == "ringing") {
                        tx.update(ref, "status", "rejected")
                    }
                    null
                }
            }
        }
        disconnectSession(callId)
    }

    private fun disconnectSession(callId: String) {
        val session = sessions.remove(callId) ?: return
        scope.launch {
            runCatching {
                session.disconnect(
                    android.telecom.DisconnectCause(android.telecom.DisconnectCause.LOCAL)
                )
            }
        }
    }
}

/** Answer / Decline buttons on the incoming-call notification. */
class CallActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val callId = intent.getStringExtra(EXTRA_CALL_ID) ?: return
        when (intent.action) {
            ACTION_ANSWER -> CoreTelecomCalls.answer(context, callId)
            ACTION_DECLINE -> CoreTelecomCalls.decline(context, callId)
        }
    }

    companion object {
        const val ACTION_ANSWER = "com.sayanthrock.rockchat.CALL_ANSWER"
        const val ACTION_DECLINE = "com.sayanthrock.rockchat.CALL_DECLINE"
        const val EXTRA_CALL_ID = "callId"
    }
}

/**
 * phoneCall-typed foreground service that owns the ringtone, so Android 17
 * background-audio muting does not silence an incoming call. Stops on
 * answer, decline, Telecom disconnect, or after 60 seconds of ringing
 * (web treats a ringing call as stale after 60s too).
 */
class IncomingCallForegroundService : Service() {

    private var ringtone: Ringtone? = null
    private var callId: String = ""

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            if (intent.getStringExtra(CallActionReceiver.EXTRA_CALL_ID) == callId) {
                stopRinging()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
            return START_NOT_STICKY
        }
        val newCallId = intent?.getStringExtra(CallActionReceiver.EXTRA_CALL_ID) ?: ""
        // A second call must not overwrite the ringing call's notification
        // or Answer/Decline actions.
        if (currentCallId.isNotBlank() && currentCallId != newCallId) {
            return START_NOT_STICKY
        }
        callId = newCallId
        currentCallId = callId
        val callerName = intent?.getStringExtra(EXTRA_CALLER_NAME) ?: "ROCK CHAT"
        val video = intent?.getBooleanExtra(EXTRA_VIDEO, false) ?: false
        val notification = buildNotification(callerName, video)
        // If Android refuses the phoneCall foreground service (background
        // start restrictions / missing prerequisite), stop cleanly instead
        // of crashing the app process on an incoming call.
        val started = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID, notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL,
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        }.isSuccess
        if (!started) {
            if (currentCallId == callId) currentCallId = ""
            stopSelf()
            return START_NOT_STICKY
        }
        startRinging()
        // Never ring forever.
        val ringingId = callId
        android.os.Handler(mainLooper).postDelayed({
            if (ringingId.isNotBlank() && currentCallId == ringingId) {
                CoreTelecomCalls.decline(this, ringingId)
            }
        }, 60_000)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        if (currentCallId == callId) currentCallId = ""
        stopRinging()
        super.onDestroy()
    }

    private fun startRinging() {
        if (ringtone?.isPlaying == true) return
        val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE) ?: return
        ringtone = RingtoneManager.getRingtone(this, uri)?.apply {
            audioAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isLooping = true
            play()
        }
    }

    private fun stopRinging() {
        runCatching { ringtone?.stop() }
        ringtone = null
    }

    private fun buildNotification(callerName: String, video: Boolean): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID, "Incoming calls",
                    NotificationManager.IMPORTANCE_HIGH,
                ).apply {
                    description = "ROCK CHAT incoming voice and video calls"
                    setSound(null, null) // ringtone is played by this service
                }
            )
        }
        fun actionPending(action: String, requestCode: Int): PendingIntent =
            PendingIntent.getBroadcast(
                this, requestCode,
                Intent(this, CallActionReceiver::class.java).apply {
                    this.action = action
                    putExtra(CallActionReceiver.EXTRA_CALL_ID, callId)
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        val fullScreen = PendingIntent.getActivity(
            this, 3,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("incomingCallId", callId)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.sym_call_incoming)
            .setContentTitle(callerName)
            .setContentText(if (video) "Incoming video call" else "Incoming voice call")
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOngoing(true)
            .setAutoCancel(false)
            .setFullScreenIntent(fullScreen, true)
            .setContentIntent(fullScreen)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val person = Person.Builder().setName(callerName).setImportant(true).build()
            builder.setStyle(
                NotificationCompat.CallStyle.forIncomingCall(
                    person,
                    actionPending(CallActionReceiver.ACTION_DECLINE, 1),
                    actionPending(CallActionReceiver.ACTION_ANSWER, 2),
                )
            )
        } else {
            builder
                .addAction(0, "Decline", actionPending(CallActionReceiver.ACTION_DECLINE, 1))
                .addAction(0, "Answer", actionPending(CallActionReceiver.ACTION_ANSWER, 2))
        }
        return builder.build()
    }

    companion object {
        private const val CHANNEL_ID = "incoming_calls"
        private const val NOTIFICATION_ID = 4711
        private const val ACTION_STOP = "com.sayanthrock.rockchat.CALL_RING_STOP"
        private const val EXTRA_CALLER_NAME = "callerName"
        private const val EXTRA_VIDEO = "video"

        fun start(context: Context, callId: String, callerName: String, video: Boolean) {
            val intent = Intent(context, IncomingCallForegroundService::class.java).apply {
                putExtra(CallActionReceiver.EXTRA_CALL_ID, callId)
                putExtra(EXTRA_CALLER_NAME, callerName)
                putExtra(EXTRA_VIDEO, video)
            }
            runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            }
        }

        fun stop(context: Context, callId: String) {
            // stopService works from the background (startService would not
            // on Android 12+); onDestroy stops the ringtone.
            if (currentCallId == callId) {
                runCatching {
                    context.stopService(
                        Intent(context, IncomingCallForegroundService::class.java)
                    )
                }
            }
        }

        @Volatile var currentCallId: String = ""
    }
}
