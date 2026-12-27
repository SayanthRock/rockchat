package com.sayanthrock.rockchat.data

import android.content.Context
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.GoogleAuthProvider
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthenticationRepository @Inject constructor(
    private val auth: FirebaseAuth,
    @ApplicationContext private val context: Context
) {
    // Google sign-in only (owner rule): no email/password login anywhere.
    val currentUser: FirebaseUser? get() = auth.currentUser

    fun authState(): Flow<FirebaseUser?> = callbackFlow {
        val listener = FirebaseAuth.AuthStateListener { trySend(it.currentUser) }
        auth.addAuthStateListener(listener)
        awaitClose { auth.removeAuthStateListener(listener) }
    }

    /**
     * Google sign-in via Credential Manager. Needs the Web client id that the
     * google-services plugin generates as R.string.default_web_client_id from
     * google-services.json. Looked up by name so the app still compiles when
     * that file is absent; then this returns an honest error, never a fake login.
     */
    suspend fun signInWithGoogle(activityContext: Context): Result<FirebaseUser> =
        runCatching {
            val resId = context.resources.getIdentifier(
                "default_web_client_id", "string", context.packageName
            )
            if (resId == 0) {
                throw IllegalStateException(
                    "Google sign-in is not configured yet: add " +
                        "android/app/google-services.json (see docs/ANDROID.md)."
                )
            }
            val webClientId = context.getString(resId)
            val option = GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(false)
                .setServerClientId(webClientId)
                .build()
            val request = GetCredentialRequest.Builder()
                .addCredentialOption(option).build()
            val response = try {
                CredentialManager.create(activityContext).getCredential(activityContext, request)
            } catch (e: GetCredentialCancellationException) {
                throw IllegalStateException("Google sign-in was cancelled.")
            } catch (e: NoCredentialException) {
                throw IllegalStateException("No Google account is available on this device.")
            }
            val google = GoogleIdTokenCredential.createFrom(response.credential.data)
            val credential = GoogleAuthProvider.getCredential(google.idToken, null)
            auth.signInWithCredential(credential).await().user
                ?: throw IllegalStateException("Google sign-in returned no user.")
        }

    fun signOut() = auth.signOut()
}
