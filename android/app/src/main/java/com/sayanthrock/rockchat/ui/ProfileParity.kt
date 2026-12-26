package com.sayanthrock.rockchat.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.UserProfile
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
fun NameWithBadge(name: String, verified: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(
            name, style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold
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
 * Privacy-safe profile view count: only the counter on the public doc is
 * incremented (+1, rules-enforced). Viewer identity is never stored in
 * Firestore; repeat views are deduped on this device per day, so the same
 * person viewing again today does not inflate the count. Honest limit:
 * another device / reinstall can count once more.
 */
fun recordProfileView(context: Context, myUid: String, targetUid: String) {
    if (myUid.isBlank() || targetUid.isBlank() || myUid == targetUid) return
    val prefs = context.getSharedPreferences("profile_views", Context.MODE_PRIVATE)
    val today = System.currentTimeMillis() / 86_400_000L
    if (!Logic.shouldCountProfileView(prefs.getLong(targetUid, -1L), today)) return
    FirebaseFirestore.getInstance().collection("users").document(targetUid)
        .update("profileViewsCount", FieldValue.increment(1))
        .addOnSuccessListener {
            prefs.edit().putLong(targetUid, today).apply()
        }
    // On failure (e.g. new rules not published yet) nothing is stored, so a
    // later view can still count once the rules are live.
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

    LaunchedEffect(uid, reload) {
        try {
            var query = FirebaseFirestore.getInstance().collection("highlights")
                .whereEqualTo("uid", uid)
            if (!isOwn) query = query.whereEqualTo("closeOnly", false)
            val snap = query.limit(50).get().await()
            items = snap.documents.map {
                HighlightItem(
                    it.id,
                    it.getString("title") ?: "Highlight",
                    it.getString("text") ?: "",
                    it.getString("mediaUrl") ?: "",
                    it.getTimestamp("createdAt")?.toDate()?.time ?: 0L
                )
            }.sortedByDescending { it.atMillis }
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
            Text("Highlights ⭐", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            if (items.isEmpty()) {
                Text(
                    if (isOwn) "Highlights ഇല്ല. Story-യിൽ നിന്നോ താഴെ നിന്നോ ചേർക്കൂ."
                    else "Highlights ഇല്ല.",
                    color = RockMuted
                )
            }
            items.forEach { h ->
                Row(
                    Modifier.fillMaxWidth().clickable { viewing = h },
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        Modifier.size(48.dp).clip(CircleShape).background(RockAccent),
                        contentAlignment = Alignment.Center
                    ) { Text("⭐", fontSize = 20.sp) }
                    Spacer(Modifier.size(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(h.title, fontWeight = FontWeight.Bold)
                        if (h.text.isNotBlank()) {
                            Text(h.text, color = RockMuted, maxLines = 1)
                        }
                    }
                    if (isOwn) {
                        TextButton(onClick = {
                            scope.launch {
                                runCatching {
                                    FirebaseFirestore.getInstance()
                                        .collection("highlights").document(h.id)
                                        .delete().await()
                                }.onSuccess { reload++ }
                                    .onFailure { error = it.message }
                            }
                        }) { Text("Delete") }
                    }
                }
            }
            if (isOwn) {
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
                            runCatching {
                                FirebaseFirestore.getInstance().collection("highlights")
                                    .add(mapOf(
                                        "uid" to me.uid,
                                        "title" to title.trim().take(80),
                                        "text" to text.trim().take(300),
                                        "closeOnly" to false,
                                        "audience" to emptyList<String>(),
                                        "createdAt" to FieldValue.serverTimestamp()
                                    )).await()
                            }.onSuccess {
                                title = ""; text = ""; error = null; reload++
                            }.onFailure { error = it.message }
                        }
                    },
                    shape = RoundedCornerShape(14.dp)
                ) { Text("Highlight ചേർക്കൂ") }
            }
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }

    viewing?.let { h ->
        AlertDialog(
            onDismissRequest = { viewing = null },
            title = { Text(h.title) },
            text = {
                Column {
                    if (h.mediaUrl.isNotBlank()) {
                        RemoteImage(
                            h.mediaUrl,
                            Modifier.fillMaxWidth().height(300.dp)
                                .clip(RoundedCornerShape(18.dp))
                        )
                        Spacer(Modifier.height(10.dp))
                    }
                    Text(h.text.ifBlank { "⭐ Highlight" }, fontSize = 18.sp)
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
            val ids = (priv.get("savedPosts") as? List<*>)
                ?.filterIsInstance<String>() ?: emptyList()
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
                                FirebaseFirestore.getInstance().collection("users")
                                    .document(me.uid).collection("private")
                                    .document("profile")
                                    .set(
                                        mapOf("savedPosts" to FieldValue.arrayRemove(post.id)),
                                        SetOptions.merge()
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
            muted = names("muted")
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
                    .set(mapOf(field to FieldValue.arrayRemove(uid)), SetOptions.merge())
                    .await()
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
        for (field in listOf("following", "closeFriends", "muted", "blocked", "savedPosts")) {
            val values = (priv.get(field) as? List<*>)
                ?.filterIsInstance<String>() ?: emptyList()
            lists.put(field, JSONArray(values))
        }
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
