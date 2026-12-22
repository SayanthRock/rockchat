package com.sayanthrock.rockchat.ui

import android.content.Intent
import android.net.Uri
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
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.UserProfile
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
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
    onTab: (String) -> Unit
) {
    val state by vm.state.collectAsState()
    LaunchedEffect(profile.uid) { vm.start(profile.uid) }
    val name = profile.displayName.ifBlank { "സുഹൃത്തേ" }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp)
    ) {
        AppHeader("ROCK CHAT", "ഹലോ, $name 👋")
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
                Column(horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier.clickable { onOpenRoom(room.id) }) {
                    Box(Modifier.border(3.dp, RockViolet, CircleShape).padding(2.dp)) {
                        AvatarCircle(title, 58)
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
                ChatRow(
                    Logic.roomTitle(room, profile.uid, state.memberNames),
                    room.lastMessage.ifBlank { "സന്ദേശം അയക്കൂ" },
                    room.lastAtMillis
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
fun ChatRow(title: String, last: String, atMillis: Long, onClick: () -> Unit) {
    Card(
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth().clickable { onClick() }
    ) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            AvatarCircle(title)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(title, fontWeight = FontWeight.Bold, maxLines = 1,
                    overflow = TextOverflow.Ellipsis)
                Text(last, color = RockMuted, maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = MaterialTheme.typography.bodyMedium)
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
    onProfile: () -> Unit,
    onNotifications: () -> Unit
) {
    val state by vm.state.collectAsState()
    var dialog by remember { mutableStateOf<String?>(null) }
    var dialogError by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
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
                Text("${state.rooms.size} ചാറ്റ്", color = RockMuted,
                    style = MaterialTheme.typography.bodySmall)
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
                        room.lastAtMillis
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
fun StoriesScreen(profile: UserProfile) {
    val stories = remember { mutableStateListOf<StoryItem>() }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var draft by remember { mutableStateOf("") }
    var posting by remember { mutableStateOf(false) }
    var viewing by remember { mutableStateOf<StoryItem?>(null) }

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

    Column(Modifier.fillMaxSize().padding(18.dp)) {
        AppHeader("സ്റ്റോറി 📸", "Website-ലെ അതേ സ്റ്റോറികൾ • 24 മണിക്കൂർ")
        Spacer(Modifier.height(16.dp))
        Card(
            shape = RoundedCornerShape(24.dp),
            colors = CardDefaults.cardColors(containerColor = RockCard),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(Modifier.padding(16.dp)) {
                OutlinedTextField(
                    draft, { draft = it },
                    label = { Text("നിങ്ങളുടെ സ്റ്റോറി എഴുതൂ") },
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(10.dp))
                Button(
                    onClick = {
                        val text = draft.trim().take(300)
                        if (text.isBlank()) return@Button
                        posting = true
                        FirebaseFirestore.getInstance().collection("statuses").add(
                            mapOf(
                                "uid" to profile.uid,
                                "name" to profile.displayName.ifBlank { "ROCK CHAT" },
                                "text" to text,
                                "closeOnly" to false,
                                "audience" to emptyList<String>(),
                                "createdAt" to Timestamp.now(),
                                "expiresAt" to Timestamp(
                                    Date(System.currentTimeMillis() + 24 * 3600 * 1000)
                                )
                            )
                        ).addOnCompleteListener {
                            posting = false
                            if (it.isSuccessful) draft = ""
                            else error = it.exception?.message
                        }
                    },
                    enabled = !posting && draft.isNotBlank(),
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                    shape = RoundedCornerShape(16.dp)
                ) { Text(if (posting) "Post ചെയ്യുന്നു…" else "സ്റ്റോറി post ചെയ്യൂ") }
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
                    ChatRow(
                        s.name,
                        s.text.ifBlank { "📷 Story" },
                        s.atMillis
                    ) { viewing = s }
                }
            }
        }
    }

    viewing?.let { s ->
        AlertDialog(
            onDismissRequest = { viewing = null },
            title = { Text(s.name) },
            text = {
                Column {
                    Text(s.text.ifBlank { "📷 Story" }, fontSize = 20.sp)
                    if (s.mediaUrl.isNotBlank()) {
                        Spacer(Modifier.height(10.dp))
                        Text("📷 Photo story — website-ൽ full screen കാണാം.",
                            color = RockMuted)
                    }
                    if (s.atMillis > 0) {
                        Spacer(Modifier.height(8.dp))
                        Text(formatTime(s.atMillis), color = RockMuted)
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { viewing = null }) { Text("അടയ്ക്കൂ") }
            }
        )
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
    val context = LocalContext.current
    var name by remember(profile.uid) { mutableStateOf(profile.displayName) }
    var bio by remember(profile.uid) { mutableStateOf(profile.bio) }
    var photo by remember(profile.uid) { mutableStateOf(profile.photoURL) }
    var username by remember(profile.uid) { mutableStateOf(profile.username) }
    LaunchedEffect(profile.uid) { vm.start(profile.uid) }

    LazyColumn(Modifier.fillMaxSize().padding(18.dp)) {
        item {
            AppHeader("പ്രൊഫൈൽ", "Settings")
            Spacer(Modifier.height(18.dp))
            Card(
                shape = RoundedCornerShape(28.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    Modifier.fillMaxWidth().padding(22.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    AvatarCircle(name.ifBlank { "R" }, 92)
                    Spacer(Modifier.height(12.dp))
                    Text(name.ifBlank { "ROCK CHAT" },
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Bold)
                    if (username.isNotBlank()) {
                        Text("@$username", color = RockAccent)
                    }
                    if (bio.isNotBlank()) {
                        Spacer(Modifier.height(6.dp))
                        Text(bio, color = RockMuted)
                    }
                }
            }
            Spacer(Modifier.height(16.dp))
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
            Spacer(Modifier.height(14.dp))
            Button(
                onClick = { vm.saveProfile(profile.uid, name, bio, photo, username) },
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
                onClick = {
                    context.startActivity(
                        Intent(Intent.ACTION_VIEW,
                            Uri.parse("https://rockchat-app.vercel.app"))
                    )
                },
                modifier = Modifier.fillMaxWidth().height(52.dp),
                shape = RoundedCornerShape(18.dp)
            ) { Text("🌐 Website app തുറക്കൂ") }
            Spacer(Modifier.height(10.dp))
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
