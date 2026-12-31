package com.sayanthrock.rockchat.data

import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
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
import java.security.MessageDigest
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthenticationRepository @Inject constructor(
    private val auth: FirebaseAuth,
    @ApplicationContext private val context: Context
) {
    val currentUser: FirebaseUser? get() = auth.currentUser

    fun authState(): Flow<FirebaseUser?> = callbackFlow {
        val listener = FirebaseAuth.AuthStateListener { trySend(it.currentUser) }
        auth.addAuthStateListener(listener)
        awaitClose { auth.removeAuthStateListener(listener) }
    }

    suspend fun signInWithEmail(email: String, password: String): Result<FirebaseUser> =
        runCatching {
            Logic.validateEmail(email)?.let { throw IllegalArgumentException(it) }
            auth.signInWithEmailAndPassword(email.trim(), password).await().user
                ?: throw IllegalStateException("Sign-in returned no user.")
        }

    suspend fun signUpWithEmail(
        email: String, password: String, displayName: String
    ): Result<FirebaseUser> = runCatching {
        Logic.validateEmail(email)?.let { throw IllegalArgumentException(it) }
        Logic.validatePassword(password)?.let { throw IllegalArgumentException(it) }
        val user = auth.createUserWithEmailAndPassword(email.trim(), password).await().user
            ?: throw IllegalStateException("Sign-up returned no user.")
        if (displayName.isNotBlank()) {
            val update = com.google.firebase.auth.UserProfileChangeRequest.Builder()
                .setDisplayName(displayName.trim()).build()
            user.updateProfile(update).await()
        }
        user
    }

    suspend fun sendPasswordReset(email: String): Result<Unit> = runCatching {
        Logic.validateEmail(email)?.let { throw IllegalArgumentException(it) }
        auth.sendPasswordResetEmail(email.trim()).await()
    }

    /**
     * Google sign-in via Credential Manager (the legacy GoogleSignInClient /
     * GoogleSignInOptions APIs were removed from play-services-auth 22.0.0).
     * The Web client id that the google-services plugin generates as
     * R.string.default_web_client_id from google-services.json is passed as
     * the server client id, and the returned Google ID token is exchanged
     * with Firebase Auth. Looked up by name so the app still compiles when
     * that file is absent; then this returns an honest error, never a fake
     * login. The account email is never shown in the UI.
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
            // Hashed nonce binds the ID token to this sign-in attempt
            // (Firebase Credential Manager guidance); raw nonce never leaves
            // the device.
            val rawNonce = UUID.randomUUID().toString()
            val hashedNonce = MessageDigest.getInstance("SHA-256")
                .digest(rawNonce.toByteArray())
                .joinToString("") { "%02x".format(it) }
            val option = GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(false)
                .setServerClientId(webClientId)
                .setNonce(hashedNonce)
                .build()
            val request = GetCredentialRequest.Builder()
                .addCredentialOption(option).build()
            val response = try {
                CredentialManager.create(activityContext).getCredential(activityContext, request)
            } catch (e: GetCredentialCancellationException) {
                throw IllegalStateException("Google sign-in was cancelled.")
            } catch (e: NoCredentialException) {
                throw IllegalStateException("No Google account is available on this device.")
            } catch (e: GetCredentialException) {
                throw IllegalStateException(
                    "Google sign-in failed. Please try again."
                )
            }
            val credentialData = response.credential
            if (credentialData !is CustomCredential ||
                credentialData.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
            ) {
                throw IllegalStateException("Google sign-in returned an unexpected credential.")
            }
            val google = GoogleIdTokenCredential.createFrom(credentialData.data)
            val credential = GoogleAuthProvider.getCredential(google.idToken, null)
            auth.signInWithCredential(credential).await().user
                ?: throw IllegalStateException("Google sign-in returned no user.")
        }

    suspend fun signOut() {
        auth.signOut()
        // Clear Credential Manager state so the next sign-in shows the
        // account picker again instead of silently reusing this account.
        runCatching {
            CredentialManager.create(context)
                .clearCredentialState(ClearCredentialStateRequest())
        }
    }
}
