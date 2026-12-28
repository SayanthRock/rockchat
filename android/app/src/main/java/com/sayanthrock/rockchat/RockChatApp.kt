package com.sayanthrock.rockchat

import android.app.Application
import androidx.hilt.work.HiltWorkerFactory
import androidx.work.Configuration
import com.sayanthrock.rockchat.call.CoreTelecomCalls
import com.sayanthrock.rockchat.work.MessageSyncWorker
import dagger.hilt.android.HiltAndroidApp
import javax.inject.Inject

@HiltAndroidApp
class RockChatApp : Application(), Configuration.Provider {

    @Inject lateinit var workerFactory: HiltWorkerFactory

    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder().setWorkerFactory(workerFactory).build()

    override fun onCreate() {
        super.onCreate()
        MessageSyncWorker.schedule(this)
        CoreTelecomCalls.register(this)
    }
}
