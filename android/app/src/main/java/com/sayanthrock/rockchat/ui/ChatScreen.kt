package com.sayanthrock.rockchat.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.material3.Slider
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.runtime.rememberCoroutineScope
import com.google.firebase.firestore.SetOptions
import com.sayanthrock.rockchat.data.FirestoreChunkUpload
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.MediaPlayer
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import java.io.ByteArrayOutputStream
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.google.firebase.firestore.FirebaseFirestore
import com.sayanthrock.rockchat.data.GroupBot
import com.sayanthrock.rockchat.data.GroupTopic
import com.sayanthrock.rockchat.data.Logic
import kotlinx.coroutines.tasks.await
import com.sayanthrock.rockchat.data.Message
import com.sayanthrock.rockchat.data.UserProfile

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ChatScreen(
    roomId: String,
    me: UserProfile,
    vm: ChatViewModel,
    onBack: () -> Unit,
    onOpenProfile: (String) -> Unit = {}
) {
    val state by vm.state.collectAsState()
    val isAdmin = rememberIsAdmin(me.uid)
    // Group topics: "general" = messages with no topicId (all old messages).
    var groupTopics by remember(roomId) { mutableStateOf<List<GroupTopic>>(emptyList()) }
    var activeTopicId by remember(roomId) { mutableStateOf("general") }
    var showTopicForm by remember { mutableStateOf(false) }
    var newTopicName by remember { mutableStateOf("") }
    var renameTopic by remember { mutableStateOf<GroupTopic?>(null) }
    var renameTopicName by remember { mutableStateOf("") }
    var topicBusy by remember { mutableStateOf(false) }
    // Group bots + admin manage form.
    var groupBots by remember(roomId) { mutableStateOf<List<GroupBot>>(emptyList()) }
    var showBots by remember { mutableStateOf(false) }
    var botEdit by remember { mutableStateOf<GroupBot?>(null) }
    var botFormOpen by remember { mutableStateOf(false) }
    var botName by remember { mutableStateOf("") }
    var botWelcome by remember { mutableStateOf("") }
    var botKeyword by remember { mutableStateOf("") }
    var botReply by remember { mutableStateOf("") }
    var botBusy by remember { mutableStateOf(false) }
    var draft by remember(roomId) { mutableStateOf("") }
    var replyTo by remember(roomId) { mutableStateOf<Message?>(null) }
    var pinnedCursorId by remember(roomId) { mutableStateOf("") }
    var flashMessageId by remember(roomId) { mutableStateOf("") }
    LaunchedEffect(flashMessageId) { if (flashMessageId.isNotBlank()) { delay(1800); flashMessageId = "" } }
    var actionFor by remember { mutableStateOf<Message?>(null) }
    var editing by remember { mutableStateOf<Message?>(null) }
    var showMembers by remember { mutableStateOf(false) }
    var showGroupStatus by remember { mutableStateOf(false) }
    // Per-chat theme (this chat only, saved in my chatPrefs for this room).
    var themeColor by remember(roomId) { mutableStateOf("") }
    var themeImage by remember(roomId) { mutableStateOf("") }
    var showTheme by remember { mutableStateOf(false) }
    var showPoll by remember { mutableStateOf(false) }
    var showEvents by remember { mutableStateOf(false) }
    var themeNote by remember { mutableStateOf<String?>(null) }
    var themeUploading by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    fun chatPrefsRef() = FirebaseFirestore.getInstance().collection("users")
        .document(me.uid).collection("chatPrefs").document(roomId)

    fun saveTheme(color: String, image: String) {
        themeColor = color
        themeImage = image
        scope.launch {
            runCatching {
                // Web reads bgColor/bgImage, native themeColor/themeImageUrl:
                // write both pairs so the chat theme syncs across platforms.
                chatPrefsRef().set(
                    mapOf(
                        "themeColor" to color, "themeImageUrl" to image,
                        "bgColor" to color, "bgImage" to image
                    ),
                    SetOptions.merge()
                ).await()
            }.onFailure { themeNote = it.message ?: "Theme save ആയില്ല." }
        }
    }

    LaunchedEffect(roomId, me.uid) {
        runCatching {
            val doc = chatPrefsRef().get().await()
            themeColor = doc.getString("themeColor")?.ifBlank { null }
                ?: doc.getString("bgColor") ?: ""
            themeImage = doc.getString("themeImageUrl")?.ifBlank { null }
                ?: doc.getString("bgImage") ?: ""
        }
    }

    val themePicker = rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null && !themeUploading) {
            themeUploading = true
            themeNote = null
            scope.launch {
                try {
                    val result = FirestoreChunkUpload.uploadUri(
                        context, me.uid, uri, "profile"
                    ) { }
                    saveTheme("", result.url)
                    themeNote = "Chat background set ആയി 🎨"
                } catch (e: Exception) {
                    themeNote = e.message ?: "Photo upload ആയില്ല."
                } finally {
                    themeUploading = false
                }
            }
        }
    }
    // Public display names of room members (users/{uid} public doc only).
    var memberNames by remember(roomId) { mutableStateOf<Map<String, String>>(emptyMap()) }
    LaunchedEffect(state.room?.members) {
        val members = state.room?.members ?: return@LaunchedEffect
        val db = FirebaseFirestore.getInstance()
        val names = mutableMapOf<String, String>()
        members.forEach { memberUid ->
            runCatching {
                val doc = db.collection("users").document(memberUid).get().await()
                if (doc.exists()) {
                    names[memberUid] = Logic.safePublicName(
                        doc.getString("displayName") ?: "",
                        doc.getString("username") ?: ""
                    )
                }
            }
        }
        memberNames = names
    }
    // Live DM peer profile: verified tick + online/last-seen in the header.
    val dmOtherUid = state.room?.let { dmOtherUid(it, me.uid) }
    var dmOther by remember(roomId) { mutableStateOf<UserProfile?>(null) }
    DisposableEffect(dmOtherUid) {
        if (dmOtherUid.isNullOrBlank()) {
            dmOther = null
            onDispose { }
        } else {
            val reg = FirebaseFirestore.getInstance().collection("users")
                .document(dmOtherUid)
                .addSnapshotListener { snap, _ ->
                    dmOther = snap?.takeIf { it.exists() }
                        ?.let { UserProfile.from(it) }
                }
            onDispose { reg.remove() }
        }
    }
    // Re-check staleness so the header flips offline on its own.
    var headerNow by remember(roomId) { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(roomId) {
        while (true) {
            kotlinx.coroutines.delay(15_000)
            headerNow = System.currentTimeMillis()
        }
    }
    val listState = rememberLazyListState()

    var editPhoto by remember(roomId) { mutableStateOf<Bitmap?>(null) }
    var editSending by remember { mutableStateOf(false) }
    // Group cover editor (admin only): crop 16:7, drag position, zoom.
    var coverEdit by remember(roomId) { mutableStateOf<Bitmap?>(null) }
    var coverBusy by remember { mutableStateOf(false) }
    val isGroupAdmin = state.room?.let {
        it.type == "group" &&
            (it.createdBy == me.uid || me.uid in it.admins || isAdmin)
    } == true
    val isGroupRoom = state.room?.type == "group"
    val activeTopic = groupTopics.firstOrNull { it.id == activeTopicId }
    val canManageActiveTopic = activeTopic != null && (
        activeTopic.createdBy == me.uid ||
            state.room?.createdBy == me.uid ||
            me.uid in (state.room?.admins ?: emptyList()) || isAdmin
        )
    val visibleMessages = if (!isGroupRoom) state.messages else state.messages.filter {
        if (activeTopicId == "general") it.topicId.isBlank() || it.topicId == "general"
        else it.topicId == activeTopicId
    }
    DisposableEffect(roomId, isGroupRoom) {
        if (!isGroupRoom) {
            groupTopics = emptyList(); groupBots = emptyList()
            onDispose { }
        } else {
            val db = FirebaseFirestore.getInstance()
            val regTopics = db.collection("rooms").document(roomId)
                .collection("topics")
                .orderBy("createdAt", com.google.firebase.firestore.Query.Direction.ASCENDING)
                .limit(50)
                .addSnapshotListener { snap, _ ->
                    groupTopics = snap?.documents?.map { GroupTopic.from(it) }
                        ?: emptyList()
                }
            val regBots = db.collection("rooms").document(roomId)
                .collection("bots")
                .orderBy("createdAt", com.google.firebase.firestore.Query.Direction.ASCENDING)
                .limit(20)
                .addSnapshotListener { snap, _ ->
                    groupBots = snap?.documents?.map { GroupBot.from(it) }
                        ?: emptyList()
                }
            onDispose { regTopics.remove(); regBots.remove() }
        }
    }
    // Welcome bots: when I open a group I belong to, trigger my own
    // welcome once per bot (deterministic doc id in rules; repeats are
    // denied and ignored). Covers join paths that had no trigger.
    var welcomeTried by remember(roomId) { mutableStateOf(false) }
    LaunchedEffect(isGroupRoom, groupBots.size, state.room?.members) {
        val room = state.room
        if (welcomeTried || !isGroupRoom || room == null ||
            me.uid !in room.members ||
            groupBots.none { it.enabled && it.welcomeText.isNotBlank() }
        ) return@LaunchedEffect
        welcomeTried = true
        val name = Logic.botPublicName(me.displayName, me.username)
        groupBots.filter { it.enabled && it.welcomeText.isNotBlank() }
            .forEach { bot ->
                if (state.messages.any {
                        it.id == "bot_${bot.id}_welcome_${me.uid}"
                    }
                ) return@forEach
                runCatching {
                    FirebaseFirestore.getInstance().collection("rooms")
                        .document(roomId).collection("messages")
                        .document("bot_${bot.id}_welcome_${me.uid}")
                        .set(
                            mapOf(
                                "text" to Logic.fillBotTemplate(
                                    bot.welcomeText, name, room.title
                                ),
                                "senderId" to "bot:${bot.id}",
                                "senderName" to bot.name,
                                "senderPhoto" to "",
                                "readBy" to listOf(me.uid),
                                "createdAt" to com.google.firebase.firestore
                                    .FieldValue.serverTimestamp(),
                                "botId" to bot.id,
                                "botKind" to "welcome",
                                "botForUid" to me.uid,
                                "botForName" to name,
                                "botTriggerId" to ""
                            )
                        ).await()
                }
            }
    }
    val coverPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null && isGroupAdmin && !coverBusy) {
            scope.launch {
                val bitmap = withContext(Dispatchers.IO) {
                    runCatching {
                        context.contentResolver.openInputStream(uri)?.use {
                            BitmapFactory.decodeStream(it)
                        }
                    }.getOrNull()
                }
                if (bitmap != null) coverEdit = downscaleBitmap(bitmap, 2000)
                else themeNote = "Cover photo തുറക്കാൻ പറ്റിയില്ല."
            }
        }
    }
    fun launchCoverPicker() {
        coverPicker.launch(
            androidx.activity.result.PickVisualMediaRequest(
                ActivityResultContracts.PickVisualMedia.ImageOnly
            )
        )
    }

    val picker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            val mime = context.contentResolver.getType(uri) ?: ""
            if (mime.startsWith("image/")) {
                // Photo edit before send: rotate / flip / square crop.
                scope.launch {
                    val bitmap = withContext(Dispatchers.IO) {
                        runCatching {
                            context.contentResolver.openInputStream(uri)?.use {
                                BitmapFactory.decodeStream(it)
                            }
                        }.getOrNull()
                    }
                    if (bitmap != null) {
                        editPhoto = downscaleBitmap(bitmap, 1600)
                    } else {
                        themeNote = "Photo തുറക്കാൻ പറ്റിയില്ല."
                    }
                }
            } else {
                if (activeTopic?.closed == true) {
                    themeNote = "ഈ topic അടച്ചിരിക്കുന്നു."
                } else {
                    vm.sendAttachment(
                        roomId, me, uri, draft.trim(),
                        if (isGroupRoom && activeTopicId != "general") activeTopicId else ""
                    )
                    draft = ""
                }
            }
        }
    }

    LaunchedEffect(roomId, me.uid) { vm.start(roomId, me.uid) }
    LaunchedEffect(state.messages.size) {
        if (state.messages.isNotEmpty()) {
            listState.animateScrollToItem(state.messages.lastIndex)
        }
    }

    Box(Modifier.fillMaxSize()) {
        // Per-chat background: colour or gallery image, always under a dark
        // readability overlay so message text stays clear.
        val bgColor = when (themeColor) {
            "navy" -> Color(0xFF12294D)
            "violet" -> Color(0xFF2E1A56)
            "green" -> Color(0xFF123524)
            "maroon" -> Color(0xFF471C26)
            "teal" -> Color(0xFF0F3535)
            "black" -> Color(0xFF05070C)
            else -> null
        }
        if (themeImage.isNotBlank()) {
            RemoteImage(themeImage, Modifier.fillMaxSize())
            Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.55f)))
        } else if (bgColor != null) {
            Box(Modifier.fillMaxSize().background(bgColor))
        }
    Column(Modifier.fillMaxSize().padding(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("‹ പിന്നോട്ട്") }
            // Header tap: DM -> the other user's public profile;
            // group/channel -> member list, each member opens their profile.
            val room = state.room
            val headerTitle = room?.let {
                Logic.safePublicName(Logic.roomTitle(it, me.uid, memberNames))
            } ?: "Chat"
            val headerOther = room?.let { dmOtherUid(it, me.uid) }
            val headerTappable = headerOther != null ||
                (room != null && room.members.size > 1)
            Row(
                if (headerTappable) Modifier.weight(1f).clickable {
                    when {
                        headerOther != null -> onOpenProfile(headerOther)
                        room != null && room.members.size > 1 -> showMembers = true
                    }
                } else Modifier.weight(1f),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (headerOther != null) {
                    PrivacyAvatarByUid(me.uid, headerOther, headerTitle, 42)
                } else {
                    AvatarCircle(headerTitle, 42)
                }
                Column(Modifier.padding(start = 10.dp).weight(1f)) {
                    NameWithBadge(
                        headerTitle,
                        headerOther != null && dmOther?.verified == true,
                        style = MaterialTheme.typography.titleLarge
                    )
                    when {
                        state.typingUids.isNotEmpty() -> Text(
                            "typing…", style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.primary
                        )
                        room != null && room.type == "dm" -> Text(
                            when {
                                dmOther?.deactivated == true ->
                                    "Account deactivated ആണ്"
                                Logic.isOnlineNow(dmOther, headerNow) ->
                                    "🟢 Online"
                                (dmOther?.lastSeenMillis ?: 0L) > 0L ->
                                    "Last seen " +
                                        formatTime(dmOther!!.lastSeenMillis)
                                else -> "Offline · Profile കാണാൻ tap ചെയ്യൂ"
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = if (Logic.isOnlineNow(dmOther, headerNow))
                                RockAccent else RockMuted,
                            maxLines = 1
                        )
                        room != null && room.members.size > 1 -> Text(
                            "${room.members.size} members · tap ചെയ്താൽ കാണാം",
                            style = MaterialTheme.typography.bodySmall, color = RockMuted
                        )
                    }
                }
            }
            if (isGroupRoom) {
                TextButton(onClick = { showBots = true }) { Text("🤖") }
            }
            TextButton(onClick = { showTheme = true }) { Text("🎨") }
            TextButton(onClick = { vm.loadOlder(roomId) }) { Text("പഴയത്") }
        }

        // Group cover banner in the header area (all members see it).
        state.room?.takeIf { it.type == "group" && it.coverURL.isNotBlank() }?.let { grp ->
            RemoteImage(
                grp.coverURL,
                Modifier.fillMaxWidth().height(120.dp)
                    .clip(RoundedCornerShape(16.dp))
            )
            Spacer(Modifier.height(8.dp))
        }

        state.error?.let {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.weight(1f))
                TextButton(onClick = { vm.clearError() }) { Text("അടയ്ക്കൂ") }
            }
        }
        state.uploadFraction?.let { fraction ->
            LinearProgressIndicator(progress = { fraction }, modifier = Modifier.fillMaxWidth())
            Text("Upload ചെയ്യുന്നു… ${(fraction * 100).toInt()}%")
        }

        // One pinned bar for the whole chat (not one row per pin): shows
        // position + sender + preview, tap jumps to it and flashes it,
        // Next cycles to the older pin. Zap/expired/deleted-for-me pins
        // are hidden, same as web.
        val pinnedMessages = state.messages.filter {
            it.pinned && !it.deletedEveryone && !it.zap && !it.viewOnce && me.uid !in it.deletedFor &&
                (it.expiresAtMillis == 0L || it.expiresAtMillis > System.currentTimeMillis())
        }
        if (pinnedMessages.isNotEmpty()) {
            val cursorIdx = pinnedMessages.indexOfFirst { it.id == pinnedCursorId }
            val shownIdx = if (cursorIdx >= 0) cursorIdx else pinnedMessages.lastIndex
            val shown = pinnedMessages[shownIdx]
            val shownSender = if (shown.senderId == me.uid) "You"
                else Logic.safePublicName(memberNames[shown.senderId] ?: shown.senderName)
            val shownPreview = when {
                shown.hasE2ee -> "Encrypted message"
                shown.poll?.get("question") is String -> "Poll: " + shown.poll["question"]
                shown.text.isNotBlank() -> shown.text
                shown.attachment != null -> shown.attachment.let { att ->
                    val kind = when {
                        att.type.startsWith("image/") -> "Photo"
                        att.type.startsWith("video/") -> "Video"
                        att.type.startsWith("audio/") -> "Voice/audio"
                        else -> "File"
                    }
                    "$kind: ${att.name}"
                }
                else -> "Pinned message"
            }
            fun goPinned(target: Message) {
                pinnedCursorId = target.id
                flashMessageId = target.id
                val index = state.messages.indexOfFirst { it.id == target.id }
                if (index >= 0) scope.launch { listState.animateScrollToItem(index) }
            }
            Row(
                Modifier.fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(RockCard)
                    .clickable { goPinned(shown) }
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(Modifier.weight(1f)) {
                    Text(
                        "📌 Pinned ${shownIdx + 1}/${pinnedMessages.size} · $shownSender",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.primary,
                        maxLines = 1,
                        overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                    )
                    Text(
                        shownPreview,
                        style = MaterialTheme.typography.bodySmall,
                        maxLines = 1,
                        overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                    )
                }
                if (pinnedMessages.size > 1) {
                    TextButton(onClick = {
                        goPinned(pinnedMessages[(shownIdx - 1 + pinnedMessages.size) % pinnedMessages.size])
                    }) { Text("Next ›") }
                }
                TextButton(onClick = {
                    scope.launch {
                        runCatching {
                            FirebaseFirestore.getInstance().collection("rooms")
                                .document(roomId).collection("messages")
                                .document(shown.id).update("pinned", false).await()
                        }.onFailure { themeNote = it.message }
                    }
                }) { Text("Unpin") }
            }
            Spacer(Modifier.height(6.dp))
        }
        themeNote?.let {
            Text(it, color = RockMuted, style = MaterialTheme.typography.bodySmall)
        }

        if (isGroupRoom) {
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (activeTopicId == "general") {
                    Button(onClick = { activeTopicId = "general" }) { Text("# General") }
                } else {
                    OutlinedButton(onClick = { activeTopicId = "general" }) {
                        Text("# General")
                    }
                }
                groupTopics.forEach { topic ->
                    val label = "# " + topic.title + if (topic.closed) " 🔒" else ""
                    if (activeTopicId == topic.id) {
                        Button(onClick = { activeTopicId = topic.id }) { Text(label) }
                    } else {
                        OutlinedButton(onClick = { activeTopicId = topic.id }) {
                            Text(label)
                        }
                    }
                }
                OutlinedButton(onClick = { showTopicForm = true }) { Text("+ Topic") }
                if (canManageActiveTopic && activeTopic != null) {
                    OutlinedButton(onClick = {
                        renameTopic = activeTopic
                        renameTopicName = activeTopic.title
                    }) { Text("✏️ പേര്") }
                    OutlinedButton(
                        onClick = {
                            if (!topicBusy) {
                                topicBusy = true
                                scope.launch {
                                    runCatching {
                                        FirebaseFirestore.getInstance()
                                            .collection("rooms").document(roomId)
                                            .collection("topics")
                                            .document(activeTopic.id)
                                            .update("closed", !activeTopic.closed)
                                            .await()
                                    }.onSuccess {
                                        themeNote = if (activeTopic.closed)
                                            "Topic വീണ്ടും തുറന്നു."
                                        else "Topic അടച്ചു. Message അയക്കാൻ പറ്റില്ല."
                                    }.onFailure { themeNote = it.message }
                                    topicBusy = false
                                }
                            }
                        },
                        enabled = !topicBusy
                    ) { Text(if (activeTopic.closed) "തുറക്കൂ" else "അടയ്ക്കൂ") }
                }
            }
            if (activeTopic?.closed == true) {
                Text(
                    "ഈ topic അടച്ചിരിക്കുന്നു — message കാണാം, അയക്കാൻ പറ്റില്ല.",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
            }
            Spacer(Modifier.height(6.dp))
        }

        Box(Modifier.weight(1f)) {
            if (state.loading) {
                CircularProgressIndicator(Modifier.align(Alignment.Center))
            } else if (visibleMessages.isEmpty()) {
                Text(
                    if (isGroupRoom && activeTopicId != "general")
                        "ഈ topic-ൽ message ഇല്ല. ആദ്യത്തേത് അയയ്ക്കൂ."
                    else "No messages yet. Say hello!",
                    Modifier.align(Alignment.Center)
                )
            }
            LazyColumn(state = listState, modifier = Modifier.fillMaxSize()) {
                items(visibleMessages, key = { it.id }) { message ->
                    MessageBubble(
                        message = message,
                        mine = message.senderId == me.uid,
                        myUid = me.uid,
                        roomId = roomId,
                        onSenderClick = message.senderId
                            .takeIf {
                                it.isNotBlank() && it != me.uid &&
                                    message.botId.isBlank()
                            }
                            ?.let { sender -> { onOpenProfile(sender) } },
                        onLongPress = { actionFor = message },
                        onReact = { emoji -> vm.react(roomId, message, me.uid, emoji) },
                        highlighted = message.id == flashMessageId
                    )
                }
            }
        }

        replyTo?.let { target ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Reply:  ${target.senderName}: ${target.text.take(60)}",
                    modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.bodySmall
                )
                TextButton(onClick = { replyTo = null }) { Text("വേണ്ട") }
            }
        }

        Row(verticalAlignment = Alignment.Bottom) {
            OutlinedButton(onClick = {
                picker.launch(arrayOf("image/*", "video/*", "audio/*", "application/pdf", "text/plain"))
            }) { Text("📎") }
            Spacer(Modifier.padding(horizontal = 2.dp))
            OutlinedButton(onClick = { showPoll = true }) { Text("📊") }
            if (state.room?.type == "group") {
                Spacer(Modifier.padding(horizontal = 2.dp))
                OutlinedButton(onClick = { showEvents = true }) { Text("📅") }
            }
            Spacer(Modifier.padding(horizontal = 4.dp))
            OutlinedTextField(
                value = draft,
                onValueChange = {
                    draft = it
                    vm.typing(roomId, me.uid, Logic.safePublicName(me.displayName, me.username), it.isNotBlank())
                },
                label = { Text("സന്ദേശം") },
                modifier = Modifier.weight(1f)
            )
            Spacer(Modifier.padding(horizontal = 4.dp))
            Button(
                onClick = {
                    if (draft.isNotBlank()) {
                        if (activeTopic?.closed == true) {
                            themeNote = "ഈ topic അടച്ചിരിക്കുന്നു. " +
                                "General അല്ലെങ്കിൽ വേറെ topic തിരഞ്ഞെടുക്കൂ."
                        } else {
                            vm.send(
                                roomId, me, draft, replyTo?.id ?: "",
                                if (isGroupRoom && activeTopicId != "general")
                                    activeTopicId else ""
                            )
                            draft = ""
                            replyTo = null
                        }
                    }
                },
                enabled = !state.sending
            ) { Text("➤") }
        }
    }
    }

    editPhoto?.let { bitmap ->
        PhotoEditDialog(
            bitmap = bitmap,
            sending = editSending,
            onClose = { if (!editSending) editPhoto = null },
            onSend = { edited ->
                if (editSending) return@PhotoEditDialog
                editSending = true
                scope.launch {
                    try {
                        val bytes = withContext(Dispatchers.IO) {
                            ByteArrayOutputStream().also {
                                edited.compress(Bitmap.CompressFormat.JPEG, 88, it)
                            }.toByteArray()
                        }
                        val stamp = System.currentTimeMillis()
                        val result = FirestoreChunkUpload.uploadBytes(
                            me.uid, bytes, "photo-$stamp.jpg", "image/jpeg",
                            "room", roomId = roomId
                        ) { }
                        FirebaseFirestore.getInstance().collection("rooms")
                            .document(roomId).collection("messages")
                            .document(Logic.newClientMessageId())
                            .set(mapOf(
                                "text" to if (state.room?.type == "dm") "" else draft.trim(),
                                "senderId" to me.uid,
                                "senderName" to Logic.safePublicName(
                                    me.displayName, me.username
                                ),
                                "senderPhoto" to me.photoURL,
                                "replyTo" to (replyTo?.id ?: ""),
                                "reactions" to emptyMap<String, List<String>>(),
                                "readBy" to listOf(me.uid),
                                "deletedFor" to emptyList<String>(),
                                "deletedEveryone" to false,
                                "forwarded" to false,
                                "silent" to false,
                                "attachment" to mapOf(
                                    "name" to result.name,
                                    "url" to result.url,
                                    "type" to "image/jpeg",
                                    "size" to bytes.size,
                                    "path" to "uploads/${me.uid}/photo-$stamp.jpg"
                                ),
                                "createdAt" to com.google.firebase.firestore
                                    .FieldValue.serverTimestamp()
                            ) + if (isGroupRoom && activeTopicId != "general")
                                mapOf("topicId" to activeTopicId) else emptyMap()
                            ).await()
                        draft = ""
                        replyTo = null
                        editPhoto = null
                    } catch (e: Exception) {
                        themeNote = e.message ?: "Photo അയക്കാൻ പറ്റിയില്ല."
                    } finally {
                        editSending = false
                    }
                }
            }
        )
    }

    coverEdit?.let { bitmap ->
        GroupCoverEditDialog(
            bitmap = bitmap,
            busy = coverBusy,
            onClose = { if (!coverBusy) coverEdit = null },
            onSave = { cropped ->
                if (coverBusy) return@GroupCoverEditDialog
                coverBusy = true
                val old = state.room?.coverURL ?: ""
                scope.launch {
                    try {
                        val bytes = withContext(Dispatchers.IO) {
                            ByteArrayOutputStream().also {
                                cropped.compress(Bitmap.CompressFormat.JPEG, 90, it)
                            }.toByteArray()
                        }
                        val result = FirestoreChunkUpload.uploadBytes(
                            me.uid, bytes, "group-cover.jpg", "image/jpeg",
                            "profile"
                        ) { }
                        FirebaseFirestore.getInstance().collection("rooms")
                            .document(roomId)
                            .update("coverURL", result.url).await()
                        if (old.isNotBlank() && old != result.url) {
                            deleteUploadBestEffort(old)
                        }
                        coverEdit = null
                        themeNote = "Group cover സേവ് ചെയ്തു ✅"
                    } catch (e: Exception) {
                        themeNote = e.message ?: "Cover save ആയില്ല."
                    } finally { coverBusy = false }
                }
            }
        )
    }

    if (showTheme) {
        AlertDialog(
            onDismissRequest = { showTheme = false },
            title = { Text("🎨 ഈ chat-ന്റെ theme") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        "Colour അല്ലെങ്കിൽ gallery photo. ഈ chat-ന് മാത്രം, " +
                            "നിങ്ങൾക്ക് മാത്രം കാണാം. Photo-ക്ക് മുകളിൽ " +
                            "readability overlay ഉണ്ടാകും.",
                        color = RockMuted, style = MaterialTheme.typography.bodySmall
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(
                            "navy" to "🔵", "violet" to "🟣", "green" to "🟢",
                            "maroon" to "🔴", "teal" to "🩵", "black" to "⚫"
                        ).forEach { (value, label) ->
                            if (themeColor == value && themeImage.isBlank()) {
                                Button(onClick = { saveTheme(value, "") }) {
                                    Text(label)
                                }
                            } else {
                                OutlinedButton(onClick = { saveTheme(value, "") }) {
                                    Text(label)
                                }
                            }
                        }
                    }
                    Button(
                        onClick = {
                            themePicker.launch(
                                androidx.activity.result.PickVisualMediaRequest(
                                    androidx.activity.result.contract
                                        .ActivityResultContracts.PickVisualMedia.ImageOnly
                                )
                            )
                        },
                        enabled = !themeUploading
                    ) {
                        Text(
                            if (themeUploading) "Upload ചെയ്യുന്നു…"
                            else "🖼️ Gallery photo background"
                        )
                    }
                    OutlinedButton(onClick = {
                        saveTheme("", "")
                        themeNote = "Theme remove ചെയ്തു."
                    }) { Text("Theme remove / reset") }
                    themeNote?.let {
                        Text(it, color = RockMuted,
                            style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showTheme = false }) { Text("കഴിഞ്ഞു") }
            }
        )
    }

    if (showPoll) {
        CreatePollDialog(
            onClose = { showPoll = false },
            onCreate = { question, options ->
                showPoll = false
                scope.launch {
                    try {
                        FirebaseFirestore.getInstance().collection("rooms")
                            .document(roomId).collection("messages")
                            .document(Logic.newClientMessageId())
                            .set(mapOf(
                                "text" to "📊 Poll: $question",
                                "senderId" to me.uid,
                                "senderName" to Logic.safePublicName(
                                    me.displayName, me.username
                                ),
                                "senderPhoto" to me.photoURL,
                                "replyTo" to "",
                                "reactions" to emptyMap<String, List<String>>(),
                                "readBy" to listOf(me.uid),
                                "deletedFor" to emptyList<String>(),
                                "deletedEveryone" to false,
                                "forwarded" to false,
                                "silent" to false,
                                "poll" to mapOf(
                                    "question" to question,
                                    "options" to options,
                                    "votes" to emptyMap<String, Int>()
                                ),
                                "createdAt" to com.google.firebase.firestore
                                    .FieldValue.serverTimestamp()
                            )).await()
                    } catch (e: Exception) {
                        themeNote = e.message ?: "Poll create ആയില്ല."
                    }
                }
            }
        )
    }

    if (showEvents && state.room?.type == "group") {
        val room = state.room!!
        GroupEventsDialog(
            roomId = roomId,
            roomTitle = Logic.safePublicName(
                Logic.roomTitle(room, me.uid, memberNames)
            ),
            me = me,
            canModerate = room.createdBy == me.uid || me.uid in room.admins,
            onClose = { showEvents = false },
            onAnnounce = { text -> vm.send(roomId, me, text, "") }
        )
    }

    if (showMembers) {
        val members = state.room?.members ?: emptyList()
        val room = state.room
        val isGroupAdmin = room?.type == "group" &&
            (room.createdBy == me.uid || me.uid in room.admins)
        var joinRequests by remember(roomId) {
            mutableStateOf<List<Pair<String, String>>>(emptyList())
        }
        DisposableEffect(roomId, isGroupAdmin) {
            if (!isGroupAdmin) {
                joinRequests = emptyList()
                onDispose { }
            } else {
                val reg = FirebaseFirestore.getInstance().collection("rooms")
                    .document(roomId).collection("joinRequests")
                    .addSnapshotListener { snap, _ ->
                        joinRequests = snap?.documents?.map {
                            it.id to (it.getString("name") ?: "User")
                        } ?: emptyList()
                    }
                onDispose { reg.remove() }
            }
        }
        AlertDialog(
            onDismissRequest = { showMembers = false },
            title = { Text("Members (${members.size})") },
            text = {
                Column {
                    if (room?.type == "group") {
                        Text(
                            if (room.groupVisibility == "public")
                                "Public group — ആർക്കും കണ്ടെത്തി join ചെയ്യാം"
                            else
                                "Private group — invite + admin approval മാത്രം",
                            fontWeight = androidx.compose.ui.text.font.FontWeight.Bold
                        )
                        Text("Invite group id: $roomId",
                            style = MaterialTheme.typography.bodySmall,
                            color = RockMuted)
                        if (isGroupAdmin) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(onClick = {
                                    scope.launch {
                                        runCatching {
                                            FirebaseFirestore.getInstance()
                                                .collection("rooms").document(roomId)
                                                .update("groupVisibility", "private")
                                                .await()
                                        }.onSuccess {
                                            themeNote = "Private group ആക്കി."
                                        }.onFailure { themeNote = it.message }
                                    }
                                }) { Text("Private ആക്കൂ") }
                                OutlinedButton(onClick = {
                                    scope.launch {
                                        runCatching {
                                            FirebaseFirestore.getInstance()
                                                .collection("rooms").document(roomId)
                                                .update("groupVisibility", "public")
                                                .await()
                                        }.onSuccess {
                                            themeNote = "Public group ആക്കി."
                                        }.onFailure { themeNote = it.message }
                                    }
                                }) { Text("Public ആക്കൂ") }
                            }
                            if (joinRequests.isNotEmpty()) {
                                Text("Join requests (${joinRequests.size})",
                                    fontWeight = androidx.compose.ui.text.font.FontWeight.Bold)
                                joinRequests.forEach { (requestUid, requestName) ->
                                    Row(
                                        Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text("$requestName\n$requestUid",
                                            Modifier.weight(1f),
                                            style = MaterialTheme.typography.bodySmall)
                                        TextButton(onClick = {
                                            scope.launch {
                                                runCatching {
                                                    val db = FirebaseFirestore.getInstance()
                                                    val batch = db.batch()
                                                    batch.update(
                                                        db.collection("rooms").document(roomId),
                                                        "members",
                                                        com.google.firebase.firestore.FieldValue
                                                            .arrayUnion(requestUid)
                                                    )
                                                    batch.delete(
                                                        db.collection("rooms").document(roomId)
                                                            .collection("joinRequests")
                                                            .document(requestUid)
                                                    )
                                                    batch.commit().await()
                                                    // Welcome bots for the new
                                                    // member (once per bot).
                                                    val joinerName =
                                                        Logic.botPublicName(requestName)
                                                    groupBots.filter {
                                                        it.enabled &&
                                                            it.welcomeText.isNotBlank()
                                                    }.forEach { bot ->
                                                        runCatching {
                                                            db.collection("rooms")
                                                                .document(roomId)
                                                                .collection("messages")
                                                                .document(
                                                                    "bot_${bot.id}" +
                                                                        "_welcome_$requestUid"
                                                                )
                                                                .set(
                                                                    mapOf(
                                                                        "text" to Logic
                                                                            .fillBotTemplate(
                                                                                bot.welcomeText,
                                                                                joinerName,
                                                                                room?.title ?: ""
                                                                            ),
                                                                        "senderId" to
                                                                            "bot:${bot.id}",
                                                                        "senderName" to bot.name,
                                                                        "senderPhoto" to "",
                                                                        "readBy" to listOf(me.uid),
                                                                        "createdAt" to com.google
                                                                            .firebase.firestore
                                                                            .FieldValue
                                                                            .serverTimestamp(),
                                                                        "botId" to bot.id,
                                                                        "botKind" to "welcome",
                                                                        "botForUid" to requestUid,
                                                                        "botForName" to joinerName,
                                                                        "botTriggerId" to ""
                                                                    )
                                                                ).await()
                                                        }
                                                    }
                                                }.onSuccess {
                                                    themeNote = "Join request approve ചെയ്തു."
                                                }.onFailure { themeNote = it.message }
                                            }
                                        }) { Text("Approve") }
                                        TextButton(onClick = {
                                            scope.launch {
                                                runCatching {
                                                    FirebaseFirestore.getInstance()
                                                        .collection("rooms").document(roomId)
                                                        .collection("joinRequests")
                                                        .document(requestUid).delete().await()
                                                }.onSuccess {
                                                    themeNote = "Join request reject ചെയ്തു."
                                                }.onFailure { themeNote = it.message }
                                            }
                                        }) { Text("Reject") }
                                    }
                                }
                            }
                        }
                        Spacer(Modifier.height(8.dp))
                }
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val grp = state.room
                    if (grp != null && grp.type == "group") {
                        if (grp.coverURL.isNotBlank()) {
                            RemoteImage(
                                grp.coverURL,
                                Modifier.fillMaxWidth().aspectRatio(16f / 7f)
                                    .clip(RoundedCornerShape(14.dp))
                            )
                        }
                        if (isGroupAdmin) {
                            Button(
                                onClick = { launchCoverPicker() },
                                enabled = !coverBusy,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    if (grp.coverURL.isBlank())
                                        "🖼️ Cover വെക്കൂ / Set group cover"
                                    else "🖼️ Cover മാറ്റൂ / Change group cover"
                                )
                            }
                            if (grp.coverURL.isNotBlank()) {
                                OutlinedButton(
                                    onClick = {
                                        if (coverBusy) return@OutlinedButton
                                        coverBusy = true
                                        val old = grp.coverURL
                                        scope.launch {
                                            try {
                                                FirebaseFirestore.getInstance()
                                                    .collection("rooms")
                                                    .document(roomId)
                                                    .update("coverURL", "").await()
                                                deleteUploadBestEffort(old)
                                                themeNote = "Group cover നീക്കി."
                                            } catch (e: Exception) {
                                                themeNote = e.message
                                                    ?: "Cover remove ആയില്ല."
                                            } finally { coverBusy = false }
                                        }
                                    },
                                    enabled = !coverBusy,
                                    modifier = Modifier.fillMaxWidth()
                                ) { Text("Cover നീക്കൂ / Remove cover") }
                            }
                        } else {
                            Text(
                                "Cover admin മാത്രം മാറ്റാം / Only group admins can change the cover.",
                                color = RockMuted,
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                    }
                    members.forEach { memberUid ->
                        val label = (memberNames[memberUid] ?: "ROCK CHAT") +
                            if (memberUid == me.uid) " (നിങ്ങൾ)" else ""
                        Row(
                            Modifier.fillMaxWidth()
                                .clickable {
                                    showMembers = false
                                    onOpenProfile(memberUid)
                                }
                                .padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            PrivacyAvatarByUid(me.uid, memberUid, label, 40)
                            Spacer(Modifier.padding(horizontal = 6.dp))
                            Text(label, fontWeight = androidx.compose.ui.text.font.FontWeight.Bold)
                        }
                    }
                }
                }
            },
            confirmButton = {
                Row {
                    if (state.room?.type == "group") {
                        TextButton(onClick = {
                            showMembers = false; showGroupStatus = true
                        }) { Text("Group status") }
                    }
                    TextButton(onClick = { showMembers = false }) { Text("അടയ്ക്കൂ") }
                }
            }
        )
    }

    if (showGroupStatus) {
        state.room?.let { room ->
            GroupStatusDialog(room = room, me = me) { showGroupStatus = false }
        }
    }


    if (showTopicForm) {
        AlertDialog(
            onDismissRequest = { if (!topicBusy) showTopicForm = false },
            title = { Text("പുതിയ topic") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "നിങ്ങൾക്ക് ഇഷ്ടമുള്ള topic പേര് type ചെയ്യൂ. " +
                            "ആ topic-ലെ messages വേറെ കാണാം.",
                        color = RockMuted, style = MaterialTheme.typography.bodySmall
                    )
                    OutlinedTextField(
                        value = newTopicName,
                        onValueChange = { newTopicName = it.take(60) },
                        label = { Text("Topic പേര്") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        val title = newTopicName.trim()
                        if (title.isNotEmpty() && !topicBusy) {
                            if (groupTopics.any {
                                    it.title.trim().equals(title, ignoreCase = true)
                                }
                            ) {
                                themeNote = "ഈ പേരിൽ topic ഇതിനകം ഉണ്ട്."
                            } else {
                                topicBusy = true
                                scope.launch {
                                    runCatching {
                                        val ref = FirebaseFirestore.getInstance()
                                            .collection("rooms").document(roomId)
                                            .collection("topics").document()
                                        ref.set(
                                            mapOf(
                                                "title" to title,
                                                "createdBy" to me.uid,
                                                "closed" to false,
                                                "lastMessage" to "",
                                                "createdAt" to com.google.firebase
                                                    .firestore.FieldValue
                                                    .serverTimestamp(),
                                                "lastAt" to com.google.firebase
                                                    .firestore.FieldValue
                                                    .serverTimestamp()
                                            )
                                        ).await()
                                        ref.id
                                    }.onSuccess { id ->
                                        activeTopicId = id
                                        newTopicName = ""
                                        showTopicForm = false
                                        themeNote = "Topic ഉണ്ടാക്കി: $title"
                                    }.onFailure { themeNote = it.message }
                                    topicBusy = false
                                }
                            }
                        }
                    },
                    enabled = !topicBusy && newTopicName.isNotBlank()
                ) { Text("ഉണ്ടാക്കൂ") }
            },
            dismissButton = {
                TextButton(onClick = { showTopicForm = false }) { Text("വേണ്ട") }
            }
        )
    }

    renameTopic?.let { topic ->
        AlertDialog(
            onDismissRequest = { if (!topicBusy) renameTopic = null },
            title = { Text("Topic പേര് മാറ്റൂ") },
            text = {
                OutlinedTextField(
                    value = renameTopicName,
                    onValueChange = { renameTopicName = it.take(60) },
                    label = { Text("Topic പേര്") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        val title = renameTopicName.trim()
                        if (title.isNotEmpty() && !topicBusy) {
                            if (groupTopics.any {
                                    it.id != topic.id &&
                                        it.title.trim().equals(title, ignoreCase = true)
                                }
                            ) {
                                themeNote = "ഈ പേരിൽ topic ഇതിനകം ഉണ്ട്."
                            } else {
                                topicBusy = true
                                scope.launch {
                                    runCatching {
                                        FirebaseFirestore.getInstance()
                                            .collection("rooms").document(roomId)
                                            .collection("topics").document(topic.id)
                                            .update("title", title).await()
                                    }.onSuccess {
                                        renameTopic = null
                                        themeNote = "Topic പേര് മാറ്റി."
                                    }.onFailure { themeNote = it.message }
                                    topicBusy = false
                                }
                            }
                        }
                    },
                    enabled = !topicBusy && renameTopicName.isNotBlank()
                ) { Text("Save") }
            },
            dismissButton = {
                TextButton(onClick = { renameTopic = null }) { Text("വേണ്ട") }
            }
        )
    }

    if (showBots && isGroupRoom) {
        AlertDialog(
            onDismissRequest = { if (!botBusy) showBots = false },
            title = { Text("🤖 Group bots (${groupBots.size})") },
            text = {
                Column(
                    Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        "Welcome bot: പുതിയ ആൾ join ചെയ്യുമ്പോൾ {name} = " +
                            "ആ ആളുടെ പേര്, {group} = group പേര് വെച്ച് " +
                            "സ്വാഗതം പറയും. Keyword bot: ആ വാക്ക് വന്നാൽ " +
                            "ഒരിക്കൽ reply ചെയ്യും. BOT badge ഉണ്ടാകും. " +
                            "Free ആണ്; member app തുറന്നിരിക്കുമ്പോൾ മാത്രമേ " +
                            "bot reply വരൂ.",
                        color = RockMuted, style = MaterialTheme.typography.bodySmall
                    )
                    if (groupBots.isEmpty()) {
                        Text("Bot ഇല്ല.", color = RockMuted)
                    }
                    groupBots.forEach { bot ->
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                "${bot.name} · BOT · " +
                                    if (bot.enabled) "ON" else "OFF",
                                fontWeight = androidx.compose.ui.text.font.FontWeight.Bold
                            )
                            if (bot.welcomeText.isNotBlank()) {
                                Text(
                                    "Welcome: ${bot.welcomeText}",
                                    color = RockMuted,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                            if (bot.keyword.isNotBlank()) {
                                Text(
                                    "Keyword \"${bot.keyword}\" → ${bot.keywordReply}",
                                    color = RockMuted,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                            if (isGroupAdmin) {
                                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    TextButton(
                                        onClick = {
                                            botEdit = bot
                                            botName = bot.name
                                            botWelcome = bot.welcomeText
                                            botKeyword = bot.keyword
                                            botReply = bot.keywordReply
                                            botFormOpen = true
                                        },
                                        enabled = !botBusy
                                    ) { Text("Edit") }
                                    TextButton(
                                        onClick = {
                                            if (!botBusy) {
                                                botBusy = true
                                                scope.launch {
                                                    runCatching {
                                                        FirebaseFirestore.getInstance()
                                                            .collection("rooms")
                                                            .document(roomId)
                                                            .collection("bots")
                                                            .document(bot.id)
                                                            .update(
                                                                mapOf(
                                                                    "enabled" to !bot.enabled,
                                                                    "updatedAt" to com.google
                                                                        .firebase.firestore
                                                                        .FieldValue
                                                                        .serverTimestamp()
                                                                )
                                                            ).await()
                                                    }.onFailure {
                                                        themeNote = it.message
                                                    }
                                                    botBusy = false
                                                }
                                            }
                                        },
                                        enabled = !botBusy
                                    ) { Text(if (bot.enabled) "OFF" else "ON") }
                                    TextButton(
                                        onClick = {
                                            if (!botBusy) {
                                                botBusy = true
                                                scope.launch {
                                                    runCatching {
                                                        FirebaseFirestore.getInstance()
                                                            .collection("rooms")
                                                            .document(roomId)
                                                            .collection("bots")
                                                            .document(bot.id)
                                                            .delete().await()
                                                    }.onSuccess {
                                                        themeNote = "Bot delete ചെയ്തു."
                                                    }.onFailure {
                                                        themeNote = it.message
                                                    }
                                                    botBusy = false
                                                }
                                            }
                                        },
                                        enabled = !botBusy
                                    ) { Text("Delete") }
                                }
                            }
                        }
                    }
                    if (!isGroupAdmin) {
                        Text(
                            "Bot ഉണ്ടാക്കാനും മാറ്റാനും group admin-ന് മാത്രമേ പറ്റൂ.",
                            color = RockMuted,
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    if (isGroupAdmin && !botFormOpen) {
                        Button(
                            onClick = {
                                botEdit = null
                                botName = ""
                                botWelcome = "Welcome {name} to {group}!"
                                botKeyword = ""
                                botReply = ""
                                botFormOpen = true
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("+ Bot ഉണ്ടാക്കൂ") }
                    }
                    if (isGroupAdmin && botFormOpen) {
                        OutlinedTextField(
                            value = botName,
                            onValueChange = { botName = it.take(40) },
                            label = { Text("Bot പേര്") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = botWelcome,
                            onValueChange = { botWelcome = it.take(500) },
                            label = { Text("Welcome message ({name}, {group})") },
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = botKeyword,
                            onValueChange = { botKeyword = it.take(40) },
                            label = { Text("Keyword (English/അക്കം മാത്രം)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = botReply,
                            onValueChange = { botReply = it.take(500) },
                            label = { Text("Keyword reply") },
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    if (!botBusy) {
                                        val name = botName.trim()
                                        val welcome = botWelcome.trim()
                                        val keyword = botKeyword.trim()
                                        val reply = botReply.trim()
                                        when {
                                            name.isEmpty() ->
                                                themeNote = "Bot പേര് വേണം."
                                            Logic.looksLikeEmail(name) ->
                                                themeNote = "Bot പേരായി email പറ്റില്ല."
                                            welcome.isEmpty() && reply.isEmpty() ->
                                                themeNote = "Welcome അല്ലെങ്കിൽ " +
                                                    "keyword reply ഒന്ന് വേണം."
                                            keyword.isEmpty() != reply.isEmpty() ->
                                                themeNote = "Keyword-ഉം reply-യും " +
                                                    "രണ്ടും വേണം."
                                            keyword.isNotEmpty() && !keyword.matches(
                                                Regex("[A-Za-z0-9][A-Za-z0-9 _-]{0,39}")
                                            ) -> themeNote = "Keyword English " +
                                                "അക്ഷരം/അക്കം മാത്രം."
                                            else -> {
                                                botBusy = true
                                                scope.launch {
                                                    runCatching {
                                                        val botsRef = FirebaseFirestore
                                                            .getInstance()
                                                            .collection("rooms")
                                                            .document(roomId)
                                                            .collection("bots")
                                                        val editing = botEdit
                                                        if (editing == null) {
                                                            botsRef.add(
                                                                mapOf(
                                                                    "name" to name,
                                                                    "welcomeText" to welcome,
                                                                    "keyword" to keyword,
                                                                    "keywordReply" to reply,
                                                                    "enabled" to true,
                                                                    "createdBy" to me.uid,
                                                                    "createdAt" to com.google
                                                                        .firebase.firestore
                                                                        .FieldValue
                                                                        .serverTimestamp(),
                                                                    "updatedAt" to com.google
                                                                        .firebase.firestore
                                                                        .FieldValue
                                                                        .serverTimestamp()
                                                                )
                                                            ).await()
                                                        } else {
                                                            botsRef.document(editing.id)
                                                                .update(
                                                                    mapOf(
                                                                        "name" to name,
                                                                        "welcomeText" to welcome,
                                                                        "keyword" to keyword,
                                                                        "keywordReply" to reply,
                                                                        "updatedAt" to com.google
                                                                            .firebase.firestore
                                                                            .FieldValue
                                                                            .serverTimestamp()
                                                                    )
                                                                ).await()
                                                        }
                                                    }.onSuccess {
                                                        botFormOpen = false
                                                        botEdit = null
                                                        themeNote = "Bot save ചെയ്തു 🤖"
                                                    }.onFailure {
                                                        themeNote = "Bot save ആയില്ല — " +
                                                            "പുതിയ rules publish " +
                                                            "ആയാൽ work ആകും. " +
                                                            (it.message ?: "")
                                                    }
                                                    botBusy = false
                                                }
                                            }
                                        }
                                    }
                                },
                                enabled = !botBusy
                            ) { Text(if (botEdit == null) "ഉണ്ടാക്കൂ" else "Save") }
                            OutlinedButton(
                                onClick = { botFormOpen = false; botEdit = null },
                                enabled = !botBusy
                            ) { Text("വേണ്ട") }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showBots = false }) { Text("അടയ്ക്കൂ") }
            }
        )
    }

    actionFor?.let { message ->
        AlertDialog(
            onDismissRequest = { actionFor = null },
            title = { Text("Message") },
            text = {
                Column {
                    TextButton(onClick = { replyTo = message; actionFor = null }) {
                        Text("↩ Reply")
                    }
                    // View-once/Zap can never be pinned (pinned bar would
                    // keep showing caption/file name); unpin stays allowed.
                    if (message.pinned || (!message.zap && !message.viewOnce)) TextButton(onClick = {
                        val target = message
                        actionFor = null
                        scope.launch {
                            runCatching {
                                FirebaseFirestore.getInstance().collection("rooms")
                                    .document(roomId).collection("messages")
                                    .document(target.id)
                                    .update("pinned", !target.pinned).await()
                            }.onSuccess {
                                themeNote = if (target.pinned) "Unpin ചെയ്തു."
                                else "Message pin ചെയ്തു 📌"
                            }.onFailure { themeNote = it.message }
                        }
                    }) {
                        Text(if (message.pinned) "📌 Unpin" else "📌 Pin")
                    }
                    Row {
                        listOf("❤️", "👍", "😂", "😮", "🙏", "🔥").forEach { emoji ->
                            TextButton(onClick = {
                                vm.react(roomId, message, me.uid, emoji)
                                actionFor = null
                            }) { Text(emoji) }
                        }
                    }
                    // Edit: sender only, even for admin.
                    if (Logic.canModifyOwnMessage(message.senderId, me.uid) &&
                        !message.deletedEveryone && message.botId.isBlank()
                    ) {
                        TextButton(onClick = { editing = message; actionFor = null }) {
                            Text("✏️ Edit")
                        }
                    }
                    if (!message.deletedEveryone &&
                        Logic.canDeleteContent(message.senderId, me.uid, isAdmin)
                    ) {
                        TextButton(onClick = {
                            vm.deleteEveryone(roomId, message, me.uid, isAdmin)
                            actionFor = null
                        }) {
                            Text(
                                if (message.senderId == me.uid)
                                    "എല്ലാവർക്കും delete"
                                else "Admin delete (എല്ലാവർക്കും)"
                            )
                        }
                    }
                    TextButton(onClick = {
                        vm.deleteForMe(roomId, message.id, me.uid); actionFor = null
                    }) { Text("എനിക്ക് delete") }
                }
            },
            confirmButton = {
                TextButton(onClick = { actionFor = null }) { Text("അടയ്ക്കൂ") }
            }
        )
    }

    editing?.let { message ->
        var text by remember(message.id) { mutableStateOf(message.text) }
        AlertDialog(
            onDismissRequest = { editing = null },
            title = { Text("സന്ദേശം edit ചെയ്യൂ") },
            text = {
                OutlinedTextField(text, { text = it }, label = { Text("സന്ദേശം") })
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.edit(roomId, message, me.uid, text); editing = null
                }) { Text("Save ചെയ്യൂ") }
            },
            dismissButton = {
                TextButton(onClick = { editing = null }) { Text("വേണ്ട") }
            }
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageBubble(
    message: Message,
    mine: Boolean,
    myUid: String,
    roomId: String = "",
    onSenderClick: (() -> Unit)? = null,
    onLongPress: () -> Unit,
    onReact: (String) -> Unit,
    highlighted: Boolean = false
) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 4.dp),
        horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start
    ) {
        Surface(
            color = if (highlighted) MaterialTheme.colorScheme.tertiaryContainer
            else if (mine) MaterialTheme.colorScheme.primaryContainer
            else MaterialTheme.colorScheme.surfaceVariant,
            shape = MaterialTheme.shapes.medium,
            modifier = Modifier.widthIn(max = 300.dp)
                .combinedClickable(onClick = {}, onLongClick = onLongPress)
        ) {
            Column(Modifier.padding(10.dp)) {
                if (!mine && message.senderName.isNotBlank()) {
                    Text(
                        Logic.safePublicName(message.senderName) +
                            if (message.botId.isNotBlank()) " · BOT" else "",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = if (onSenderClick != null)
                            Modifier.clickable { onSenderClick() } else Modifier
                    )
                }
                if (message.deletedEveryone) {
                    Text("This message was deleted", style = MaterialTheme.typography.bodyMedium)
                } else {
                    if (message.botId.isNotBlank()) {
                        Text("🤖 BOT", style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary)
                    }
                    if (message.pinned) {
                        Text("📌 Pinned", style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary)
                    }
                    if (message.text.isNotBlank()) Text(message.text)
                    message.poll?.let { poll ->
                        PollView(poll, myUid, roomId, message.id)
                    }
                    message.attachment?.let { att ->
                        when {
                            att.type.startsWith("audio/") ||
                                att.name.contains("voice", ignoreCase = true) ->
                                VoiceBubble(
                                    message = message, mine = mine,
                                    onSenderClick = onSenderClick
                                )
                            att.type.startsWith("image/") && att.url.isNotBlank() ->
                                RemoteImage(
                                    att.url,
                                    Modifier.widthIn(max = 260.dp).height(200.dp)
                                        .clip(RoundedCornerShape(14.dp))
                                )
                            else -> {
                                Text("📎 ${att.name}",
                                    style = MaterialTheme.typography.bodyMedium)
                                if (att.url.isNotBlank() &&
                                    !att.url.startsWith("firestore-upload:")
                                ) {
                                    Text(att.url,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.primary)
                                }
                            }
                        }
                    }
                }
                val reactions = message.reactions.filterValues { it.isNotEmpty() }
                if (reactions.isNotEmpty()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                        reactions.forEach { (emoji, users) ->
                            TextButton(onClick = { onReact(emoji) }) {
                                Text(
                                    "$emoji ${users.size}",
                                    color = if (myUid in users) MaterialTheme.colorScheme.primary
                                    else MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                }
                Row {
                    Text(
                        formatTime(message.createdAtMillis) +
                            if (message.editedAtMillis > 0) " · edited" else "",
                        style = MaterialTheme.typography.labelSmall
                    )
                    if (mine) {
                        val ticks = when {
                            message.pending -> " …"
                            message.readBy.any { it != myUid } -> " ✓✓ read"
                            message.deliveredBy.any { it != myUid } -> " ✓✓"
                            else -> " ✓"
                        }
                        Text(ticks, style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
    Spacer(Modifier.height(2.dp))
}


@Composable
private fun PollView(
    poll: Map<String, Any?>, myUid: String, roomId: String, messageId: String
) {
    val scope = rememberCoroutineScope()
    var error by remember(messageId) { mutableStateOf<String?>(null) }
    val question = poll["question"] as? String ?: ""
    val rawOptions = poll["options"] as? List<*> ?: emptyList<Any>()
    val options = rawOptions.map { option ->
        when (option) {
            is String -> option
            is Map<*, *> -> (option["text"] ?: option["label"] ?: "").toString()
            else -> option.toString()
        }
    }
    val votes = poll["votes"] as? Map<*, *> ?: emptyMap<Any, Any>()
    val myVote = (votes[myUid] as? Number)?.toInt()
        ?: (votes[myUid] as? String)?.toIntOrNull()
    val counts = options.indices.map { index ->
        votes.values.count { value ->
            (value as? Number)?.toInt() == index ||
                (value as? String)?.toIntOrNull() == index
        }
    }
    val total = counts.sum()
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (question.isNotBlank()) {
            Text("📊 $question", fontWeight = androidx.compose.ui.text.font.FontWeight.Bold)
        }
        options.forEachIndexed { index, option ->
            val pct = if (total > 0) counts[index] * 100 / total else 0
            OutlinedButton(
                onClick = {
                    if (roomId.isBlank()) return@OutlinedButton
                    scope.launch {
                        runCatching {
                            FirebaseFirestore.getInstance().collection("rooms")
                                .document(roomId).collection("messages")
                                .document(messageId)
                                .update("poll.votes.$myUid", index).await()
                        }.onFailure { error = it.message ?: "Vote save ആയില്ല." }
                    }
                },
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    (if (myVote == index) "✅ " else "") +
                        "$option · ${counts[index]} ($pct%)"
                )
            }
        }
        Text(
            "$total votes" + if (myVote != null) " · നിങ്ങൾ vote ചെയ്തു" else "",
            style = MaterialTheme.typography.labelSmall, color = RockMuted
        )
        error?.let {
            Text(it, color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.labelSmall)
        }
    }
}

@Composable
private fun CreatePollDialog(
    onClose: () -> Unit,
    onCreate: (String, List<String>) -> Unit
) {
    var question by remember { mutableStateOf("") }
    var option1 by remember { mutableStateOf("") }
    var option2 by remember { mutableStateOf("") }
    var option3 by remember { mutableStateOf("") }
    var option4 by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("📊 Poll ഉണ്ടാക്കൂ") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    question, { question = it }, label = { Text("ചോദ്യം") },
                    modifier = Modifier.fillMaxWidth(), singleLine = true
                )
                OutlinedTextField(
                    option1, { option1 = it }, label = { Text("Option 1") },
                    modifier = Modifier.fillMaxWidth(), singleLine = true
                )
                OutlinedTextField(
                    option2, { option2 = it }, label = { Text("Option 2") },
                    modifier = Modifier.fillMaxWidth(), singleLine = true
                )
                OutlinedTextField(
                    option3, { option3 = it },
                    label = { Text("Option 3 (optional)") },
                    modifier = Modifier.fillMaxWidth(), singleLine = true
                )
                OutlinedTextField(
                    option4, { option4 = it },
                    label = { Text("Option 4 (optional)") },
                    modifier = Modifier.fillMaxWidth(), singleLine = true
                )
                Text(
                    "Poll messages encrypted അല്ല.",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val options = listOf(option1, option2, option3, option4)
                    .map { it.trim().take(80) }.filter { it.isNotBlank() }
                when {
                    question.isBlank() -> error = "ചോദ്യം എഴുതൂ."
                    options.size < 2 -> error = "കുറഞ്ഞത് 2 options വേണം."
                    else -> onCreate(question.trim().take(200), options)
                }
            }) { Text("Poll അയക്കൂ") }
        },
        dismissButton = {
            TextButton(onClick = onClose) { Text("Cancel") }
        }
    )
}


/** Sender profile pic for a voice bubble: own pic on the right side,
 *  other person's on the left. Only the public photoURL already stored on
 *  the message is used; no email/private data, letter avatar if no photo. */
@Composable
private fun VoiceSenderPic(message: Message, onSenderClick: (() -> Unit)?) {
    val modifier = Modifier
        .then(if (onSenderClick != null) Modifier.clickable { onSenderClick() }
        else Modifier)
    if (message.senderPhoto.isNotBlank()) {
        RemoteImage(
            message.senderPhoto,
            modifier.then(Modifier.widthIn(min = 38.dp, max = 38.dp)
                .height(38.dp).clip(CircleShape))
        )
    } else {
        Box(modifier) {
            AvatarCircle(
                Logic.safePublicName(message.senderName).ifBlank { "R" }, 38
            )
        }
    }
}

/** Voice message player with 1x / 1.5x / 2x playback speed. */
@Composable
private fun VoiceBubble(
    message: Message, mine: Boolean, onSenderClick: (() -> Unit)?
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var player by remember(message.id) { mutableStateOf<MediaPlayer?>(null) }
    var playing by remember(message.id) { mutableStateOf(false) }
    var preparing by remember(message.id) { mutableStateOf(false) }
    var speed by remember(message.id) { mutableStateOf(1f) }
    var error by remember(message.id) { mutableStateOf<String?>(null) }
    val url = message.attachment?.url ?: ""

    DisposableEffect(message.id) {
        onDispose {
            runCatching { player?.release() }
            player = null
        }
    }

    fun applySpeed(mp: MediaPlayer, value: Float) {
        runCatching {
            mp.playbackParams = mp.playbackParams.setSpeed(value)
        }
    }

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        if (!mine) VoiceSenderPic(message, onSenderClick)
        Button(
            onClick = {
                val existing = player
                when {
                    preparing -> Unit
                    existing != null && playing -> {
                        existing.pause()
                        playing = false
                    }
                    existing != null -> {
                        applySpeed(existing, speed)
                        existing.start()
                        playing = true
                    }
                    url.isBlank() -> error = "Voice file ഇല്ല."
                    else -> {
                        preparing = true
                        error = null
                        scope.launch {
                            try {
                                val source = prepareAudioSource(context, url)
                                val mp = MediaPlayer()
                                if (source.startsWith("/")) {
                                    mp.setDataSource(source)
                                } else {
                                    mp.setDataSource(source)
                                }
                                mp.setOnCompletionListener {
                                    playing = false
                                    runCatching { it.seekTo(0) }
                                }
                                withContext(Dispatchers.IO) { mp.prepare() }
                                applySpeed(mp, speed)
                                player = mp
                                mp.start()
                                playing = true
                            } catch (e: Exception) {
                                error = e.message ?: "Voice play ആയില്ല."
                            } finally {
                                preparing = false
                            }
                        }
                    }
                }
            },
            shape = CircleShape
        ) {
            Text(if (preparing) "…" else if (playing) "⏸" else "▶")
        }
        Column {
            Text("🎤 Voice", style = MaterialTheme.typography.bodyMedium)
            TextButton(onClick = {
                speed = when (speed) {
                    1f -> 1.5f
                    1.5f -> 2f
                    else -> 1f
                }
                player?.let { applySpeed(it, speed) }
            }) {
                Text(
                    when (speed) {
                        1.5f -> "1.5x"
                        2f -> "2x"
                        else -> "1x"
                    }
                )
            }
        }
        if (mine) VoiceSenderPic(message, null)
    }
    error?.let {
        Text(it, color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.labelSmall)
    }
}

/** https URL plays directly; firestore-upload audio is decoded from chunks
 *  into a private cache file first. */
private suspend fun prepareAudioSource(
    context: android.content.Context, url: String
): String {
    if (!url.startsWith("firestore-upload:")) return url
    val id = url.removePrefix("firestore-upload:")
    val db = FirebaseFirestore.getInstance()
    val meta = db.collection("uploads").document(id).get().await()
    val count = (meta.getLong("chunkCount") ?: 0L).toInt()
    require(count > 0) { "Voice file കണ്ടില്ല." }
    val snap = db.collection("uploads").document(id).collection("chunks")
        .orderBy("index").get().await()
    require(snap.size() == count) { "Voice file incomplete ആണ്." }
    val joined = snap.documents.joinToString("") { it.getString("data") ?: "" }
    val bytes = Base64.decode(joined, Base64.DEFAULT)
    return withContext(Dispatchers.IO) {
        val file = File(context.cacheDir, "voice-$id.audio")
        file.writeBytes(bytes)
        file.absolutePath
    }
}

private fun downscaleBitmap(bitmap: Bitmap, maxSide: Int): Bitmap {
    val longest = maxOf(bitmap.width, bitmap.height)
    if (longest <= maxSide) return bitmap
    val scale = maxSide.toFloat() / longest
    return Bitmap.createScaledBitmap(
        bitmap,
        (bitmap.width * scale).toInt().coerceAtLeast(1),
        (bitmap.height * scale).toInt().coerceAtLeast(1),
        true
    )
}

/** Edit a photo before sending: rotate, flip, square crop, then send. */
@Composable
private fun PhotoEditDialog(
    bitmap: Bitmap,
    sending: Boolean,
    onClose: () -> Unit,
    onSend: (Bitmap) -> Unit
) {
    var rotation by remember(bitmap) { mutableStateOf(0f) }
    var flipped by remember(bitmap) { mutableStateOf(false) }
    var squareCrop by remember(bitmap) { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("🖼️ Photo edit ചെയ്ത് അയക്കൂ") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(
                    Modifier.fillMaxWidth().height(300.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(Color.Black),
                    contentAlignment = Alignment.Center
                ) {
                    Image(
                        bitmap.asImageBitmap(),
                        contentDescription = "Photo preview",
                        modifier = Modifier.fillMaxSize()
                            .graphicsLayer {
                                rotationZ = rotation
                                scaleX = if (flipped) -1f else 1f
                            },
                        contentScale = if (squareCrop) ContentScale.Crop
                        else ContentScale.Fit
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        rotation = (rotation + 90f) % 360f
                    }) { Text("↻ Rotate") }
                    OutlinedButton(onClick = { flipped = !flipped }) {
                        Text("⇋ Flip")
                    }
                    if (squareCrop) {
                        Button(onClick = { squareCrop = false }) {
                            Text("⬜ Square")
                        }
                    } else {
                        OutlinedButton(onClick = { squareCrop = true }) {
                            Text("⬜ Square")
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val matrix = Matrix()
                    if (flipped) matrix.postScale(-1f, 1f)
                    if (rotation != 0f) matrix.postRotate(rotation)
                    var edited = if (flipped || rotation != 0f) {
                        Bitmap.createBitmap(
                            bitmap, 0, 0, bitmap.width, bitmap.height,
                            matrix, true
                        )
                    } else bitmap
                    if (squareCrop) {
                        val side = minOf(edited.width, edited.height)
                        edited = Bitmap.createBitmap(
                            edited,
                            (edited.width - side) / 2,
                            (edited.height - side) / 2,
                            side, side
                        )
                    }
                    onSend(edited)
                },
                enabled = !sending
            ) { Text(if (sending) "അയക്കുന്നു…" else "അയക്കൂ ➤") }
        },
        dismissButton = {
            TextButton(onClick = onClose, enabled = !sending) {
                Text("Cancel")
            }
        }
    )
}

/** Best-effort delete of a replaced/removed firestore-upload cover.
 *  Only succeeds for uploads owned by this user (rules); failures ignored. */
private suspend fun deleteUploadBestEffort(url: String) {
    if (!url.startsWith("firestore-upload:")) return
    val id = url.removePrefix("firestore-upload:")
    runCatching {
        val db = FirebaseFirestore.getInstance()
        val meta = db.collection("uploads").document(id)
        val chunks = meta.collection("chunks").get().await()
        chunks.documents.forEach { it.reference.delete().await() }
        meta.delete().await()
    }
}

/**
 * Group cover editor: 16:7 crop frame, drag to position, zoom slider
 * (plus left-right / up-down sliders). Crop is baked into the bitmap
 * before save so web and native show exactly the framed cover.
 */
@Composable
private fun GroupCoverEditDialog(
    bitmap: Bitmap,
    busy: Boolean,
    onClose: () -> Unit,
    onSave: (Bitmap) -> Unit
) {
    var zoom by remember(bitmap) { mutableStateOf(1f) }
    var posX by remember(bitmap) { mutableStateOf(50f) } // focal %, 0..100
    var posY by remember(bitmap) { mutableStateOf(50f) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("🖼️ Group cover edit") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "Photo വലിച്ചിടൂ (drag), zoom slider ഉപയോഗിക്കൂ. " +
                        "Frame-ൽ കാണുന്നതാണ് cover. / Drag to position, " +
                        "zoom with the slider; the frame becomes the cover.",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
                Box(
                    Modifier.fillMaxWidth().aspectRatio(16f / 7f)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color.Black)
                        .pointerInput(bitmap) {
                            detectDragGestures { change, drag ->
                                change.consume()
                                posX = (posX - drag.x / size.width * 100f)
                                    .coerceIn(0f, 100f)
                                posY = (posY - drag.y / size.height * 100f)
                                    .coerceIn(0f, 100f)
                            }
                        }
                ) {
                    Image(
                        bitmap.asImageBitmap(),
                        contentDescription = "Group cover preview",
                        modifier = Modifier.fillMaxSize().graphicsLayer {
                            scaleX = zoom
                            scaleY = zoom
                            transformOrigin =
                                TransformOrigin(posX / 100f, posY / 100f)
                        },
                        contentScale = ContentScale.Crop,
                        alignment = BiasAlignment(
                            posX / 50f - 1f, posY / 50f - 1f
                        )
                    )
                }
                Text("Zoom · വലുതാക്കൂ (${"%.1f".format(zoom)}×)")
                Slider(
                    value = zoom, onValueChange = { zoom = it },
                    valueRange = 1f..3f
                )
                Text("Left–right · ഇടത്–വലത് (${posX.toInt()}%)")
                Slider(
                    value = posX, onValueChange = { posX = it },
                    valueRange = 0f..100f
                )
                Text("Up–down · മുകളിൽ–താഴെ (${posY.toInt()}%)")
                Slider(
                    value = posY, onValueChange = { posY = it },
                    valueRange = 0f..100f
                )
                OutlinedButton(onClick = {
                    zoom = 1f; posX = 50f; posY = 50f
                }) { Text("Reset") }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val aspect = 16f / 7f
                    val baseW = minOf(bitmap.width, (bitmap.height * aspect).toInt())
                    val cropW = (baseW / zoom).toInt().coerceAtLeast(1)
                    val cropH = (cropW / aspect).toInt().coerceAtLeast(1)
                    val sx = (bitmap.width * posX / 100f - cropW / 2f).toInt()
                        .coerceIn(0, maxOf(bitmap.width - cropW, 0))
                    val sy = (bitmap.height * posY / 100f - cropH / 2f).toInt()
                        .coerceIn(0, maxOf(bitmap.height - cropH, 0))
                    val cropped = Bitmap.createBitmap(
                        bitmap, sx, sy,
                        minOf(cropW, bitmap.width - sx),
                        minOf(cropH, bitmap.height - sy)
                    )
                    onSave(
                        Bitmap.createScaledBitmap(cropped, 1600, 700, true)
                    )
                },
                enabled = !busy
            ) { Text(if (busy) "Saving…" else "Save cover · സേവ് ചെയ്യൂ") }
        },
        dismissButton = {
            TextButton(onClick = onClose, enabled = !busy) {
                Text("Cancel · വേണ്ട")
            }
        }
    )
}

/**
 * Group status: the group admin chooses who may post (Everyone / Only
 * admins). Members can always view and react, even when posting is
 * admin-only. Firestore rules enforce the same split server-side.
 */
@Composable
fun GroupStatusDialog(
    room: com.sayanthrock.rockchat.data.Room,
    me: UserProfile,
    onClose: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val db = FirebaseFirestore.getInstance()
    var draft by remember(room.id) { mutableStateOf("") }
    var note by remember(room.id) { mutableStateOf<String?>(null) }
    var items by remember(room.id) {
        mutableStateOf<List<com.google.firebase.firestore.DocumentSnapshot>>(emptyList())
    }
    val isGroupAdmin = room.createdBy == me.uid || me.uid in room.admins
    val adminOnly = room.groupStatusPermission == "admins"
    val canPost = me.uid in room.members && (!adminOnly || isGroupAdmin)

    DisposableEffect(room.id, me.uid) {
        // Rules are not filters: a groupId-only query cannot prove the
        // closeOnly audience check, so Firestore denies the whole list.
        // Query by audience (provable, same as web) and filter groupId
        // on-device.
        val reg = db.collection("statuses")
            .whereArrayContains("audience", me.uid)
            .limit(100)
            .addSnapshotListener { snap, e ->
                if (e != null) {
                    note = e.message
                } else if (snap != null) {
                    val now = System.currentTimeMillis()
                    items = snap.documents.filter { d ->
                        d.getString("groupId") == room.id &&
                            (d.getTimestamp("expiresAt")?.toDate()?.time ?: Long.MAX_VALUE) > now
                    }.sortedByDescending {
                        it.getTimestamp("createdAt")?.toDate()?.time ?: 0L
                    }.take(20)
                }
            }
        onDispose { reg.remove() }
    }

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Group status · ഗ്രൂപ്പ് സ്റ്റാറ്റസ്") },
        text = {
            Column(
Modifier.height(420.dp).verticalScroll(rememberScrollState())
            ) {
                Text(
                    if (adminOnly)
                        "Admin-ന് മാത്രം post ചെയ്യാം. അംഗങ്ങൾക്ക് കാണാനും react ചെയ്യാനും പറ്റും. / Only admins can post. Members can view and react."
                    else
                        "എല്ലാ അംഗങ്ങൾക്കും post ചെയ്യാം. / Everyone in the group can post.",
                    style = MaterialTheme.typography.bodySmall, color = RockMuted
                )
                if (isGroupAdmin) {
                    Row {
                        TextButton(onClick = {
                            scope.launch {
                                runCatching {
                                    db.collection("rooms").document(room.id)
                                        .update("groupStatusPermission", "everyone")
                                        .await()
                                }.onFailure { note = it.message }
                            }
                        }) { Text(if (!adminOnly) "✓ Everyone" else "Everyone") }
                        TextButton(onClick = {
                            scope.launch {
                                runCatching {
                                    db.collection("rooms").document(room.id)
                                        .update("groupStatusPermission", "admins")
                                        .await()
                                }.onFailure { note = it.message }
                            }
                        }) { Text(if (adminOnly) "✓ Only admins" else "Only admins") }
                    }
                }
                if (canPost) {
                    OutlinedTextField(
                        value = draft,
                        onValueChange = { draft = it.take(300) },
                        label = { Text("Group status എഴുതൂ…") },
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            val text = draft.trim()
                            if (text.isEmpty()) return@Button
                            scope.launch {
                                runCatching {
                                    db.collection("statuses").add(
                                        mapOf(
                                            "uid" to me.uid,
                                            "name" to me.displayName.ifBlank { "ROCK CHAT" },
                                            "text" to text,
                                            "closeOnly" to true,
                                            "audience" to room.members,
                                            "groupId" to room.id,
                                            "groupName" to room.title.take(80),
                                            "createdAt" to com.google.firebase.firestore
                                                .FieldValue.serverTimestamp(),
                                            "expiresAt" to com.google.firebase.Timestamp(
                                                java.util.Date(
                                                    System.currentTimeMillis() +
                                                        24L * 3600 * 1000
                                                )
                                            )
                                        )
                                    ).await()
                                    draft = ""
                                    note = "Group status post ചെയ്തു — 24 മണിക്കൂർ."
                                }.onFailure { note = it.message }
                            }
                        },
                        enabled = draft.isNotBlank()
                    ) { Text("Post group status") }
                } else {
                    Text(
                        "നിങ്ങൾക്ക് post ചെയ്യാൻ പറ്റില്ല, പക്ഷേ കാണാനും react ചെയ്യാനും പറ്റും.",
                        style = MaterialTheme.typography.bodySmall, color = RockMuted
                    )
                }
                note?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary)
                }
                if (items.isEmpty()) {
                    Text("Group status ഇല്ല. / No group status yet.",
                        style = MaterialTheme.typography.bodySmall, color = RockMuted)
                }
                items.forEach { d ->
                    Spacer(Modifier.height(10.dp))
                    Text(
                        (d.getString("name") ?: "ROCK CHAT") + " · " +
                            (d.getString("text") ?: ""),
                        style = MaterialTheme.typography.bodyMedium
                    )
                    @Suppress("UNCHECKED_CAST")
                    val reactions = d.get("reactions") as? Map<String, String>
                        ?: emptyMap()
                    Row {
                        listOf("❤️", "👍", "😂", "😮", "🙏").forEach { emoji ->
                            val count = reactions.values.count { it == emoji }
                            TextButton(onClick = {
                                scope.launch {
                                    runCatching {
                                        db.collection("statuses").document(d.id)
                                            .update("reactions." + me.uid, emoji)
                                            .await()
                                    }.onFailure { note = it.message }
                                }
                            }) {
                                Text(
                                    emoji + if (count > 0) " $count" else "",
                                    fontWeight = if (reactions[me.uid] == emoji)
                                        androidx.compose.ui.text.font.FontWeight.Bold
                                    else null
                                )
                            }
                        }
                        if (d.getString("uid") == me.uid) {
                            TextButton(onClick = {
                                scope.launch {
                                    runCatching {
                                        db.collection("statuses").document(d.id)
                                            .delete().await()
                                    }.onFailure { note = it.message }
                                }
                            }) { Text("Delete") }
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onClose) { Text("അടയ്ക്കൂ") }
        }
    )
}
