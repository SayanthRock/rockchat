package com.sayanthrock.rockchat.ui

import android.Manifest
import android.content.pm.PackageManager
import android.provider.ContactsContract
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.core.content.ContextCompat
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import com.sayanthrock.rockchat.data.FirestoreChunkUpload
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.UserProfile
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await

private data class FeedPost(
    val id: String, val uid: String, val name: String, val text: String,
    val imageUrl: String, val likes: List<String>, val edited: Boolean
)
private data class Contact(val profile: UserProfile) {
    val uid get() = profile.uid
    val name get() = profile.displayName.ifBlank { "ROCK CHAT" }
    val username get() = profile.username
    // Stale-heartbeat aware: a killed app must not stay "online" forever.
    val online get() = Logic.isOnlineNow(profile)
}
private data class PostComment(val id: String, val uid: String, val name: String, val text: String)

// Feed quick emoji reply: one tap posts that emoji as a real comment.
private val FEED_QUICK_EMOJIS = listOf("❤️", "😂", "🔥", "👏", "😮", "😢", "🙏", "👍")

@Composable
fun ContactsScreen(
    me: UserProfile,
    onOpenRoom: (String) -> Unit,
    onOpenProfile: (String) -> Unit = {}
) {
    var contacts by remember { mutableStateOf<List<Contact>>(emptyList()) }
    var birthdayToday by remember { mutableStateOf<List<String>>(emptyList()) }
    LaunchedEffect(me.uid) {
        try {
            val today = java.text.SimpleDateFormat("MM-dd", java.util.Locale.US)
                .format(java.util.Date())
            val snap = FirebaseFirestore.getInstance().collection("users")
                .whereEqualTo("birthdayMonthDay", today).limit(50).get().await()
            birthdayToday = snap.documents.filter { it.id != me.uid }.map {
                Logic.safePublicName(
                    it.getString("displayName") ?: "",
                    it.getString("username") ?: ""
                )
            }
        } catch (e: Exception) {
            // Only opted-in birthdays exist publicly; none = no banner.
        }
    }
    var error by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    DisposableEffect(Unit) {
        val reg = FirebaseFirestore.getInstance().collection("users").limit(200)
            .addSnapshotListener { s, e ->
                if (e != null) error = e.message
                else contacts = s?.documents
                    ?.filter { it.id != me.uid && it.getBoolean("deactivated") != true }
                    ?.map {
                    Contact(UserProfile.from(it))
                } ?: emptyList()
            }
        onDispose { reg.remove() }
    }
    LazyColumn(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { AppHeader("Contacts", "ആളെ tap ചെയ്താൽ profile കാണാം · 💬 = message") }
        item {
            // Online now: everyone currently online, one tap to profile.
            // Stale-heartbeat aware via Logic.isOnlineNow — no fake online.
            val onlinePeople = contacts.filter { it.online }
                .sortedBy { it.name.lowercase() }
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "🟢 ഇപ്പോൾ Online · Online now (${onlinePeople.size})",
                    fontWeight = FontWeight.Bold, fontSize = 17.sp
                )
                if (onlinePeople.isEmpty()) {
                    Text(
                        "ഇപ്പോൾ മറ്റാരും online അല്ല. / Nobody else is online.",
                        color = RockMuted
                    )
                } else {
                    Row(
                        Modifier.fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        onlinePeople.forEach { c ->
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                modifier = Modifier.width(76.dp)
                                    .clickable { onOpenProfile(c.uid) }
                            ) {
                                Box {
                                    PrivacyAvatar(
                                        me.uid, c.profile,
                                        Logic.safePublicName(c.name, c.username),
                                        52
                                    )
                                    Box(
                                        Modifier.size(14.dp)
                                            .align(Alignment.BottomEnd)
                                            .offset(x = 2.dp, y = 2.dp)
                                            .clip(CircleShape)
                                            .background(Color(0xFF30D158))
                                    )
                                }
                                Text(
                                    Logic.safePublicName(c.name, c.username),
                                    style = MaterialTheme.typography.bodySmall,
                                    fontWeight = FontWeight.Bold, maxLines = 1
                                )
                                Text(
                                    "online now", color = Color(0xFF30D158),
                                    style = MaterialTheme.typography.bodySmall,
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }
            }
        }
        if (birthdayToday.isNotEmpty()) {
            item {
                Card(
                    shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = RockCard),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        "🎂 ഇന്ന് birthday: ${birthdayToday.joinToString(", ")} — " +
                            "ആശംസ അയക്കൂ!",
                        Modifier.padding(14.dp), color = RockAccent,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
        item { PhoneContactsCard(me, onOpenProfile) }
        item { InviteCard(me) }
        item {
            OutlinedTextField(
                query, { query = it },
                label = { Text("Username അല്ലെങ്കിൽ പേര് തിരയൂ") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(20.dp)
            )
        }
        error?.let { item { Text(it, color = MaterialTheme.colorScheme.error) } }
        // Online people first, then alphabetical.
        val shown = contacts.filter {
            it.name.contains(query, true) || it.username.contains(query, true)
        }.sortedWith(
            compareByDescending<Contact> { it.online }
                .thenBy { it.name.lowercase() }
        )
        if (shown.isEmpty()) {
            item { Text("ആളുകളെ കണ്ടില്ല. Username ശരിയാണോ എന്ന് നോക്കൂ, അല്ലെങ്കിൽ invite അയക്കൂ.", color = RockMuted) }
        }
        items(shown, key = { it.uid }) { c ->
            Card(
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth().clickable { onOpenProfile(c.uid) }
            ) {
                Row(Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    PrivacyAvatar(
                        me.uid, c.profile,
                        Logic.safePublicName(c.name, c.username), 40
                    )
                    Column(Modifier.padding(start = 10.dp).weight(1f)) {
                        NameWithBadge(
                            Logic.safePublicName(c.name, c.username),
                            c.profile.verified,
                            style = MaterialTheme.typography.bodyLarge
                        )
                        val handle = Logic.safePublicUsername(c.username)
                        Text(
                            (if (handle.isNotBlank()) "@$handle · " else "") +
                                Logic.presenceLabel(c.profile) +
                                if (c.profile.accountPrivacy == "private")
                                    " · 🔒 Private" else "",
                            color = if (c.online) RockAccent else RockMuted,
                            style = MaterialTheme.typography.bodySmall, maxLines = 1
                        )
                    }
                    Button(
                        onClick = {
                            val roomId = Logic.dmRoomId(me.uid, c.uid)
                            FirebaseFirestore.getInstance().collection("rooms")
                                .document(roomId)
                                .set(
                                    mapOf(
                                        "title" to Logic.safePublicName(c.name, c.username),
                                        "type" to "dm",
                                        "members" to listOf(me.uid, c.uid),
                                        "lastAt" to FieldValue.serverTimestamp()
                                    ), SetOptions.merge()
                                )
                                .addOnSuccessListener { onOpenRoom(roomId) }
                                .addOnFailureListener { error = it.message }
                        },
                        shape = RoundedCornerShape(14.dp)
                    ) { Text("💬") }
                }
            }
        }
    }
}

@Composable
fun FeedScreen(me: UserProfile, onOpenProfile: (String) -> Unit = {}) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var posts by remember { mutableStateOf<List<FeedPost>>(emptyList()) }
    var text by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var photoUri by remember { mutableStateOf<android.net.Uri?>(null) }
    var uploadPct by remember { mutableStateOf<Int?>(null) }
    var posting by remember { mutableStateOf(false) }
    var optionsFor by remember { mutableStateOf<FeedPost?>(null) }
    var editing by remember { mutableStateOf<FeedPost?>(null) }
    var deleting by remember { mutableStateOf<FeedPost?>(null) }
    var commentsFor by remember { mutableStateOf<String?>(null) }
    var savedIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var likePending by remember { mutableStateOf<Set<String>>(emptySet()) }
    var shareFor by remember { mutableStateOf<FeedPost?>(null) }
    var feedNote by remember { mutableStateOf<String?>(null) }
    var hiddenAuthors by remember { mutableStateOf<Set<String>>(emptySet()) }

    // My private lists: saved posts + muted/blocked authors (hidden here).
    LaunchedEffect(me.uid) {
        try {
            val priv = FirebaseFirestore.getInstance().collection("users")
                .document(me.uid).collection("private").document("profile")
                .get().await()
            fun list(field: String) = (priv.get(field) as? List<*>)
                ?.filterIsInstance<String>() ?: emptyList()
            // Saved posts: web snapshot maps + older native id strings.
            savedIds = ((priv.get("savedPosts") as? List<*>) ?: emptyList<Any>())
                .mapNotNull { entry ->
                    when (entry) {
                        is String -> entry
                        is Map<*, *> -> entry["id"] as? String
                        else -> null
                    }
                }.toSet()
            hiddenAuthors = (list("muted") + list("mutedUsers") + list("blocked")).toSet()
        } catch (e: Exception) {
            // Lists start empty; feed still works.
        }
    }

    DisposableEffect(Unit) {
        val reg = FirebaseFirestore.getInstance().collection("posts")
            .orderBy("createdAt", Query.Direction.DESCENDING).limit(50)
            .addSnapshotListener { s, e ->
                if (e != null) error = e.message
                else posts = s?.documents?.map {
                    FeedPost(
                        it.id, it.getString("uid") ?: "",
                        it.getString("name") ?: "ROCK CHAT",
                        it.getString("text") ?: "",
                        it.getString("imageUrl") ?: "",
                        (it.get("likes") as? List<*>)?.filterIsInstance<String>()
                            ?: emptyList(),
                        it.getTimestamp("editedAt") != null
                    )
                } ?: emptyList()
            }
        onDispose { reg.remove() }
    }

    val photoPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.PickVisualMedia()
    ) { uri -> if (uri != null) photoUri = uri }

    // Private/deactivated authors: only approved followers (and self) see
    // their posts. Unknown/not-yet-loaded authors stay hidden.
    val authorProfiles = rememberAuthorProfiles(posts.map { it.uid })

    LazyColumn(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { AppHeader("Feed", "Posts from ROCK CHAT users") }
        item {
            Card(
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        AvatarCircle(me.displayName.ifBlank { "R" }, 44)
                        OutlinedTextField(
                            text, { text = it },
                            label = { Text("What's new?") },
                            modifier = Modifier.padding(start = 12.dp).weight(1f),
                            shape = RoundedCornerShape(20.dp)
                        )
                    }
                    if (photoUri != null) {
                        Text("📷 Photo തിരഞ്ഞെടുത്തു", color = RockAccent)
                    }
                    uploadPct?.let { pct ->
                        Text("Photo upload ചെയ്യുന്നു… $pct%", color = RockMuted)
                        LinearProgressIndicator(
                            progress = { pct / 100f },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                photoPicker.launch(
                                    PickVisualMediaRequest(
                                        ActivityResultContracts.PickVisualMedia.ImageOnly
                                    )
                                )
                            },
                            enabled = !posting,
                            shape = RoundedCornerShape(14.dp)
                        ) { Text("📷 Photo") }
                        if (photoUri != null) {
                            TextButton(onClick = { photoUri = null }) { Text("Photo ഒഴിവാക്കൂ") }
                        }
                        Spacer(Modifier.weight(1f))
                        Button(
                            onClick = {
                                if (posting) return@Button
                                if (text.isBlank() && photoUri == null) {
                                    error = "എന്തെങ്കിലും എഴുതൂ അല്ലെങ്കിൽ photo ചേർക്കൂ."
                                    return@Button
                                }
                                posting = true
                                error = null
                                scope.launch {
                                    try {
                                        var imageUrl = ""
                                        val uri = photoUri
                                        if (uri != null) {
                                            uploadPct = 0
                                            imageUrl = FirestoreChunkUpload.uploadUri(
                                                context, me.uid, uri, "feed"
                                            ) { uploadPct = it }.url
                                        }
                                        val data = mutableMapOf<String, Any>(
                                            "uid" to me.uid,
                                            "name" to me.displayName.ifBlank { "ROCK CHAT" },
                                            "username" to me.username,
                                            "text" to text.trim().take(1000),
                                            "likes" to emptyList<String>(),
                                            "createdAt" to FieldValue.serverTimestamp()
                                        )
                                        if (imageUrl.isNotBlank()) data["imageUrl"] = imageUrl
                                        FirebaseFirestore.getInstance().collection("posts")
                                            .add(data)
                                            .addOnSuccessListener {
                                                text = ""; photoUri = null
                                            }
                                            .addOnFailureListener { error = it.message }
                                    } catch (e: Exception) {
                                        error = e.message ?: "Post failed — try again."
                                    } finally {
                                        posting = false
                                        uploadPct = null
                                    }
                                }
                            },
                            enabled = !posting,
                            shape = RoundedCornerShape(14.dp)
                        ) { Text(if (posting) "Post ചെയ്യുന്നു…" else "Post") }
                    }
                }
            }
        }
        error?.let { item { Text(it, color = MaterialTheme.colorScheme.error) } }
        val visiblePosts = posts.filter {
            (it.uid == me.uid || it.uid !in hiddenAuthors) &&
                Logic.canSeeAuthorContent(me.uid, it.uid, authorProfiles[it.uid])
        }
        if (visiblePosts.isEmpty()) {
            item { Text("Posts ഇല്ല. ആദ്യത്തേത് post ചെയ്യൂ.", color = RockMuted) }
        }
        items(visiblePosts, key = { it.id }) { p ->
            Card(
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        UserTapRow(
                            name = p.name,
                            modifier = Modifier.weight(1f),
                            enabled = p.uid.isNotBlank(),
                            viewerUid = me.uid,
                            ownerUid = p.uid,
                            onClick = { onOpenProfile(p.uid) }
                        ) {
                            NameWithBadge(
                                Logic.safePublicName(p.name),
                                authorProfiles[p.uid]?.verified == true,
                                style = MaterialTheme.typography.bodyLarge
                            )
                            if (p.edited) {
                                Text("edited", color = RockMuted,
                                    style = MaterialTheme.typography.bodySmall)
                            }
                        }
                        if (p.uid == me.uid) {
                            TextButton(onClick = { optionsFor = p }) { Text("⋯", fontSize = 20.sp) }
                        }
                    }
                    if (p.text.isNotBlank()) Text(p.text)
                    if (p.imageUrl.isNotBlank()) {
                        RemoteImage(
                            p.imageUrl,
                            Modifier.fillMaxWidth().height(240.dp)
                                .clip(RoundedCornerShape(18.dp))
                        )
                    }
                    Row {
                        // Like audit/fix: filled heart when I liked it, and a
                        // pending guard so double-taps cannot toggle twice.
                        val liked = me.uid in p.likes
                        TextButton(
                            onClick = {
                                if (p.id in likePending) return@TextButton
                                likePending = likePending + p.id
                                val ref = FirebaseFirestore.getInstance()
                                    .collection("posts").document(p.id)
                                val op = if (liked)
                                    ref.update("likes", FieldValue.arrayRemove(me.uid))
                                else ref.update("likes", FieldValue.arrayUnion(me.uid))
                                op.addOnSuccessListener {
                                    likePending = likePending - p.id
                                }.addOnFailureListener {
                                    likePending = likePending - p.id
                                    error = it.message
                                }
                            },
                            enabled = p.id !in likePending
                        ) {
                            Text(
                                (if (liked) "❤️ " else "🤍 ") + "${p.likes.size}",
                                color = if (liked) MaterialTheme.colorScheme.error
                                else RockMuted
                            )
                        }
                        TextButton(onClick = {
                            commentsFor = if (commentsFor == p.id) null else p.id
                        }) { Text("💬 Comments") }
                        TextButton(onClick = {
                            val next = p.id !in savedIds
                            savedIds = if (next) savedIds + p.id else savedIds - p.id
                            val privRef = FirebaseFirestore.getInstance()
                                .collection("users").document(me.uid)
                                .collection("private").document("profile")
                            scope.launch {
                                runCatching {
                                    if (next) {
                                        // Same snapshot map the web saves.
                                        val snap = mutableMapOf<String, Any>(
                                            "id" to p.id, "uid" to p.uid,
                                            "name" to p.name.take(80),
                                            "username" to "",
                                            "text" to p.text.take(1000),
                                            "savedAtMs" to System.currentTimeMillis()
                                        )
                                        if (p.imageUrl.isNotBlank()) {
                                            snap["imageUrl"] = p.imageUrl
                                        }
                                        privRef.set(
                                            mapOf(
                                                "savedPosts" to
                                                    FieldValue.arrayUnion(snap)
                                            ), SetOptions.merge()
                                        ).await()
                                    } else {
                                        // Remove both saved shapes.
                                        val current = (privRef.get().await()
                                            .get("savedPosts") as? List<*>)
                                            ?: emptyList<Any>()
                                        val kept = current.filter { entry ->
                                            when (entry) {
                                                is String -> entry != p.id
                                                is Map<*, *> -> entry["id"] != p.id
                                                else -> true
                                            }
                                        }
                                        privRef.set(
                                            mapOf("savedPosts" to kept),
                                            SetOptions.merge()
                                        ).await()
                                    }
                                }.onFailure {
                                    savedIds = if (next) savedIds - p.id
                                    else savedIds + p.id
                                    error = it.message
                                }
                            }
                        }) { Text(if (p.id in savedIds) "🔖 Saved" else "🔖 Save") }
                        TextButton(onClick = { shareFor = p }) {
                            Text("↗️ Share")
                        }
                        if (p.uid == me.uid) {
                            TextButton(onClick = {
                                scope.launch {
                                    runCatching {
                                        val data = mutableMapOf<String, Any>(
                                            "uid" to me.uid,
                                            "title" to p.text.take(60)
                                                .ifBlank { "Highlight" },
                                            "text" to p.text.take(300),
                                            "closeOnly" to false,
                                            "audience" to emptyList<String>(),
                                            "createdAt" to FieldValue.serverTimestamp()
                                        )
                                        if (p.imageUrl.isNotBlank()) {
                                            data["mediaUrl"] = p.imageUrl
                                        }
                                        FirebaseFirestore.getInstance()
                                            .collection("highlights").add(data).await()
                                    }.onSuccess {
                                        feedNote = "Post highlight ആയി ⭐ Profile-ൽ കാണാം."
                                    }.onFailure {
                                        error = "Highlight save ആയില്ല: " +
                                            (it.message ?: "")
                                    }
                                }
                            }) { Text("⭐ Highlight") }
                        }
                    }
                    if (commentsFor == p.id) {
                        PostComments(me, p.id, onOpenProfile) { error = it }
                    }
                }
            }
        }
    }

    shareFor?.let { p ->
        SharePostDialog(
            me = me, postText = p.text, authorName = p.name,
            onClose = { shareFor = null },
            onDone = { feedNote = it }
        )
    }
    feedNote?.let {
        AlertDialog(
            onDismissRequest = { feedNote = null },
            title = { Text("ROCK CHAT") },
            text = { Text(it) },
            confirmButton = {
                TextButton(onClick = { feedNote = null }) { Text("ശരി") }
            }
        )
    }

    optionsFor?.let { p ->
        AlertDialog(
            onDismissRequest = { optionsFor = null },
            title = { Text("Post options") },
            text = { Text("ഈ post-ന് എന്ത് ചെയ്യണം?") },
            confirmButton = {
                Column {
                    TextButton(onClick = { editing = p; optionsFor = null }) { Text("Edit") }
                    TextButton(onClick = { deleting = p; optionsFor = null }) { Text("Delete") }
                }
            },
            dismissButton = {
                TextButton(onClick = { optionsFor = null }) { Text("Cancel") }
            }
        )
    }

    editing?.let { p ->
        var draft by remember(p.id) { mutableStateOf(p.text) }
        AlertDialog(
            onDismissRequest = { editing = null },
            title = { Text("Post edit ചെയ്യൂ") },
            text = {
                OutlinedTextField(
                    draft, { draft = it }, label = { Text("Post") },
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    FirebaseFirestore.getInstance().collection("posts").document(p.id)
                        .update(
                            mapOf(
                                "text" to draft.trim().take(1000),
                                "editedAt" to FieldValue.serverTimestamp()
                            )
                        )
                        .addOnFailureListener {
                            error = "Edit save ആയില്ല — പുതിയ rules publish ആയാൽ " +
                                "work ആകും. (${it.message ?: ""})"
                        }
                    editing = null
                }) { Text("Save") }
            },
            dismissButton = {
                TextButton(onClick = { editing = null }) { Text("Cancel") }
            }
        )
    }

    deleting?.let { p ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("Post delete ചെയ്യണോ?") },
            text = { Text("ഈ post എന്നേക്കും പോകും.") },
            confirmButton = {
                TextButton(onClick = {
                    FirebaseFirestore.getInstance().collection("posts").document(p.id)
                        .delete()
                        .addOnFailureListener { error = it.message }
                    deleting = null
                }) { Text("Delete") }
            },
            dismissButton = {
                TextButton(onClick = { deleting = null }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun PostComments(
    me: UserProfile, postId: String,
    onOpenProfile: (String) -> Unit = {},
    onError: (String) -> Unit
) {
    var comments by remember(postId) { mutableStateOf<List<PostComment>>(emptyList()) }
    var draft by remember(postId) { mutableStateOf("") }
    var sending by remember(postId) { mutableStateOf(false) }
    // Private respect: this section only renders for posts already visible
    // in Feed (canSeeAuthorContent + blocked/muted filter in FeedScreen),
    // so a private author's post never shows the emoji row here.
    fun postComment(raw: String) {
        val t = raw.trim().take(500)
        if (t.isBlank() || sending) return
        sending = true
        FirebaseFirestore.getInstance().collection("posts").document(postId)
            .collection("comments")
            .add(
                mapOf(
                    "uid" to me.uid,
                    "name" to Logic.safePublicName(me.displayName, me.username),
                    "text" to t,
                    "createdAt" to FieldValue.serverTimestamp()
                )
            )
            .addOnSuccessListener { sending = false; if (draft.trim() == t) draft = "" }
            .addOnFailureListener { sending = false; onError(it.message ?: "Comment failed") }
    }
    DisposableEffect(postId) {
        val reg = FirebaseFirestore.getInstance().collection("posts").document(postId)
            .collection("comments")
            .orderBy("createdAt", Query.Direction.ASCENDING).limit(100)
            .addSnapshotListener { s, e ->
                if (e != null) onError(e.message ?: "Comments load failed")
                else comments = s?.documents?.map {
                    PostComment(
                        it.id, it.getString("uid") ?: "",
                        it.getString("name") ?: "ROCK CHAT",
                        it.getString("text") ?: ""
                    )
                } ?: emptyList()
            }
        onDispose { reg.remove() }
    }
    val commentAuthors = rememberAuthorProfiles(comments.map { it.uid })
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (comments.isEmpty()) Text("Comments ഇല്ല.", color = RockMuted)
        comments.forEach { c ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                NameWithBadge(
                    Logic.safePublicName(c.name),
                    commentAuthors[c.uid]?.verified == true,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = if (c.uid.isNotBlank())
                        Modifier.clickable { onOpenProfile(c.uid) } else Modifier
                )
                Text(
                    ": ${Logic.redactEmails(c.text)}",
                    style = if (c.text.trim() in FEED_QUICK_EMOJIS)
                        MaterialTheme.typography.headlineSmall
                    else MaterialTheme.typography.bodyMedium
                )
            }
        }
        Text("Quick reply · പെട്ടെന്ന് reply:", color = RockMuted,
            style = MaterialTheme.typography.bodySmall)
        Row(verticalAlignment = Alignment.CenterVertically) {
            FEED_QUICK_EMOJIS.forEach { emoji ->
                TextButton(
                    onClick = { postComment(emoji) },
                    enabled = !sending,
                    modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(0.dp)
                ) { Text(emoji, fontSize = 19.sp) }
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                draft, { draft = it }, label = { Text("Comment എഴുതൂ") },
                modifier = Modifier.weight(1f), singleLine = true,
                shape = RoundedCornerShape(16.dp)
            )
            TextButton(
                onClick = { postComment(draft) },
                enabled = !sending
            ) { Text("➤") }
        }
    }
}

@Composable
fun CallsScreen(me: UserProfile) {
    var calls by remember { mutableStateOf<List<String>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    DisposableEffect(me.uid) {
        val db = FirebaseFirestore.getInstance().collection("calls")
        val byId = mutableMapOf<String, String>()
        fun publish() { calls = byId.values.toList() }
        fun listen(query: com.google.firebase.firestore.Query) =
            query.limit(50).addSnapshotListener { snap, e ->
                if (e != null) {
                    error = e.message
                    return@addSnapshotListener
                }
                snap?.documents?.forEach { d ->
                    val other = if (d.getString("caller") == me.uid)
                        d.getString("calleeName") ?: d.getString("callee") ?: ""
                    else d.getString("callerName") ?: d.getString("caller") ?: ""
                    byId[d.id] = "📞 ${Logic.safePublicName(other)} • " +
                        (d.getString("status") ?: "")
                }
                publish()
            }
        // Real call schema is caller/callee (the old members query found none).
        val regs = listOf(
            listen(db.whereEqualTo("caller", me.uid)),
            listen(db.whereEqualTo("callee", me.uid))
        )
        onDispose { regs.forEach { it.remove() } }
    }
    LazyColumn(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item { AppHeader("Calls", "Call history + call privacy") }
        item { CallPrivacyCard(me) }
        error?.let { item { Text(it, color = MaterialTheme.colorScheme.error) } }
        if (calls.isEmpty()) {
            item {
                Text(
                    "Calls ഇല്ല. Native call ഇതുവരെ history മാത്രമാണ്; " +
                        "call privacy settings മുകളിൽ save ആകും.",
                    color = RockMuted
                )
            }
        }
        items(calls) { Text(it, Modifier.padding(8.dp)) }
    }
}

@Composable
fun AdminScreen(me: UserProfile) {
    var info by remember { mutableStateOf("Checking admin access…") }
    var reports by remember { mutableStateOf<List<Pair<String, String>>>(emptyList()) }
    var users by remember {
        mutableStateOf<List<Triple<String, String, Boolean>>>(emptyList())
    }
    var error by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(reload) {
        val db = FirebaseFirestore.getInstance()
        // Global Admin only: non-admins get no user/report list here
        // (rules also deny report reads and every admin write).
        val isAdmin = runCatching {
            db.collection("admins").document(me.uid).get().await().exists()
        }.getOrDefault(false)
        if (!isAdmin) {
            info = "Admin അല്ല — ഈ screen Admin-ന് മാത്രം. / Admin only."
            users = emptyList(); reports = emptyList()
            return@LaunchedEffect
        }
        try {
            val snap = db.collection("users").limit(200).get().await()
            info = "Users loaded: ${snap.size()}. Private profiles and E2EE DM text are not shown."
            users = snap.documents.map {
                Triple(
                    it.id,
                    Logic.safePublicName(
                        it.getString("displayName") ?: "",
                        it.getString("username") ?: ""
                    ),
                    it.getBoolean("verified") ?: false
                )
            }
        } catch (e: Exception) {
            info = e.message ?: "Admin access denied"
        }
        try {
            val snap = db.collection("reports").limit(50).get().await()
            reports = snap.documents.map { it.id to (it.getString("reason") ?: "Report") }
        } catch (e: Exception) {
            // Non-admins simply see no reports (rules deny the read).
        }
    }
    Column(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        AppHeader("Admin", "Admin only · enforced by Firestore rules")
        Text(info)
        Text(
            "Verified badge ✓ admin മാത്രമേ കൊടുക്കൂ. User-ന് സ്വയം " +
                "verify ചെയ്യാൻ പറ്റില്ല (rules തടയും).",
            color = RockMuted, style = MaterialTheme.typography.bodySmall
        )
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Text("Users · verified", fontWeight = FontWeight.Bold)
        LazyColumn(
            Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(users, key = { it.first }) { (uid, name, verified) ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(name, Modifier.weight(1f))
                    if (verified) VerifiedBadge()
                    TextButton(onClick = {
                        scope.launch {
                            runCatching {
                                FirebaseFirestore.getInstance().collection("users")
                                    .document(uid)
                                    .set(
                                        mapOf(
                                            "verified" to !verified,
                                            "updatedAt" to FieldValue.serverTimestamp()
                                        ), SetOptions.merge()
                                    ).await()
                            }.onSuccess {
                                users = users.map {
                                    if (it.first == uid)
                                        Triple(it.first, it.second, !verified)
                                    else it
                                }
                                error = if (!verified)
                                    "Verified tick കൊടുത്തു ✓"
                                else "Verified tick നീക്കി"
                                reload++
                            }
                                .onFailure {
                                    error = "Verified മാറ്റാൻ പറ്റിയില്ല — admin " +
                                        "അല്ലെങ്കിൽ rules publish ആയിട്ടില്ല. " +
                                        (it.message ?: "")
                                }
                        }
                    }) { Text(if (verified) "Remove ✓" else "Give ✓") }
                    if (uid != me.uid) TextButton(onClick = {
                        scope.launch {
                            runCatching {
                                FirebaseFirestore.getInstance().collection("users")
                                    .document(uid).delete().await()
                            }.onSuccess { error = "Public profile delete ചെയ്തു."; reload++ }
                                .onFailure { error = it.message ?: "Delete ആയില്ല." }
                        }
                    }) { Text("Delete") }
                }
            }
            item {
                Spacer(Modifier.height(8.dp))
                Text("Reports", fontWeight = FontWeight.Bold)
                if (reports.isEmpty()) Text("No reports loaded.", color = RockMuted)
            }
            items(reports, key = { it.first }) { (reportId, reason) ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(reason, Modifier.weight(1f).padding(8.dp))
                    TextButton(onClick = {
                        scope.launch {
                            runCatching {
                                FirebaseFirestore.getInstance().collection("reports")
                                    .document(reportId).delete().await()
                            }.onSuccess { error = "Report delete ചെയ്തു."; reload++ }
                                .onFailure { error = it.message ?: "Delete ആയില്ല." }
                        }
                    }) { Text("Delete") }
                }
            }
        }
    }
}

// Find friends from phone contacts — privacy-first, opt-in only.
// READ_CONTACTS is requested ONLY when the user taps the find button,
// never at startup. Only the NUMBER column is read (no names), numbers are
// hashed on-device, and only hashes go to Firestore for matching. Only
// people who opted in with their own number can be found. Honest limits,
// also shown in UI: a phone hash can be guessed; no SMS verification
// (paid), so a claim is unverified and first-claim wins.
@Composable
private fun PhoneContactsCard(me: UserProfile, onOpenProfile: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val db = remember { FirebaseFirestore.getInstance() }
    var myHash by remember { mutableStateOf<String?>(null) }
    var ownNumber by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<String?>(null) }
    var matches by remember { mutableStateOf<List<UserProfile>?>(null) }
    val rulesHint = "Firestore rules publish ചെയ്ത ശേഷം വീണ്ടും ശ്രമിക്കൂ / " +
        "Publish the new Firestore rules in Firebase, then try again."

    LaunchedEffect(me.uid) {
        try {
            val snap = db.collection("phoneIndex").whereEqualTo("uid", me.uid)
                .limit(1).get().await()
            myHash = snap.documents.firstOrNull()?.id
        } catch (e: Exception) {
            myHash = null // rules not published yet; actions explain
        }
    }

    fun findFromContacts() {
        if (busy) return
        busy = true; note = null; matches = null
        scope.launch {
            try {
                // NUMBER column only — contact names are never read.
                val numbers = mutableListOf<String>()
                context.contentResolver.query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    arrayOf(ContactsContract.CommonDataKinds.Phone.NUMBER),
                    null, null, null
                )?.use { cursor ->
                    val idx = cursor.getColumnIndex(
                        ContactsContract.CommonDataKinds.Phone.NUMBER
                    )
                    while (cursor.moveToNext() && numbers.size < 500) {
                        if (idx >= 0) cursor.getString(idx)?.let { numbers.add(it) }
                    }
                }
                val hashes = numbers.flatMap { Logic.phoneCandidates(it) }
                    .toSet().map { Logic.phoneHash(it) }
                if (hashes.isEmpty()) {
                    note = "Phone-ൽ നമ്പറുകൾ കിട്ടിയില്ല. / No numbers found on this phone."
                    matches = emptyList()
                    return@launch
                }
                val foundUids = linkedSetOf<String>()
                for (hash in hashes) {
                    val snap = db.collection("phoneIndex").document(hash).get().await()
                    val foundUid = snap.getString("uid")
                    if (snap.exists() && !foundUid.isNullOrBlank() && foundUid != me.uid) {
                        foundUids.add(foundUid)
                    }
                }
                val people = mutableListOf<UserProfile>()
                for (foundUid in foundUids) {
                    val doc = db.collection("users").document(foundUid).get().await()
                    if (doc.exists() && doc.getBoolean("deactivated") != true) {
                        people.add(UserProfile.from(doc))
                    }
                }
                matches = people.sortedBy { it.displayName.lowercase() }
                if (people.isEmpty()) {
                    note = "ഈ contacts-ൽ ആരും number-find ON ചെയ്തിട്ടില്ല. " +
                        "സുഹൃത്തിനോട് Contacts-ൽ അവരുടെ നമ്പർ ചേർക്കാൻ പറയൂ, " +
                        "അല്ലെങ്കിൽ invite link അയക്കൂ. / Nobody in these contacts " +
                        "has turned on find-by-number yet."
                }
            } catch (e: Exception) {
                note = rulesHint
            } finally {
                busy = false
            }
        }
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) findFromContacts()
        else note = "Contacts permission കൊടുത്തില്ല, അതുകൊണ്ട് തിരഞ്ഞില്ല. " +
            "Username തിരഞ്ഞോ invite link അയച്ചോ കണ്ടെത്താം. / Permission " +
            "not given, so nothing was searched."
    }

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                "Phone contacts-ൽ നിന്ന് സുഹൃത്തുക്കളെ കണ്ടെത്തൂ 🔎",
                fontWeight = FontWeight.Bold, fontSize = 17.sp
            )
            Text(
                "നിങ്ങൾ tap ചെയ്യുമ്പോൾ മാത്രമേ contacts permission ചോദിക്കൂ. " +
                    "പേരുകളോ നമ്പറുകളോ upload ചെയ്യില്ല — നമ്പർ ഈ phone-ൽ " +
                    "തന്നെ hash ആക്കി hash മാത്രം match ചെയ്യാൻ അയക്കും. " +
                    "സ്വന്തം നമ്പർ ചേർത്ത് ON ചെയ്തവരെ മാത്രമേ കണ്ടെത്തൂ.",
                color = RockMuted
            )
            Text(
                "Honest limit: a phone-number hash can be guessed, and there " +
                    "is no SMS verification (paid), so only add your number " +
                    "if you are comfortable being findable. Gmail is never shown.",
                color = RockMuted, fontSize = 13.sp
            )
            Text(
                "1) നിങ്ങളെ കണ്ടെത്താൻ അനുവദിക്കൂ " + if (myHash != null) "— ON ✓" else "— OFF",
                fontWeight = FontWeight.Bold
            )
            if (myHash == null) {
                OutlinedTextField(
                    ownNumber, { ownNumber = it },
                    label = { Text("നിങ്ങളുടെ നമ്പർ · +91 98765 43210") },
                    modifier = Modifier.fillMaxWidth(), singleLine = true,
                    shape = RoundedCornerShape(20.dp)
                )
                Button(
                    onClick = {
                        val normalized = Logic.normalizePhone(ownNumber)
                        if (normalized.isEmpty()) {
                            note = "ശരിയായ നമ്പർ country code-ഓടെ കൊടുക്കൂ, " +
                                "ഉദാ: +91 98765 43210"
                        } else if (!busy) {
                            busy = true; note = null
                            scope.launch {
                                try {
                                    val hash = Logic.phoneHash(normalized)
                                    val existing = db.collection("phoneIndex")
                                        .document(hash).get().await()
                                    val owner = existing.getString("uid")
                                    if (existing.exists() && owner != me.uid) {
                                        note = "ഈ നമ്പർ മറ്റൊരു അക്കൗണ്ട് ഇതിനകം " +
                                            "ചേർത്തിട്ടുണ്ട്. SMS verification " +
                                            "ഇല്ലാത്തതിനാൽ ആദ്യം ചേർത്തത് നിലനിൽക്കും."
                                    } else {
                                        db.collection("phoneIndex").document(hash)
                                            .set(
                                                mapOf(
                                                    "uid" to me.uid,
                                                    "createdAt" to FieldValue.serverTimestamp()
                                                )
                                            ).await()
                                        myHash = hash
                                        ownNumber = ""
                                        note = "ON ആയി. നമ്പർ തന്നെ സൂക്ഷിച്ചിട്ടില്ല, " +
                                            "hash മാത്രം."
                                    }
                                } catch (e: Exception) {
                                    note = rulesHint
                                } finally {
                                    busy = false
                                }
                            }
                        }
                    },
                    enabled = !busy && ownNumber.isNotBlank(),
                    modifier = Modifier.fillMaxWidth()
                ) { Text(if (busy) "ചേർക്കുന്നു…" else "ON ചെയ്യൂ") }
            } else {
                OutlinedButton(
                    onClick = {
                        if (!busy) {
                            busy = true; note = null
                            scope.launch {
                                try {
                                    db.collection("phoneIndex").document(myHash!!)
                                        .delete().await()
                                    myHash = null
                                    note = "OFF ആയി. ഇനി നമ്പർ വെച്ച് ആർക്കും " +
                                        "നിങ്ങളെ കണ്ടെത്താൻ പറ്റില്ല."
                                } catch (e: Exception) {
                                    note = rulesHint
                                } finally {
                                    busy = false
                                }
                            }
                        }
                    },
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth()
                ) { Text("നമ്പർ നീക്കൂ · Remove my number") }
            }
            Text("2) സുഹൃത്തുക്കളെ തിരയൂ", fontWeight = FontWeight.Bold)
            Button(
                onClick = {
                    // Permission is asked only here, on the user's tap.
                    if (ContextCompat.checkSelfPermission(
                            context, Manifest.permission.READ_CONTACTS
                        ) == PackageManager.PERMISSION_GRANTED
                    ) findFromContacts()
                    else permissionLauncher.launch(Manifest.permission.READ_CONTACTS)
                },
                enabled = !busy,
                modifier = Modifier.fillMaxWidth()
            ) { Text(if (busy) "തിരയുന്നു…" else "Phone contacts-ൽ തിരയൂ") }
            note?.let { Text(it, color = RockMuted, fontSize = 13.sp) }
            matches?.takeIf { it.isNotEmpty() }?.let { people ->
                Text("കിട്ടിയ സുഹൃത്തുക്കൾ · Found (${people.size})",
                    fontWeight = FontWeight.Bold)
                people.forEach { person ->
                    Row(
                        Modifier.fillMaxWidth()
                            .clickable { onOpenProfile(person.uid) }
                            .padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        PrivacyAvatar(
                            me.uid, person,
                            Logic.safePublicName(person.displayName, person.username),
                            40
                        )
                        Column(Modifier.padding(start = 10.dp)) {
                            Text(
                                Logic.safePublicName(person.displayName, person.username),
                                fontWeight = FontWeight.Bold
                            )
                            val handle = Logic.safePublicUsername(person.username)
                            if (handle.isNotBlank()) {
                                Text("@$handle", color = RockMuted, fontSize = 13.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}
