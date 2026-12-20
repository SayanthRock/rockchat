package com.sayanthrock.rockchat.data

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.google.firebase.storage.FirebaseStorage
import com.google.firebase.storage.StorageException
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

sealed interface UploadState {
    data class Progress(val fraction: Float) : UploadState
    data class Done(val attachment: Attachment) : UploadState
    data class Failed(val message: String) : UploadState
}

/**
 * Uploads to the shared Storage schema:
 * conversations/{roomId}/images|videos|documents|voice/{stamp}-{name},
 * users/{uid}/profile/{stamp}-{name}, groups/{groupId}/...
 * The Firebase project is on Spark: Storage needs Blaze, so uploads fail with
 * an honest error until the owner upgrades (see docs/ANDROID.md).
 */
@Singleton
class StorageRepository @Inject constructor(
    private val storage: FirebaseStorage,
    @ApplicationContext private val context: Context
) {
    fun uploadToRoom(roomId: String, uri: Uri): Flow<UploadState> {
        val meta = queryMeta(uri)
        val kind = Logic.attachmentKind(meta.second)
        val path = Logic.storagePath(roomId, kind, meta.first, System.currentTimeMillis())
        return upload(uri, path, meta)
    }

    fun uploadProfilePhoto(uid: String, uri: Uri): Flow<UploadState> {
        val meta = queryMeta(uri)
        val safe = meta.first.replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "photo" }
        return upload(uri, "users/$uid/profile/${System.currentTimeMillis()}-$safe", meta)
    }

    private fun upload(
        uri: Uri, path: String, meta: Triple<String, String?, Long>
    ): Flow<UploadState> = callbackFlow {
        Logic.validateAttachment(meta.second, meta.third)?.let {
            trySend(UploadState.Failed(it)); close(); return@callbackFlow
        }
        val ref = storage.reference.child(path)
        val task = ref.putFile(uri)
        task.addOnProgressListener { snap ->
            val total = snap.totalByteCount
            if (total > 0) trySend(
                UploadState.Progress(snap.bytesTransferred.toFloat() / total)
            )
        }
        task.addOnSuccessListener {
            // Download URL fetch is async; complete the flow from a listener.
            ref.downloadUrl.addOnSuccessListener { url ->
                trySend(
                    UploadState.Done(
                        Attachment(
                            name = meta.first, url = url.toString(),
                            type = meta.second ?: "", size = meta.third, path = path
                        )
                    )
                )
                close()
            }.addOnFailureListener { e ->
                trySend(UploadState.Failed(honestError(e))); close()
            }
        }
        task.addOnFailureListener { e ->
            trySend(UploadState.Failed(honestError(e))); close()
        }
        awaitClose { if (!task.isComplete) task.cancel() } // collector cancel = upload cancel
    }

    suspend fun delete(path: String): Result<Unit> = runCatching {
        if (path.isNotBlank()) storage.reference.child(path).delete().await()
    }

    private fun honestError(e: Exception): String = when {
        e is StorageException &&
            (e.errorCode == StorageException.ERROR_NOT_AUTHORIZED ||
                e.errorCode == StorageException.ERROR_UNKNOWN) ->
            "Upload failed. Firebase Storage may not be enabled yet " +
                "(project must be on the Blaze plan). ${e.message ?: ""}".trim()
        else -> e.message ?: "Upload failed."
    }

    /** name, mimeType, size from the content resolver. */
    private fun queryMeta(uri: Uri): Triple<String, String?, Long> {
        var name = "file"
        var size = -1L
        context.contentResolver.query(uri, null, null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val nameIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIdx = c.getColumnIndex(OpenableColumns.SIZE)
                if (nameIdx >= 0) c.getString(nameIdx)?.let { name = it }
                if (sizeIdx >= 0 && !c.isNull(sizeIdx)) size = c.getLong(sizeIdx)
            }
        }
        return Triple(name, context.contentResolver.getType(uri), size)
    }
}
