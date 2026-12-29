package com.sayanthrock.rockchat.ui

import android.content.Context
import android.content.Intent
import android.media.MediaPlayer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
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
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.sayanthrock.rockchat.data.FirestoreChunkUpload
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.UserProfile
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import org.json.JSONObject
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
    var onlinePeople by remember { mutableStateOf<List<UserProfile>>(emptyList()) }
    DisposableEffect(profile.uid) {
        val reg = FirebaseFirestore.getInstance().collection("users").limit(200)
            .addSnapshotListener { s, _ ->
                onlinePeople = s?.documents
                    ?.filter { it.id != profile.uid }
                    ?.map { UserProfile.from(it) }
                    ?.filter { Logic.isOnlineNow(it) }
                    ?.sortedBy { it.displayName.lowercase() }
                    ?: emptyList()
            }
        onDispose { reg.remove() }
    }
    val name = profile.displayName.ifBlank { "സുഹൃത്തേ" }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp)
    ) {
        AppHeader("ROCK CHAT", "ഹലോ, $name 👋")
        Spacer(Modifier.height(16.dp))
        Text(
            "🟢 ഇപ്പോൾ Online · Online now (${onlinePeople.size})",
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold
        )
        Spacer(Modifier.height(8.dp))
        if (onlinePeople.isEmpty()) {
            Text(
                "ഇപ്പോൾ മറ്റാരും online അല്ല. / Nobody else is online.",
                color = RockMuted
            )
        } else {
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                onlinePeople.forEach { p ->
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        modifier = Modifier.width(76.dp)
                            .clickable { onOpenProfile(p.uid) }
                    ) {
                        Box {
                            PrivacyAvatar(
                                profile.uid, p,
                                Logic.safePublicName(p.displayName, p.username),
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
                            Logic.safePublicName(p.displayName, p.username),
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.Bold, maxLines = 1,
                            overflow = TextOverflow.Ellipsis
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
        Spacer(Modifier.height(12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            QuickCard("🏘️", "Community", "Groups + announcements", Modifier.weight(1f)) {
                onTab("community")
            }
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
                    room.lastAtMillis,
                    onAvatarClick = dmOtherUid(room, profile.uid)
                        ?.let { other -> { onOpenProfile(other) } },
                    viewerUid = profile.uid,
                    ownerUid = dmOtherUid(room, profile.uid) ?: ""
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

/** The other member's uid for a 1-1 DM room, else null. */
fun dmOtherUid(room: com.sayanthrock.rockchat.data.Room, myUid: String): String? =
    if (room.type == "dm") room.members.firstOrNull { it != myUid } else null

@Composable
fun ChatRow(
    title: String, last: String, atMillis: Long,
    onAvatarClick: (() -> Unit)? = null,
    viewerUid: String = "",
    ownerUid: String = "",
    verified: Boolean = false,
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
            ) {
                if (ownerUid.isNotBlank()) {
                    PrivacyAvatarByUid(
                        viewerUid, ownerUid, Logic.safePublicName(title)
                    )
                } else {
                    AvatarCircle(Logic.safePublicName(title))
                }
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                NameWithBadge(
                    Logic.safePublicName(title), verified,
                    style = MaterialTheme.typography.bodyLarge
                )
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
    onOpenProfile: (String) -> Unit = {},
    onProfile: () -> Unit,
    onNotifications: () -> Unit
) {
    val state by vm.state.collectAsState()
    var dialog by remember { mutableStateOf<String?>(null) }
    var dialogError by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    var inviteGroupId by remember { mutableStateOf("") }
    var groupNote by remember { mutableStateOf<String?>(null) }
    // Web parity: Recent media hub + bulk archive/mute/delete + Archived view.
    var showArchived by remember { mutableStateOf(false) }
    var recentMediaOpen by remember { mutableStateOf(false) }
    var bulkSelect by remember { mutableStateOf(false) }
    var selectedChats by remember { mutableStateOf<Set<String>>(emptySet()) }
    var bulkBusy by remember { mutableStateOf(false) }
    var bulkDeleteConfirm by remember { mutableStateOf(false) }
    var bulkNote by remember { mutableStateOf<String?>(null) }
    var chatPrefs by remember { mutableStateOf<Map<String, ChatPref>>(emptyMap()) }
    val bulkScope = rememberCoroutineScope()
    fun exitBulkSelect() {
        bulkSelect = false
        selectedChats = emptySet()
        bulkDeleteConfirm = false
    }
    LaunchedEffect(uid) { vm.start(uid) }
    DisposableEffect(uid) {
        val reg = FirebaseFirestore.getInstance().collection("users")
            .document(uid).collection("chatPrefs")
            .addSnapshotListener { snap, _ ->
                chatPrefs = snap?.documents?.associate { doc ->
                    doc.id to ChatPref(
                        archived = doc.getBoolean("archived") ?: false,
                        muted = doc.getBoolean("muted") ?: false,
                        pinned = doc.getBoolean("pinned") ?: false
                    )
                } ?: emptyMap()
            }
        onDispose { reg.remove() }
    }
    val rooms = state.rooms.filter { room ->
        // Archived chats live in the Archived view, like the website.
        (chatPrefs[room.id]?.archived ?: false) == showArchived &&
            (query.isBlank() ||
                Logic.roomTitle(room, uid, state.memberNames).contains(query, true) ||
                room.lastMessage.contains(query, true))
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
            OutlinedButton(onClick = { recentMediaOpen = true },
                shape = RoundedCornerShape(16.dp)) {
                Text("🖼️ Recent media")
            }
            OutlinedButton(
                onClick = {
                    if (bulkSelect) exitBulkSelect() else bulkSelect = true
                },
                shape = RoundedCornerShape(16.dp)
            ) { Text(if (bulkSelect) "✕ Cancel select" else "☑️ Select chats") }
            OutlinedButton(
                onClick = { showArchived = !showArchived; exitBulkSelect() },
                shape = RoundedCornerShape(16.dp)
            ) {
                Text(
                    if (showArchived) "⬅️ Back to chats"
                    else "🗄️ Archived chats"
                )
            }
        }
        if (bulkSelect) {
            Spacer(Modifier.height(10.dp))
            Row(
                Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("${selectedChats.size} selected",
                    fontWeight = FontWeight.Bold)
                Button(
                    onClick = {
                        bulkBusy = true
                        bulkScope.launch {
                            bulkSetChatPref(
                                uid, selectedChats.toList(),
                                "archived", !showArchived
                            ).fold(
                                onSuccess = {
                                    bulkNote = if (showArchived)
                                        "Archive-ൽ നിന്ന് എടുത്തു / Unarchived."
                                    else "Archive ചെയ്തു — Archived-ൽ കാണാം / Archived."
                                    exitBulkSelect()
                                },
                                onFailure = {
                                    bulkNote = it.message
                                        ?: "Bulk chat option failed."
                                }
                            )
                            bulkBusy = false
                        }
                    },
                    enabled = !bulkBusy && selectedChats.isNotEmpty(),
                    shape = RoundedCornerShape(16.dp)
                ) { Text(if (showArchived) "🗄️ Unarchive" else "🗄️ Archive") }
                OutlinedButton(
                    onClick = {
                        bulkBusy = true
                        bulkScope.launch {
                            bulkSetChatPref(
                                uid, selectedChats.toList(), "muted", true
                            ).fold(
                                onSuccess = {
                                    bulkNote = "Mute ചെയ്തു / Muted."
                                    exitBulkSelect()
                                },
                                onFailure = {
                                    bulkNote = it.message
                                        ?: "Bulk chat option failed."
                                }
                            )
                            bulkBusy = false
                        }
                    },
                    enabled = !bulkBusy && selectedChats.isNotEmpty(),
                    shape = RoundedCornerShape(16.dp)
                ) { Text("🔇 Mute") }
                OutlinedButton(
                    onClick = { bulkDeleteConfirm = true },
                    enabled = !bulkBusy && selectedChats.isNotEmpty(),
                    shape = RoundedCornerShape(16.dp)
                ) { Text("🗑️ Delete") }
                TextButton(onClick = { exitBulkSelect() },
                    enabled = !bulkBusy) { Text("Cancel") }
            }
        }
        bulkNote?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = RockMuted)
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
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Public groups · പൊതു ഗ്രൂപ്പുകൾ (${state.publicGroups.size})",
                            fontWeight = FontWeight.Bold)
                        Text("Public: ആർക്കും കണ്ടെത്തി join ചെയ്യാം. Private: invite group id വെച്ച് request അയക്കൂ, admin approve ചെയ്യണം.",
                            color = RockMuted, style = MaterialTheme.typography.bodySmall)
                        state.publicGroups.forEach { group ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(group.title.ifBlank { "Group" },
                                        fontWeight = FontWeight.Bold)
                                    Text("Public · ${group.members.size} members" +
                                        if (group.description.isNotBlank())
                                            " · ${group.description}" else "",
                                        color = RockMuted,
                                        style = MaterialTheme.typography.bodySmall)
                                }
                                if (uid in group.members) {
                                    TextButton(onClick = { onOpenRoom(group.id) }) {
                                        Text("തുറക്കൂ")
                                    }
                                } else {
                                    Button(onClick = {
                                        vm.joinPublicGroup(group.id, uid) { err ->
                                            if (err == null) onOpenRoom(group.id)
                                            else dialogError = err
                                        }
                                    }) { Text("Join") }
                                }
                            }
                        }
                        OutlinedTextField(
                            inviteGroupId, { inviteGroupId = it },
                            label = { Text("Private group invite id") },
                            modifier = Modifier.fillMaxWidth(), singleLine = true
                        )
                        OutlinedButton(
                            onClick = {
                                vm.requestPrivateGroup(
                                    inviteGroupId, uid, "ROCK CHAT user"
                                ) { err ->
                                    groupNote = err ?: "Join request അയച്ചു. Admin approve ചെയ്താൽ group കാണും."
                                }
                            },
                            enabled = inviteGroupId.isNotBlank()
                        ) { Text("Join request അയക്കൂ") }
                        groupNote?.let { Text(it, color = RockMuted) }
                        Text("എന്റെ ചാറ്റുകൾ", fontWeight = FontWeight.Bold)
                    }
                }
                items(rooms, key = { it.id }) { room ->
                    val title = Logic.roomTitle(room, uid, state.memberNames)
                    val preview = room.lastMessage.ifBlank {
                        when (room.type) {
                            "group" -> "ഗ്രൂപ്പ് ചാറ്റ്"
                            "channel" -> "ചാനൽ"
                            "lobby" -> "Lobby"
                            "saved" -> "Saved messages"
                            else -> "സന്ദേശം അയക്കൂ"
                        }
                    } + when {
                        chatPrefs[room.id]?.muted == true -> "  🔇"
                        chatPrefs[room.id]?.pinned == true -> "  📌"
                        else -> ""
                    }
                    // Lobby is never bulk-selected (website parity).
                    val selectable = bulkSelect && room.id != "lobby" &&
                        room.type != "lobby"
                    if (selectable) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(
                                checked = room.id in selectedChats,
                                onCheckedChange = { checked ->
                                    selectedChats = if (checked)
                                        selectedChats + room.id
                                    else selectedChats - room.id
                                }
                            )
                            Box(Modifier.weight(1f)) {
                                ChatRow(
                                    title, preview, room.lastAtMillis,
                                    viewerUid = uid,
                                    ownerUid = dmOtherUid(room, uid) ?: ""
                                ) {
                                    selectedChats = if (room.id in selectedChats)
                                        selectedChats - room.id
                                    else selectedChats + room.id
                                }
                            }
                        }
                    } else {
                        ChatRow(
                            title, preview, room.lastAtMillis,
                            onAvatarClick = if (bulkSelect) null else
                                dmOtherUid(room, uid)
                                    ?.let { other -> { onOpenProfile(other) } },
                            viewerUid = uid,
                            ownerUid = dmOtherUid(room, uid) ?: ""
                        ) { if (!bulkSelect) onOpenRoom(room.id) }
                    }
                }
            }
        }
    }

    if (recentMediaOpen) {
        RecentMediaDialog(
            uid = uid,
            rooms = recentMediaRooms(
                state.rooms,
                chatPrefs.filterValues { it.archived }.keys
            ),
            titles = state.rooms.associate { room ->
                room.id to Logic.roomTitle(room, uid, state.memberNames)
            } + ("lobby" to "Lobby"),
            onClose = { recentMediaOpen = false },
            onOpenChat = { roomId ->
                recentMediaOpen = false
                onOpenRoom(roomId)
            }
        )
    }

    if (bulkDeleteConfirm) {
        AlertDialog(
            onDismissRequest = { if (!bulkBusy) bulkDeleteConfirm = false },
            title = { Text("🗑️ ${selectedChats.size} chat delete ചെയ്യണോ?") },
            text = {
                Text(
                    "തിരഞ്ഞെടുത്ത ${selectedChats.size} chat-ലെയും എല്ലാ " +
                        "സന്ദേശങ്ങളും നിങ്ങളുടെ ഫോണിൽ നിന്ന് delete ആകും. " +
                        "മറ്റുള്ളവർക്ക് അവരുടെ copy ഉണ്ടാകും. ഇത് തിരികെ " +
                        "എടുക്കാൻ പറ്റില്ല. / All messages in the " +
                        "${selectedChats.size} selected chats will be " +
                        "deleted for you only. Other people keep their " +
                        "copy. This cannot be undone."
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        bulkBusy = true
                        val count = selectedChats.size
                        bulkScope.launch {
                            bulkDeleteChatsForMe(uid, selectedChats.toList())
                                .fold(
                                    onSuccess = {
                                        bulkNote = "$count chat delete ചെയ്തു — " +
                                            "നിങ്ങൾക്ക് മാത്രം; മറ്റുള്ളവർക്ക് " +
                                            "അവരുടെ copy ഉണ്ടാകും. / " +
                                            "Deleted for you only."
                                        exitBulkSelect()
                                    },
                                    onFailure = {
                                        bulkNote = it.message
                                            ?: "Bulk delete failed."
                                        bulkDeleteConfirm = false
                                    }
                                )
                            bulkBusy = false
                        }
                    },
                    enabled = !bulkBusy && selectedChats.isNotEmpty()
                ) {
                    Text(
                        if (bulkBusy) "Deleting…"
                        else "🗑️ Delete ${selectedChats.size} chats"
                    )
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { bulkDeleteConfirm = false },
                    enabled = !bulkBusy
                ) { Text("Cancel / വേണ്ട") }
            }
        )
    }

    if (dialog != null) {
        var first by remember(dialog) { mutableStateOf("") }
        var second by remember(dialog) { mutableStateOf("") }
        var visibility by remember(dialog) { mutableStateOf("private") }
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
                        Spacer(Modifier.height(8.dp))
                        Text("Group visibility", fontWeight = FontWeight.Bold)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (visibility == "private") {
                                Button(onClick = { visibility = "private" }) {
                                    Text("Private")
                                }
                            } else {
                                OutlinedButton(onClick = { visibility = "private" }) {
                                    Text("Private")
                                }
                            }
                            if (visibility == "public") {
                                Button(onClick = { visibility = "public" }) {
                                    Text("Public")
                                }
                            } else {
                                OutlinedButton(onClick = { visibility = "public" }) {
                                    Text("Public")
                                }
                            }
                        }
                        Text(
                            if (visibility == "public")
                                "ആർക്കും കണ്ടെത്തി നേരിട്ട് join ചെയ്യാം."
                            else
                                "Invite + admin approval മാത്രം.",
                            color = RockMuted,
                            style = MaterialTheme.typography.bodySmall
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
                    else vm.createGroup(uid, first, second, visibility, done)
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
    val text: String, val mediaUrl: String, val atMillis: Long,
    val closeOnly: Boolean = false,
    val audience: List<String> = emptyList(),
    val expiresAtMillis: Long = 0L
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun StoriesScreen(profile: UserProfile, onOpenProfile: (String) -> Unit = {}) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var rawStories by remember { mutableStateOf<List<StoryItem>>(emptyList()) }
    var nowMillis by remember { mutableStateOf(System.currentTimeMillis()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var draft by remember { mutableStateOf("") }
    var posting by remember { mutableStateOf(false) }
    var uploadLabel by remember { mutableStateOf<String?>(null) }
    var uploadPct by remember { mutableStateOf<Int?>(null) }
    var viewing by remember { mutableStateOf<StoryItem?>(null) }
    var closeOnly by remember { mutableStateOf(false) }
    var closeFriends by remember { mutableStateOf<List<String>>(emptyList()) }
    var hiddenAuthors by remember { mutableStateOf<Set<String>>(emptySet()) }
    var showClosePicker by remember { mutableStateOf(false) }
    var highlightNote by remember { mutableStateOf<String?>(null) }
    val textFocus = remember { FocusRequester() }

    // My private lists: close friends (story audience) + muted/blocked
    // authors whose stories stay hidden.
    LaunchedEffect(profile.uid) {
        try {
            val priv = FirebaseFirestore.getInstance().collection("users")
                .document(profile.uid).collection("private").document("profile")
                .get().await()
            fun list(field: String) = (priv.get(field) as? List<*>)
                ?.filterIsInstance<String>() ?: emptyList()
            closeFriends = list("closeFriends")
            hiddenAuthors = (list("muted") + list("mutedUsers") + list("blocked")).toSet()
        } catch (e: Exception) {
            // Lists just start empty; posting still works for everyone.
        }
    }

    // Re-check expiry while the screen stays open.
    LaunchedEffect(Unit) {
        while (true) {
            kotlinx.coroutines.delay(15_000)
            nowMillis = System.currentTimeMillis()
        }
    }

    DisposableEffect(profile.uid) {
        val db = FirebaseFirestore.getInstance().collection("statuses")
        // One map per query: a story deleted/expired out of one query can
        // still legitimately arrive via another; the union is the list.
        // documentChanges REMOVED is what takes a deleted story out —
        // iterating snap.documents alone kept it forever.
        val byQuery = Array(3) { mutableMapOf<String, StoryItem>() }
        fun publish() {
            rawStories = byQuery.flatMap { it.values }
                .distinctBy { it.id }
                .sortedByDescending { it.atMillis }
        }
        fun listen(index: Int, query: com.google.firebase.firestore.Query) =
            query.limit(50).addSnapshotListener { snap, e ->
                loading = false
                if (e != null) {
                    error = e.message
                    return@addSnapshotListener
                }
                snap?.documentChanges?.forEach { change ->
                    val d = change.document
                    if (change.type ==
                        com.google.firebase.firestore.DocumentChange.Type.REMOVED
                    ) {
                        byQuery[index].remove(d.id)
                    } else {
                        byQuery[index][d.id] = StoryItem(
                            d.id,
                            d.getString("uid") ?: "",
                            d.getString("name") ?: "ROCK CHAT",
                            d.getString("text") ?: "",
                            d.getString("mediaUrl") ?: "",
                            d.getTimestamp("createdAt")?.toDate()?.time ?: 0L,
                            d.getBoolean("closeOnly") ?: false,
                            (d.get("audience") as? List<*>)
                                ?.filterIsInstance<String>() ?: emptyList(),
                            d.getTimestamp("expiresAt")?.toDate()?.time ?: 0L
                        )
                    }
                }
                publish()
            }
        // Public stories, close-friends stories shared with me, and my own
        // (rules enforce the audience; a story I am not in never arrives).
        val regs = listOf(
            listen(0, db.whereEqualTo("closeOnly", false)
                .orderBy("createdAt", Query.Direction.DESCENDING)),
            listen(1, db.whereArrayContains("audience", profile.uid)),
            listen(2, db.whereEqualTo("uid", profile.uid))
        )
        onDispose { regs.forEach { it.remove() } }
    }

    // Private/deactivated authors only for approved followers (and self);
    // expired stories drop out live; muted/blocked stay hidden.
    val authorProfiles = rememberAuthorProfiles(rawStories.map { it.uid })
    val stories = rawStories.filter { story ->
        Logic.isStoryLive(story.atMillis, story.expiresAtMillis, nowMillis) &&
            (story.uid == profile.uid || story.uid !in hiddenAuthors) &&
            Logic.canSeeAuthorContent(
                profile.uid, story.uid, authorProfiles[story.uid]
            )
    }
    // Close the viewer if its story is deleted/expires/becomes hidden.
    LaunchedEffect(stories.map { it.id }) {
        val open = viewing
        if (open != null && stories.none { it.id == open.id }) viewing = null
    }

    fun postStory(text: String, mediaUrl: String?) {
        val data = mutableMapOf<String, Any>(
            "uid" to profile.uid,
            "name" to profile.displayName.ifBlank { "ROCK CHAT" },
            "text" to text.trim().take(300).ifBlank { "Story" },
            // Close-friends story: audience is a snapshot of my close
            // friends list; rules let only them (and me) read it.
            "closeOnly" to closeOnly,
            "audience" to if (closeOnly) closeFriends else emptyList<String>(),
            "createdAt" to com.google.firebase.firestore.FieldValue.serverTimestamp(),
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
                        context, profile.uid, uri, "story",
                        closeOnly, if (closeOnly) closeFriends else emptyList()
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
                    "image/jpeg", "story",
                    closeOnly, if (closeOnly) closeFriends else emptyList()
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

    // One LazyColumn for the whole screen: the old scrolling Column around a
    // nested LazyColumn clipped the story list and fought for gestures.
    LazyColumn(Modifier.fillMaxSize().padding(18.dp)) {
      item {
        Column {
        AppHeader("സ്റ്റോറി 📸", "Website-ലെ അതേ സ്റ്റോറികൾ • 24 മണിക്കൂർ")
        Spacer(Modifier.height(16.dp))
        Text("Create story", style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(10.dp))
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (!closeOnly) {
                Button(onClick = { closeOnly = false },
                    shape = RoundedCornerShape(14.dp)) { Text("🌍 എല്ലാവർക്കും") }
            } else {
                OutlinedButton(onClick = { closeOnly = false },
                    shape = RoundedCornerShape(14.dp)) { Text("🌍 എല്ലാവർക്കും") }
            }
            if (closeOnly) {
                Button(onClick = { closeOnly = true },
                    shape = RoundedCornerShape(14.dp)) {
                    Text("💚 Close friends (${closeFriends.size})")
                }
            } else {
                OutlinedButton(onClick = { closeOnly = true },
                    shape = RoundedCornerShape(14.dp)) {
                    Text("💚 Close friends (${closeFriends.size})")
                }
            }
            TextButton(onClick = { showClosePicker = true }) {
                Text("തിരഞ്ഞെടുക്കൂ")
            }
        }
        if (closeOnly && closeFriends.isEmpty()) {
            Spacer(Modifier.height(6.dp))
            Text(
                "Close friends ആരും ഇല്ല. ആദ്യം തിരഞ്ഞെടുക്കൂ, അല്ലെങ്കിൽ story " +
                    "നിങ്ങൾക്ക് മാത്രമേ കാണൂ.",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
        }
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
        }
      }
      if (loading) {
          item { CircularProgressIndicator() }
      } else if (stories.isEmpty()) {
          item { Text("സ്റ്റോറികൾ ഇല്ല. ആദ്യത്തേത് post ചെയ്യൂ.", color = RockMuted) }
      } else {
          items(stories, key = { it.id }) { s ->
              ChatRow(
                  s.name,
                  s.text.ifBlank { "📷 Story" },
                  s.atMillis,
                  onAvatarClick = s.uid.takeIf { it.isNotBlank() }
                      ?.let { author -> { onOpenProfile(author) } },
                  viewerUid = profile.uid,
                  ownerUid = s.uid,
                  verified = authorProfiles[s.uid]?.verified == true
              ) { viewing = s }
              Spacer(Modifier.height(10.dp))
          }
      }
    }

    if (showClosePicker) {
        CloseFriendsPicker(
            me = profile,
            selected = closeFriends,
            onToggle = { uid, on ->
                closeFriends = if (on) (closeFriends + uid).distinct()
                else closeFriends - uid
            },
            onClose = { showClosePicker = false }
        )
    }
    highlightNote?.let {
        AlertDialog(
            onDismissRequest = { highlightNote = null },
            title = { Text("Highlights ⭐") },
            text = { Text(it) },
            confirmButton = {
                TextButton(onClick = { highlightNote = null }) { Text("ശരി") }
            }
        )
    }

    viewing?.let { s ->
        AlertDialog(
            onDismissRequest = { viewing = null },
            title = {
                NameWithBadge(
                    Logic.safePublicName(s.name),
                    authorProfiles[s.uid]?.verified == true,
                    style = MaterialTheme.typography.titleLarge
                )
            },
            text = {
                Column(
                    Modifier.heightIn(max = 520.dp)
                        .verticalScroll(rememberScrollState())
                ) {
                    if (s.mediaUrl.isNotBlank()) {
                        RemoteImage(
                            s.mediaUrl,
                            Modifier.fillMaxWidth().height(320.dp)
                                .clip(RoundedCornerShape(18.dp))
                        )
                        Spacer(Modifier.height(10.dp))
                    }
                    Text(s.text.ifBlank { "📷 Story" }, fontSize = 20.sp)
                    if (s.uid.isNotBlank() && s.uid != profile.uid) {
                        Spacer(Modifier.height(12.dp))
                        Text("Quick reply", color = RockMuted,
                            style = MaterialTheme.typography.bodySmall)
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            listOf("❤️", "😂", "😮", "😢", "👏", "🔥").forEach { emoji ->
                                TextButton(onClick = {
                                    val story = s
                                    viewing = null
                                    scope.launch {
                                        try {
                                            throw IllegalStateException(
                                                "Native DM E2EE ready അല്ല — story reply web-ൽ അയക്കൂ. / " +
                                                    "Native DM encryption is not ready yet; reply on web."
                                            )
                                            val db = FirebaseFirestore.getInstance()
                                            val roomId = Logic.dmRoomId(
                                                profile.uid, story.uid
                                            )
                                            db.collection("rooms").document(roomId)
                                                .set(
                                                    mapOf(
                                                        "title" to Logic.safePublicName(
                                                            story.name
                                                        ),
                                                        "type" to "dm",
                                                        "members" to listOf(
                                                            profile.uid, story.uid
                                                        ),
                                                        "lastAt" to com.google.firebase
                                                            .firestore.FieldValue
                                                            .serverTimestamp()
                                                    ),
                                                    com.google.firebase.firestore
                                                        .SetOptions.merge()
                                                ).await()
                                            db.collection("rooms").document(roomId)
                                                .collection("messages")
                                                .document(Logic.newClientMessageId())
                                                .set(mapOf(
                                                    "text" to "Story reaction: $emoji" +
                                                        if (story.text.isNotBlank())
                                                            " — ${story.text.take(120)}"
                                                        else "",
                                                    "senderId" to profile.uid,
                                                    "senderName" to Logic.safePublicName(
                                                        profile.displayName,
                                                        profile.username
                                                    ),
                                                    "senderPhoto" to profile.photoURL,
                                                    "replyTo" to "",
                                                    "reactions" to
                                                        emptyMap<String, List<String>>(),
                                                    "readBy" to listOf(profile.uid),
                                                    "deletedFor" to emptyList<String>(),
                                                    "deletedEveryone" to false,
                                                    "forwarded" to false,
                                                    "silent" to false,
                                                    "createdAt" to com.google.firebase
                                                        .firestore.FieldValue
                                                        .serverTimestamp()
                                                )).await()
                                            highlightNote =
                                                "$emoji reply chat-ലേക്ക് അയച്ചു ✅"
                                        } catch (e: Exception) {
                                            highlightNote = e.message
                                                ?: "Reply അയക്കാൻ പറ്റിയില്ല."
                                        }
                                    }
                                }) { Text(emoji, fontSize = 22.sp) }
                            }
                        }
                    }
                    if (s.atMillis > 0) {
                        Spacer(Modifier.height(8.dp))
                        Text(formatTime(s.atMillis), color = RockMuted)
                    }
                }
            },
            confirmButton = {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (s.uid == profile.uid) {
                        TextButton(onClick = {
                            val story = s
                            viewing = null
                            scope.launch {
                                try {
                                    val data = mutableMapOf<String, Any>(
                                        "uid" to profile.uid,
                                        "title" to story.text.take(60)
                                            .ifBlank { "Highlight" },
                                        "text" to story.text.take(300),
                                        "closeOnly" to story.closeOnly,
                                        "audience" to story.audience,
                                        "createdAt" to
                                            com.google.firebase.firestore.FieldValue
                                                .serverTimestamp()
                                    )
                                    if (story.mediaUrl.isNotBlank()) {
                                        data["mediaUrl"] = story.mediaUrl
                                    }
                                    FirebaseFirestore.getInstance()
                                        .collection("highlights").add(data).await()
                                    highlightNote = "Story highlight ആയി ⭐ Profile-ൽ കാണാം."
                                } catch (e: Exception) {
                                    highlightNote = e.message ?: "Highlight ആയില്ല."
                                }
                            }
                        }) { Text("⭐ Highlight") }
                    }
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

/** Pick close friends from signed-in users; saved to my private profile. */
@Composable
private fun CloseFriendsPicker(
    me: UserProfile,
    selected: List<String>,
    onToggle: (String, Boolean) -> Unit,
    onClose: () -> Unit
) {
    var people by remember { mutableStateOf<List<Pair<String, String>>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(me.uid) {
        try {
            val snap = FirebaseFirestore.getInstance().collection("users")
                .limit(200).get().await()
            people = snap.documents
                .filter { it.id != me.uid && it.getBoolean("deactivated") != true }
                .map {
                    it.id to Logic.safePublicName(
                        it.getString("displayName") ?: "",
                        it.getString("username") ?: ""
                    )
                }
        } catch (e: Exception) {
            error = e.message
        }
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("💚 Close friends തിരഞ്ഞെടുക്കൂ") },
        text = {
            Column {
                Text(
                    "ഇവർക്ക് മാത്രമേ close-friends story കാണൂ.",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
                Spacer(Modifier.height(8.dp))
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                if (people.isEmpty()) Text("ആളുകളെ കണ്ടില്ല.", color = RockMuted)
                LazyColumn(Modifier.heightIn(max = 320.dp)) {
                    items(people, key = { it.first }) { (uid, name) ->
                        val on = uid in selected
                        Row(
                            Modifier.fillMaxWidth().clickable {
                                onToggle(uid, !on)
                                scope.launch {
                                    runCatching {
                                        FirebaseFirestore.getInstance()
                                            .collection("users").document(me.uid)
                                            .collection("private").document("profile")
                                            .set(
                                                mapOf(
                                                    "closeFriends" to if (!on)
                                                        com.google.firebase.firestore
                                                            .FieldValue.arrayUnion(uid)
                                                    else com.google.firebase.firestore
                                                        .FieldValue.arrayRemove(uid)
                                                ),
                                                com.google.firebase.firestore
                                                    .SetOptions.merge()
                                            ).await()
                                    }.onFailure { error = it.message }
                                }
                            }.padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(if (on) "💚" else "🤍")
                            Spacer(Modifier.width(10.dp))
                            Text(name, Modifier.weight(1f))
                            if (on) Text("Close friend", color = RockAccent)
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onClose) { Text("കഴിഞ്ഞു") }
        }
    )
}

/** Three bouncing dots shown only while ROCK AI is really generating. */
@Composable
private fun RockAiTypingDots() {
    val transition = androidx.compose.animation.core.rememberInfiniteTransition(
        label = "rockAiTyping"
    )
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        repeat(3) { index ->
            val offset by transition.animateFloat(
                initialValue = 0f, targetValue = -10f,
                animationSpec = androidx.compose.animation.core.infiniteRepeatable(
                    animation = androidx.compose.animation.core.tween(
                        420,
                        delayMillis = index * 140,
                        easing = androidx.compose.animation.core.FastOutSlowInEasing
                    ),
                    repeatMode = androidx.compose.animation.core.RepeatMode.Reverse
                ),
                label = "dot$index"
            )
            Box(
                Modifier.size(12.dp)
                    .offset(y = offset.dp)
                    .clip(CircleShape)
                    .background(RockAccent)
            )
        }
    }
}

@Composable
fun AiScreen(me: UserProfile? = null) {
    val context = LocalContext.current
    val prefs = remember {
        context.getSharedPreferences(RockAiVoice.PREFS, Context.MODE_PRIVATE)
    }
    var prompt by remember { mutableStateOf("") }
    var answer by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var reaction by remember { mutableStateOf("") }
    var voiceChoice by remember {
        mutableStateOf(prefs.getString(RockAiVoice.KEY_CHOICE, RockAiVoice.SERVER_ML_GIRL)
            ?: RockAiVoice.SERVER_ML_GIRL)
    }
    var voiceReply by remember { mutableStateOf(prefs.getBoolean(RockAiVoice.KEY_REPLY, false)) }
    var speaking by remember { mutableStateOf(false) }
    var voiceError by remember { mutableStateOf("") }
    var pickerOpen by remember { mutableStateOf(false) }
    var deviceVoices by remember { mutableStateOf<List<Voice>>(emptyList()) }
    var malayalamVoiceMissing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val playerRef = remember { mutableStateOf<MediaPlayer?>(null) }
    val ttsRef = remember { mutableStateOf<TextToSpeech?>(null) }

    fun stopSpeaking() {
        runCatching { ttsRef.value?.stop() }
        runCatching { playerRef.value?.stop() }
        runCatching { playerRef.value?.release() }
        playerRef.value = null
        speaking = false
    }

    DisposableEffect(Unit) {
        var tts: TextToSpeech? = null
        tts = TextToSpeech(context) { status ->
            if (status == TextToSpeech.SUCCESS) {
                val ml = Locale("ml", "IN")
                val result = tts?.setLanguage(ml)
                malayalamVoiceMissing =
                    result == TextToSpeech.LANG_MISSING_DATA ||
                        result == TextToSpeech.LANG_NOT_SUPPORTED
                deviceVoices = runCatching {
                    (tts?.voices ?: emptySet())
                        .filter {
                            it.locale.language == "ml" || it.locale.language == "en"
                        }
                        .sortedByDescending {
                            RockAiVoice.scoreVoice(
                                it.name, it.locale.toLanguageTag(),
                                it.quality, it.isNetworkConnectionRequired
                            )
                        }
                }.getOrDefault(emptyList())
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) { speaking = true }
                    override fun onDone(utteranceId: String?) { speaking = false }
                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) { speaking = false }
                })
            }
        }
        ttsRef.value = tts
        onDispose {
            stopSpeaking()
            runCatching { tts?.shutdown() }
            ttsRef.value = null
        }
    }

    fun speakDevice(clean: String): Boolean {
        val tts = ttsRef.value ?: return false
        val picked = if (voiceChoice.startsWith("device:")) {
            deviceVoices.firstOrNull { "device:${it.name}" == voiceChoice }
        } else {
            deviceVoices.firstOrNull {
                RockAiVoice.scoreVoice(
                    it.name, it.locale.toLanguageTag(),
                    it.quality, it.isNetworkConnectionRequired
                ) > 0
            }
        }
        if (picked != null) {
            runCatching { tts.voice = picked }
        } else if (malayalamVoiceMissing) {
            return false
        }
        // Natural pace/pitch — no pitch-shifting a male voice to fake a girl.
        tts.setSpeechRate(0.96f)
        tts.setPitch(1.0f)
        speaking = true
        val result = tts.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "rock-ai")
        if (result != TextToSpeech.SUCCESS) speaking = false
        return result == TextToSpeech.SUCCESS
    }

    fun speak(raw: String) {
        val clean = RockAiVoice.cleanForSpeech(raw)
        if (clean.isBlank()) return
        if (speaking) { stopSpeaking(); return }
        voiceError = ""
        val malayalam = RockAiVoice.hasMalayalamScript(clean)
        if (voiceChoice != RockAiVoice.SERVER_ML_GIRL || !malayalam) {
            if (!speakDevice(clean)) {
                voiceError = "Phone-ൽ Malayalam voice ഇല്ല — server voice തിരഞ്ഞെടുക്കൂ, " +
                    "അല്ലെങ്കിൽ TTS settings-ൽ Malayalam voice install ചെയ്യൂ."
            }
            return
        }
        // Free server Malayalam girl voice (same route as the website).
        speaking = true
        scope.launch {
            val file = withContext(Dispatchers.IO) {
                runCatching {
                    val token = FirebaseAuth.getInstance().currentUser
                        ?.getIdToken(false)?.await()?.token
                        ?: error("login")
                    val conn = URL(RockAiVoice.TTS_URL).openConnection() as HttpURLConnection
                    conn.requestMethod = "POST"
                    conn.connectTimeout = 20000
                    conn.readTimeout = 45000
                    conn.doOutput = true
                    conn.setRequestProperty("content-type", "application/json")
                    conn.setRequestProperty("authorization", "Bearer $token")
                    OutputStreamWriter(conn.outputStream, "UTF-8").use {
                        it.write(
                            JSONObject()
                                .put("text", clean)
                                .put("lang", "ml-IN")
                                .toString()
                        )
                    }
                    if (conn.responseCode !in 200..299) error("tts ${conn.responseCode}")
                    val bytes = conn.inputStream.readBytes()
                    if (bytes.size < 500) error("tts empty")
                    File(context.cacheDir, "rock-ai-voice.mp3").apply { writeBytes(bytes) }
                }.getOrNull()
            }
            if (file == null) {
                speaking = false
                if (!speakDevice(clean)) {
                    voiceError = "Voice ഇപ്പോൾ work ചെയ്യുന്നില്ല — internet നോക്കി വീണ്ടും try ചെയ്യൂ."
                }
                return@launch
            }
            runCatching {
                val player = MediaPlayer()
                playerRef.value = player
                player.setDataSource(file.absolutePath)
                player.setOnCompletionListener { stopSpeaking() }
                player.setOnErrorListener { _, _, _ -> stopSpeaking(); true }
                player.prepare()
                player.start()
            }.onFailure {
                speaking = false
                voiceError = "Voice play ആയില്ല — വീണ്ടും try ചെയ്യൂ."
            }
        }
    }

    Column(Modifier.fillMaxSize().padding(18.dp)) {
        AppHeader("ROCK AI", "മലയാളത്തിലും ചോദിക്കാം")
        Spacer(Modifier.height(10.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedButton(onClick = { pickerOpen = true }, shape = RoundedCornerShape(16.dp)) {
                Text(
                    when {
                        voiceChoice == RockAiVoice.SERVER_ML_GIRL ->
                            "🔊 മലയാളം girl voice (free)"
                        voiceChoice == RockAiVoice.DEVICE_AUTO ->
                            "🔊 Phone voice — girl first"
                        else -> "🔊 ${voiceChoice.removePrefix("device:")}"
                    },
                    maxLines = 1, overflow = TextOverflow.Ellipsis
                )
            }
            Spacer(Modifier.width(8.dp))
            Text("Voice reply", color = RockMuted, style = MaterialTheme.typography.bodySmall)
            Switch(
                checked = voiceReply,
                onCheckedChange = {
                    voiceReply = it
                    prefs.edit().putBoolean(RockAiVoice.KEY_REPLY, it).apply()
                    if (!it) stopSpeaking()
                }
            )
        }
        if (voiceError.isNotBlank()) {
            Text(voiceError, color = RockMuted, style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.height(10.dp))
        Card(
            shape = RoundedCornerShape(24.dp),
            colors = CardDefaults.cardColors(containerColor = RockCard),
            modifier = Modifier.fillMaxWidth().weight(1f)
        ) {
            Box(Modifier.fillMaxSize().padding(18.dp)) {
                when {
                    // Real typing/loading animation while the reply is being
                    // generated. No fake delay and no fake typewriter: the
                    // full reply appears as soon as the provider answers
                    // (this endpoint does not stream tokens).
                    busy -> Column(
                        Modifier.align(Alignment.Center),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        RockAiTypingDots()
                        Spacer(Modifier.height(10.dp))
                        Text("ROCK AI മറുപടി തയ്യാറാക്കുന്നു…", color = RockMuted)
                    }
                    answer.isBlank() -> Text(
                        "എന്തെങ്കിലും ചോദിക്കൂ\nഉദാ: ഒരു ചെറിയ കഥ പറയൂ",
                        color = RockMuted
                    )
                    else -> Text(
                        Logic.cleanAiText(answer),
                        Modifier.verticalScroll(rememberScrollState())
                    )
                }
            }
        }
        if (answer.isNotBlank() && !busy) {
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedButton(
                    onClick = { speak(answer) },
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Text(if (speaking) "⏹ Stop" else "🔊 Listen / കേൾക്കൂ")
                }
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                Text("Reply react:", color = RockMuted,
                    style = MaterialTheme.typography.bodySmall)
                listOf("❤️", "👍", "😂", "😮", "🙏").forEach { emoji ->
                    TextButton(onClick = {
                        reaction = if (reaction == emoji) "" else emoji
                        val uid = me?.uid
                        if (!uid.isNullOrBlank()) {
                            scope.launch {
                                runCatching {
                                    FirebaseFirestore.getInstance()
                                        .collection("users").document(uid)
                                        .collection("private").document("profile")
                                        .set(
                                            mapOf("aiLastReaction" to reaction),
                                            com.google.firebase.firestore
                                                .SetOptions.merge()
                                        ).await()
                                }
                            }
                        }
                    }) {
                        Text(
                            emoji, fontSize = if (reaction == emoji) 26.sp else 20.sp
                        )
                    }
                }
                if (reaction.isNotBlank()) {
                    Text("React ചെയ്തു $reaction", color = RockAccent,
                        style = MaterialTheme.typography.bodySmall)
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
                    reaction = ""
                    scope.launch {
                        answer = withContext(Dispatchers.IO) {
                            runCatching {
                                val url = URL(
                                    "https://text.pollinations.ai/" +
                                        URLEncoder.encode(
                                            "You are ROCK AI in ROCK CHAT, made by Sayanth Rock. Reply in Malayalam unless asked otherwise. Never use emojis, emoticons or markdown symbols such as **, __, # or backticks; plain text only. $q",
                                            "UTF-8"
                                        ).replace("+", "%20")
                                )
                                val conn = url.openConnection() as HttpURLConnection
                                conn.connectTimeout = 30000
                                conn.readTimeout = 60000
                                Logic.cleanAiText(
                                    conn.inputStream.bufferedReader().use { it.readText() }
                                ).ifBlank {
                                    "ക്ഷമിക്കണം, ഇപ്പോൾ മറുപടി കിട്ടിയില്ല. വീണ്ടും ശ്രമിക്കൂ."
                                }
                            }.getOrElse {
                                "ക്ഷമിക്കണം, ഇപ്പോൾ മറുപടി കിട്ടിയില്ല. വീണ്ടും ശ്രമിക്കൂ."
                            }
                        }
                        busy = false
                        if (voiceReply && answer.isNotBlank()) speak(answer)
                    }
                },
                enabled = !busy,
                modifier = Modifier.height(56.dp),
                shape = RoundedCornerShape(18.dp)
            ) { Text("➤") }
        }
    }

    if (pickerOpen) {
        AlertDialog(
            onDismissRequest = { pickerOpen = false },
            title = { Text("ROCK AI voice / ശബ്ദം") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    Text(
                        "Server voice free ആണ്, internet വേണം, മറുപടി text മാത്രം അയക്കും. " +
                            "Phone voice ഈ phone-ൽ ഉള്ള യഥാർത്ഥ voice ആണ്.",
                        color = RockMuted, style = MaterialTheme.typography.bodySmall
                    )
                    Spacer(Modifier.height(8.dp))
                    val options = listOf(
                        RockAiVoice.SERVER_ML_GIRL to
                            "മലയാളം girl voice — natural (free, internet വേണം)",
                        RockAiVoice.DEVICE_AUTO to
                            "Phone voice — Malayalam girl first (free)"
                    ) + deviceVoices.take(24).map {
                        "device:${it.name}" to "${it.name} (${it.locale.toLanguageTag()})"
                    }
                    options.forEach { (value, label) ->
                        Row(
                            Modifier.fillMaxWidth()
                                .clickable {
                                    voiceChoice = value
                                    prefs.edit()
                                        .putString(RockAiVoice.KEY_CHOICE, value)
                                        .apply()
                                }
                                .padding(vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                if (voiceChoice == value) "●" else "○",
                                color = RockAccent
                            )
                            Spacer(Modifier.width(10.dp))
                            Text(label)
                        }
                    }
                    if (malayalamVoiceMissing) {
                        Spacer(Modifier.height(8.dp))
                        Text(
                            "ഈ phone-ൽ Malayalam voice install ചെയ്തിട്ടില്ല. " +
                                "Server voice തന്നെ നല്ലത്, അല്ലെങ്കിൽ install ചെയ്യൂ.",
                            color = RockMuted,
                            style = MaterialTheme.typography.bodySmall
                        )
                        TextButton(onClick = {
                            runCatching {
                                context.startActivity(
                                    Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA)
                                )
                            }
                        }) { Text("Malayalam voice install ചെയ്യൂ") }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { speak(RockAiVoice.SAMPLE_ML) }) {
                    Text(if (speaking) "⏹ Stop" else "Test voice / കേട്ടുനോക്കൂ")
                }
            },
            dismissButton = {
                TextButton(onClick = { pickerOpen = false }) { Text("കഴിഞ്ഞു") }
            }
        )
    }
}

@Composable
fun ProfileScreen(
    profile: UserProfile,
    vm: ProfileViewModel,
    profileLoaded: Boolean = true,
    onBack: () -> Unit,
    onSignOut: () -> Unit,
    onOpenProfile: (String) -> Unit = {}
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
    var largePhoto by remember { mutableStateOf<String?>(null) }
    // The passed profile can be the Auth-only fallback (blank bio/username/
    // cover) before the Firestore doc loads. Fields the user has not edited
    // keep syncing from the real profile, and Save stays disabled until it
    // has loaded, so an early save can never blank stored values.
    var edited by remember(profile.uid) { mutableStateOf<Set<String>>(emptySet()) }
    LaunchedEffect(profile, profileLoaded) {
        if (!profileLoaded) return@LaunchedEffect
        if ("name" !in edited) name = profile.displayName
        if ("bio" !in edited) bio = profile.bio
        if ("photo" !in edited) photo = profile.photoURL
        if ("cover" !in edited) cover = profile.coverURL
        if ("username" !in edited) username = profile.username
    }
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
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    // LazyColumn indices: 0 hero, 1 settings categories, 2 posts/photos tabs,
    // then the dynamic posts (1 empty-message item, or one item per post),
    // then the fixed sections in their existing order. Category cards only
    // scroll to a section; every existing option below stays as it was.
    val shownPosts = if (tab == "photos") myPosts.filter { it.third.isNotBlank() }
    else myPosts
    val sectionsStart = 3 + if (shownPosts.isEmpty()) 1 else shownPosts.size
    val followListsIndex = sectionsStart + 1
    val framePickerIndex = sectionsStart + 2
    val privacyIndex = sectionsStart + 5
    val linkedDevicesIndex = sectionsStart + 13
    val editProfileIndex = sectionsStart + 14
    val settingsIndex = sectionsStart + 15
    fun scrollToSection(index: Int) {
        scope.launch { listState.animateScrollToItem(index) }
    }

    LazyColumn(
        Modifier.fillMaxSize().padding(18.dp),
        state = listState,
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
                            // Cover photo = profile background; tap = large.
                            RemoteImage(
                                cover,
                                Modifier.fillMaxSize()
                                    .clickable { largePhoto = cover }
                            )
                        }
                    }
                    Column(
                        Modifier.fillMaxWidth().padding(22.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        FramedAvatar(
                            photo, name.ifBlank { "R" }, profile.profileFrame,
                            profile.frameAnimated, 92
                        ) {
                            if (photo.isNotBlank()) largePhoto = photo
                        }
                        Spacer(Modifier.height(12.dp))
                        NameWithBadge(name.ifBlank { "ROCK CHAT" }, profile.verified)
                        if (username.isNotBlank()) {
                            Text("@$username", color = RockAccent)
                        }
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
                            ProfileStat("${profile.profileViewsCount}", "Profile views")
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "ROCK points = posts × 10 + likes × 2. Redeem option ഇല്ല. " +
                                "Profile views count മാത്രമാണ്; ആരാണ് കണ്ടതെന്ന് " +
                                "സൂക്ഷിക്കില്ല.",
                            color = RockMuted, style = MaterialTheme.typography.bodySmall
                        )
                    }
                }
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "Settings ⚙️ · സെറ്റിംഗ്സ്",
                    fontWeight = FontWeight.Bold, fontSize = 17.sp
                )
                SettingsCategoryCard(
                    "👤", "Profile · പ്രൊഫൈൽ",
                    if (username.isNotBlank()) "@$username"
                    else "Username ചേർക്കൂ · Add a username"
                ) { scrollToSection(editProfileIndex) }
                SettingsCategoryCard(
                    "🔒", "Privacy & safety · സ്വകാര്യതയും സുരക്ഷയും",
                    (if (profile.accountPrivacy == "private")
                        "Private account · സ്വകാര്യ അക്കൗണ്ട്"
                    else "Public account · പൊതു അക്കൗണ്ട്") +
                        " · ${profile.followers.size} followers"
                ) { scrollToSection(privacyIndex) }
                SettingsCategoryCard(
                    "🎨", "Appearance & language · രൂപവും ഭാഷയും",
                    "Dark theme · മലയാളം" +
                        if (profile.profileFrame.isNotBlank())
                            " · Frame: ${profile.profileFrame}"
                        else " · Frame ഇല്ല"
                ) { scrollToSection(framePickerIndex) }
                SettingsCategoryCard(
                    "🔔", "Notifications · അറിയിപ്പുകൾ",
                    (if (state.settings.notificationsEnabled) "On · ഓൺ"
                    else "Off · ഓഫ്") +
                        " · Message preview " +
                        if (state.settings.messagePreview) "On" else "Off"
                ) { scrollToSection(settingsIndex) }
                SettingsCategoryCard(
                    "👥", "People & content · ആളുകളും ഉള്ളടക്കവും",
                    "${friendsCount ?: "—"} $friendsLabel · ${myPosts.size} posts"
                ) { scrollToSection(followListsIndex) }
                SettingsCategoryCard(
                    "📱", "App & account · ആപ്പും അക്കൗണ്ടും",
                    "Premium free · v3.3.6-native · Linked devices"
                ) { scrollToSection(linkedDevicesIndex) }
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
        if (shownPosts.isEmpty()) {
            item {
                Text(
                    if (tab == "photos") "Photo posts ഇല്ല. Feed-ൽ photo post ചെയ്യൂ."
                    else "Posts ഇല്ല. Feed-ൽ ആദ്യ post ഇടൂ.",
                    color = RockMuted
                )
            }
        }
        items(shownPosts, key = { it.first }) { post ->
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
        item { PremiumSection() }
        item { FollowListsSection(profile, profile.uid, onOpenProfile) }
        item { FramePickerCard(profile) }
        item { CallPrivacyCard(profile) }
        item { BirthdayCard(profile) }
        item { ProfileMusicCard(profile) }
        item { PrivacySettingsSection(profile) }
        item { InviteCard(profile) }
        item { UsernameQrCard(profile) }
        item { HighlightsSection(profile, profile.uid, isOwn = true) }
        item { SavedPostsSection(profile) }
        item { MuteBlockListSection(profile) }
        item { DataExportCard(profile) }
        item { DeactivateCard(profile) }
        item { LinkedDevicesSection(profile) }
        item {
            OutlinedTextField(name, { name = it; edited = edited + "name" }, label = { Text("പേര്") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(18.dp))
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(username, { username = it; edited = edited + "username" },
                label = { Text("Username") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(18.dp))
            Text(
                "Username ഒരാൾക്ക് മാത്രം. വേറൊരാൾ ഉപയോഗിക്കുന്നതാണെങ്കിൽ " +
                    "save ആകില്ല, കാരണം കാണിക്കും. a-z, 0-9, _ മാത്രം (3-30).",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(bio, { bio = it; edited = edited + "bio" }, label = { Text("Bio") },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(18.dp))
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(photo, { photo = it; edited = edited + "photo" },
                label = { Text("Photo URL") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(18.dp))
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(cover, { cover = it; edited = edited + "cover" },
                label = { Text("Cover photo URL") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(18.dp))
            Spacer(Modifier.height(14.dp))
            if (!profileLoaded) {
                Text(
                    "Profile load ചെയ്യുന്നു… load ആയ ശേഷം save ചെയ്യാം.",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
                Spacer(Modifier.height(8.dp))
            }
            Button(
                onClick = { vm.saveProfile(profile.uid, name, bio, photo, username, cover) },
                enabled = profileLoaded && !state.saving,
                modifier = Modifier.fillMaxWidth().height(54.dp),
                shape = RoundedCornerShape(18.dp)
            ) { Text("പ്രൊഫൈൽ save ചെയ്യൂ", fontWeight = FontWeight.Bold) }
        }
        item {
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
    largePhoto?.let { url ->
        LargePhotoDialog(url, name.ifBlank { "ROCK CHAT" }) { largePhoto = null }
    }
}

@Composable
private fun SettingsCategoryCard(
    icon: String,
    title: String,
    preview: String,
    onClick: () -> Unit
) {
    Card(
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth().clickable { onClick() }
    ) {
        Row(
            Modifier.fillMaxWidth().padding(16.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(icon, fontSize = 24.sp)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(title, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Spacer(Modifier.height(3.dp))
                Text(
                    preview, color = RockMuted,
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 1, overflow = TextOverflow.Ellipsis
                )
            }
            Text("›", color = RockMuted, fontSize = 22.sp)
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
    onOpenRoom: (String) -> Unit,
    onOpenProfile: (String) -> Unit = {}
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
                    if (n.type == "follow" && n.senderId.isNotBlank()) {
                        onOpenProfile(n.senderId)
                    } else if (n.roomId.isNotBlank()) onOpenRoom(n.roomId)
                }
            }
        }
    }
}

fun formatTime(millis: Long): String =
    SimpleDateFormat("d MMM, h:mm a", Locale("ml", "IN")).format(Date(millis))
