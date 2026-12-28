package com.sayanthrock.rockchat.fcm

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.sayanthrock.rockchat.MainActivity
import com.sayanthrock.rockchat.call.CoreTelecomCalls
import com.sayanthrock.rockchat.R
import com.sayanthrock.rockchat.data.NotificationRepository
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import javax.inject.Inject

@AndroidEntryPoint
class RockChatMessagingService : FirebaseMessagingService() {

    @Inject lateinit var notifications: NotificationRepository

    override fun onNewToken(token: String) {
        val uid = FirebaseAuth.getInstance().currentUser?.uid ?: return
        CoroutineScope(Dispatchers.IO).launch {
            runCatching { notifications.registerToken(uid, token) }
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        // Incoming call push: route through Core-Telecom so the ring is
        // played by the phoneCall foreground service (Android 17 does not
        // mute it), with Answer/Decline on the call notification.
        if (message.data["type"] == "call") {
            CoreTelecomCalls.onIncomingCall(
                context = this,
                callId = message.data["callId"] ?: return,
                callerName = message.data["callerName"]
                    ?: message.notification?.title ?: "ROCK CHAT",
                callerUid = message.data["caller"] ?: "",
                video = message.data["video"] == "true",
            )
            return
        }
        val title = message.notification?.title
            ?: message.data["title"] ?: "ROCK CHAT"
        val body = message.notification?.body
            ?: message.data["body"] ?: return
        showNotification(title, body, message.data["roomId"])
    }

    private fun showNotification(title: String, body: String, roomId: String?) {
        val manager = getSystemService(NotificationManager::class.java)
        val channelId = "messages"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(
                    channelId,
                    getString(R.string.notification_channel_messages),
                    NotificationManager.IMPORTANCE_HIGH
                )
            )
        }
        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            if (roomId != null) putExtra("roomId", roomId)
        }
        val pending = PendingIntent.getActivity(
            this, roomId?.hashCode() ?: 0, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(android.R.drawable.ic_dialog_email)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        manager.notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), notification)
    }
}
