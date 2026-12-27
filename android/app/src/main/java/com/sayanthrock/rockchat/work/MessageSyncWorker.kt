package com.sayanthrock.rockchat.work

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.firebase.auth.FirebaseAuth
import com.sayanthrock.rockchat.data.ChatRepository
import com.sayanthrock.rockchat.data.MessageRepository
import com.sayanthrock.rockchat.data.local.CacheDao
import com.sayanthrock.rockchat.data.local.CachedMessage
import com.sayanthrock.rockchat.data.local.CachedRoom
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import kotlinx.coroutines.flow.first
import java.util.concurrent.TimeUnit

/**
 * Refreshes the Room cache from Firestore (rooms + latest messages).
 * Live UI uses Firestore listeners; this keeps offline/first-open data fresh.
 */
@HiltWorker
class MessageSyncWorker @AssistedInject constructor(
    @Assisted context: Context,
    @Assisted params: WorkerParameters,
    private val auth: FirebaseAuth,
    private val chats: ChatRepository,
    private val messages: MessageRepository,
    private val cache: CacheDao
) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val uid = auth.currentUser?.uid ?: return Result.success()
        return try {
            val rooms = chats.observeRooms(uid).first()
            cache.upsertRooms(rooms.map { CachedRoom.from(it) })
            rooms.take(20).forEach { room ->
                val latest = messages.observeMessages(room.id, 50).first()
                cache.upsertMessages(latest.map { CachedMessage.from(it) })
                cache.trimMessages(room.id, 200)
            }
            Result.success()
        } catch (e: Exception) {
            if (runAttemptCount < 3) Result.retry() else Result.failure()
        }
    }

    companion object {
        private const val PERIODIC = "rockchat-periodic-sync"
        private const val ONE_TIME = "rockchat-one-time-sync"

        private fun constraints() = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        fun schedule(context: Context) {
            val periodic = PeriodicWorkRequestBuilder<MessageSyncWorker>(6, TimeUnit.HOURS)
                .setConstraints(constraints())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC, ExistingPeriodicWorkPolicy.KEEP, periodic
            )
        }

        fun syncNow(context: Context) {
            val oneTime = OneTimeWorkRequestBuilder<MessageSyncWorker>()
                .setConstraints(constraints())
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                ONE_TIME, ExistingWorkPolicy.REPLACE, oneTime
            )
        }
    }
}
