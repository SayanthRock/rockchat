package com.sayanthrock.rockchat.ui

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.firebase.Timestamp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import com.sayanthrock.rockchat.data.Room
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlinx.coroutines.tasks.await

/**
 * Native parity with the website (web Recent media hub + bulk chat actions).
 *
 * Recent media is a catch-up list of media RECEIVED in chats, deliberately
 * not a gallery/archive, with the same rules as components/RecentMedia.tsx:
 * - media the user sent never appears;
 * - disappearing media never appears — view-once, Zaps and any message
 *   carrying an expiry (expiresAtMs) are excluded before anything about
 *   them (name, caption, thumbnail) is rendered;
 * - deleted-for-me / deleted-for-everyone, blocked-sender, archived-chat
 *   and Saved Messages media never appears (a bulk/single clear marks
 *   messages deletedFor me, so cleared chats are covered by that check);
 * - only rooms the user is a member of (plus the signed-in Lobby) are
 *   read — discoverable groups/channels not joined are not scanned;
 * - bounded reads, only when opened (no listener): the 25 most recently
 *   active chats, the newest 30 messages in each, last 30 days only,
 *   at most 60 items shown.
 * Captions are never read or shown: 1-1 DM captions are end-to-end
 * encrypted. No Firestore rules change: this reads the same room messages
 * and upload chunks the user could already read by opening those chats.
 */

/** Per-chat preference (users/{uid}/chatPrefs/{roomId}), shared with web. */
data class ChatPref(
    val archived: Boolean = false,
    val muted: Boolean = false,
    val pinned: Boolean = false
)

data class RecentMediaItem(
    val key: String,
    val roomId: String,
    val roomTitle: String,
    val senderName: String,
    val name: String,
    val url: String,
    val type: String,
    val size: Long,
    val atMs: Long
)

private const val RECENT_MAX_ROOMS = 25
private const val RECENT_PER_ROOM = 30
private const val RECENT_MAX_ITEMS = 60
private const val RECENT_WINDOW_MS = 30L * 24 * 3600 * 1000

/** Rooms the hub may scan: my rooms (not Saved, not archived) + Lobby. */
fun recentMediaRooms(rooms: List<Room>, archivedIds: Set<String>): List<Room> {
    val mine = rooms.filter { it.type != "saved" && it.id !in archivedIds }
    return if (mine.any { it.id == "lobby" }) mine
    else mine + Room(
        id = "lobby", type = "lobby", title = "Lobby",
        lastAtMillis = System.currentTimeMillis()
    )
}

private fun recentKindLabel(type: String): String = when {
    type.startsWith("image/") -> "Photo"
    type.startsWith("video/") -> "Video"
    else -> "File"
}

private fun fmtArrival(atMs: Long): String {
    val fmt = SimpleDateFormat("d MMM, hh:mm a", Locale.ENGLISH)
    fmt.timeZone = TimeZone.getTimeZone("Asia/Kolkata")
    return fmt.format(Date(minOf(atMs, System.currentTimeMillis()))) + " IST"
}

private suspend fun loadRecentMedia(
    uid: String,
    rooms: List<Room>,
    titles: Map<String, String>
): Pair<List<RecentMediaItem>, Boolean> {
    val db = FirebaseFirestore.getInstance()
    val blocked: Set<String> = runCatching {
        val doc = db.collection("users").document(uid)
            .collection("private").document("profile").get().await()
        (doc.get("blocked") as? List<*>)?.filterIsInstance<String>()?.toSet()
            ?: emptySet()
    }.getOrDefault(emptySet())
    val now = System.currentTimeMillis()
    val sinceMs = now - RECENT_WINDOW_MS
    val scan = rooms
        .filter { it.type != "saved" && (it.id == "lobby" || it.lastAtMillis >= sinceMs) }
        .sortedByDescending { it.lastAtMillis }
        .take(RECENT_MAX_ROOMS)
    var failures = 0
    val found = mutableListOf<RecentMediaItem>()
    for (room in scan) {
        val snap = runCatching {
            db.collection("rooms").document(room.id).collection("messages")
                .whereGreaterThanOrEqualTo("createdAt", Timestamp(Date(sinceMs)))
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(RECENT_PER_ROOM.toLong())
                .get().await()
        }.getOrElse { failures++; null } ?: continue
        for (doc in snap.documents) {
            @Suppress("UNCHECKED_CAST")
            val att = doc.get("attachment") as? Map<String, Any?> ?: continue
            val url = att["url"] as? String ?: ""
            val type = att["type"] as? String ?: ""
            // Exclusions first: nothing about excluded media is rendered.
            if (url.isBlank() || type.isBlank() || att["sticker"] == true) continue
            val senderId = doc.getString("senderId") ?: ""
            if (senderId.isBlank() || senderId == uid) continue // sent by me
            if (doc.getBoolean("viewOnce") == true) continue // disappearing
            if (doc.getBoolean("zap") == true) continue
            if ((doc.getLong("expiresAtMs") ?: 0L) > 0L) continue
            if (doc.getBoolean("deletedEveryone") == true) continue
            val deletedFor = (doc.get("deletedFor") as? List<*>)
                ?.filterIsInstance<String>() ?: emptyList()
            if (uid in deletedFor) continue // deleted / cleared for me
            if (senderId in blocked) continue
            val atMs = doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L
            if (atMs <= 0L || atMs < sinceMs) continue
            val isMedia = type.startsWith("image/") || type.startsWith("video/") ||
                type == "application/pdf" || type == "text/plain" ||
                type == "application/zip" || type == "application/x-zip-compressed"
            if (!isMedia) continue // voice/audio, stickers, polls, location stay out
            val rawSender = (doc.getString("senderName") ?: "").trim()
            found += RecentMediaItem(
                key = "${room.id}:${doc.id}",
                roomId = room.id,
                roomTitle = titles[room.id]?.takeIf { it.isNotBlank() } ?: "Chat",
                senderName = if (rawSender.isBlank() || rawSender.contains("@"))
                    "Member" else rawSender.take(60),
                name = ((att["name"] as? String)?.takeIf { it.isNotBlank() }
                    ?: recentKindLabel(type)).take(120),
                url = url,
                type = type,
                size = (att["size"] as? Number)?.toLong() ?: 0L,
                atMs = atMs
            )
        }
    }
    val items = found.sortedByDescending { it.atMs }.take(RECENT_MAX_ITEMS)
    val partial = failures > 0 && failures < scan.size
    if (scan.isNotEmpty() && failures == scan.size) {
        throw IllegalStateException("Recent media could not load — please retry.")
    }
    return items to partial
}

@Composable
fun RecentMediaDialog(
    uid: String,
    rooms: List<Room>,
    titles: Map<String, String>,
    onClose: () -> Unit,
    onOpenChat: (String) -> Unit
) {
    val context = LocalContext.current
    var items by remember { mutableStateOf<List<RecentMediaItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var partial by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf<RecentMediaItem?>(null) }
    var refreshKey by remember { mutableStateOf(0) }
    // Snapshot the inputs at open time: the hub is a catch-up list, not a
    // live listener, and room-list churn behind it must not reload it.
    val roomsSnapshot = remember { rooms }
    val titlesSnapshot = remember { titles }

    LaunchedEffect(refreshKey, uid) {
        loading = true
        error = null
        partial = false
        runCatching { loadRecentMedia(uid, roomsSnapshot, titlesSnapshot) }
            .onSuccess { (loaded, wasPartial) ->
                items = loaded
                partial = wasPartial
            }
            .onFailure { error = it.message ?: "Recent media load ആയില്ല — വീണ്ടും ശ്രമിക്കൂ." }
        loading = false
    }

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("🖼️ Recent media · വന്ന media") },
        text = {
            Column {
                Text(
                    "കഴിഞ്ഞ 30 ദിവസം നിങ്ങൾക്ക് വന്ന photo, video, file മാത്രം. " +
                        "നിങ്ങൾ അയച്ചതും view-once, Zap, disappearing media-യും " +
                        "ഇവിടെ വരില്ല. / Photos, videos and files received in " +
                        "the last 30 days.",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
                Spacer(Modifier.height(8.dp))
                if (loading) {
                    Text("Recent media നോക്കുന്നു… / Loading recent media…")
                } else if (error != null) {
                    Text(error!!, color = MaterialTheme.colorScheme.error)
                } else if (items.isEmpty()) {
                    Text(
                        "അടുത്തിടെ വന്ന media ഒന്നുമില്ല. / No recent received media.",
                        color = RockMuted
                    )
                } else {
                    if (partial) {
                        Text(
                            "ചില chats load ആയില്ല — കിട്ടിയത് കാണിക്കുന്നു. / " +
                                "Some chats could not load.",
                            color = RockMuted,
                            style = MaterialTheme.typography.bodySmall
                        )
                        Spacer(Modifier.height(6.dp))
                    }
                    LazyColumn(
                        Modifier.fillMaxWidth().heightIn(max = 420.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        items(items, key = { it.key }) { item ->
                            Row(
                                Modifier.fillMaxWidth()
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(RockCard)
                                    .clickable { selected = item }
                                    .padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                if (item.type.startsWith("image/")) {
                                    RemoteImage(
                                        item.url,
                                        Modifier.size(54.dp)
                                            .clip(RoundedCornerShape(12.dp))
                                    )
                                } else {
                                    Box(
                                        Modifier.size(54.dp)
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(RockCard),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Text(
                                            if (item.type.startsWith("video/"))
                                                "🎬" else "📄",
                                            fontSize = 22.sp
                                        )
                                    }
                                }
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        item.name, fontWeight = FontWeight.Bold,
                                        maxLines = 1, overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        "${item.roomTitle} · ${item.senderName}",
                                        color = RockMuted, maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                    Text(
                                        fmtArrival(item.atMs) +
                                            if (item.size > 0)
                                                " · %.2f MB".format(
                                                    item.size / 1024.0 / 1024.0
                                                )
                                            else "",
                                        color = RockMuted,
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                }
                            }
                        }
                    }
                }
                Spacer(Modifier.height(8.dp))
                Text(
                    "ഏറ്റവും പുതിയ 25 chats-ലെ അവസാന messages മാത്രമാണ് " +
                        "നോക്കുന്നത് — ഇത് storage/gallery അല്ല.",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
            }
        },
        confirmButton = {
            TextButton(onClick = { refreshKey++ }, enabled = !loading) {
                Text("🔄 വീണ്ടും / Refresh")
            }
        },
        dismissButton = {
            TextButton(onClick = onClose) { Text("അടയ്ക്കൂ / Close") }
        }
    )

    selected?.let { item ->
        AlertDialog(
            onDismissRequest = { selected = null },
            title = { Text("${recentKindLabel(item.type)}: ${item.name}") },
            text = {
                Column {
                    if (item.type.startsWith("image/")) {
                        RemoteImage(
                            item.url,
                            Modifier.fillMaxWidth().heightIn(max = 320.dp)
                                .clip(RoundedCornerShape(16.dp))
                        )
                        Spacer(Modifier.height(10.dp))
                    } else {
                        Text(
                            if (item.type.startsWith("video/")) "🎬" else "📄",
                            fontSize = 40.sp
                        )
                        Spacer(Modifier.height(6.dp))
                    }
                    Text(
                        "${item.roomTitle} · ${item.senderName}",
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        fmtArrival(item.atMs) +
                            if (item.size > 0)
                                " · %.2f MB".format(item.size / 1024.0 / 1024.0)
                            else "",
                        color = RockMuted,
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            },
            confirmButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (item.url.startsWith("https://") ||
                        item.url.startsWith("http://")
                    ) {
                        OutlinedButton(onClick = {
                            runCatching {
                                context.startActivity(
                                    Intent(Intent.ACTION_VIEW, Uri.parse(item.url))
                                )
                            }
                        }) { Text("⬇️ Download / തുറക്കൂ") }
                    }
                    TextButton(onClick = { onOpenChat(item.roomId) }) {
                        Text("💬 Chat തുറക്കൂ / Open chat")
                    }
                }
            },
            dismissButton = {
                TextButton(onClick = { selected = null }) {
                    Text("അടയ്ക്കൂ / Close")
                }
            }
        )
    }
}

/**
 * Bulk archive/mute: same per-user chatPrefs as the single-chat options on
 * web, written for every selected chat in batches of 400.
 */
suspend fun bulkSetChatPref(
    uid: String, roomIds: List<String>, field: String, value: Boolean
): Result<Unit> = runCatching {
    require(field == "archived" || field == "muted")
    val db = FirebaseFirestore.getInstance()
    for (chunk in roomIds.chunked(400)) {
        val batch = db.batch()
        chunk.forEach { roomId ->
            batch.set(
                db.collection("users").document(uid)
                    .collection("chatPrefs").document(roomId),
                mapOf(field to value), SetOptions.merge()
            )
        }
        batch.commit().await()
    }
    Unit
}

/**
 * Bulk delete: same "clear chat for me only" as web — every message in
 * each selected chat is marked deletedFor me. Other people keep their
 * copy. Only call after the confirmation dialog.
 */
suspend fun bulkDeleteChatsForMe(
    uid: String, roomIds: List<String>
): Result<Unit> = runCatching {
    val db = FirebaseFirestore.getInstance()
    for (roomId in roomIds) {
        val snap = db.collection("rooms").document(roomId)
            .collection("messages").get().await()
        val docs = snap.documents.filter { doc ->
            val deletedFor = (doc.get("deletedFor") as? List<*>)
                ?.filterIsInstance<String>() ?: emptyList()
            uid !in deletedFor
        }
        for (chunk in docs.chunked(400)) {
            val batch = db.batch()
            chunk.forEach { doc ->
                batch.update(doc.reference, "deletedFor", FieldValue.arrayUnion(uid))
            }
            batch.commit().await()
        }
    }
    Unit
}
