package com.sayanthrock.rockchat

import android.content.Context
import com.google.firebase.FirebaseApp

/**
 * True only when google-services.json was present at build time (the
 * google-services plugin generates the google_app_id string and Firebase
 * auto-initializes). Without it the app shows a setup screen instead of
 * crashing on FirebaseAuth.getInstance().
 */
object FirebaseSetup {
    fun isConfigured(context: Context): Boolean {
        val resId = context.resources.getIdentifier(
            "google_app_id", "string", context.packageName
        )
        return resId != 0 && FirebaseApp.getApps(context).isNotEmpty()
    }
}
