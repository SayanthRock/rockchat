package com.sayanthrock.rockchat.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.sayanthrock.rockchat.data.FirestoreChunkUpload
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.UserProfile
import kotlinx.coroutines.launch

private data class FeedPost(
    val id: String, val uid: String, val name: String, val text: String,
    val imageUrl: String, val likes: List<String>, val edited: Boolean
)
private data class PostComment(val id: String, val uid: String, val name: String, val text: String)

@Composable
fun ContactsScreen(
    me: UserProfile,
    onOpenRoom: (String) -> Unit,
    onOpenProfile: (String) -> Unit = {}
) {
    // Live public profiles (allowlist only), online first. Presence is
    // stale-checked: a heartbeat older than 90s no longer shows online.
    val presence = rememberPresenceUsers(me.uid)
    val now = rememberNowMillis()
    val contacts = presence.users
    val onlineCount = contacts.count { it.isOnlineNow(now) }
    var error by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    LazyColumn(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            AppHeader(
                "Contacts",
                "🟢 $onlineCount online now · ആളെ tap ചെയ്താൽ profile · 💬 = message"
            )
        }
        item {
            OnlineNowSection(
                presence = presence,
                nowMillis = now,
                onOpenProfile = onOpenProfile,
                onMessage = { user ->
                    openDmWith(me.uid, user, onOpenRoom) { error = it }
                }
            )
        }
        item {
            // Find friends, privacy-first: this app never reads, uploads or
            // stores the phone address book, and there is no phone-number
            // matching. People are found by username or invite link only.
            Card(
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Find friends 🔎", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                    Text(
                        "നിങ്ങളുടെ phone contacts ROCK CHAT വായിക്കുകയോ upload " +
                            "ചെയ്യുകയോ സൂക്ഷിക്കുകയോ ഇല്ല. Phone number വെച്ച് ആളെ " +
                            "കണ്ടെത്തുന്ന option-ഉം ഇല്ല. Username തിരഞ്ഞോ invite " +
                            "link അയച്ചോ സുഹൃത്തുക്കളെ കണ്ടെത്തൂ.",
                        color = RockMuted
                    )
                }
            }
        }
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
        presence.error?.let {
            item { Text("Contacts load ആയില്ല: $it", color = MaterialTheme.colorScheme.error) }
        }
        item {
            Text(
                "എല്ലാവരും (${contacts.size}) · online ആദ്യം",
                fontWeight = FontWeight.Bold,
                style = MaterialTheme.typography.titleMedium
            )
        }
        // Search only sanitized public name/handle, never a stored email.
        val shown = contacts.filter {
            Logic.safePublicName(it.displayName, it.username).contains(query, true) ||
                Logic.safePublicUsername(it.username).contains(query, true)
        }
        if (shown.isEmpty() && !presence.loading) {
            item { Text("ആളുകളെ കണ്ടില്ല. Username ശരിയാണോ എന്ന് നോക്കൂ, അല്ലെങ്കിൽ invite അയക്കൂ.", color = RockMuted) }
        }
        items(shown, key = { it.uid }) { c ->
            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth().clickable { onOpenProfile(c.uid) }
            ) {
                Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    AvatarWithPresence(
                        Logic.safePublicName(c.displayName, c.username),
                        online = c.isOnlineNow(now)
                    )
                    Column(Modifier.padding(start = 12.dp).weight(1f)) {
                        Text(
                            Logic.safePublicName(c.displayName, c.username),
                            fontWeight = FontWeight.Bold
                        )
                        val handle = Logic.safePublicUsername(c.username)
                        if (handle.isNotBlank()) Text("@$handle", color = RockAccent)
                        PresenceLabel(c, now)
                    }
                    Button(
                        onClick = {
                            openDmWith(me.uid, c, onOpenRoom) { error = it }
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
    val presence = rememberPresenceUsers(me.uid)
    val now = rememberNowMillis()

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
        if (posts.isEmpty()) {
            item { Text("Posts ഇല്ല. ആദ്യത്തേത് post ചെയ്യൂ.", color = RockMuted) }
        }
        items(posts, key = { it.id }) { p ->
            Card(
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        val author = presence.users.firstOrNull { it.uid == p.uid }
                        UserTapRow(
                            name = p.name,
                            modifier = Modifier.weight(1f),
                            enabled = p.uid.isNotBlank(),
                            online = when {
                                p.uid == me.uid -> true
                                author != null -> author.isOnlineNow(now)
                                else -> null
                            },
                            onClick = { onOpenProfile(p.uid) }
                        ) {
                            Text(Logic.safePublicName(p.name), fontWeight = FontWeight.Bold)
                            when {
                                p.uid == me.uid -> PresenceLabel(true, now, now)
                                author != null -> PresenceLabel(author, now)
                            }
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
                        TextButton(onClick = {
                            val ref = FirebaseFirestore.getInstance()
                                .collection("posts").document(p.id)
                            val op = if (me.uid in p.likes)
                                ref.update("likes", FieldValue.arrayRemove(me.uid))
                            else ref.update("likes", FieldValue.arrayUnion(me.uid))
                            op.addOnFailureListener { error = it.message }
                        }) { Text("♥ ${p.likes.size}") }
                        TextButton(onClick = {
                            commentsFor = if (commentsFor == p.id) null else p.id
                        }) { Text("💬 Comments") }
                    }
                    if (commentsFor == p.id) {
                        PostComments(
                            me, p.id, presence.users, now, onOpenProfile
                        ) { error = it }
                    }
                }
            }
        }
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
    presenceUsers: List<UserProfile> = emptyList(),
    nowMillis: Long = System.currentTimeMillis(),
    onOpenProfile: (String) -> Unit = {},
    onError: (String) -> Unit
) {
    var comments by remember(postId) { mutableStateOf<List<PostComment>>(emptyList()) }
    var draft by remember(postId) { mutableStateOf("") }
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
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (comments.isEmpty()) Text("Comments ഇല്ല.", color = RockMuted)
        comments.forEach { c ->
            val author = presenceUsers.firstOrNull { it.uid == c.uid }
            Row(verticalAlignment = Alignment.CenterVertically) {
                AvatarWithPresence(
                    Logic.safePublicName(c.name), 30,
                    online = when {
                        c.uid == me.uid -> true
                        author != null -> author.isOnlineNow(nowMillis)
                        else -> null
                    }
                )
                Spacer(Modifier.padding(horizontal = 4.dp))
                Text(
                    Logic.safePublicName(c.name),
                    fontWeight = FontWeight.Bold,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = if (c.uid.isNotBlank())
                        Modifier.clickable { onOpenProfile(c.uid) } else Modifier
                )
                Text(
                    ": ${Logic.redactEmails(c.text)}",
                    style = MaterialTheme.typography.bodyMedium
                )
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                draft, { draft = it }, label = { Text("Comment എഴുതൂ") },
                modifier = Modifier.weight(1f), singleLine = true,
                shape = RoundedCornerShape(16.dp)
            )
            TextButton(onClick = {
                val t = draft.trim().take(500)
                if (t.isBlank()) return@TextButton
                FirebaseFirestore.getInstance().collection("posts").document(postId)
                    .collection("comments")
                    .add(
                        mapOf(
                            "uid" to me.uid,
                            "name" to me.displayName.ifBlank { "ROCK CHAT" },
                            "text" to t,
                            "createdAt" to FieldValue.serverTimestamp()
                        )
                    )
                    .addOnSuccessListener { draft = "" }
                    .addOnFailureListener { onError(it.message ?: "Comment failed") }
            }) { Text("➤") }
        }
    }
}

@Composable
fun CallsScreen(me: UserProfile) {
    var calls by remember { mutableStateOf<List<String>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    DisposableEffect(Unit) {
        val reg = FirebaseFirestore.getInstance().collection("calls")
            .whereArrayContains("members", me.uid).limit(50)
            .addSnapshotListener { s, e ->
                if (e != null) error = e.message
                else calls = s?.documents?.map {
                    "${it.getString("type") ?: "Call"} • ${it.getString("status") ?: ""}"
                } ?: emptyList()
            }
        onDispose { reg.remove() }
    }
    Column(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        AppHeader("Calls", "Call history")
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        if (calls.isEmpty()) {
            Text("No calls yet. Open a chat to start a call when native calling is enabled.", color = RockMuted)
        }
        LazyColumn { items(calls) { Text(it, Modifier.padding(8.dp)) } }
    }
}

@Composable
fun AdminScreen(me: UserProfile) {
    var info by remember { mutableStateOf("Checking admin access…") }
    var reports by remember { mutableStateOf<List<String>>(emptyList()) }
    LaunchedEffect(Unit) {
        val db = FirebaseFirestore.getInstance()
        db.collection("users").limit(200).get()
            .addOnSuccessListener {
                info = "Users loaded: ${it.size()}. Private profiles and E2EE DM text are not shown."
            }
            .addOnFailureListener { info = it.message ?: "Admin access denied" }
        db.collection("reports").limit(50).get()
            .addOnSuccessListener { s ->
                reports = s.documents.map { it.getString("reason") ?: "Report" }
            }
    }
    Column(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        AppHeader("Admin", "Admin only · enforced by Firestore rules")
        Text(info)
        Text("Reports", fontWeight = FontWeight.Bold)
        if (reports.isEmpty()) Text("No reports loaded.", color = RockMuted)
        LazyColumn { items(reports) { Text(it, Modifier.padding(8.dp)) } }
    }
}
