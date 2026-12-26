package com.sayanthrock.rockchat.ui

import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.firebase.Timestamp
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.sayanthrock.rockchat.data.FirestoreChunkUpload
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.UserProfile
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext

val RockAccent = Color(0xFF2E7CF6)
val RockViolet = Color(0xFF7C4DFF)
val RockCard = Color(0xFF162033)
val RockMuted = Color(0xFF9FB0C3)

@Composable
fun AvatarCircle(name: String, size: Int = 52) {
    val initial = name.trim().firstOrNull()?.uppercase() ?: "R"
    Box(
        Modifier.size(size.dp).clip(CircleShape)
            .background(Brush.linearGradient(listOf(RockAccent, RockViolet))),
        contentAlignment = Alignment.Center
    ) {
        Text(initial, color = Color.White, fontWeight = FontWeight.Bold,
            fontSize = (size / 2.4).sp)
    }
}

@Composable
fun AppHeader(title: String, subtitle: String = "") {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(44.dp).clip(RoundedCornerShape(14.dp))
                .background(Brush.linearGradient(listOf(RockAccent, RockViolet))),
            contentAlignment = Alignment.Center
        ) { Text("R", color = Color.White, fontWeight = FontWeight.Black, fontSize = 22.sp) }
        Spacer(Modifier.width(12.dp))
        Column {
            Text(title, style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold)
            if (subtitle.isNotBlank()) {
                Text(subtitle, color = RockMuted, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
fun AuthScreen(vm: AuthViewModel) {
    val state by vm.state.collectAsState()
    val context = LocalContext.current
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        AppHeader("ROCK CHAT", "ചാറ്റ് • കോൾ • സ്റ്റോറി • ROCK AI")
        Spacer(Modifier.height(28.dp))
        Card(
            shape = RoundedCornerShape(28.dp),
            colors = CardDefaults.cardColors(containerColor = RockCard),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(Modifier.padding(22.dp)) {
                Text("സ്വാഗതം 👋", style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(8.dp))
                Text(
                    "Website-ലെ അതേ അക്കൗണ്ട്. Google ഉപയോഗിച്ച് login ചെയ്യൂ.",
                    color = RockMuted
                )
                state.error?.let {
                    Spacer(Modifier.height(12.dp))
                    Text(it, color = MaterialTheme.colorScheme.error)
                }
                Spacer(Modifier.height(20.dp))
                Button(
                    onClick = { vm.signInWithGoogle(context) },
                    enabled = !state.busy,
                    modifier = Modifier.fillMaxWidth().height(54.dp),
                    shape = RoundedCornerShape(18.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = RockAccent)
                ) { Text("Google ഉപയോഗിച്ച് തുടരൂ", fontWeight = FontWeight.Bold) }
                if (state.busy) {
                    Spacer(Modifier.height(16.dp))
                    CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally))
                }
            }
        }
    }
}

@Composable
fun HomeScreen(
    profile: UserProfile,
    vm: RoomsViewModel,
    onOpenRoom: (String) -> Unit,
    onOpenProfile: (String) -> Unit = {},
    onTab: (String) -> Unit
) {
    val state by vm.state.collectAsState()
    LaunchedEffect(profile.uid) { vm.start(profile.uid) }
    val presence = rememberPresenceUsers(profile.uid)
    val now = rememberNowMillis()
    var homeError by remember { mutableStateOf<String?>(null) }
    val name = Logic.safePublicName(profile.displayName, profile.username)
        .takeIf { profile.displayName.isNotBlank() } ?: "സുഹൃത്തേ"
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp)
    ) {
        AppHeader("ROCK CHAT", "ഹലോ, $name 👋")
        Spacer(Modifier.height(16.dp))
        OnlineNowSection(
            presence = presence,
            nowMillis = now,
            maxRows = 5,
            onOpenProfile = onOpenProfile,
            onMessage = { user ->
                openDmWith(profile.uid, user, onOpenRoom) { homeError = it }
            }
        )
        homeError?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error)
        }
        Spacer(Modifier.height(20.dp))
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier.clickable { onTab("stories") }) {
                Box(
                    Modifier.size(62.dp).clip(CircleShape)
                        .border(3.dp, RockAccent, CircleShape)
                        .background(RockCard),
                    contentAlignment = Alignment.Center
                ) { Text("＋", fontSize = 26.sp, color = RockAccent) }
                Text("സ്റ്റോറി", style = MaterialTheme.typography.bodySmall)
            }
            state.rooms.take(8).forEach { room ->
                val title = Logic.roomTitle(room, profile.uid, state.memberNames)
                val other = dmOtherUid(room, profile.uid)
                    ?.let { uid -> presence.users.firstOrNull { it.uid == uid } }
                Column(horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier.clickable { onOpenRoom(room.id) }) {
                    Box(Modifier.border(3.dp, RockViolet, CircleShape).padding(2.dp)) {
                        AvatarWithPresence(
                            Logic.safePublicName(title), 58,
                            online = other?.isOnlineNow(now)
                        )
                    }
                    Text(title.take(9), style = MaterialTheme.typography.bodySmall,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        Spacer(Modifier.height(22.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            QuickCard("💬", "ചാറ്റുകൾ", "${state.rooms.size} ചാറ്റ്", Modifier.weight(1f)) {
                onTab("chats")
            }
            QuickCard("🤖", "ROCK AI", "ചോദിക്കൂ", Modifier.weight(1f)) { onTab("ai") }
        }
        Spacer(Modifier.height(12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            QuickCard("📸", "സ്റ്റോറി", "24 മണിക്കൂർ", Modifier.weight(1f)) { onTab("stories") }
            QuickCard("👤", "പ്രൊഫൈൽ", "Settings", Modifier.weight(1f)) { onTab("profile") }
        }
        Spacer(Modifier.height(24.dp))
        Text("സമീപകാല ചാറ്റുകൾ", style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(10.dp))
        if (state.loading) CircularProgressIndicator()
        else if (state.rooms.isEmpty()) {
            Text("ചാറ്റുകൾ ഇല്ല. ചാറ്റുകൾ tab-ൽ പുതിയത് തുടങ്ങൂ.", color = RockMuted)
        } else {
            state.rooms.take(6).forEach { room ->
                val otherUid = dmOtherUid(room, profile.uid)
                val other = otherUid
                    ?.let { uid -> presence.users.firstOrNull { it.uid == uid } }
                ChatRow(
                    Logic.roomTitle(room, profile.uid, state.memberNames),
                    room.lastMessage.ifBlank { "സന്ദേശം അയക്കൂ" },
                    room.lastAtMillis,
                    onAvatarClick = otherUid
                        ?.let { other -> { onOpenProfile(other) } },
                    online = other?.isOnlineNow(now),
                    presenceText = other?.let {
                        Logic.presenceLabel(it.online, it.lastSeenMillis, now)
                    }
                ) { onOpenRoom(room.id) }
                Spacer(Modifier.height(10.dp))
            }
        }
    }
}

@Composable
private fun QuickCard(
    emoji: String, title: String, sub: String,
    modifier: Modifier = Modifier, onClick: () -> Unit
) {
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = modifier.clickable { onClick() }
    ) {
        Column(Modifier.padding(18.dp)) {
            Text(emoji, fontSize = 28.sp)
            Spacer(Modifier.height(8.dp))
            Text(title, fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(sub, color = RockMuted, style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
/** The other member's uid for a 1-1 DM room, else null. */
fun dmOtherUid(room: com.sayanthrock.rockchat.data.Room, myUid: String): String? =
    if (room.type == "dm") room.members.firstOrNull { it != myUid } else null

@Composable
fun ChatRow(
    title: String, last: String, atMillis: Long,
    onAvatarClick: (() -> Unit)? = null,
    // Presence of the other person (DM/story author); null = not a person
    // row (group/channel), so no dot is shown.
    online: Boolean? = null,
    presenceText: String? = null,
    onClick: () -> Unit
) {
    Card(
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth().clickable { onClick() }
    ) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            // Avatar tap opens that user's public profile (DM rows); the rest
            // of the row still opens the chat/story as before.
            Box(
                if (onAvatarClick != null) Modifier.clickable { onAvatarClick() }
                else Modifier
            ) { AvatarWithPresence(Logic.safePublicName(title), online = online) }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(Logic.safePublicName(title), fontWeight = FontWeight.Bold, maxLines = 1,
                    overflow = TextOverflow.Ellipsis)
                Text(last, color = RockMuted, maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.bodyMedium)
                if (presenceText != null) {
                    Text(
                        if (online == true) "🟢 $presenceText" else presenceText,
                        color = if (online == true) RockOnline else RockMuted,
                        fontWeight = if (online == true) FontWeight.Bold
                        else FontWeight.Normal,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }
            if (atMillis > 0) {
                Text(formatTime(atMillis), color = RockMuted,
                    style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
fun RoomsScreen(
    uid: String,
    vm: RoomsViewModel,
    onOpenRoom: (String) -> Unit,
    onOpenProfile: (String) -> Unit = {},
    onProfile: () -> Unit,
    onNotifications: () -> Unit
) {
    val state by vm.state.collectAsState()
    var dialog by remember { mutableStateOf<String?>(null) }
    var dialogError by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    val presence = rememberPresenceUsers(uid)
    val now = rememberNowMillis()
    val onlineCount = presence.users.count { it.isOnlineNow(now) }
    LaunchedEffect(uid) { vm.start(uid) }
    val rooms = state.rooms.filter {
        query.isBlank() ||
            Logic.roomTitle(it, uid, state.memberNames).contains(query, true) ||
            it.lastMessage.contains(query, true)
    }

    Column(Modifier.fillMaxSize().padding(18.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("ചാറ്റുകൾ", style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.Bold)
                Text(
                    "${state.rooms.size} ചാറ്റ് · 🟢 $onlineCount online now",
                    color = if (onlineCount > 0) RockOnline else RockMuted,
                    style = MaterialTheme.typography.bodySmall
                )
            }
            TextButton(onClick = onNotifications) { Text("🔔") }
            TextButton(onClick = onProfile) { Text("👤") }
        }
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            query, { query = it }, label = { Text("🔍 ചാറ്റ് തിരയൂ") },
            modifier = Modifier.fillMaxWidth(), singleLine = true,
            shape = RoundedCornerShape(20.dp)
        )
        Spacer(Modifier.height(12.dp))
        Row(
            Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Button(onClick = { dialog = "dm" }, shape = RoundedCornerShape(16.dp)) {
                Text("＋ പുതിയ DM")
            }
            OutlinedButton(onClick = { dialog = "group" },
                shape = RoundedCornerShape(16.dp)) { Text("👥 പുതിയ ഗ്രൂപ്പ്") }
            OutlinedButton(
                onClick = {
                    vm.openSaved(uid) { id, err ->
                        if (id != null) onOpenRoom(id) else dialogError = err
                    }
                },
                shape = RoundedCornerShape(16.dp)
            ) { Text("🔖 Saved") }
        }
        dialogError?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error)
        }
        state.error?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error)
        }
        Spacer(Modifier.height(14.dp))
        if (state.loading) {
            CircularProgressIndicator()
        } else if (rooms.isEmpty()) {
            Text("ചാറ്റുകൾ ഇല്ല. പുതിയ DM തുടങ്ങൂ.", color = RockMuted)
        } else {
            LazyColumn(
                Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(rooms, key = { it.id }) { room ->
                    val otherUid = dmOtherUid(room, uid)
                    val other = otherUid
                        ?.let { id -> presence.users.firstOrNull { it.uid == id } }
                    ChatRow(
                        Logic.roomTitle(room, uid, state.memberNames),
                        room.lastMessage.ifBlank {
                            when (room.type) {
                                "group" -> "ഗ്രൂപ്പ് ചാറ്റ്"
                                "channel" -> "ചാനൽ"
                                "lobby" -> "Lobby"
                                "saved" -> "Saved messages"
                                else -> "സന്ദേശം അയക്കൂ"
                            }
                        },
                        room.lastAtMillis,
                        onAvatarClick = otherUid
                            ?.let { other -> { onOpenProfile(other) } },
                        online = other?.isOnlineNow(now),
                        presenceText = other?.let {
                            Logic.presenceLabel(it.online, it.lastSeenMillis, now)
                        }
                    ) { onOpenRoom(room.id) }
                }
            }
        }
    }

    if (dialog != null) {
        var first by remember(dialog) { mutableStateOf("") }
        var second by remember(dialog) { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { dialog = null },
            title = { Text(if (dialog == "dm") "പുതിയ DM" else "പുതിയ ഗ്രൂപ്പ്") },
            text = {
                Column {
                    OutlinedTextField(
                        first, { first = it },
                        label = {
                            Text(if (dialog == "dm") "മറ്റേ user id (uid)" else "ഗ്രൂപ്പ് പേര്")
                        },
                        singleLine = true
                    )
                    if (dialog == "group") {
                        Spacer(Modifier.height(8.dp))
                        OutlinedTextField(
                            second, { second = it },
                            label = { Text("Member uids, comma ഇട്ട്") },
                            singleLine = false
                        )
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val done: (String?, String?) -> Unit = { id, err ->
                        dialog = null
                        if (id != null) onOpenRoom(id) else dialogError = err
                    }
                    if (dialog == "dm") vm.createDm(uid, first, done)
                    else vm.createGroup(uid, first, second, done)
                }) { Text("ഉണ്ടാക്കൂ") }
            },
            dismissButton = {
                TextButton(onClick = { dialog = null }) { Text("വേണ്ട") }
            }
        )
    }
}

data class StoryItem(
    val id: String, val uid: String, val name: String,
    val text: String, val mediaUrl: String, val atMillis: Long
)

@Composable
fun StoriesScreen(profile: UserProfile, onOpenProfile: (String) -> Unit = {}) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val stories = remember { mutableStateListOf<StoryItem>() }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var draft by remember { mutableStateOf("") }
    var posting by remember { mutableStateOf(false) }
    var uploadLabel by remember { mutableStateOf<String?>(null) }
    var uploadPct by remember { mutableStateOf<Int?>(null) }
    var viewing by remember { mutableStateOf<StoryItem?>(null) }
    val presence = rememberPresenceUsers(profile.uid)
    val now = rememberNowMillis()
    val textFocus = remember { FocusRequester() }

    DisposableEffect(profile.uid) {
        val reg = FirebaseFirestore.getInstance().collection("statuses")
            .whereEqualTo("closeOnly", false)
            .orderBy("createdAt", Query.Direction.DESCENDING)
            .limit(50)
            .addSnapshotListener { snap, e ->
                loading = false
                if (e != null) {
                    error = e.message
                    return@addSnapshotListener
                }
                stories.clear()
                snap?.documents?.forEach { d ->
                    val expires = d.getTimestamp("expiresAt")?.toDate()?.time ?: 0L
                    if (expires == 0L || expires > System.currentTimeMillis()) {
                        stories.add(
                            StoryItem(
                                d.id,
                                d.getString("uid") ?: "",
                                d.getString("name") ?: "ROCK CHAT",
                                d.getString("text") ?: "",
                                d.getString("mediaUrl") ?: "",
                                d.getTimestamp("createdAt")?.toDate()?.time ?: 0L
                            )
                        )
                    }
                }
            }
        onDispose { reg.remove() }
    }

    fun postStory(text: String, mediaUrl: String?) {
        val data = mutableMapOf<String, Any>(
            "uid" to profile.uid,
            "name" to profile.displayName.ifBlank { "ROCK CHAT" },
            "text" to text.trim().take(300).ifBlank { "Story" },
            "closeOnly" to false,
            "audience" to emptyList<String>(),
            "createdAt" to Timestamp.now(),
            "expiresAt" to Timestamp(Date(System.currentTimeMillis() + 24 * 3600 * 1000))
        )
        if (!mediaUrl.isNullOrBlank()) data["mediaUrl"] = mediaUrl
        FirebaseFirestore.getInstance().collection("statuses").add(data)
            .addOnFailureListener { error = it.message }
    }

    fun uploadStories(uris: List<Uri>) {
        if (uris.isEmpty() || posting) return
        posting = true
        error = null
        scope.launch {
            var done = 0
            for ((index, uri) in uris.take(10).withIndex()) {
                try {
                    uploadLabel = "Checking type & size… (${index + 1}/${uris.size})"
                    uploadPct = 0
                    val result = FirestoreChunkUpload.uploadUri(
                        context, profile.uid, uri, "story"
                    ) { pct ->
                        uploadPct = pct
                        uploadLabel = "Upload ചെയ്യുന്നു ${index + 1}/${uris.size} • $pct%"
                    }
                    postStory(draft, result.url)
                    done++
                } catch (e: Exception) {
                    error = e.message ?: "Story upload failed."
                }
            }
            if (done > 0) draft = ""
            posting = false
            uploadLabel = null
            uploadPct = null
        }
    }

    val cameraLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.TakePicturePreview()
    ) { bitmap ->
        if (bitmap == null || posting) return@rememberLauncherForActivityResult
        posting = true
        error = null
        scope.launch {
            try {
                uploadLabel = "Checking type & size…"
                uploadPct = 0
                val bytes = ByteArrayOutputStream().also {
                    bitmap.compress(Bitmap.CompressFormat.JPEG, 88, it)
                }.toByteArray()
                val result = FirestoreChunkUpload.uploadBytes(
                    profile.uid, bytes, "camera-${System.currentTimeMillis()}.jpg",
                    "image/jpeg", "story"
                ) { pct ->
                    uploadPct = pct
                    uploadLabel = "Upload ചെയ്യുന്നു • $pct%"
                }
                postStory(draft, result.url)
                draft = ""
            } catch (e: Exception) {
                error = e.message ?: "Camera story failed."
            } finally {
                posting = false
                uploadLabel = null
                uploadPct = null
            }
        }
    }

    val mediaPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.PickMultipleVisualMedia(10)
    ) { uris -> uploadStories(uris) }

    Column(Modifier.fillMaxSize().padding(18.dp)) {
        AppHeader("സ്റ്റോറി 📸", "Website-ലെ അതേ സ്റ്റോറികൾ • 24 മണിക്കൂർ")
        Spacer(Modifier.height(16.dp))
        Text("Create story", style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            StoryChooserCard("📷", "Camera", Modifier.weight(1f)) {
                if (!posting) cameraLauncher.launch(null)
            }
            StoryChooserCard("🖼️", "Photos/videos", Modifier.weight(1f)) {
                if (!posting) mediaPicker.launch(
                    PickVisualMediaRequest(
                        ActivityResultContracts.PickVisualMedia.ImageAndVideo
                    )
                )
            }
            StoryChooserCard("✍️", "Text", Modifier.weight(1f)) {
                textFocus.requestFocus()
            }
        }
        Spacer(Modifier.height(12.dp))
        Card(
            shape = RoundedCornerShape(24.dp),
            colors = CardDefaults.cardColors(containerColor = RockCard),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(Modifier.padding(16.dp)) {
                OutlinedTextField(
                    draft, { draft = it },
                    label = { Text("നിങ്ങളുടെ സ്റ്റോറി എഴുതൂ (photo-ക്ക് caption ആയും)") },
                    modifier = Modifier.fillMaxWidth().focusRequester(textFocus)
                )
                uploadLabel?.let {
                    Spacer(Modifier.height(10.dp))
                    Text(it, color = RockMuted)
                }
                uploadPct?.let { pct ->
                    Spacer(Modifier.height(6.dp))
                    LinearProgressIndicator(
                        progress = { pct / 100f },
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                Spacer(Modifier.height(10.dp))
                Button(
                    onClick = {
                        if (draft.isBlank() || posting) return@Button
                        posting = true
                        postStory(draft, null)
                        draft = ""
                        posting = false
                    },
                    enabled = !posting && draft.isNotBlank(),
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                    shape = RoundedCornerShape(16.dp)
                ) { Text(if (posting) "Post ചെയ്യുന്നു…" else "Text സ്റ്റോറി post ചെയ്യൂ") }
                Spacer(Modifier.height(6.dp))
                Text(
                    "Photo/video free upload limit 5 MB. Type-ഉം size-ഉം check " +
                        "ചെയ്തിട്ടേ upload തുടങ്ങൂ.",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
            }
        }
        error?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error)
        }
        Spacer(Modifier.height(16.dp))
        if (loading) CircularProgressIndicator()
        else if (stories.isEmpty()) Text("സ്റ്റോറികൾ ഇല്ല. ആദ്യത്തേത് post ചെയ്യൂ.", color = RockMuted)
        else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(stories, key = { it.id }) { s ->
                    val author = presence.users.firstOrNull { it.uid == s.uid }
                    ChatRow(
                        s.name,
                        s.text.ifBlank { "📷 Story" },
                        s.atMillis,
                        onAvatarClick = s.uid.takeIf { it.isNotBlank() }
                            ?.let { authorUid -> { onOpenProfile(authorUid) } },
                        online = when {
                            s.uid == profile.uid -> true
                            author != null -> author.isOnlineNow(now)
                            else -> null
                        },
                        presenceText = when {
                            s.uid == profile.uid -> "Online now (നിങ്ങൾ)"
                            author != null -> Logic.presenceLabel(
                                author.online, author.lastSeenMillis, now
                            )
                            else -> null
                        }
                    ) { viewing = s }
                }
            }
        }
    }

    viewing?.let { s ->
        AlertDialog(
            onDismissRequest = { viewing = null },
            title = { Text(Logic.safePublicName(s.name)) },
            text = {
                Column {
                    if (s.mediaUrl.isNotBlank()) {
                        RemoteImage(
                            s.mediaUrl,
                            Modifier.fillMaxWidth().height(320.dp)
                                .clip(RoundedCornerShape(18.dp))
                        )
                        Spacer(Modifier.height(10.dp))
                    }
                    Text(s.text.ifBlank { "📷 Story" }, fontSize = 20.sp)
                    if (s.atMillis > 0) {
                        Spacer(Modifier.height(8.dp))
                        Text(formatTime(s.atMillis), color = RockMuted)
                    }
                }
            },
            confirmButton = {
                Row {
                    if (s.uid.isNotBlank()) {
                        TextButton(onClick = {
                            viewing = null
                            onOpenProfile(s.uid)
                        }) { Text("👤 Profile") }
                    }
                    TextButton(onClick = { viewing = null }) { Text("അടയ്ക്കൂ") }
                }
            }
        )
    }
}

@Composable
private fun StoryChooserCard(
    emoji: String, title: String, modifier: Modifier = Modifier, onClick: () -> Unit
) {
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = modifier.height(104.dp).clickable { onClick() }
    ) {
        Column(
            Modifier.fillMaxSize().padding(14.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(emoji, fontSize = 30.sp)
            Spacer(Modifier.height(8.dp))
            Text(title, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
fun AiScreen() {
    var prompt by remember { mutableStateOf("") }
    var answer by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize().padding(18.dp)) {
        AppHeader("ROCK AI 🤖", "മലയാളത്തിലും ചോദിക്കാം")
        Spacer(Modifier.height(16.dp))
        Card(
            shape = RoundedCornerShape(24.dp),
            colors = CardDefaults.cardColors(containerColor = RockCard),
            modifier = Modifier.fillMaxWidth().weight(1f)
        ) {
            Box(Modifier.fillMaxSize().padding(18.dp)) {
                when {
                    busy -> CircularProgressIndicator(Modifier.align(Alignment.Center))
                    answer.isBlank() -> Text(
                        "എന്തെങ്കിലും ചോദിക്കൂ ✨\nഉദാ: ഒരു ചെറിയ കഥ പറയൂ",
                        color = RockMuted
                    )
                    else -> Text(
                        answer,
                        Modifier.verticalScroll(rememberScrollState())
                    )
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.Bottom) {
            OutlinedTextField(
                prompt, { prompt = it },
                label = { Text("ROCK AI-യോട് ചോദിക്കൂ") },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(20.dp)
            )
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = {
                    val q = prompt.trim()
                    if (q.isBlank() || busy) return@Button
                    busy = true
                    answer = ""
                    scope.launch {
                        answer = withContext(Dispatchers.IO) {
                            runCatching {
                                val url = URL(
                                    "https://text.pollinations.ai/" +
                                        URLEncoder.encode(
                                            "Reply in Malayalam unless asked otherwise. $q",
                                            "UTF-8"
                                        ).replace("+", "%20")
                                )
                                val conn = url.openConnection() as HttpURLConnection
                                conn.connectTimeout = 30000
                                conn.readTimeout = 60000
                                conn.inputStream.bufferedReader().use { it.readText() }
                            }.getOrElse {
                                "ക്ഷമിക്കണം, ഇപ്പോൾ മറുപടി കിട്ടിയില്ല. വീണ്ടും ശ്രമിക്കൂ."
                            }
                        }
                        busy = false
                    }
                },
                enabled = !busy,
                modifier = Modifier.height(56.dp),
                shape = RoundedCornerShape(18.dp)
            ) { Text("➤") }
        }
    }
}

@Composable
fun ProfileScreen(
    profile: UserProfile,
    vm: ProfileViewModel,
    onBack: () -> Unit,
    onSignOut: () -> Unit
) {
    val state by vm.state.collectAsState()
    var name by remember(profile.uid) { mutableStateOf(profile.displayName) }
    var bio by remember(profile.uid) { mutableStateOf(profile.bio) }
    var photo by remember(profile.uid) { mutableStateOf(profile.photoURL) }
    var cover by remember(profile.uid) { mutableStateOf(profile.coverURL) }
    var username by remember(profile.uid) { mutableStateOf(profile.username) }
    var tab by remember { mutableStateOf("posts") }
    var myPosts by remember { mutableStateOf<List<Triple<String, String, String>>>(emptyList()) }
    var myLikes by remember { mutableStateOf(0) }
    var friendsCount by remember { mutableStateOf<Int?>(null) }
    var friendsLabel by remember { mutableStateOf("Friends") }
    LaunchedEffect(profile.uid) { vm.start(profile.uid) }

    LaunchedEffect(profile.uid) {
        val db = FirebaseFirestore.getInstance()
        // My posts (text, imageUrl, id) + real like total for ROCK points.
        try {
            val snap = try {
                db.collection("posts").whereEqualTo("uid", profile.uid)
                    .orderBy("createdAt", Query.Direction.DESCENDING).limit(50)
                    .get().await()
            } catch (e: Exception) {
                db.collection("posts").whereEqualTo("uid", profile.uid)
                    .limit(50).get().await()
            }
            myPosts = snap.documents.map {
                Triple(it.id, it.getString("text") ?: "", it.getString("imageUrl") ?: "")
            }
            myLikes = snap.documents.sumOf {
                ((it.get("likes") as? List<*>)?.size ?: 0)
            }
        } catch (e: Exception) {
            myPosts = emptyList()
        }
        // Friends = following + close friends from the private profile when
        // readable; otherwise an honestly labelled people count.
        try {
            val priv = db.collection("users").document(profile.uid)
                .collection("private").document("profile").get().await()
            val following = (priv.get("following") as? List<*>)
                ?.filterIsInstance<String>() ?: emptyList()
            val close = (priv.get("closeFriends") as? List<*>)
                ?.filterIsInstance<String>() ?: emptyList()
            friendsCount = (following + close).distinct().size
            friendsLabel = "Friends"
        } catch (e: Exception) {
            try {
                val people = db.collection("users").limit(200).get().await()
                friendsCount = (people.size() - 1).coerceAtLeast(0)
                friendsLabel = "People"
            } catch (e2: Exception) {
                friendsCount = null
            }
        }
    }

    val rockPoints = myPosts.size * 10 + myLikes * 2

    LazyColumn(
        Modifier.fillMaxSize().padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            AppHeader("പ്രൊഫൈൽ", "Settings")
            Spacer(Modifier.height(18.dp))
            Card(
                shape = RoundedCornerShape(28.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.fillMaxWidth()) {
                    Box(
                        Modifier.fillMaxWidth().height(130.dp)
                            .background(
                                Brush.linearGradient(listOf(RockAccent, RockViolet))
                            )
                    ) {
                        if (cover.isNotBlank()) {
                            RemoteImage(cover, Modifier.fillMaxSize())
                        }
                    }
                    Column(
                        Modifier.fillMaxWidth().padding(22.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        AvatarWithPresence(name.ifBlank { "R" }, 92, online = true)
                        Spacer(Modifier.height(12.dp))
                        Text(name.ifBlank { "ROCK CHAT" },
                            style = MaterialTheme.typography.headlineSmall,
                            fontWeight = FontWeight.Bold)
                        if (username.isNotBlank()) {
                            Text("@$username", color = RockAccent)
                        }
                        Text(
                            "🟢 Online now (നിങ്ങൾ) · മറ്റുള്ളവർക്ക് ഇങ്ങനെ കാണാം",
                            color = RockOnline, fontWeight = FontWeight.Bold,
                            style = MaterialTheme.typography.bodySmall
                        )
                        if (bio.isNotBlank()) {
                            Spacer(Modifier.height(6.dp))
                            Text(bio, color = RockMuted)
                        }
                        Spacer(Modifier.height(16.dp))
                        Row(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceEvenly
                        ) {
                            ProfileStat("${friendsCount ?: "—"}", friendsLabel)
                            ProfileStat("${myPosts.size}", "Posts")
                            ProfileStat("$rockPoints", "ROCK points")
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "ROCK points = posts × 10 + likes × 2. Redeem option ഇല്ല.",
                            color = RockMuted, style = MaterialTheme.typography.bodySmall
                        )
                    }
                }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (tab == "posts") {
                    Button(onClick = { tab = "posts" }, shape = RoundedCornerShape(14.dp)) {
                        Text("Posts")
                    }
                } else {
                    OutlinedButton(onClick = { tab = "posts" },
                        shape = RoundedCornerShape(14.dp)) { Text("Posts") }
                }
                if (tab == "photos") {
                    Button(onClick = { tab = "photos" }, shape = RoundedCornerShape(14.dp)) {
                        Text("Photos")
                    }
                } else {
                    OutlinedButton(onClick = { tab = "photos" },
                        shape = RoundedCornerShape(14.dp)) { Text("Photos") }
                }
            }
        }
        val shown = if (tab == "photos") myPosts.filter { it.third.isNotBlank() }
        else myPosts
        if (shown.isEmpty()) {
            item {
                Text(
                    if (tab == "photos") "Photo posts ഇല്ല. Feed-ൽ photo post ചെയ്യൂ."
                    else "Posts ഇല്ല. Feed-ൽ ആദ്യ post ഇടൂ.",
                    color = RockMuted
                )
            }
        }
        items(shown, key = { it.first }) { post ->
            Card(
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (post.second.isNotBlank()) Text(post.second)
                    if (post.third.isNotBlank()) {
                        RemoteImage(
                            post.third,
                            Modifier.fillMaxWidth().height(220.dp)
                                .clip(RoundedCornerShape(16.dp))
                        )
                    }
                }
            }
        }
        item { InviteCard(profile) }
        item { LinkedDevicesSection(profile) }
        item {
            OutlinedTextField(name, { name = it }, label = { Text("പേര്") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(18.dp))
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(username, { username = it },
                label = { Text("Username") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(18.dp))
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(bio, { bio = it }, label = { Text("Bio") },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp))
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(photo, { photo = it },
                label = { Text("Photo URL") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(18.dp))
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(cover, { cover = it },
                label = { Text("Cover photo URL") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(18.dp))
            Spacer(Modifier.height(14.dp))
            Button(
                onClick = { vm.saveProfile(profile.uid, name, bio, photo, username, cover) },
                enabled = !state.saving,
                modifier = Modifier.fillMaxWidth().height(54.dp),
                shape = RoundedCornerShape(18.dp)
            ) { Text("പ്രൊഫൈൽ save ചെയ്യൂ", fontWeight = FontWeight.Bold) }
            Spacer(Modifier.height(20.dp))
            Card(
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(Modifier.padding(18.dp)) {
                    Text("Settings ⚙️", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                    Spacer(Modifier.height(12.dp))
                    Row(Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically) {
                        Text("🔔 Notifications", Modifier.weight(1f))
                        Switch(
                            checked = state.settings.notificationsEnabled,
                            onCheckedChange = {
                                vm.saveSettings(
                                    profile.uid,
                                    state.settings.copy(notificationsEnabled = it)
                                )
                            }
                        )
                    }
                    Row(Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically) {
                        Text("💬 Notification-ൽ message കാണിക്കൂ", Modifier.weight(1f))
                        Switch(
                            checked = state.settings.messagePreview,
                            onCheckedChange = {
                                vm.saveSettings(
                                    profile.uid,
                                    state.settings.copy(messagePreview = it)
                                )
                            }
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    Text("🌐 ഭാഷ: മലയാളം", color = RockMuted)
                    Text("🎨 Theme: Dark (website പോലെ)", color = RockMuted)
                }
            }
            state.error?.let {
                Spacer(Modifier.height(10.dp))
                Text(it, color = MaterialTheme.colorScheme.error)
            }
            state.info?.let {
                Spacer(Modifier.height(10.dp))
                Text("✅ Save ആയി", color = RockAccent)
            }
            Spacer(Modifier.height(16.dp))
            OutlinedButton(
                onClick = onSignOut,
                modifier = Modifier.fillMaxWidth().height(52.dp),
                shape = RoundedCornerShape(18.dp)
            ) { Text("Log out") }
            Spacer(Modifier.height(90.dp))
        }
    }
}

@Composable
private fun ProfileStat(value: String, label: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(value, fontWeight = FontWeight.Bold, fontSize = 20.sp)
        Text(label, color = RockMuted, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
fun NotificationsScreen(
    uid: String,
    vm: NotificationsViewModel,
    onBack: () -> Unit,
    onOpenRoom: (String) -> Unit
) {
    val items by vm.items.collectAsState()
    LaunchedEffect(uid) { vm.start(uid) }
    Column(Modifier.fillMaxSize().padding(18.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("‹") }
            Text("Notifications 🔔", style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold)
        }
        if (items.isEmpty()) {
            Spacer(Modifier.height(16.dp))
            Text("Notifications ഇല്ല.", color = RockMuted)
        }
        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(items, key = { it.id }) { n ->
                ChatRow(
                    (if (n.read) "" else "● ") + n.title.ifBlank { n.type },
                    n.body,
                    n.createdAtMillis
                ) {
                    vm.markRead(n.id)
                    if (n.roomId.isNotBlank()) onOpenRoom(n.roomId)
                }
            }
        }
    }
}

fun formatTime(millis: Long): String =
    SimpleDateFormat("d MMM, h:mm a", Locale("ml", "IN")).format(Date(millis))
