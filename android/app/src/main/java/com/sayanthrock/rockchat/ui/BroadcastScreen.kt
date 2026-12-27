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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.firebase.firestore.FirebaseFirestore
import com.sayanthrock.rockchat.data.BroadcastList
import com.sayanthrock.rockchat.data.BroadcastRepository
import com.sayanthrock.rockchat.data.BroadcastStatus
import com.sayanthrock.rockchat.data.BroadcastSummary
import com.sayanthrock.rockchat.data.ChatRepository
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.MessageRepository
import com.sayanthrock.rockchat.data.UserProfile
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.launch

/**
 * Broadcast lists (native): create / edit / delete lists stored at
 * users/{uid}/broadcastLists/{id} {name, memberUids, createdAt, updatedAt}
 * (same schema as web), and send one text to a list as individual 1-1 DMs
 * (never a group).
 *
 * HONEST E2EE LIMIT: native 1-1 DM text has no E2EE yet and Firestore
 * rules deny plaintext DM text, so today every otherwise eligible
 * recipient is reported SKIPPED for E2EE-not-ready instead of a fake
 * "sent". Blocked-by-me, deactivated and private-not-approved recipients
 * are skipped with their own reason. List management works fully.
 * Gmail is never shown (safePublicName everywhere); Google login only,
 * unchanged. Existing options are preserved.
 */
@Composable
fun BroadcastScreen(me: UserProfile) {
    val scope = rememberCoroutineScope()
    val repo = remember {
        val db = FirebaseFirestore.getInstance()
        val chats = ChatRepository(db)
        BroadcastRepository(db, chats, MessageRepository(db, chats))
    }
    var lists by remember { mutableStateOf<List<BroadcastList>>(emptyList()) }
    var contacts by remember { mutableStateOf<List<UserProfile>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var info by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    // null = closed; BroadcastList(id="") = create; otherwise edit that list.
    var editing by remember { mutableStateOf<BroadcastList?>(null) }
    var deleting by remember { mutableStateOf<BroadcastList?>(null) }
    var sendingTo by remember { mutableStateOf<BroadcastList?>(null) }
    var summary by remember { mutableStateOf<BroadcastSummary?>(null) }

    LaunchedEffect(me.uid) {
        repo.observeLists(me.uid)
            .catch { e ->
                loading = false
                error = (e.message ?: "Broadcast lists load ആയില്ല.") +
                    " (Web broadcast rules publish ആയിട്ടില്ലെങ്കിൽ list " +
                    "save/load ആകില്ല.)"
            }
            .collect {
                lists = it
                loading = false
            }
    }
    DisposableEffect(me.uid) {
        val reg = FirebaseFirestore.getInstance().collection("users").limit(200)
            .addSnapshotListener { snap, err ->
                if (err != null) error = err.message
                else contacts = snap?.documents
                    ?.filter { it.id != me.uid && it.getBoolean("deactivated") != true }
                    ?.map { UserProfile.from(it) }
                    ?.sortedBy {
                        Logic.safePublicName(it.displayName, it.username).lowercase()
                    } ?: emptyList()
            }
        onDispose { reg.remove() }
    }

    val nameByUid = contacts.associate {
        it.uid to Logic.safePublicName(it.displayName, it.username)
    }

    LazyColumn(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            AppHeader(
                "Broadcast 📢",
                "ഒരു message പലർക്കും — ഓരോരുത്തർക്കും വെവ്വേറെ 1-1 DM ആയി, group അല്ല"
            )
        }
        item {
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        "⚠️ E2EE limit — സത്യസന്ധമായി",
                        fontWeight = FontWeight.Bold, color = RockAccent
                    )
                    Text(
                        "Native app-ൽ 1-1 DM text encrypt (E2EE) ചെയ്യാൻ " +
                            "ഇതുവരെ പറ്റില്ല; plaintext DM rules deny ചെയ്യും. " +
                            "അതുകൊണ്ട് ഇപ്പോൾ broadcast അയക്കാൻ നോക്കിയാൽ " +
                            "ഓരോ ആളെയും \"E2EE ready അല്ല, അയച്ചില്ല\" എന്ന് " +
                            "skipped ആയി കാണിക്കും — fake \"sent\" കാണിക്കില്ല. " +
                            "List ഉണ്ടാക്കാനും edit/delete ചെയ്യാനും പൂർണ്ണമായി പറ്റും. " +
                            "Block ചെയ്തവരെയും deactivated/private " +
                            "(approved follower അല്ലാത്ത) ആളുകളെയും കാരണം " +
                            "സഹിതം skip ചെയ്യും.",
                        color = RockMuted
                    )
                }
            }
        }
        item {
            Button(
                onClick = { editing = BroadcastList() },
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth()
            ) { Text("＋ പുതിയ broadcast list") }
        }
        error?.let {
            item { Text(it, color = MaterialTheme.colorScheme.error) }
        }
        info?.let { item { Text(it, color = RockAccent) } }
        if (loading) {
            item { Text("Lists load ആകുന്നു…", color = RockMuted) }
        } else if (lists.isEmpty()) {
            item {
                Text(
                    "Broadcast lists ഇല്ല. മുകളിലെ button അമർത്തി ആദ്യത്തേത് ഉണ്ടാക്കൂ.",
                    color = RockMuted
                )
            }
        }
        items(lists, key = { it.id }) { list ->
            Card(
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = RockCard),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        list.name.ifBlank { "Broadcast list" },
                        fontWeight = FontWeight.Bold, fontSize = 17.sp
                    )
                    val memberNames = list.memberUids.mapNotNull { nameByUid[it] }
                    val unknown = list.memberUids.size - memberNames.size
                    Text(
                        "${list.memberUids.size} പേർ" +
                            if (memberNames.isNotEmpty()) {
                                ": " + memberNames.joinToString(", ") +
                                    if (unknown > 0) " +$unknown" else ""
                            } else "",
                        color = RockMuted,
                        style = MaterialTheme.typography.bodySmall
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = { sendingTo = list },
                            shape = RoundedCornerShape(14.dp)
                        ) { Text("📢 അയക്കൂ") }
                        OutlinedButton(
                            onClick = { editing = list },
                            shape = RoundedCornerShape(14.dp)
                        ) { Text("Edit") }
                        OutlinedButton(
                            onClick = { deleting = list },
                            shape = RoundedCornerShape(14.dp)
                        ) { Text("Delete") }
                    }
                }
            }
        }
    }

    editing?.let { target ->
        BroadcastListEditor(
            me = me,
            initial = target,
            contacts = contacts,
            busy = busy,
            onClose = { if (!busy) editing = null },
            onSave = { name, memberUids ->
                busy = true
                error = null
                info = null
                scope.launch {
                    val result = if (target.id.isBlank()) {
                        repo.createList(me.uid, name, memberUids).map { }
                    } else {
                        repo.updateList(me.uid, target.id, name, memberUids)
                    }
                    busy = false
                    result.fold(
                        onSuccess = {
                            editing = null
                            info = "✅ Broadcast list save ആയി."
                        },
                        onFailure = { e ->
                            error = (e.message ?: "Save ആയില്ല.") +
                                " (Web broadcast rules publish ആയിട്ടില്ലെങ്കിൽ " +
                                "save ആകില്ല.)"
                        }
                    )
                }
            }
        )
    }

    deleting?.let { target ->
        AlertDialog(
            onDismissRequest = { if (!busy) deleting = null },
            title = { Text("List delete ചെയ്യണോ?") },
            text = {
                Text(
                    "\"${target.name}\" (${target.memberUids.size} പേർ) " +
                        "delete ആകും. ആളുകളുടെ chats-ന് ഒന്നും സംഭവിക്കില്ല."
                )
            },
            confirmButton = {
                TextButton(
                    enabled = !busy,
                    onClick = {
                        busy = true
                        error = null
                        info = null
                        scope.launch {
                            val result = repo.deleteList(me.uid, target.id)
                            busy = false
                            result.fold(
                                onSuccess = {
                                    deleting = null
                                    info = "🗑️ Broadcast list delete ആയി."
                                },
                                onFailure = { e ->
                                    deleting = null
                                    error = e.message ?: "Delete ആയില്ല."
                                }
                            )
                        }
                    }
                ) { Text("Delete") }
            },
            dismissButton = {
                TextButton(
                    enabled = !busy,
                    onClick = { deleting = null }
                ) { Text("Cancel") }
            }
        )
    }

    sendingTo?.let { target ->
        BroadcastSendDialog(
            list = target,
            busy = busy,
            onClose = { if (!busy) sendingTo = null },
            onSend = { text ->
                busy = true
                error = null
                info = null
                scope.launch {
                    val result = repo.sendBroadcast(me, target, text)
                    busy = false
                    result.fold(
                        onSuccess = {
                            sendingTo = null
                            summary = it
                        },
                        onFailure = { e ->
                            sendingTo = null
                            error = e.message ?: "Broadcast അയക്കാൻ പറ്റിയില്ല."
                        }
                    )
                }
            }
        )
    }

    summary?.let { result ->
        AlertDialog(
            onDismissRequest = { summary = null },
            title = { Text("Broadcast result") },
            text = {
                Column(
                    Modifier.heightIn(max = 420.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        "✅ Sent: ${result.sent} · ⏭️ Skipped: " +
                            "${result.skipped} · ❌ Failed: ${result.failed}",
                        fontWeight = FontWeight.Bold
                    )
                    if (result.sent == 0 && result.skipped > 0) {
                        Text(
                            "ആർക്കും അയച്ചിട്ടില്ല — താഴെ ഓരോ ആളുടെയും കാരണം നോക്കൂ.",
                            color = RockMuted
                        )
                    }
                    result.results.forEach { r ->
                        val icon = when (r.status) {
                            BroadcastStatus.SENT -> "✅"
                            BroadcastStatus.SKIPPED -> "⏭️"
                            BroadcastStatus.FAILED -> "❌"
                        }
                        Text(
                            "$icon ${r.name}" +
                                if (r.reason.isNotBlank()) " — ${r.reason}" else ""
                        )
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { summary = null }) { Text("OK") }
            }
        )
    }
}

@Composable
private fun BroadcastListEditor(
    me: UserProfile,
    initial: BroadcastList,
    contacts: List<UserProfile>,
    busy: Boolean,
    onClose: () -> Unit,
    onSave: (String, List<String>) -> Unit
) {
    var name by remember(initial.id) { mutableStateOf(initial.name) }
    var selected by remember(initial.id) {
        mutableStateOf(initial.memberUids.toSet())
    }
    var query by remember(initial.id) { mutableStateOf("") }
    val shown = contacts.filter {
        val label = Logic.safePublicName(it.displayName, it.username)
        label.contains(query, true) || it.username.contains(query, true)
    }
    val validation = Logic.validateBroadcastList(name, selected.toList(), me.uid)

    AlertDialog(
        onDismissRequest = onClose,
        title = {
            Text(
                if (initial.id.isBlank()) "പുതിയ broadcast list"
                else "Broadcast list edit ചെയ്യൂ"
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    name, { name = it },
                    label = { Text("List-ന്റെ പേര്") },
                    modifier = Modifier.fillMaxWidth(), singleLine = true,
                    shape = RoundedCornerShape(16.dp)
                )
                OutlinedTextField(
                    query, { query = it },
                    label = { Text("ആളെ തിരയൂ") },
                    modifier = Modifier.fillMaxWidth(), singleLine = true,
                    shape = RoundedCornerShape(16.dp)
                )
                Text(
                    "തിരഞ്ഞെടുത്തത്: ${selected.size} പേർ",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
                if (shown.isEmpty()) {
                    Text("ആളുകളെ കണ്ടില്ല.", color = RockMuted)
                }
                LazyColumn(
                    Modifier.fillMaxWidth().heightIn(max = 320.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    items(shown, key = { it.uid }) { person ->
                        val label =
                            Logic.safePublicName(person.displayName, person.username)
                        val checked = person.uid in selected
                        Row(
                            Modifier.fillMaxWidth()
                                .clickable {
                                    selected = if (checked) {
                                        selected - person.uid
                                    } else {
                                        selected + person.uid
                                    }
                                }
                                .padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            PrivacyAvatar(me.uid, person, label, 36)
                            Column(
                                Modifier.padding(start = 10.dp).weight(1f)
                            ) {
                                NameWithBadge(
                                    label, person.verified,
                                    style = MaterialTheme.typography.bodyLarge
                                )
                                val handle =
                                    Logic.safePublicUsername(person.username)
                                Text(
                                    (if (handle.isNotBlank()) "@$handle" else "") +
                                        if (person.accountPrivacy == "private") {
                                            " · 🔒 Private"
                                        } else "",
                                    color = RockMuted,
                                    style = MaterialTheme.typography.bodySmall,
                                    maxLines = 1
                                )
                            }
                            Checkbox(
                                checked = checked,
                                onCheckedChange = { on ->
                                    selected = if (on) {
                                        selected + person.uid
                                    } else {
                                        selected - person.uid
                                    }
                                }
                            )
                        }
                    }
                }
                validation?.let {
                    Text(
                        it, color = RockMuted,
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = !busy && validation == null,
                onClick = { onSave(name, selected.toList()) }
            ) { Text(if (busy) "Save ആകുന്നു…" else "Save") }
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = onClose) { Text("Cancel") }
        }
    )
}

@Composable
private fun BroadcastSendDialog(
    list: BroadcastList,
    busy: Boolean,
    onClose: () -> Unit,
    onSend: (String) -> Unit
) {
    var text by remember(list.id) { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("📢 ${list.name.ifBlank { "Broadcast" }}") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    "${list.memberUids.size} പേർക്ക് ഓരോരുത്തർക്കും വെവ്വേറെ " +
                        "1-1 DM ആയി പോകും (group അല്ല).",
                    color = RockMuted
                )
                Text(
                    "⚠️ ഇപ്പോൾ native DM E2EE ready അല്ലാത്തതിനാൽ ആർക്കും " +
                        "അയക്കില്ല; ഓരോ ആളെയും skipped ആയി കാരണം സഹിതം " +
                        "കാണിക്കും. Plaintext അയക്കില്ല.",
                    color = RockAccent
                )
                OutlinedTextField(
                    text, { text = it },
                    label = { Text("Message") },
                    modifier = Modifier.fillMaxWidth().heightIn(min = 96.dp),
                    shape = RoundedCornerShape(16.dp)
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    "${text.length} / ${Logic.MAX_TEXT}",
                    color = RockMuted,
                    style = MaterialTheme.typography.bodySmall
                )
            }
        },
        confirmButton = {
            TextButton(
                enabled = !busy && text.isNotBlank() &&
                    text.length <= Logic.MAX_TEXT,
                onClick = { onSend(text) }
            ) { Text(if (busy) "പരിശോധിക്കുന്നു…" else "അയക്കൂ") }
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = onClose) { Text("Cancel") }
        }
    )
}
