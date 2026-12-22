package com.sayanthrock.rockchat.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.Message
import com.sayanthrock.rockchat.data.UserProfile

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ChatScreen(
    roomId: String,
    me: UserProfile,
    vm: ChatViewModel,
    onBack: () -> Unit
) {
    val state by vm.state.collectAsState()
    var draft by remember(roomId) { mutableStateOf("") }
    var replyTo by remember(roomId) { mutableStateOf<Message?>(null) }
    var actionFor by remember { mutableStateOf<Message?>(null) }
    var editing by remember { mutableStateOf<Message?>(null) }
    val listState = rememberLazyListState()

    val picker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            vm.sendAttachment(roomId, me, uri, draft.trim())
            draft = ""
        }
    }

    LaunchedEffect(roomId, me.uid) { vm.start(roomId, me.uid) }
    LaunchedEffect(state.messages.size) {
        if (state.messages.isNotEmpty()) {
            listState.animateScrollToItem(state.messages.lastIndex)
        }
    }

    Column(Modifier.fillMaxSize().padding(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("‹ പിന്നോട്ട്") }
            Column(Modifier.weight(1f)) {
                Text(
                    state.room?.let { Logic.roomTitle(it, me.uid, emptyMap()) } ?: "Chat",
                    style = MaterialTheme.typography.titleLarge
                )
                if (state.typingUids.isNotEmpty()) {
                    Text("typing…", style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary)
                }
            }
            TextButton(onClick = { vm.loadOlder(roomId) }) { Text("പഴയത്") }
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

        Box(Modifier.weight(1f)) {
            if (state.loading) {
                CircularProgressIndicator(Modifier.align(Alignment.Center))
            } else if (state.messages.isEmpty()) {
                Text("No messages yet. Say hello!", Modifier.align(Alignment.Center))
            }
            LazyColumn(state = listState, modifier = Modifier.fillMaxSize()) {
                items(state.messages, key = { it.id }) { message ->
                    MessageBubble(
                        message = message,
                        mine = message.senderId == me.uid,
                        myUid = me.uid,
                        onLongPress = { actionFor = message },
                        onReact = { emoji -> vm.react(roomId, message, me.uid, emoji) }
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
            Spacer(Modifier.padding(horizontal = 4.dp))
            OutlinedTextField(
                value = draft,
                onValueChange = {
                    draft = it
                    vm.typing(roomId, me.uid, it.isNotBlank())
                },
                label = { Text("സന്ദേശം") },
                modifier = Modifier.weight(1f)
            )
            Spacer(Modifier.padding(horizontal = 4.dp))
            Button(
                onClick = {
                    if (draft.isNotBlank()) {
                        vm.send(roomId, me, draft, replyTo?.id ?: "")
                        draft = ""
                        replyTo = null
                    }
                },
                enabled = !state.sending
            ) { Text("➤") }
        }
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
                    Row {
                        listOf("❤️", "👍", "😂", "😮", "🙏", "🔥").forEach { emoji ->
                            TextButton(onClick = {
                                vm.react(roomId, message, me.uid, emoji)
                                actionFor = null
                            }) { Text(emoji) }
                        }
                    }
                    if (message.senderId == me.uid && !message.deletedEveryone) {
                        TextButton(onClick = { editing = message; actionFor = null }) {
                            Text("✏️ Edit")
                        }
                        TextButton(onClick = {
                            vm.deleteEveryone(roomId, message.id); actionFor = null
                        }) { Text("എല്ലാവർക്കും delete") }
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
                    vm.edit(roomId, message.id, text); editing = null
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
    onLongPress: () -> Unit,
    onReact: (String) -> Unit
) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 4.dp),
        horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start
    ) {
        Surface(
            color = if (mine) MaterialTheme.colorScheme.primaryContainer
            else MaterialTheme.colorScheme.surfaceVariant,
            shape = MaterialTheme.shapes.medium,
            modifier = Modifier.widthIn(max = 300.dp)
                .combinedClickable(onClick = {}, onLongClick = onLongPress)
        ) {
            Column(Modifier.padding(10.dp)) {
                if (!mine && message.senderName.isNotBlank()) {
                    Text(message.senderName, style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.primary)
                }
                if (message.deletedEveryone) {
                    Text("This message was deleted", style = MaterialTheme.typography.bodyMedium)
                } else {
                    if (message.text.isNotBlank()) Text(message.text)
                    message.attachment?.let { att ->
                        Text("📎 ${att.name}", style = MaterialTheme.typography.bodyMedium)
                        if (att.url.isNotBlank()) {
                            Text(att.url, style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.primary)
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
