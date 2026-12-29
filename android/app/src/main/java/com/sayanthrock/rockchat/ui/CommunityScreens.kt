package com.sayanthrock.rockchat.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.firebase.firestore.FirebaseFirestore
import com.sayanthrock.rockchat.data.Community
import com.sayanthrock.rockchat.data.CommunityAnnouncement
import com.sayanthrock.rockchat.data.CommunityRepository
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.Room
import com.sayanthrock.rockchat.data.UserProfile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Community (native): my communities + discover, create, detail with
 * groups, announcements and members. Same Firestore model as web
 * (communities/{id} + announcements subcollection). Roles: owner >
 * community admin > member; the global Admin can do everything.
 * A normal user can only manage their own communities. Gmail/email is
 * never shown (safePublicName/redactEmails everywhere). Google login
 * only, unchanged. Every button is a real Firestore write; a rules
 * denial is shown as an error, never faked as success.
 */

@Composable
private fun CommunityCard(
    community: Community,
    myUid: String,
    isGlobalAdmin: Boolean,
    onClick: () -> Unit
) {
    val name = Logic.redactEmails(community.name).ifBlank { "Community" }
    val role = Logic.communityRoleLabel(myUid, community)
    Card(
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth().clickable { onClick() }
    ) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            AvatarCircle(name)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(name, fontWeight = FontWeight.Bold, maxLines = 1,
                    overflow = TextOverflow.Ellipsis)
                val desc = Logic.redactEmails(community.description)
                if (desc.isNotBlank()) {
                    Text(desc, color = RockMuted, maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.bodySmall)
                }
                Text(
                    "${community.memberIds.size} members · " +
                        "${community.groupIds.size} groups" +
                        if (role.isNotBlank()) " · $role" else "" +
                        if (isGlobalAdmin) " · Admin" else "",
                    color = RockMuted,
                    style = MaterialTheme.typography.bodySmall
                )
            }
            Text("›", color = RockMuted, fontSize = 22.sp)
        }
    }
}

@Composable
fun CommunitiesScreen(
    me: UserProfile,
    onOpenCommunity: (String) -> Unit
) {
    val repo = remember { CommunityRepository(FirebaseFirestore.getInstance()) }
    val scope = rememberCoroutineScope()
    var communities by remember { mutableStateOf<List<Community>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    var isGlobalAdmin by remember { mutableStateOf(false) }
    var showCreate by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(me.uid) {
        isGlobalAdmin = repo.isGlobalAdmin(me.uid)
    }
    LaunchedEffect(Unit) {
        try {
            repo.observeCommunities().collect {
                communities = it
                loading = false
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            loading = false
            error = e.message ?: "Communities load ചെയ്യാൻ പറ്റിയില്ല."
        }
    }

    val shown = communities.filter {
        Logic.matchesSearch(
            query,
            Logic.redactEmails(it.name),
            Logic.redactEmails(it.description)
        )
    }
    val mine = shown.filter { Logic.isCommunityMember(me.uid, it) }
    val discover = shown.filter { !Logic.isCommunityMember(me.uid, it) }

    LazyColumn(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            AppHeader(
                "Community",
                "Groups + announcements ഒരുമിച്ച് · എല്ലാം free"
            )
        }
        item {
            Button(
                onClick = { showCreate = true },
                enabled = !busy,
                modifier = Modifier.fillMaxWidth().height(52.dp),
                shape = RoundedCornerShape(18.dp)
            ) { Text("＋ പുതിയ Community ഉണ്ടാക്കൂ", fontWeight = FontWeight.Bold) }
        }
        item {
            OutlinedTextField(
                query, { query = it },
                label = { Text("🔍 Community തിരയൂ") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(20.dp)
            )
        }
        error?.let {
            item { Text(it, color = MaterialTheme.colorScheme.error) }
        }
        if (loading) {
            item { CircularProgressIndicator() }
        }
        item {
            Text("എന്റെ Communities (${mine.size})",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold)
        }
        if (!loading && mine.isEmpty()) {
            item {
                Text(
                    "നിങ്ങൾ ഒരു community-യിലും ഇല്ല. പുതിയത് ഉണ്ടാക്കൂ, " +
                        "അല്ലെങ്കിൽ താഴെ നിന്ന് join ചെയ്യൂ.",
                    color = RockMuted
                )
            }
        }
        items(mine, key = { "mine_${it.id}" }) { community ->
            CommunityCard(community, me.uid, isGlobalAdmin) {
                onOpenCommunity(community.id)
            }
        }
        item {
            Text("Discover · Join ചെയ്യാം (${discover.size})",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold)
        }
        if (!loading && discover.isEmpty()) {
            item { Text("വേറെ communities ഇല്ല.", color = RockMuted) }
        }
        items(discover, key = { "disc_${it.id}" }) { community ->
            CommunityCard(community, me.uid, isGlobalAdmin) {
                onOpenCommunity(community.id)
            }
        }
    }

    if (showCreate) {
        var name by remember { mutableStateOf("") }
        var description by remember { mutableStateOf("") }
        var dialogError by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { if (!busy) showCreate = false },
            title = { Text("പുതിയ Community") },
            text = {
                Column {
                    OutlinedTextField(
                        name, { name = it },
                        label = { Text("Community പേര്") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        description, { description = it },
                        label = { Text("Description (വേണമെങ്കിൽ)") },
                        modifier = Modifier.fillMaxWidth()
                    )
                    dialogError?.let {
                        Spacer(Modifier.height(8.dp))
                        Text(it, color = MaterialTheme.colorScheme.error)
                    }
                }
            },
            confirmButton = {
                TextButton(
                    enabled = !busy,
                    onClick = {
                        val problem = Logic.validateCommunity(name, description)
                        if (problem != null) {
                            dialogError = problem
                        } else {
                            busy = true
                            scope.launch {
                                val result = repo.createCommunity(
                                    me.uid, name, description
                                )
                                busy = false
                                result.onSuccess { id ->
                                    showCreate = false
                                    onOpenCommunity(id)
                                }.onFailure {
                                    dialogError = it.message
                                        ?: "Community ഉണ്ടാക്കാൻ പറ്റിയില്ല."
                                }
                            }
                        }
                    }
                ) { Text(if (busy) "ഉണ്ടാക്കുന്നു…" else "ഉണ്ടാക്കൂ") }
            },
            dismissButton = {
                TextButton(
                    enabled = !busy,
                    onClick = { showCreate = false }
                ) { Text("വേണ്ട") }
            }
        )
    }
}

@Composable
fun CommunityDetailScreen(
    me: UserProfile,
    communityId: String,
    onBack: () -> Unit,
    onOpenRoom: (String) -> Unit,
    onOpenProfile: (String) -> Unit = {}
) {
    val repo = remember { CommunityRepository(FirebaseFirestore.getInstance()) }
    val scope = rememberCoroutineScope()
    var community by remember(communityId) { mutableStateOf<Community?>(null) }
    var loaded by remember(communityId) { mutableStateOf(false) }
    var announcements by remember(communityId) {
        mutableStateOf<List<CommunityAnnouncement>>(emptyList())
    }
    var users by remember { mutableStateOf<List<UserProfile>>(emptyList()) }
    var myGroups by remember { mutableStateOf<List<Room>>(emptyList()) }
    var roomsById by remember { mutableStateOf<Map<String, Room>>(emptyMap()) }
    var isGlobalAdmin by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var announcementDraft by remember { mutableStateOf("") }

    var showEdit by remember { mutableStateOf(false) }
    var showDelete by remember { mutableStateOf(false) }
    var showLeave by remember { mutableStateOf(false) }
    var showAddMember by remember { mutableStateOf(false) }
    var showAddGroup by remember { mutableStateOf(false) }
    var removeMemberUid by remember { mutableStateOf<String?>(null) }
    var removeGroupId by remember { mutableStateOf<String?>(null) }
    var deleteAnnouncementId by remember { mutableStateOf<String?>(null) }

    fun act(block: suspend () -> Result<*>, onOk: () -> Unit = {}) {
        if (busy) return
        busy = true
        error = null
        notice = null
        scope.launch {
            val result = block()
            busy = false
            result.onSuccess { onOk() }
                .onFailure { error = it.message ?: "പറ്റിയില്ല. വീണ്ടും ശ്രമിക്കൂ." }
        }
    }

    LaunchedEffect(me.uid) { isGlobalAdmin = repo.isGlobalAdmin(me.uid) }
    LaunchedEffect(communityId) {
        try {
            repo.observeCommunity(communityId).collect {
                community = it
                loaded = true
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            loaded = true
            error = e.message ?: "Community load ചെയ്യാൻ പറ്റിയില്ല."
        }
    }
    val current = community
    val canSee = current != null &&
        Logic.canSeeCommunityContent(me.uid, current, isGlobalAdmin)
    val canManage = current != null &&
        Logic.canManageCommunity(me.uid, current, isGlobalAdmin)
    val canEdit = current != null &&
        Logic.canEditCommunity(me.uid, current, isGlobalAdmin)

    LaunchedEffect(communityId, canSee) {
        if (!canSee) {
            announcements = emptyList()
            return@LaunchedEffect
        }
        try {
            repo.observeAnnouncements(communityId).collect {
                announcements = it
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = e.message ?: "Announcements load ചെയ്യാൻ പറ്റിയില്ല."
        }
    }
    LaunchedEffect(canSee, canManage) {
        if (!canSee && !canManage) return@LaunchedEffect
        try {
            repo.observeUsers().collect { users = it }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Member names fall back to "ROCK CHAT"; picker shows empty.
        }
    }
    LaunchedEffect(me.uid, canManage) {
        if (!canManage) return@LaunchedEffect
        try {
            repo.observeMyGroups(me.uid).collect { myGroups = it }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Add-group picker shows its empty state.
        }
    }
    LaunchedEffect(current?.groupIds) {
        val ids = current?.groupIds ?: emptyList()
        roomsById = if (ids.isEmpty()) emptyMap() else repo.getRooms(ids)
    }

    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("← Back") }
            Text("Community", style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(8.dp))
        error?.let {
            Text(it, color = MaterialTheme.colorScheme.error)
            Spacer(Modifier.height(8.dp))
        }
        notice?.let {
            Text(it, color = RockAccent)
            Spacer(Modifier.height(8.dp))
        }
        if (!loaded) {
            CircularProgressIndicator()
            return@Column
        }
        if (current == null) {
            Text(
                "ഈ community ഇല്ല, അല്ലെങ്കിൽ delete ചെയ്തു.",
                color = RockMuted
            )
            return@Column
        }

        val name = Logic.redactEmails(current.name).ifBlank { "Community" }
        val usersById = users.associateBy { it.uid }
        fun memberName(uid: String): String {
            val profile = usersById[uid]
            return if (uid == me.uid) {
                Logic.safePublicName(me.displayName, me.username) + " (നിങ്ങൾ)"
            } else if (profile != null) {
                Logic.safePublicName(profile.displayName, profile.username)
            } else "ROCK CHAT"
        }
        val sortedMembers = current.memberIds.sortedWith(
            compareBy<String> {
                when {
                    Logic.isCommunityOwner(it, current) -> 0
                    Logic.isCommunityAdmin(it, current) -> 1
                    else -> 2
                }
            }.thenBy { memberName(it).lowercase() }
        )

        LazyColumn(
            Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Card(
                    shape = RoundedCornerShape(24.dp),
                    colors = CardDefaults.cardColors(containerColor = RockCard),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(18.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            AvatarCircle(name, 60)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(name, fontWeight = FontWeight.Bold,
                                    fontSize = 20.sp)
                                Text(
                                    "${current.memberIds.size} members · " +
                                        "${current.groupIds.size} groups" +
                                        Logic.communityRoleLabel(me.uid, current)
                                            .let { if (it.isBlank()) "" else " · $it" } +
                                        if (isGlobalAdmin) " · Admin" else "",
                                    color = RockMuted,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                        }
                        val desc = Logic.redactEmails(current.description)
                        if (desc.isNotBlank()) {
                            Spacer(Modifier.height(10.dp))
                            Text(desc, color = RockMuted)
                        }
                        Spacer(Modifier.height(14.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (!Logic.isCommunityMember(me.uid, current)) {
                                Button(
                                    enabled = !busy,
                                    onClick = {
                                        act({ repo.joinCommunity(current.id, me.uid) }) {
                                            notice = "Community-യിൽ join ചെയ്തു ✅"
                                        }
                                    },
                                    shape = RoundedCornerShape(14.dp)
                                ) { Text("Join ചെയ്യൂ") }
                            }
                            if (Logic.canLeaveCommunity(me.uid, current)) {
                                OutlinedButton(
                                    enabled = !busy,
                                    onClick = { showLeave = true },
                                    shape = RoundedCornerShape(14.dp)
                                ) { Text("Leave") }
                            }
                            if (canEdit) {
                                OutlinedButton(
                                    enabled = !busy,
                                    onClick = { showEdit = true },
                                    shape = RoundedCornerShape(14.dp)
                                ) { Text("✏️ Edit") }
                                OutlinedButton(
                                    enabled = !busy,
                                    onClick = { showDelete = true },
                                    shape = RoundedCornerShape(14.dp)
                                ) { Text("🗑️ Delete") }
                            }
                        }
                        if (Logic.isCommunityOwner(me.uid, current)) {
                            Spacer(Modifier.height(8.dp))
                            Text(
                                "Owner-ക്ക് leave ചെയ്യാൻ പറ്റില്ല; " +
                                    "community delete ചെയ്യാം.",
                                color = RockMuted,
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                    }
                }
            }

            if (!canSee) {
                item {
                    Text(
                        "Announcements, groups, members കാണാൻ " +
                            "ആദ്യം join ചെയ്യൂ.",
                        color = RockMuted
                    )
                }
            } else {
                // ---- Announcements ----
                item {
                    Text("📣 Announcements (${announcements.size})",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold)
                }
                if (Logic.canPostAnnouncement(me.uid, current, isGlobalAdmin)) {
                    item {
                        Column {
                            OutlinedTextField(
                                announcementDraft, { announcementDraft = it },
                                label = { Text("Announcement എഴുതൂ") },
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(18.dp)
                            )
                            Spacer(Modifier.height(8.dp))
                            Button(
                                enabled = !busy &&
                                    announcementDraft.isNotBlank(),
                                onClick = {
                                    val problem = Logic.validateAnnouncement(
                                        announcementDraft
                                    )
                                    if (problem != null) {
                                        error = problem
                                    } else {
                                        act({
                                            repo.postAnnouncement(
                                                current.id, me,
                                                announcementDraft
                                            )
                                        }) {
                                            announcementDraft = ""
                                            notice = "Announcement posted ✅"
                                        }
                                    }
                                },
                                shape = RoundedCornerShape(14.dp)
                            ) { Text("📣 Post announcement") }
                        }
                    }
                }
                if (announcements.isEmpty()) {
                    item { Text("Announcements ഇല്ല.", color = RockMuted) }
                }
                items(announcements, key = { "ann_${it.id}" }) { ann ->
                    Card(
                        shape = RoundedCornerShape(20.dp),
                        colors = CardDefaults.cardColors(containerColor = RockCard),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(Modifier.padding(14.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                PrivacyAvatarByUid(
                                    me.uid, ann.authorId,
                                    Logic.safePublicName(ann.authorName), 40
                                )
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        Logic.safePublicName(ann.authorName),
                                        fontWeight = FontWeight.Bold
                                    )
                                    if (ann.createdAtMillis > 0) {
                                        Text(formatTime(ann.createdAtMillis),
                                            color = RockMuted,
                                            style = MaterialTheme.typography.bodySmall)
                                    }
                                }
                                if (Logic.canDeleteAnnouncement(
                                        me.uid, current, ann, isGlobalAdmin
                                    )
                                ) {
                                    TextButton(
                                        enabled = !busy,
                                        onClick = {
                                            deleteAnnouncementId = ann.id
                                        }
                                    ) { Text("🗑️") }
                                }
                            }
                            Spacer(Modifier.height(8.dp))
                            Text(Logic.redactEmails(ann.text))
                        }
                    }
                }

                // ---- Groups ----
                item {
                    Row(
                        Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("👥 Groups (${current.groupIds.size})",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.weight(1f))
                        if (canManage) {
                            Button(
                                enabled = !busy,
                                onClick = { showAddGroup = true },
                                shape = RoundedCornerShape(14.dp)
                            ) { Text("＋ എന്റെ group ചേർക്കൂ") }
                        }
                    }
                }
                if (current.groupIds.isEmpty()) {
                    item {
                        Text(
                            "Groups ഇല്ല." +
                                if (canManage)
                                    " നിങ്ങളുടെ group/channel ചേർക്കൂ." else "",
                            color = RockMuted
                        )
                    }
                }
                items(current.groupIds, key = { "grp_$it" }) { groupId ->
                    val room = roomsById[groupId]
                    val title = room?.let {
                        Logic.redactEmails(
                            Logic.roomTitle(it, me.uid, emptyMap())
                        ).ifBlank { "Group" }
                    } ?: "Group"
                    val iAmMember = room?.members?.contains(me.uid) == true
                    Card(
                        shape = RoundedCornerShape(20.dp),
                        colors = CardDefaults.cardColors(containerColor = RockCard),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            AvatarCircle(title, 46)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(title, fontWeight = FontWeight.Bold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis)
                                Text(
                                    when {
                                        room == null ->
                                            "Group details കാണാൻ join ചെയ്യൂ"
                                        room.type == "channel" ->
                                            "Channel · ${room.members.size} members"
                                        else ->
                                            "Group · ${room.members.size} members"
                                    },
                                    color = RockMuted,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                            if (iAmMember || room?.type == "channel") {
                                Button(
                                    enabled = !busy,
                                    onClick = { onOpenRoom(groupId) },
                                    shape = RoundedCornerShape(14.dp)
                                ) { Text("Open") }
                            } else {
                                Button(
                                    enabled = !busy,
                                    onClick = {
                                        act({
                                            repo.joinGroupRoom(groupId, me.uid)
                                        }) { onOpenRoom(groupId) }
                                    },
                                    shape = RoundedCornerShape(14.dp)
                                ) { Text("Join group") }
                            }
                            if (canManage) {
                                TextButton(
                                    enabled = !busy,
                                    onClick = { removeGroupId = groupId }
                                ) { Text("Remove") }
                            }
                        }
                    }
                }

                // ---- Members ----
                item {
                    Row(
                        Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Members (${current.memberIds.size})",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.weight(1f))
                        if (canManage) {
                            Button(
                                enabled = !busy,
                                onClick = { showAddMember = true },
                                shape = RoundedCornerShape(14.dp)
                            ) { Text("＋ Member ചേർക്കൂ") }
                        }
                    }
                }
                items(sortedMembers, key = { "mem_$it" }) { uid ->
                    val profile = usersById[uid]
                    val role = Logic.communityRoleLabel(uid, current)
                    Card(
                        shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(containerColor = RockCard),
                        modifier = Modifier.fillMaxWidth()
                            .clickable { onOpenProfile(uid) }
                    ) {
                        Column(Modifier.padding(12.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                PrivacyAvatar(
                                    me.uid, profile, memberName(uid), 42
                                )
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    NameWithBadge(
                                        memberName(uid),
                                        profile?.verified == true,
                                        style = MaterialTheme.typography.bodyLarge
                                    )
                                    val handle = Logic.safePublicUsername(
                                        profile?.username ?: ""
                                    )
                                    Text(
                                        listOf(
                                            if (handle.isNotBlank())
                                                "@$handle" else "",
                                            role
                                        ).filter { it.isNotBlank() }
                                            .joinToString(" · "),
                                        color = RockMuted,
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                }
                            }
                            if (canManage &&
                                !Logic.isCommunityOwner(uid, current)
                            ) {
                                Spacer(Modifier.height(8.dp))
                                Row(
                                    horizontalArrangement =
                                        Arrangement.spacedBy(8.dp)
                                ) {
                                    if (Logic.isCommunityAdmin(uid, current)) {
                                        OutlinedButton(
                                            enabled = !busy,
                                            onClick = {
                                                act({
                                                    repo.setCommunityAdmin(
                                                        current.id, uid, false
                                                    )
                                                }) {
                                                    notice =
                                                        "Admin rights നീക്കി."
                                                }
                                            },
                                            shape = RoundedCornerShape(12.dp)
                                        ) { Text("Admin നീക്കൂ") }
                                    } else {
                                        OutlinedButton(
                                            enabled = !busy,
                                            onClick = {
                                                act({
                                                    repo.setCommunityAdmin(
                                                        current.id, uid, true
                                                    )
                                                }) {
                                                    notice =
                                                        "Community admin ആക്കി ✅"
                                                }
                                            },
                                            shape = RoundedCornerShape(12.dp)
                                        ) { Text("Admin ആക്കൂ") }
                                    }
                                    if (uid != me.uid) {
                                        OutlinedButton(
                                            enabled = !busy,
                                            onClick = {
                                                removeMemberUid = uid
                                            },
                                            shape = RoundedCornerShape(12.dp)
                                        ) { Text("Remove") }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // ---- Dialogs ----
        if (showEdit) {
            var editName by remember(current.id) { mutableStateOf(current.name) }
            var editDesc by remember(current.id) {
                mutableStateOf(current.description)
            }
            var dialogError by remember { mutableStateOf<String?>(null) }
            AlertDialog(
                onDismissRequest = { if (!busy) showEdit = false },
                title = { Text("Community edit ചെയ്യൂ") },
                text = {
                    Column {
                        OutlinedTextField(
                            editName, { editName = it },
                            label = { Text("Community പേര്") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(10.dp))
                        OutlinedTextField(
                            editDesc, { editDesc = it },
                            label = { Text("Description") },
                            modifier = Modifier.fillMaxWidth()
                        )
                        dialogError?.let {
                            Spacer(Modifier.height(8.dp))
                            Text(it, color = MaterialTheme.colorScheme.error)
                        }
                    }
                },
                confirmButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = {
                            val problem = Logic.validateCommunity(
                                editName, editDesc
                            )
                            if (problem != null) {
                                dialogError = problem
                            } else {
                                act({
                                    repo.updateCommunity(
                                        current.id, editName, editDesc
                                    )
                                }) {
                                    showEdit = false
                                    notice = "Community update ചെയ്തു ✅"
                                }
                            }
                        }
                    ) { Text("Save") }
                },
                dismissButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = { showEdit = false }
                    ) { Text("വേണ്ട") }
                }
            )
        }
        if (showDelete) {
            AlertDialog(
                onDismissRequest = { if (!busy) showDelete = false },
                title = { Text("Community delete ചെയ്യണോ?") },
                text = {
                    Text(
                        "\"$name\"-ഉം അതിലെ announcements-ഉം " +
                            "delete ആകും. Groups delete ആകില്ല. " +
                            "ഇത് തിരിച്ചെടുക്കാൻ പറ്റില്ല."
                    )
                },
                confirmButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = {
                            act({ repo.deleteCommunity(current) }) {
                                showDelete = false
                                onBack()
                            }
                        }
                    ) { Text("Delete ചെയ്യൂ") }
                },
                dismissButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = { showDelete = false }
                    ) { Text("വേണ്ട") }
                }
            )
        }
        if (showLeave) {
            AlertDialog(
                onDismissRequest = { if (!busy) showLeave = false },
                title = { Text("Community വിടണോ?") },
                text = {
                    Text(
                        "\"$name\" വിട്ടാൽ announcements-ഉം groups-ഉം " +
                            "കാണാൻ പറ്റില്ല. പിന്നീട് വീണ്ടും join ചെയ്യാം."
                    )
                },
                confirmButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = {
                            act({ repo.leaveCommunity(current.id, me.uid) }) {
                                showLeave = false
                                notice = "Community വിട്ടു."
                            }
                        }
                    ) { Text("Leave ചെയ്യൂ") }
                },
                dismissButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = { showLeave = false }
                    ) { Text("വേണ്ട") }
                }
            )
        }
        removeMemberUid?.let { uid ->
            AlertDialog(
                onDismissRequest = { if (!busy) removeMemberUid = null },
                title = { Text("Member-നെ നീക്കണോ?") },
                text = { Text("${memberName(uid)}-നെ community-യിൽ നിന്ന് നീക്കും.") },
                confirmButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = {
                            act({ repo.removeMember(current.id, uid) }) {
                                removeMemberUid = null
                                notice = "Member-നെ നീക്കി."
                            }
                        }
                    ) { Text("Remove ചെയ്യൂ") }
                },
                dismissButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = { removeMemberUid = null }
                    ) { Text("വേണ്ട") }
                }
            )
        }
        removeGroupId?.let { groupId ->
            val title = roomsById[groupId]?.let {
                Logic.redactEmails(Logic.roomTitle(it, me.uid, emptyMap()))
            }?.ifBlank { "Group" } ?: "Group"
            AlertDialog(
                onDismissRequest = { if (!busy) removeGroupId = null },
                title = { Text("Group നീക്കണോ?") },
                text = {
                    Text(
                        "\"$title\" community-യിൽ നിന്ന് നീക്കും. " +
                            "Group delete ആകില്ല."
                    )
                },
                confirmButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = {
                            act({ repo.removeGroup(current.id, groupId) }) {
                                removeGroupId = null
                                notice = "Group നീക്കി."
                            }
                        }
                    ) { Text("Remove ചെയ്യൂ") }
                },
                dismissButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = { removeGroupId = null }
                    ) { Text("വേണ്ട") }
                }
            )
        }
        deleteAnnouncementId?.let { annId ->
            AlertDialog(
                onDismissRequest = {
                    if (!busy) deleteAnnouncementId = null
                },
                title = { Text("Announcement delete ചെയ്യണോ?") },
                text = { Text("ഇത് തിരിച്ചെടുക്കാൻ പറ്റില്ല.") },
                confirmButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = {
                            act({
                                repo.deleteAnnouncement(current.id, annId)
                            }) {
                                deleteAnnouncementId = null
                                notice = "Announcement delete ചെയ്തു."
                            }
                        }
                    ) { Text("Delete ചെയ്യൂ") }
                },
                dismissButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = { deleteAnnouncementId = null }
                    ) { Text("വേണ്ട") }
                }
            )
        }
        if (showAddMember) {
            var query by remember { mutableStateOf("") }
            val candidates = users.filter {
                it.uid != me.uid && it.uid !in current.memberIds
            }.filter {
                Logic.matchesSearch(
                    query,
                    Logic.safePublicName(it.displayName, it.username),
                    Logic.safePublicUsername(it.username)
                )
            }.sortedWith(
                compareByDescending<com.sayanthrock.rockchat.data.UserProfile> {
                    Logic.searchScore(
                        query,
                        Logic.safePublicName(it.displayName, it.username),
                        Logic.safePublicUsername(it.username)
                    )
                }.thenBy {
                    Logic.safePublicName(it.displayName, it.username).lowercase()
                }
            )
            AlertDialog(
                onDismissRequest = { if (!busy) showAddMember = false },
                title = { Text("Member ചേർക്കൂ") },
                text = {
                    Column {
                        OutlinedTextField(
                            query, { query = it },
                            label = { Text("പേര് / username തിരയൂ") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(10.dp))
                        Column(
                            Modifier.heightIn(max = 340.dp)
                                .verticalScroll(rememberScrollState()),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            if (candidates.isEmpty()) {
                                Text("ചേർക്കാൻ ആളുകളെ കണ്ടില്ല.",
                                    color = RockMuted)
                            }
                            candidates.take(50).forEach { candidate ->
                                Row(
                                    Modifier.fillMaxWidth()
                                        .clickable(enabled = !busy) {
                                            act({
                                                repo.addMember(
                                                    current.id, candidate.uid
                                                )
                                            }) {
                                                showAddMember = false
                                                notice = "Member ചേർത്തു ✅"
                                            }
                                        }
                                        .padding(vertical = 6.dp),
                                    verticalAlignment =
                                        Alignment.CenterVertically
                                ) {
                                    PrivacyAvatar(
                                        me.uid, candidate,
                                        Logic.safePublicName(
                                            candidate.displayName,
                                            candidate.username
                                        ), 38
                                    )
                                    Spacer(Modifier.width(10.dp))
                                    Column {
                                        Text(
                                            Logic.safePublicName(
                                                candidate.displayName,
                                                candidate.username
                                            ),
                                            fontWeight = FontWeight.Bold
                                        )
                                        val handle =
                                            Logic.safePublicUsername(
                                                candidate.username
                                            )
                                        if (handle.isNotBlank()) {
                                            Text("@$handle", color = RockMuted,
                                                style = MaterialTheme
                                                    .typography.bodySmall)
                                        }
                                    }
                                }
                            }
                        }
                    }
                },
                confirmButton = {},
                dismissButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = { showAddMember = false }
                    ) { Text("Close") }
                }
            )
        }
        if (showAddGroup) {
            val candidates = myGroups.filter { it.id !in current.groupIds }
            AlertDialog(
                onDismissRequest = { if (!busy) showAddGroup = false },
                title = { Text("എന്റെ group / channel ചേർക്കൂ") },
                text = {
                    Column(
                        Modifier.heightIn(max = 340.dp)
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        if (candidates.isEmpty()) {
                            Text(
                                "ചേർക്കാൻ നിങ്ങളുടെ group/channel ഇല്ല. " +
                                    "ആദ്യം Chats-ൽ group ഉണ്ടാക്കൂ.",
                                color = RockMuted
                            )
                        }
                        candidates.forEach { room ->
                            val title = Logic.redactEmails(
                                Logic.roomTitle(room, me.uid, emptyMap())
                            ).ifBlank { "Group" }
                            Row(
                                Modifier.fillMaxWidth()
                                    .clickable(enabled = !busy) {
                                        if (busy) return@clickable
                                        busy = true
                                        error = null
                                        notice = null
                                        scope.launch {
                                            val result = repo.addGroup(
                                                current.id, room.id
                                            )
                                            busy = false
                                            result.onSuccess { warning ->
                                                showAddGroup = false
                                                notice = warning
                                                    ?: "Group ചേർത്തു ✅"
                                            }.onFailure {
                                                error = it.message
                                                    ?: "Group ചേർക്കാൻ പറ്റിയില്ല."
                                            }
                                        }
                                    }
                                    .padding(vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                AvatarCircle(title, 38)
                                Spacer(Modifier.width(10.dp))
                                Column {
                                    Text(title, fontWeight = FontWeight.Bold)
                                    Text(
                                        (if (room.type == "channel")
                                            "Channel" else "Group") +
                                            " · ${room.members.size} members",
                                        color = RockMuted,
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                }
                            }
                        }
                    }
                },
                confirmButton = {},
                dismissButton = {
                    TextButton(
                        enabled = !busy,
                        onClick = { showAddGroup = false }
                    ) { Text("Close") }
                }
            )
        }
    }
}
