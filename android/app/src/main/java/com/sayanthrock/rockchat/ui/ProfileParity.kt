package com.sayanthrock.rockchat.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import com.sayanthrock.rockchat.data.AudienceGrants
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.UserProfile
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import org.json.JSONArray
import org.json.JSONObject

/**
 * Native parity pieces (v3.3.0): verified badge display, large photo,
 * username QR, story highlights, saved posts, mute/block lists,
 * deactivate/reactivate, own-data export, privacy-safe profile views.
 * Privacy: email/Gmail is never read for display here and never exported;
 * private lists are read only for the signed-in owner.
 */

/** Admin-granted verified badge. There is no self-verify path anywhere:
 *  Firestore rules let only an admin write users/{uid}.verified. */
@Composable
fun VerifiedBadge() {
    Box(
        Modifier.size(20.dp).clip(CircleShape).background(RockAccent),
        contentAlignment = Alignment.Center
    ) {
        Text("✓", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
fun NameWithBadge(
    name: String, verified: Boolean,
    style: androidx.compose.ui.text.TextStyle? = null,
    modifier: Modifier = Modifier
) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Text(
            name,
            style = style ?: MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false)
        )
        if (verified) {
            Spacer(Modifier.size(6.dp))
            VerifiedBadge()
        }
    }
}

/** Tap a profile/cover photo -> large photo dialog. */
@Composable
fun LargePhotoDialog(url: String, title: String, onClose: () -> Unit) {
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(Logic.safePublicName(title)) },
        text = {
            RemoteImage(
                url,
                Modifier.fillMaxWidth().height(380.dp).clip(RoundedCornerShape(18.dp))
            )
        },
        confirmButton = {
            TextButton(onClick = onClose) { Text("അടയ്ക്കൂ") }
        }
    )
}

/**
 * Profile view count: the counter on the public doc is incremented (+1)
 * in the same batch that stamps users/{target}/profileViews/{me}.seenAt.
 * Firestore rules require that pairing and a 24h gap since the last stamp,
 * so a modified client cannot loop the counter. Repeat views are also
 * deduped on this device per day. Honest limits: the viewer doc means the
 * profile owner could read who viewed (rules allow owner read; no UI shows
 * a viewer list), and a view <24h after yesterday's counted view is denied
 * until the 24h gap passes.
 */
fun recordProfileView(context: Context, myUid: String, targetUid: String) {
    if (myUid.isBlank() || targetUid.isBlank() || myUid == targetUid) return
    val prefs = context.getSharedPreferences("profile_views", Context.MODE_PRIVATE)
    val today = System.currentTimeMillis() / 86_400_000L
    if (!Logic.shouldCountProfileView(prefs.getLong(targetUid, -1L), today)) return
    val db = FirebaseFirestore.getInstance()
    val targetRef = db.collection("users").document(targetUid)
    val batch = db.batch()
    batch.set(
        targetRef.collection("profileViews").document(myUid),
        mapOf(
            "viewerId" to myUid,
            "seenAt" to FieldValue.serverTimestamp()
        )
    )
    batch.update(targetRef, "profileViewsCount", FieldValue.increment(1))
    batch.commit()
        .addOnSuccessListener {
            prefs.edit().putLong(targetUid, today).apply()
        }
    // On failure (e.g. new rules not published yet, or <24h since the last
    // counted view) nothing is stored, so a later view can still count.
}

private fun qrBitmap(text: String, sizePx: Int = 512): Bitmap? = runCatching {
    val matrix = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, sizePx, sizePx)
    val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
    for (x in 0 until sizePx) {
        for (y in 0 until sizePx) {
            bmp.setPixel(x, y, if (matrix[x, y]) AndroidColor.BLACK else AndroidColor.WHITE)
        }
    }
    bmp
}.getOrNull()

/** Username QR (real ZXing QR of the invite link) + copy/share. */
@Composable
fun UsernameQrCard(me: UserProfile) {
    val context = LocalContext.current
    var note by remember { mutableStateOf<String?>(null) }
    val link = inviteLink(me)
    val qr = remember(link) { qrBitmap(link) }
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text("എന്റെ QR 📷", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            if (me.username.isNotBlank()) {
                Text("@${Logic.safePublicUsername(me.username)}", color = RockAccent)
            } else {
                Text(
                    "Username set ചെയ്താൽ QR-ൽ അതും വരും. ഇപ്പോൾ invite link ആണ്.",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
            }
            if (qr != null) {
                Box(
                    Modifier.clip(RoundedCornerShape(16.dp)).background(Color.White)
                        .padding(12.dp)
                ) {
                    Image(
                        qr.asImageBitmap(), contentDescription = "Username QR",
                        modifier = Modifier.size(200.dp)
                    )
                }
            }
            Text(link, color = RockMuted, style = MaterialTheme.typography.bodySmall)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = {
                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE)
                        as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText("ROCK CHAT username", link))
                    note = "Link copy ആയി ✅"
                }, shape = RoundedCornerShape(14.dp)) { Text("Copy") }
                OutlinedButton(onClick = {
                    val share = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_TEXT, "ROCK CHAT-ൽ എന്നെ കണ്ടെത്തൂ: $link")
                    }
                    runCatching {
                        context.startActivity(Intent.createChooser(share, "QR link share ചെയ്യൂ"))
                    }.onFailure { note = "Share തുറക്കാൻ പറ്റിയില്ല." }
                }, shape = RoundedCornerShape(14.dp)) { Text("Share") }
            }
            note?.let { Text(it, color = RockMuted, style = MaterialTheme.typography.bodySmall) }
        }
    }
}

private data class HighlightItem(
    val id: String, val title: String, val text: String,
    val mediaUrl: String, val atMillis: Long
)

/** One of my own stories (statuses), including expired/archived ones. */
private data class ArchivedStory(
    val id: String, val text: String, val mediaUrl: String,
    val closeOnly: Boolean, val audience: List<String>,
    val atMillis: Long, val expiresAtMillis: Long
)

/** Story highlights from the shared highlights collection. Public profile
 *  shows only non-close-friends highlights; the owner sees and manages all
 *  of their own, and can add one (also from an own story in Stories). */
@Composable
fun HighlightsSection(me: UserProfile, uid: String, isOwn: Boolean) {
    val scope = rememberCoroutineScope()
    var items by remember(uid) { mutableStateOf<List<HighlightItem>>(emptyList()) }
    var error by remember(uid) { mutableStateOf<String?>(null) }
    var title by remember { mutableStateOf("") }
    var text by remember { mutableStateOf("") }
    var viewing by remember { mutableStateOf<HighlightItem?>(null) }
    var reload by remember { mutableStateOf(0) }
    var note by remember { mutableStateOf<String?>(null) }
    // Highlight picker: my saved/archived stories (owner only).
    var myStories by remember(uid) { mutableStateOf<List<ArchivedStory>>(emptyList()) }
    var storiesLoaded by remember(uid) { mutableStateOf(false) }
    var addingStoryId by remember { mutableStateOf<String?>(null) }
    var itemsLoaded by remember(uid) { mutableStateOf(false) }

    LaunchedEffect(uid, reload) {
        try {
            val db = FirebaseFirestore.getInstance()
            var query = db.collection("highlights").whereEqualTo("uid", uid)
            if (!isOwn) query = query.whereEqualTo("closeOnly", false)
            val snap = query.limit(50).get().await()
            fun itemOf(
                it: com.google.firebase.firestore.DocumentSnapshot
            ) = HighlightItem(
                it.id,
                it.getString("title") ?: "Highlight",
                it.getString("text") ?: "",
                it.getString("mediaUrl") ?: "",
                it.getTimestamp("createdAt")?.toDate()?.time ?: 0L
            )
            val loaded = snap.documents.map { itemOf(it) }.toMutableList()
            if (isOwn) {
                // Owner migration: my legacy highlights still carrying
                // the audience list get per-viewer grants and the list
                // is deleted, so viewers cannot read the whole
                // close-friends list any more.
                snap.documents.forEach { d ->
                    val legacy = (d.get("audience") as? List<*>)
                        ?.filterIsInstance<String>() ?: emptyList()
                    if (legacy.isNotEmpty()) {
                        scope.launch {
                            runCatching {
                                AudienceGrants.migrateLegacy(
                                    "highlight", "highlights", d.id, me.uid,
                                    legacy,
                                    d.getBoolean("closeOnly") ?: false,
                                    d.getString("mediaUrl") ?: ""
                                )
                            }
                        }
                    }
                }
            } else {
                // Close-friends highlights shared with me arrive via my
                // per-viewer grants (no audience list on the doc).
                runCatching {
                    val grants = db.collection("audienceGrants")
                        .whereEqualTo("viewerUid", me.uid)
                        .whereEqualTo("kind", "highlight")
                        .limit(100).get().await()
                    grants.documents
                        .mapNotNull { it.getString("docId") }
                        .filter { it.isNotBlank() }.distinct().take(50)
                        .forEach { id ->
                            val d = db.collection("highlights")
                                .document(id).get().await()
                            if (d.exists() && d.getString("uid") == uid &&
                                loaded.none { it.id == id }
                            ) {
                                loaded += itemOf(d)
                            }
                        }
                }
            }
            items = loaded.sortedByDescending { it.atMillis }
        } catch (e: Exception) {
            error = e.message
        }
        itemsLoaded = true
    }

    // My own stories for the picker, expired/archived included (no
    // expiresAt filter; rules let the owner read their own statuses).
    LaunchedEffect(me.uid, isOwn) {
        if (!isOwn) return@LaunchedEffect
        try {
            val snap = FirebaseFirestore.getInstance().collection("statuses")
                .whereEqualTo("uid", me.uid).limit(100).get().await()
            // Owner migration for legacy stories (see highlights above).
            snap.documents.forEach { d ->
                val legacy = (d.get("audience") as? List<*>)
                    ?.filterIsInstance<String>() ?: emptyList()
                if (legacy.isNotEmpty()) {
                    scope.launch {
                        runCatching {
                            AudienceGrants.migrateLegacy(
                                "status", "statuses", d.id, me.uid, legacy,
                                d.getBoolean("closeOnly") ?: false,
                                d.getString("mediaUrl") ?: ""
                            )
                        }
                    }
                }
            }
            myStories = snap.documents.map {
                ArchivedStory(
                    it.id,
                    it.getString("text") ?: "",
                    it.getString("mediaUrl") ?: "",
                    it.getBoolean("closeOnly") ?: false,
                    (it.get("audience") as? List<*>)
                        ?.filterIsInstance<String>() ?: emptyList(),
                    it.getTimestamp("createdAt")?.toDate()?.time ?: 0L,
                    it.getTimestamp("expiresAt")?.toDate()?.time ?: 0L
                )
            }.sortedByDescending { it.atMillis }
        } catch (e: Exception) {
            error = e.message
        }
        storiesLoaded = true
    }

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Highlights ⭐", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            if (items.isEmpty()) {
                Text(
                    if (isOwn) "Highlights ഇല്ല. Story-യിൽ നിന്നോ താഴെ നിന്നോ ചേർക്കൂ."
                    else "Highlights ഇല്ല.",
                    color = RockMuted
                )
            }
            Row(
                Modifier.fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                items.forEach { h ->
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        // Fixed width: a long title must ellipsize inside its
                        // own column, not stretch the row / push others out.
                        modifier = Modifier.width(80.dp).clickable { viewing = h }
                    ) {
                        Box(
                            Modifier.size(68.dp).clip(CircleShape)
                                .background(RockAccent),
                            contentAlignment = Alignment.Center
                        ) {
                            if (h.mediaUrl.isNotBlank()) {
                                RemoteImage(
                                    h.mediaUrl, Modifier.fillMaxSize()
                                )
                            } else {
                                Text("⭐", fontSize = 24.sp)
                            }
                        }
                        Spacer(Modifier.height(4.dp))
                        Text(
                            h.title, fontWeight = FontWeight.Bold,
                            maxLines = 1, fontSize = 12.sp,
                            overflow = androidx.compose.ui.text.style
                                .TextOverflow.Ellipsis,
                            textAlign = androidx.compose.ui.text.style
                                .TextAlign.Center,
                            modifier = Modifier.fillMaxWidth()
                        )
                        if (isOwn) {
                            TextButton(onClick = {
                                scope.launch {
                                    runCatching {
                                        FirebaseFirestore.getInstance()
                                            .collection("highlights")
                                            .document(h.id).delete().await()
                                        AudienceGrants.deleteGrants(
                                            "highlight", h.id, me.uid
                                        )
                                    }.onSuccess { reload++ }
                                        .onFailure { error = it.message }
                                }
                            }) { Text("Delete", fontSize = 11.sp) }
                        }
                    }
                }
            }
            if (isOwn) {
                Text(
                    "Saved/archived story-യിൽ നിന്ന് Highlight തിരഞ്ഞെടുക്കൂ ⭐",
                    fontWeight = FontWeight.Bold
                )
                if (!storiesLoaded) {
                    Text("Stories load ചെയ്യുന്നു…", color = RockMuted)
                } else if (myStories.isEmpty()) {
                    Text(
                        "Saved/archived story ഇല്ല — ആദ്യം ഒരു story ഇടൂ, " +
                            "എന്നിട്ട് ഇവിടെ നിന്ന് Highlight-ലേക്ക് തിരഞ്ഞെടുക്കാം / " +
                            "No saved stories yet — post a story first, then " +
                            "pick it here for Highlights.",
                        color = RockMuted
                    )
                } else {
                    Text(
                        "Story tap ചെയ്താൽ Highlight ആകും.",
                        color = RockMuted,
                        style = MaterialTheme.typography.bodySmall
                    )
                    myStories.forEach { story ->
                        val already = items.any {
                            it.mediaUrl == story.mediaUrl &&
                                it.text == story.text.take(300)
                        }
                        Row(
                            Modifier.fillMaxWidth()
                                .clickable {
                                    if (addingStoryId != null) return@clickable
                                    if (!itemsLoaded) {
                                        note = "Highlights load ചെയ്യുന്നു… " +
                                            "ഒരു നിമിഷം കഴിഞ്ഞ് tap ചെയ്യൂ."
                                        return@clickable
                                    }
                                    if (already) {
                                        note = "ഈ story ഇതിനകം Highlights-ൽ " +
                                            "ഉണ്ട് / Already in your Highlights."
                                        return@clickable
                                    }
                                    addingStoryId = story.id
                                    error = null
                                    val newTitle = story.text.trim()
                                        .take(60).ifBlank { "Highlight" }
                                    val newText = story.text.take(300)
                                    scope.launch {
                                        runCatching {
                                            // Same fields as web saveHighlight;
                                            // mediaUrl only when present. The
                                            // story audience becomes per-viewer
                                            // grants, never a list on the doc.
                                            var viewers = if (story.closeOnly) {
                                                runCatching {
                                                    AudienceGrants.viewersOf(
                                                        "status", story.id,
                                                        me.uid
                                                    )
                                                }.getOrDefault(emptyList())
                                            } else {
                                                emptyList()
                                            }
                                            if (viewers.isEmpty() &&
                                                story.closeOnly
                                            ) {
                                                viewers = AudienceGrants.viewers(
                                                    true, story.audience, me.uid
                                                )
                                            }
                                            val data = mutableMapOf<String, Any>(
                                                "uid" to me.uid,
                                                "title" to newTitle,
                                                "text" to newText,
                                                "closeOnly" to story.closeOnly,
                                                "createdAt" to
                                                    FieldValue.serverTimestamp()
                                            )
                                            if (story.closeOnly) {
                                                data["audienceCount"] =
                                                    viewers.size
                                            } else {
                                                data["audience"] =
                                                    emptyList<String>()
                                            }
                                            if (story.mediaUrl.isNotBlank()) {
                                                data["mediaUrl"] = story.mediaUrl
                                            }
                                            if (viewers.isNotEmpty()) {
                                                AudienceGrants.createWithGrants(
                                                    "highlight", "highlights",
                                                    data, me.uid, viewers
                                                )
                                            } else {
                                                FirebaseFirestore.getInstance()
                                                    .collection("highlights")
                                                    .add(data).await()
                                            }
                                        }.onSuccess { ref ->
                                            items = listOf(
                                                HighlightItem(
                                                    ref.id, newTitle, newText,
                                                    story.mediaUrl,
                                                    System.currentTimeMillis()
                                                )
                                            ) + items
                                            note = "Highlight ചേർത്തു ⭐"
                                        }.onFailure {
                                            error = "Highlight save ആയില്ല: " +
                                                (it.message ?: "വീണ്ടും ശ്രമിക്കൂ.")
                                        }
                                        addingStoryId = null
                                    }
                                }
                                .padding(vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                if (story.mediaUrl.isNotBlank()) "🖼️" else "✍️",
                                fontSize = 20.sp
                            )
                            Spacer(Modifier.size(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(
                                    story.text.ifBlank { "Story" },
                                    fontWeight = FontWeight.Bold, maxLines = 1
                                )
                                val date = if (story.atMillis > 0) {
                                    SimpleDateFormat(
                                        "dd MMM yyyy, hh:mm a", Locale.US
                                    ).format(Date(story.atMillis))
                                } else ""
                                val archived = story.expiresAtMillis > 0 &&
                                    story.expiresAtMillis <
                                    System.currentTimeMillis()
                                Text(
                                    listOf(
                                        date,
                                        if (story.mediaUrl.isNotBlank())
                                            "Photo/video" else "Text",
                                        if (story.closeOnly)
                                            "💚 Close friends" else "",
                                        if (archived) "Archived" else "",
                                        if (already) "⭐ Highlight-ൽ ഉണ്ട്" else ""
                                    ).filter { it.isNotBlank() }
                                        .joinToString(" · "),
                                    color = RockMuted, maxLines = 1,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                            Text(
                                when {
                                    addingStoryId == story.id -> "…"
                                    already -> "⭐"
                                    else -> "➕"
                                }
                            )
                        }
                    }
                }
                OutlinedTextField(
                    title, { title = it }, label = { Text("Highlight title") },
                    modifier = Modifier.fillMaxWidth(), singleLine = true,
                    shape = RoundedCornerShape(16.dp)
                )
                OutlinedTextField(
                    text, { text = it }, label = { Text("Highlight text") },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp)
                )
                Button(
                    onClick = {
                        if (title.isBlank()) {
                            error = "Title എഴുതൂ."
                            return@Button
                        }
                        scope.launch {
                            val newTitle = title.trim().take(60)
                            val newText = text.trim().take(300)
                            runCatching {
                                FirebaseFirestore.getInstance().collection("highlights")
                                    .add(mapOf(
                                        "uid" to me.uid,
                                        "title" to newTitle,
                                        "text" to newText,
                                        "closeOnly" to false,
                                        "audience" to emptyList<String>(),
                                        "createdAt" to FieldValue.serverTimestamp()
                                    )).await()
                            }.onSuccess { ref ->
                                // Show it immediately (server timestamp may
                                // still be pending) and confirm to the user.
                                items = listOf(
                                    HighlightItem(
                                        ref.id, newTitle, newText, "",
                                        System.currentTimeMillis()
                                    )
                                ) + items
                                title = ""; text = ""; error = null
                                note = "Highlight ചേർത്തു ⭐"
                                reload++
                            }.onFailure {
                                error = "Highlight save ആയില്ല: " +
                                    (it.message ?: "വീണ്ടും ശ്രമിക്കൂ.")
                            }
                        }
                    },
                    shape = RoundedCornerShape(14.dp)
                ) { Text("Highlight ചേർക്കൂ") }
            }
            note?.let { Text(it, color = RockAccent) }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }

    viewing?.let { h ->
        AlertDialog(
            onDismissRequest = { viewing = null },
            title = {
                Text(
                    h.title, maxLines = 2,
                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                )
            },
            text = {
                Column(
                    Modifier.heightIn(max = 520.dp)
                        .verticalScroll(rememberScrollState())
                ) {
                    if (h.mediaUrl.isNotBlank()) {
                        RemoteImage(
                            h.mediaUrl,
                            Modifier.fillMaxWidth().height(300.dp)
                                .clip(RoundedCornerShape(18.dp))
                        )
                        Spacer(Modifier.height(10.dp))
                    }
                    Text(h.text.ifBlank { "⭐ Highlight" }, fontSize = 18.sp)
                    val hlIdx = items.indexOfFirst { it.id == h.id }
                    if (items.size > 1) {
                        Spacer(Modifier.height(12.dp))
                        Row(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            TextButton(
                                onClick = {
                                    items.getOrNull(hlIdx - 1)
                                        ?.let { viewing = it }
                                },
                                enabled = hlIdx > 0
                            ) { Text("⬅ മുമ്പത്തെ") }
                            Text(
                                "${hlIdx + 1} / ${items.size}",
                                color = RockMuted
                            )
                            TextButton(
                                onClick = {
                                    items.getOrNull(hlIdx + 1)
                                        ?.let { viewing = it }
                                },
                                enabled = hlIdx >= 0 &&
                                    hlIdx < items.lastIndex
                            ) { Text("അടുത്തത് ➡") }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { viewing = null }) { Text("അടയ്ക്കൂ") }
            }
        )
    }
}

private data class SavedPostItem(
    val id: String, val name: String, val text: String, val imageUrl: String
)

/** Posts the owner saved (private savedPosts list; only the owner sees it). */
@Composable
fun SavedPostsSection(me: UserProfile) {
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<SavedPostItem>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }

    LaunchedEffect(me.uid, reload) {
        try {
            val db = FirebaseFirestore.getInstance()
            val priv = db.collection("users").document(me.uid)
                .collection("private").document("profile").get().await()
            // Web snapshot maps + older native id strings.
            val ids = ((priv.get("savedPosts") as? List<*>) ?: emptyList<Any>())
                .mapNotNull { entry ->
                    when (entry) {
                        is String -> entry
                        is Map<*, *> -> entry["id"] as? String
                        else -> null
                    }
                }.distinct()
            val loaded = mutableListOf<SavedPostItem>()
            for (id in ids.take(50)) {
                val doc = db.collection("posts").document(id).get().await()
                if (doc.exists()) {
                    loaded.add(SavedPostItem(
                        doc.id,
                        Logic.safePublicName(doc.getString("name") ?: ""),
                        Logic.redactEmails(doc.getString("text") ?: ""),
                        doc.getString("imageUrl") ?: ""
                    ))
                }
            }
            items = loaded
        } catch (e: Exception) {
            error = e.message
        }
    }

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Saved posts 🔖", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            if (items.isEmpty()) {
                Text("Saved posts ഇല്ല. Feed-ൽ 🔖 tap ചെയ്ത് save ചെയ്യൂ.", color = RockMuted)
            }
            items.forEach { post ->
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(post.name, fontWeight = FontWeight.Bold)
                    if (post.text.isNotBlank()) Text(post.text)
                    if (post.imageUrl.isNotBlank()) {
                        RemoteImage(
                            post.imageUrl,
                            Modifier.fillMaxWidth().height(180.dp)
                                .clip(RoundedCornerShape(16.dp))
                        )
                    }
                    TextButton(onClick = {
                        scope.launch {
                            runCatching {
                                // Remove both saved shapes (string + map).
                                val ref = FirebaseFirestore.getInstance()
                                    .collection("users").document(me.uid)
                                    .collection("private").document("profile")
                                val current = (ref.get().await().get("savedPosts")
                                    as? List<*>) ?: emptyList<Any>()
                                val kept = current.filter { entry ->
                                    when (entry) {
                                        is String -> entry != post.id
                                        is Map<*, *> -> entry["id"] != post.id
                                        else -> true
                                    }
                                }
                                ref.set(
                                    mapOf("savedPosts" to kept), SetOptions.merge()
                                ).await()
                            }.onSuccess { reload++ }
                                .onFailure { error = it.message }
                        }
                    }) { Text("🔖 Unsave") }
                }
            }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }
}

private data class ListedUser(val uid: String, val name: String)

/** Owner-only mute/block lists with unmute/unblock. */
@Composable
fun MuteBlockListSection(me: UserProfile, onOpenProfile: (String) -> Unit = {}) {
    val scope = rememberCoroutineScope()
    var muted by remember { mutableStateOf<List<ListedUser>>(emptyList()) }
    var blocked by remember { mutableStateOf<List<ListedUser>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }

    LaunchedEffect(me.uid, reload) {
        try {
            val db = FirebaseFirestore.getInstance()
            val priv = db.collection("users").document(me.uid)
                .collection("private").document("profile").get().await()
            suspend fun names(field: String): List<ListedUser> {
                val ids = (priv.get(field) as? List<*>)
                    ?.filterIsInstance<String>() ?: emptyList()
                return ids.take(100).map { id ->
                    val doc = db.collection("users").document(id).get().await()
                    ListedUser(
                        id,
                        Logic.safePublicName(
                            doc.getString("displayName") ?: "",
                            doc.getString("username") ?: ""
                        )
                    )
                }
            }
            muted = (names("muted") + names("mutedUsers")).distinctBy { it.uid }
            blocked = names("blocked")
        } catch (e: Exception) {
            error = e.message
        }
    }

    fun remove(field: String, uid: String) {
        scope.launch {
            runCatching {
                FirebaseFirestore.getInstance().collection("users").document(me.uid)
                    .collection("private").document("profile")
                    .set(
                        // Unmute clears both the web and native fields.
                        if (field == "muted") mapOf(
                            "muted" to FieldValue.arrayRemove(uid),
                            "mutedUsers" to FieldValue.arrayRemove(uid)
                        ) else mapOf(field to FieldValue.arrayRemove(uid)),
                        SetOptions.merge()
                    ).await()
            }.onSuccess { reload++ }.onFailure { error = it.message }
        }
    }

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Mute / Block list 🔇", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(
                "Mute ചെയ്തവരുടെ posts/stories Feed-ലും Stories-ലും കാണില്ല. " +
                    "Block ചെയ്തവരുടേതും കാണില്ല.",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
            if (muted.isEmpty() && blocked.isEmpty()) {
                Text("Mute/block ചെയ്തവർ ആരും ഇല്ല.", color = RockMuted)
            }
            muted.forEach { user ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "🔇 ${user.name}", Modifier.weight(1f)
                            .clickable { onOpenProfile(user.uid) }
                    )
                    TextButton(onClick = { remove("muted", user.uid) }) { Text("Unmute") }
                }
            }
            blocked.forEach { user ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "🚫 ${user.name}", Modifier.weight(1f)
                            .clickable { onOpenProfile(user.uid) }
                    )
                    TextButton(onClick = { remove("blocked", user.uid) }) { Text("Unblock") }
                }
            }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }
}

/** Deactivate own account (reactivate from the gate screen on next open). */
@Composable
fun DeactivateCard(me: UserProfile) {
    val scope = rememberCoroutineScope()
    var confirm by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Account deactivate ⏸️", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(
                "Deactivate ചെയ്താൽ നിങ്ങളുടെ profile മറ്റുള്ളവർക്ക് കാണില്ല, " +
                    "app ഉപയോഗിക്കാനും പറ്റില്ല. വീണ്ടും തുറന്ന് reactivate ചെയ്താൽ " +
                    "എല്ലാം പഴയപോലെ വരും. Data delete ആകില്ല.",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
            OutlinedButton(
                onClick = { confirm = true }, shape = RoundedCornerShape(14.dp)
            ) { Text("Deactivate ചെയ്യൂ") }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }
    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text("Account deactivate ചെയ്യണോ?") },
            text = { Text("Profile മറയും. Reactivate ചെയ്താൽ തിരികെ വരും.") },
            confirmButton = {
                TextButton(onClick = {
                    confirm = false
                    scope.launch {
                        runCatching {
                            FirebaseFirestore.getInstance().collection("users")
                                .document(me.uid)
                                .set(
                                    mapOf(
                                        "deactivated" to true,
                                        "online" to false,
                                        "updatedAt" to FieldValue.serverTimestamp()
                                    ), SetOptions.merge()
                                ).await()
                        }.onFailure { error = it.message }
                    }
                }) { Text("Deactivate") }
            },
            dismissButton = {
                TextButton(onClick = { confirm = false }) { Text("Cancel") }
            }
        )
    }
}

/** Shown instead of the app while the account is deactivated. */
@Composable
fun ReactivateScreen(me: UserProfile, onSignOut: () -> Unit) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("⏸️", fontSize = 44.sp)
        Spacer(Modifier.height(12.dp))
        Text(
            "Account deactivated", style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold
        )
        Spacer(Modifier.height(8.dp))
        Text(
            "നിങ്ങളുടെ profile ഇപ്പോൾ മറ്റുള്ളവർക്ക് കാണില്ല. " +
                "Reactivate ചെയ്താൽ എല്ലാം പഴയപോലെ ഉപയോഗിക്കാം.",
            color = RockMuted
        )
        Spacer(Modifier.height(20.dp))
        Button(
            onClick = {
                if (busy) return@Button
                busy = true
                error = null
                scope.launch {
                    runCatching {
                        FirebaseFirestore.getInstance().collection("users")
                            .document(me.uid)
                            .set(
                                mapOf(
                                    "deactivated" to false,
                                    "online" to true,
                                    "updatedAt" to FieldValue.serverTimestamp()
                                ), SetOptions.merge()
                            ).await()
                    }.onFailure {
                        busy = false
                        error = it.message ?: "Reactivate ആയില്ല. വീണ്ടും ശ്രമിക്കൂ."
                    }
                }
            },
            enabled = !busy,
            modifier = Modifier.fillMaxWidth().height(54.dp),
            shape = RoundedCornerShape(18.dp)
        ) { Text(if (busy) "Reactivate ചെയ്യുന്നു…" else "Reactivate ചെയ്യൂ", fontWeight = FontWeight.Bold) }
        Spacer(Modifier.height(12.dp))
        OutlinedButton(
            onClick = onSignOut,
            modifier = Modifier.fillMaxWidth().height(52.dp),
            shape = RoundedCornerShape(18.dp)
        ) { Text("Log out") }
        error?.let {
            Spacer(Modifier.height(10.dp))
            Text(it, color = MaterialTheme.colorScheme.error)
        }
    }
}

/**
 * Download/share my own data as JSON: public profile, private lists
 * (following/closeFriends/muted/blocked/savedPosts), settings, my posts,
 * my stories and my notifications. Email/Gmail, FCM tokens and other
 * people's private data are never included.
 */
@Composable
fun DataExportCard(me: UserProfile) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<String?>(null) }
    var pendingJson by remember { mutableStateOf<String?>(null) }

    val saveLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/json")
    ) { uri ->
        val json = pendingJson
        if (uri != null && json != null) {
            runCatching {
                context.contentResolver.openOutputStream(uri)?.use {
                    it.write(json.toByteArray(Charsets.UTF_8))
                } ?: throw IllegalStateException("File തുറക്കാൻ പറ്റിയില്ല.")
            }.onSuccess { note = "Data file save ആയി ✅" }
                .onFailure { note = it.message ?: "Save ആയില്ല." }
        }
        pendingJson = null
    }

    suspend fun buildExport(): String {
        val db = FirebaseFirestore.getInstance()
        val root = JSONObject()
        root.put("app", "ROCK CHAT")
        root.put("exportedAtMillis", System.currentTimeMillis())
        val profile = JSONObject()
        profile.put("uid", me.uid)
        profile.put("displayName", Logic.safePublicName(me.displayName, me.username))
        profile.put("username", Logic.safePublicUsername(me.username))
        profile.put("bio", Logic.redactEmails(me.bio))
        profile.put("photoURL", me.photoURL)
        profile.put("coverURL", me.coverURL)
        profile.put("verified", me.verified)
        profile.put("deactivated", me.deactivated)
        profile.put("profileViewsCount", me.profileViewsCount)
        root.put("profile", profile)

        val priv = db.collection("users").document(me.uid)
            .collection("private").document("profile").get().await()
        val lists = JSONObject()
        for (field in listOf("following", "closeFriends", "muted", "mutedUsers", "blocked")) {
            val values = (priv.get(field) as? List<*>)
                ?.filterIsInstance<String>() ?: emptyList()
            lists.put(field, JSONArray(values))
        }
        // Saved posts may be snapshot maps (web) or id strings (native).
        lists.put(
            "savedPosts",
            JSONArray(
                ((priv.get("savedPosts") as? List<*>) ?: emptyList<Any>())
                    .mapNotNull { entry ->
                        when (entry) {
                            is String -> entry
                            is Map<*, *> -> entry["id"] as? String
                            else -> null
                        }
                    }.distinct()
            )
        )
        root.put("privateLists", lists)

        val settings = db.collection("user_settings").document(me.uid).get().await()
        val settingsJson = JSONObject()
        settingsJson.put("wallpaper", settings.getString("wallpaper") ?: "")
        root.put("settings", settingsJson)

        val posts = db.collection("posts").whereEqualTo("uid", me.uid)
            .limit(100).get().await()
        val postsJson = JSONArray()
        for (doc in posts.documents) {
            val item = JSONObject()
            item.put("id", doc.id)
            item.put("text", doc.getString("text") ?: "")
            item.put("imageUrl", doc.getString("imageUrl") ?: "")
            item.put("likes", ((doc.get("likes") as? List<*>)?.size ?: 0))
            item.put(
                "createdAtMillis",
                doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L
            )
            postsJson.put(item)
        }
        root.put("myPosts", postsJson)

        val stories = db.collection("statuses").whereEqualTo("uid", me.uid)
            .limit(100).get().await()
        val storiesJson = JSONArray()
        for (doc in stories.documents) {
            val item = JSONObject()
            item.put("id", doc.id)
            item.put("text", doc.getString("text") ?: "")
            item.put("mediaUrl", doc.getString("mediaUrl") ?: "")
            item.put("closeOnly", doc.getBoolean("closeOnly") ?: false)
            item.put(
                "createdAtMillis",
                doc.getTimestamp("createdAt")?.toDate()?.time ?: 0L
            )
            storiesJson.put(item)
        }
        root.put("myStories", storiesJson)

        val notifications = db.collection("notifications").document(me.uid)
            .collection("items").limit(100).get().await()
        val notifJson = JSONArray()
        for (doc in notifications.documents) {
            val item = JSONObject()
            item.put("type", doc.getString("type") ?: "")
            item.put("title", Logic.redactEmails(doc.getString("title") ?: ""))
            item.put("body", Logic.redactEmails(doc.getString("body") ?: ""))
            item.put("read", doc.getBoolean("read") ?: false)
            notifJson.put(item)
        }
        root.put("myNotifications", notifJson)
        return root.toString(2)
    }

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("എന്റെ data download ⬇️", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(
                "Profile, lists, settings, എന്റെ posts/stories/notifications " +
                    "JSON file ആയി കിട്ടും. Gmail-ഉം മറ്റുള്ളവരുടെ private " +
                    "data-യും ഇതിൽ ഇല്ല.",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = {
                        if (busy) return@Button
                        busy = true
                        note = null
                        scope.launch {
                            runCatching { buildExport() }
                                .onSuccess { json ->
                                    pendingJson = json
                                    saveLauncher.launch("rockchat-my-data.json")
                                }
                                .onFailure { note = it.message ?: "Export ആയില്ല." }
                            busy = false
                        }
                    },
                    enabled = !busy, shape = RoundedCornerShape(14.dp)
                ) { Text(if (busy) "തയ്യാറാക്കുന്നു…" else "⬇️ Download") }
                OutlinedButton(
                    onClick = {
                        if (busy) return@OutlinedButton
                        busy = true
                        note = null
                        scope.launch {
                            runCatching { buildExport() }
                                .onSuccess { json ->
                                    val share = Intent(Intent.ACTION_SEND).apply {
                                        type = "application/json"
                                        putExtra(Intent.EXTRA_SUBJECT, "ROCK CHAT my data")
                                        putExtra(Intent.EXTRA_TEXT, json)
                                    }
                                    runCatching {
                                        context.startActivity(
                                            Intent.createChooser(share, "Data share ചെയ്യൂ")
                                        )
                                    }.onFailure { note = "Share തുറക്കാൻ പറ്റിയില്ല." }
                                }
                                .onFailure { note = it.message ?: "Export ആയില്ല." }
                            busy = false
                        }
                    },
                    enabled = !busy, shape = RoundedCornerShape(14.dp)
                ) { Text("Share") }
            }
            note?.let { Text(it, color = RockMuted, style = MaterialTheme.typography.bodySmall) }
        }
    }
}

/** Animated colour frame around a profile photo. The ring rotates slowly
 *  when animation is on (real Compose animation, no fake effect). */
@Composable
fun FramedAvatar(
    photoUrl: String, name: String, frame: String, animated: Boolean,
    sizeDp: Int = 92, onClick: (() -> Unit)? = null
) {
    val colors = when (frame) {
        "blue" -> listOf(Color(0xFF2E7CF6), Color(0xFF38BDF8))
        "violet" -> listOf(Color(0xFF7C4DFF), Color(0xFFEC4899))
        "green" -> listOf(Color(0xFF22C55E), Color(0xFF84CC16))
        "gold" -> listOf(Color(0xFFF59E0B), Color(0xFFFDE68A))
        "pink" -> listOf(Color(0xFFEC4899), Color(0xFFF97316))
        else -> emptyList()
    }
    if (colors.isEmpty()) {
        if (photoUrl.isNotBlank()) {
            RemoteImage(
                photoUrl,
                Modifier.size(sizeDp.dp).clip(CircleShape)
                    .then(if (onClick != null) Modifier.clickable { onClick() } else Modifier)
            )
        } else {
            AvatarCircle(name, sizeDp)
        }
        return
    }
    val transition = androidx.compose.animation.core.rememberInfiniteTransition(
        label = "avatarFrame"
    )
    val angle by transition.animateFloat(
        initialValue = 0f, targetValue = 360f,
        animationSpec = androidx.compose.animation.core.infiniteRepeatable(
            animation = androidx.compose.animation.core.tween(
                6000, easing = androidx.compose.animation.core.LinearEasing
            )
        ),
        label = "frameAngle"
    )
    Box(
        Modifier.size((sizeDp + 10).dp),
        contentAlignment = Alignment.Center
    ) {
        Box(
            Modifier.fillMaxSize()
                .then(
                    if (animated) Modifier.graphicsLayer { rotationZ = angle }
                    else Modifier
                )
                .clip(CircleShape)
                .background(
                    androidx.compose.ui.graphics.Brush.sweepGradient(
                        colors + colors.first()
                    )
                )
        )
        if (photoUrl.isNotBlank()) {
            RemoteImage(
                photoUrl,
                Modifier.size(sizeDp.dp).clip(CircleShape)
                    .then(if (onClick != null) Modifier.clickable { onClick() } else Modifier)
            )
        } else {
            AvatarCircle(name, sizeDp)
        }
    }
}

/** Pick a profile-photo colour frame + animation (saved on public profile). */
@Composable
fun FramePickerCard(me: UserProfile) {
    val scope = rememberCoroutineScope()
    var frame by remember(me.uid) { mutableStateOf(me.profileFrame) }
    var animated by remember(me.uid) { mutableStateOf(me.frameAnimated) }
    var note by remember { mutableStateOf<String?>(null) }
    fun save(nextFrame: String, nextAnimated: Boolean) {
        frame = nextFrame
        animated = nextAnimated
        scope.launch {
            runCatching {
                FirebaseFirestore.getInstance().collection("users").document(me.uid)
                    .set(
                        mapOf(
                            "profileFrame" to nextFrame,
                            "frameAnimated" to nextAnimated,
                            "updatedAt" to FieldValue.serverTimestamp()
                        ), SetOptions.merge()
                    ).await()
            }.onSuccess { note = "Frame save ആയി ✅" }
                .onFailure { note = it.message ?: "Frame save ആയില്ല." }
        }
    }
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text("Profile photo frame 🎨", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            FramedAvatar(me.photoURL, me.displayName.ifBlank { "R" }, frame, animated, 84)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(
                    "none" to "ഇല്ല", "blue" to "🔵", "violet" to "🟣",
                    "green" to "🟢", "gold" to "🟡", "pink" to "🩷"
                ).forEach { (value, label) ->
                    if (frame == value) {
                        Button(onClick = { save(value, animated) },
                            shape = RoundedCornerShape(14.dp)) { Text(label) }
                    } else {
                        OutlinedButton(onClick = { save(value, animated) },
                            shape = RoundedCornerShape(14.dp)) { Text(label) }
                    }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Frame animation", Modifier.weight(1f))
                androidx.compose.material3.Switch(
                    checked = animated,
                    onCheckedChange = { save(frame, it) }
                )
            }
            note?.let { Text(it, color = RockMuted, style = MaterialTheme.typography.bodySmall) }
        }
    }
}

/** Premium for everyone: every premium-style feature is free, no payment. */
@Composable
fun PremiumSection() {
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("👑 ROCK Premium — എല്ലാവർക്കും free", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(
                "Payment ഇല്ല, subscription ഇല്ല. Premium features എല്ലാം " +
                    "എല്ലാ user-നും free ആയി തുറന്നിരിക്കുന്നു:",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
            listOf(
                "🎨 Animated profile photo frame",
                "📷 Username QR card",
                "⭐ Story highlights",
                "💚 Close-friends stories",
                "🔖 Saved posts",
                "👁️ Profile views count",
                "⬇️ എന്റെ data download",
                "🤖 ROCK AI"
            ).forEach { Text(it) }
        }
    }
}

private data class FollowUser(
    val uid: String, val name: String, val username: String,
    val verified: Boolean = false
)

/**
 * Real followers/following lists. Ids are the UNION of every place a follow
 * can live, because no single source is complete:
 *  - users/{uid}.followers (approved private requests land here first; the
 *    acceptor cannot create the requester's follows edge)
 *  - follows edges, web shape (followingId) and legacy native shape (targetId)
 *  - users whose followers array contains uid (accepted, edge not yet synced)
 *  - own private following list (owner only, backfilled into follows)
 * Counts reported via [onCounts] come from these same lists, so a profile
 * header count can never disagree with the list it opens.
 */
@Composable
fun FollowListsSection(
    me: UserProfile, uid: String, onOpenProfile: (String) -> Unit = {},
    initialTab: String = "followers",
    onCounts: ((followers: Int, following: Int) -> Unit)? = null
) {
    var followers by remember(uid) { mutableStateOf<List<FollowUser>>(emptyList()) }
    var following by remember(uid) { mutableStateOf<List<FollowUser>>(emptyList()) }
    var tab by remember(uid, initialTab) { mutableStateOf(initialTab) }
    var error by remember(uid) { mutableStateOf<String?>(null) }

    LaunchedEffect(uid) {
        try {
            val db = FirebaseFirestore.getInstance()
            suspend fun users(ids: List<String>): List<FollowUser> =
                ids.distinct().filter { it != uid }.take(200).map { id ->
                    val doc = db.collection("users").document(id).get().await()
                    FollowUser(
                        id,
                        Logic.safePublicName(
                            doc.getString("displayName") ?: "",
                            doc.getString("username") ?: ""
                        ),
                        Logic.safePublicUsername(doc.getString("username") ?: ""),
                        doc.getBoolean("verified") ?: false
                    )
                }
            suspend fun edgeIds(field: String, value: String, pick: String): List<String> =
                runCatching {
                    db.collection("follows").whereEqualTo(field, value)
                        .limit(500).get().await().documents
                        .mapNotNull { it.getString(pick) }
                }.getOrDefault(emptyList())

            val ownerDoc = runCatching {
                db.collection("users").document(uid).get().await()
            }.getOrNull()
            val approvedFollowers =
                (ownerDoc?.get("followers") as? List<*>)
                    ?.filterIsInstance<String>() ?: emptyList()
            val followerIds = Logic.unionFollowIds(
                approvedFollowers,
                edgeIds("followingId", uid, "followerId"),
                edgeIds("targetId", uid, "followerId")
            )
            followers = users(followerIds)

            val edgeFollowing = runCatching {
                db.collection("follows").whereEqualTo("followerId", uid)
                    .limit(500).get().await().documents.mapNotNull {
                        it.getString("followingId") ?: it.getString("targetId")
                    }
            }.getOrDefault(emptyList())
            // Accepted private follows: I am in their followers array even
            // before my follows edge exists.
            val acceptedFollowing = runCatching {
                db.collection("users").whereArrayContains("followers", uid)
                    .limit(200).get().await().documents.map { it.id }
            }.getOrDefault(emptyList())
            var privateFollowing: List<String> = emptyList()
            if (uid == me.uid) {
                val priv = runCatching {
                    db.collection("users").document(me.uid)
                        .collection("private").document("profile").get().await()
                }.getOrNull()
                privateFollowing = (priv?.get("following") as? List<*>)
                    ?.filterIsInstance<String>() ?: emptyList()
                // Backfill my edges (web shape) so other lists see them.
                for (target in privateFollowing) {
                    if (target !in edgeFollowing) {
                        runCatching {
                            val edge = db.collection("follows")
                                .document("${me.uid}_$target")
                            if (!edge.get().await().exists()) {
                                edge.set(mapOf(
                                    "followerId" to me.uid,
                                    "followingId" to target,
                                    "createdAt" to FieldValue.serverTimestamp()
                                )).await()
                            }
                        }
                    }
                }
            }
            following = users(
                Logic.unionFollowIds(edgeFollowing, acceptedFollowing, privateFollowing)
            )
            onCounts?.invoke(followers.size, following.size)
        } catch (e: Exception) {
            error = e.message
        }
    }

    val shown = if (tab == "followers") followers else following
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (tab == "followers") {
                    Button(onClick = { tab = "followers" },
                        shape = RoundedCornerShape(14.dp)) {
                        Text("Followers ${followers.size}")
                    }
                } else {
                    OutlinedButton(onClick = { tab = "followers" },
                        shape = RoundedCornerShape(14.dp)) {
                        Text("Followers ${followers.size}")
                    }
                }
                if (tab == "following") {
                    Button(onClick = { tab = "following" },
                        shape = RoundedCornerShape(14.dp)) {
                        Text("Following ${following.size}")
                    }
                } else {
                    OutlinedButton(onClick = { tab = "following" },
                        shape = RoundedCornerShape(14.dp)) {
                        Text("Following ${following.size}")
                    }
                }
            }
            if (shown.isEmpty()) {
                Text(
                    if (tab == "followers") "Followers ഇല്ല." else "Following ഇല്ല.",
                    color = RockMuted
                )
            }
            shown.forEach { user ->
                Row(
                    Modifier.fillMaxWidth().clickable { onOpenProfile(user.uid) }
                        .padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    AvatarCircle(user.name, 40)
                    Spacer(Modifier.size(10.dp))
                    Column(Modifier.weight(1f)) {
                        NameWithBadge(
                            user.name, user.verified,
                            style = MaterialTheme.typography.bodyLarge
                        )
                        if (user.username.isNotBlank()) {
                            Text("@${user.username}", color = RockAccent,
                                style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }
}

/**
 * Call privacy settings: who can call + do-not-disturb. Stored on the
 * public profile so a caller (web/native) can check before calling.
 * Honest limit: native calling itself is not built yet (Calls = history +
 * these settings); the gate applies wherever a call button checks it.
 */
@Composable
fun CallPrivacyCard(me: UserProfile) {
    val scope = rememberCoroutineScope()
    var who by remember(me.uid) { mutableStateOf(me.callWho.ifBlank { "everyone" }) }
    var dnd by remember(me.uid) { mutableStateOf(me.doNotDisturb) }
    var note by remember { mutableStateOf<String?>(null) }
    fun save(nextWho: String, nextDnd: Boolean) {
        who = nextWho
        dnd = nextDnd
        scope.launch {
            runCatching {
                FirebaseFirestore.getInstance().collection("users").document(me.uid)
                    .set(
                        mapOf(
                            "callWho" to nextWho,
                            "callPrivacy" to nextWho,
                            "doNotDisturb" to nextDnd,
                            "dnd" to nextDnd,
                            "updatedAt" to FieldValue.serverTimestamp()
                        ), SetOptions.merge()
                    ).await()
            }.onSuccess { note = "Call privacy save ആയി ✅" }
                .onFailure { note = it.message ?: "Save ആയില്ല." }
        }
    }
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("📞 Call privacy", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text("ആർക്ക് എന്നെ call ചെയ്യാം?", color = RockMuted)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(
                    "everyone" to "എല്ലാവർക്കും",
                    "following" to "ഞാൻ follow ചെയ്യുന്നവർ",
                    "nobody" to "ആർക്കും ഇല്ല"
                ).forEach { (value, label) ->
                    if (who == value) {
                        Button(onClick = { save(value, dnd) },
                            shape = RoundedCornerShape(14.dp)) { Text(label) }
                    } else {
                        OutlinedButton(onClick = { save(value, dnd) },
                            shape = RoundedCornerShape(14.dp)) { Text(label) }
                    }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("🔕 Do not disturb")
                    Text(
                        "On ആണെങ്കിൽ calls disturb ചെയ്യരുത് എന്ന് caller-ന് കാണാം.",
                        color = RockMuted, style = MaterialTheme.typography.bodySmall
                    )
                }
                androidx.compose.material3.Switch(
                    checked = dnd,
                    onCheckedChange = { save(who, it) }
                )
            }
            Text(
                "Native app-ൽ call ഇതുവരെ history മാത്രമാണ്; ഈ settings " +
                    "save ആകും, call button ഉള്ളിടത്ത് gate ആയി ഉപയോഗിക്കാം.",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
            note?.let { Text(it, color = RockMuted, style = MaterialTheme.typography.bodySmall) }
        }
    }
}

/** Share a feed post into a DM chat (real message in the real DM room). */
@Composable
fun SharePostDialog(
    me: UserProfile, postText: String, authorName: String,
    onClose: () -> Unit, onDone: (String) -> Unit
) {
    var people by remember { mutableStateOf<List<FollowUser>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var sending by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(me.uid) {
        try {
            val snap = FirebaseFirestore.getInstance().collection("users")
                .limit(200).get().await()
            people = snap.documents
                .filter { it.id != me.uid && it.getBoolean("deactivated") != true }
                .sortedByDescending { it.getBoolean("online") ?: false }
                .map {
                    FollowUser(
                        it.id,
                        Logic.safePublicName(
                            it.getString("displayName") ?: "",
                            it.getString("username") ?: ""
                        ),
                        Logic.safePublicUsername(it.getString("username") ?: "")
                    )
                }
        } catch (e: Exception) {
            error = e.message
        }
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Post chat-ലേക്ക് share ചെയ്യൂ ↗️") },
        text = {
            Column {
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                if (people.isEmpty()) Text("ആളുകളെ കണ്ടില്ല.", color = RockMuted)
                androidx.compose.foundation.lazy.LazyColumn(Modifier.height(320.dp)) {
                    items(people.size) { index ->
                        val user = people[index]
                        Row(
                            Modifier.fillMaxWidth().clickable {
                                if (sending) return@clickable
                                sending = true
                                scope.launch {
                                    try {
                                        // Plaintext DM share is denied by rules
                                        // (no native E2EE yet): fail honestly.
                                        throw IllegalStateException(
                                            "Native DM E2EE ready അല്ല — post share web-ൽ ചെയ്യൂ. / " +
                                                "Native DM encryption is not ready yet; share on web."
                                        )
                                        val db = FirebaseFirestore.getInstance()
                                        val roomId = Logic.dmRoomId(me.uid, user.uid)
                                        db.collection("rooms").document(roomId)
                                            .set(
                                                mapOf(
                                                    "title" to user.name,
                                                    "type" to "dm",
                                                    "members" to listOf(me.uid, user.uid),
                                                    "lastAt" to
                                                        FieldValue.serverTimestamp()
                                                ), SetOptions.merge()
                                            ).await()
                                        val message = "↗️ Shared post" +
                                            (if (authorName.isNotBlank())
                                                " by ${Logic.safePublicName(authorName)}"
                                            else "") +
                                            if (postText.isNotBlank())
                                                ":\n${postText.take(500)}" else ""
                                        db.collection("rooms").document(roomId)
                                            .collection("messages")
                                            .document(Logic.newClientMessageId())
                                            .set(mapOf(
                                                "text" to message,
                                                "senderId" to me.uid,
                                                "senderName" to Logic.safePublicName(
                                                    me.displayName, me.username
                                                ),
                                                "senderPhoto" to me.photoURL,
                                                "replyTo" to "",
                                                "reactions" to
                                                    emptyMap<String, List<String>>(),
                                                "readBy" to listOf(me.uid),
                                                "deletedFor" to emptyList<String>(),
                                                "deletedEveryone" to false,
                                                "forwarded" to true,
                                                "silent" to false,
                                                "createdAt" to
                                                    FieldValue.serverTimestamp()
                                            )).await()
                                        onDone("Post ${user.name}-ന് share ആയി ✅")
                                        onClose()
                                    } catch (e: Exception) {
                                        sending = false
                                        error = e.message ?: "Share ആയില്ല."
                                    }
                                }
                            }.padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            AvatarCircle(user.name, 40)
                            Spacer(Modifier.size(10.dp))
                            Text(user.name, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onClose) { Text("Cancel") }
        }
    )
}

/**
 * Birthday reminder, opt-in and privacy-first: month/day only (never the
 * year/age). Nothing is public unless the share switch is on; turning it
 * off removes the public field. Reminder preference stays private.
 */
@Composable
fun BirthdayCard(me: UserProfile) {
    val scope = rememberCoroutineScope()
    var monthDay by remember(me.uid) { mutableStateOf(me.birthdayMonthDay) }
    var share by remember(me.uid) { mutableStateOf(me.birthdayMonthDay.isNotBlank()) }
    var remind by remember(me.uid) { mutableStateOf(false) }
    var note by remember { mutableStateOf<String?>(null) }
    var todayNames by remember { mutableStateOf<List<String>>(emptyList()) }

    LaunchedEffect(me.uid) {
        try {
            val db = FirebaseFirestore.getInstance()
            val priv = db.collection("users").document(me.uid)
                .collection("private").document("profile").get().await()
            remind = priv.getBoolean("birthdayRemind") ?: false
            val today = java.text.SimpleDateFormat("MM-dd", java.util.Locale.US)
                .format(java.util.Date())
            val snap = db.collection("users")
                .whereEqualTo("birthdayMonthDay", today).limit(50).get().await()
            todayNames = snap.documents.filter { it.id != me.uid }.map {
                Logic.safePublicName(
                    it.getString("displayName") ?: "",
                    it.getString("username") ?: ""
                )
            }
        } catch (e: Exception) {
            // Reminder list just stays empty.
        }
    }

    fun save() {
        val value = monthDay.trim()
        val valid = value.matches(Regex("(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])"))
        if (share && !valid) {
            note = "Birthday MM-DD ആയി എഴുതൂ. ഉദാ: 08-15"
            return
        }
        scope.launch {
            runCatching {
                val db = FirebaseFirestore.getInstance()
                db.collection("users").document(me.uid).set(
                    mapOf(
                        "birthdayMonthDay" to if (share) value else "",
                        "updatedAt" to FieldValue.serverTimestamp()
                    ), SetOptions.merge()
                ).await()
                db.collection("users").document(me.uid)
                    .collection("private").document("profile").set(
                        mapOf("birthdayRemind" to remind), SetOptions.merge()
                    ).await()
            }.onSuccess { note = "Birthday settings save ആയി 🎂" }
                .onFailure { note = it.message ?: "Save ആയില്ല." }
        }
    }

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("🎂 Birthday reminder", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(
                "Month/day മാത്രം, year/age ഒരിക്കലും ഇല്ല. Share on ആക്കിയാൽ " +
                    "മാത്രമേ മറ്റുള്ളവർക്ക് birthday കാണൂ.",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
            if (todayNames.isNotEmpty()) {
                Text(
                    "🎉 ഇന്ന് birthday: ${todayNames.joinToString(", ")}",
                    color = RockAccent, fontWeight = FontWeight.Bold
                )
            }
            OutlinedTextField(
                monthDay, { monthDay = it },
                label = { Text("Birthday (MM-DD)") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(16.dp)
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("എന്റെ birthday share ചെയ്യൂ (opt-in)", Modifier.weight(1f))
                androidx.compose.material3.Switch(
                    checked = share, onCheckedChange = { share = it }
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Friends-ന്റെ birthday എന്നെ ഓർമ്മിപ്പിക്കൂ", Modifier.weight(1f))
                androidx.compose.material3.Switch(
                    checked = remind, onCheckedChange = { remind = it }
                )
            }
            Button(onClick = { save() }, shape = RoundedCornerShape(14.dp)) {
                Text("Save ചെയ്യൂ")
            }
            note?.let { Text(it, color = RockMuted, style = MaterialTheme.typography.bodySmall) }
        }
    }
}
