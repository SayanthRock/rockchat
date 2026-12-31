package com.sayanthrock.rockchat.data

import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import kotlinx.coroutines.tasks.await

/**
 * Close-friends privacy (web parity): a close-only story/highlight/
 * upload document never carries the audience list — any viewer who
 * could read the doc could read the whole close-friends list from it.
 * Each viewer gets one audienceGrants/{kind}_{docId}_{viewerUid} doc
 * that only that viewer and the owner can read (firestore.rules), and
 * the document itself carries only audienceCount. Legacy docs that
 * still carry the list are migrated by the owner's app on load.
 */
object AudienceGrants {
    /** Viewers for a close-only doc: deduped, owner excluded, capped. */
    fun viewers(closeOnly: Boolean, audience: List<String>, selfUid: String): List<String> =
        if (!closeOnly) emptyList()
        else audience.filter { it.isNotBlank() && it != selfUid }.distinct().take(500)

    private fun grantRef(
        db: FirebaseFirestore, kind: String, docId: String, viewerUid: String
    ): DocumentReference =
        db.collection("audienceGrants").document("${kind}_${docId}_$viewerUid")

    private fun grantData(
        kind: String, docId: String, ownerUid: String, viewerUid: String
    ): Map<String, Any> = mapOf(
        "kind" to kind,
        "docId" to docId,
        "ownerUid" to ownerUid,
        "viewerUid" to viewerUid,
        "createdAt" to FieldValue.serverTimestamp()
    )

    suspend fun writeGrants(
        kind: String, docId: String, ownerUid: String, viewers: List<String>
    ) {
        val db = FirebaseFirestore.getInstance()
        viewers.chunked(400).forEach { chunk ->
            val batch = db.batch()
            chunk.forEach { viewerUid ->
                batch.set(grantRef(db, kind, docId, viewerUid),
                    grantData(kind, docId, ownerUid, viewerUid))
            }
            batch.commit().await()
        }
    }

    /** Create the document and its per-viewer grants together (first
     *  batch carries the doc + up to 399 grants; any rest follow). */
    suspend fun createWithGrants(
        kind: String,
        collection: String,
        data: Map<String, Any>,
        ownerUid: String,
        viewers: List<String>
    ): DocumentReference {
        val db = FirebaseFirestore.getInstance()
        val ref = db.collection(collection).document()
        val batch = db.batch()
        batch.set(ref, data)
        viewers.take(399).forEach { viewerUid ->
            batch.set(grantRef(db, kind, ref.id, viewerUid),
                grantData(kind, ref.id, ownerUid, viewerUid))
        }
        batch.commit().await()
        if (viewers.size > 399) {
            writeGrants(kind, ref.id, ownerUid, viewers.drop(399))
        }
        return ref
    }

    /** Owner-only: who may see this doc (for Highlight copying). */
    suspend fun viewersOf(kind: String, docId: String, ownerUid: String): List<String> {
        val snap = FirebaseFirestore.getInstance().collection("audienceGrants")
            .whereEqualTo("ownerUid", ownerUid)
            .whereEqualTo("kind", kind)
            .whereEqualTo("docId", docId)
            .limit(500).get().await()
        return snap.documents.mapNotNull { it.getString("viewerUid") }
            .filter { it.isNotBlank() }
    }

    suspend fun deleteGrants(kind: String, docId: String, ownerUid: String) {
        runCatching {
            val db = FirebaseFirestore.getInstance()
            val snap = db.collection("audienceGrants")
                .whereEqualTo("ownerUid", ownerUid)
                .whereEqualTo("kind", kind)
                .whereEqualTo("docId", docId)
                .limit(500).get().await()
            snap.documents.chunked(400).forEach { chunk ->
                val batch = db.batch()
                chunk.forEach { batch.delete(it.reference) }
                batch.commit().await()
            }
        }
    }

    /** Migrate one legacy document that still stores the audience
     *  list: create the per-viewer grants and delete the list in the
     *  same batch, and do the same for its story-media upload. */
    suspend fun migrateLegacy(
        kind: String,
        collection: String,
        id: String,
        ownerUid: String,
        legacyAudience: List<String>,
        closeOnly: Boolean,
        mediaUrl: String = ""
    ) {
        val db = FirebaseFirestore.getInstance()
        val viewers = viewers(closeOnly, legacyAudience, ownerUid)
        val batch = db.batch()
        viewers.take(398).forEach { viewerUid ->
            batch.set(grantRef(db, kind, id, viewerUid),
                grantData(kind, id, ownerUid, viewerUid))
        }
        batch.update(
            db.collection(collection).document(id),
            mapOf<String, Any>(
                "audience" to FieldValue.delete(),
                "audienceCount" to legacyAudience.size
            )
        )
        batch.commit().await()
        if (viewers.size > 398) {
            writeGrants(kind, id, ownerUid, viewers.drop(398))
        }
        val uploadId = mediaUrl.removePrefix("firestore-upload:")
        if (uploadId.isNotBlank() && uploadId != mediaUrl) {
            runCatching {
                val snap = db.collection("uploads").document(uploadId).get().await()
                val audience = (snap.get("audience") as? List<*>)
                    ?.filterIsInstance<String>() ?: emptyList()
                if (snap.getString("uid") == ownerUid && audience.isNotEmpty()) {
                    migrateLegacy(
                        "upload", "uploads", uploadId, ownerUid, audience,
                        snap.getBoolean("closeOnly") ?: false
                    )
                }
            }
        }
    }
}
