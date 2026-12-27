package com.sayanthrock.rockchat.data

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import kotlinx.coroutines.tasks.await

/**
 * Free upload path shared with the website: files up to 5 MB are split into
 * base64 chunks in Firestore (Spark plan, no Blaze/Storage needed).
 * Schema matches web exactly:
 *  uploads/{id}            uid, name, type, size, chunkCount, context,
 *                          closeOnly/audience (story only), createdAt
 *  uploads/{id}/chunks/NN  index, data (700k base64 chars per chunk)
 * The returned url is "firestore-upload:{id}", which the website resolves.
 */
object FirestoreChunkUpload {
    const val MAX_BYTES = 5 * 1024 * 1024
    private const val CHUNK_CHARS = 700_000

    data class Result(val url: String, val name: String, val type: String, val size: Int)

    /** kind: "story" (image/video), "feed" (image only) or "profile"
     *  (own audio for profile music), as on web. */
    suspend fun uploadUri(
        context: Context,
        uid: String,
        uri: Uri,
        kind: String,
        onProgress: (Int) -> Unit
    ): Result {
        val type = context.contentResolver.getType(uri)
            ?: throw IllegalArgumentException("File type അറിയില്ല / Unknown file type.")
        checkType(type, kind)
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
        if (size > MAX_BYTES) {
            throw IllegalArgumentException(
                "File 5 MB-ൽ കൂടുതലാണ് / Over the 5 MB free limit. ചെറിയ file തിരഞ്ഞെടുക്കൂ."
            )
        }
        val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw IllegalArgumentException("File വായിക്കാൻ പറ്റിയില്ല / Could not read the file.")
        return uploadBytes(uid, bytes, name, type, kind, onProgress)
    }

    suspend fun uploadBytes(
        uid: String,
        bytes: ByteArray,
        name: String,
        type: String,
        kind: String,
        onProgress: (Int) -> Unit
    ): Result {
        checkType(type, kind)
        if (bytes.isEmpty()) {
            throw IllegalArgumentException("File ഒഴിഞ്ഞതാണ് / File is empty.")
        }
        if (bytes.size > MAX_BYTES) {
            throw IllegalArgumentException(
                "File 5 MB-ൽ കൂടുതലാണ് / Over the 5 MB free limit. ചെറിയ file തിരഞ്ഞെടുക്കൂ."
            )
        }
        val base64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
        val chunks = base64.chunked(CHUNK_CHARS)
        val db = FirebaseFirestore.getInstance()
        val meta = mutableMapOf<String, Any>(
            "uid" to uid,
            "name" to name.take(200),
            "type" to type,
            "size" to bytes.size,
            "chunkCount" to chunks.size,
            "context" to kind,
            "createdAt" to FieldValue.serverTimestamp()
        )
        if (kind == "story") {
            meta["closeOnly"] = false
            meta["audience"] = emptyList<String>()
        }
        onProgress(0)
        val metaRef = db.collection("uploads").add(meta).await()
        try {
            chunks.forEachIndexed { i, data ->
                metaRef.collection("chunks")
                    .document(i.toString().padStart(2, '0'))
                    .set(mapOf("index" to i, "data" to data))
                    .await()
                onProgress(((i + 1) * 100) / chunks.size)
            }
        } catch (e: Exception) {
            // Best-effort cleanup so a failed upload leaves no orphan chunks.
            runCatching {
                chunks.indices.forEach { i ->
                    metaRef.collection("chunks")
                        .document(i.toString().padStart(2, '0')).delete().await()
                }
                metaRef.delete().await()
            }
            throw e
        }
        return Result("firestore-upload:${metaRef.id}", name.take(200), type, bytes.size)
    }

    private fun checkType(type: String, kind: String) {
        val ok = when (kind) {
            "profile" -> type.startsWith("audio/") ||
                (type.startsWith("image/") && type != "image/svg+xml")
            "feed" -> type.startsWith("image/") && type != "image/svg+xml"
            else -> (type.startsWith("image/") || type.startsWith("video/")) &&
                type != "image/svg+xml"
        }
        if (!ok) {
            throw IllegalArgumentException(
                when (kind) {
                    "profile" -> "Audio/image file തിരഞ്ഞെടുക്കൂ / Choose an audio or image file."
                    "feed" -> "Feed photo image ആയിരിക്കണം / Feed photo must be an image."
                    else -> "Story photo/video ആയിരിക്കണം / Story must be a photo or video."
                }
            )
        }
    }
}
