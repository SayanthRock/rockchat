package com.sayanthrock.rockchat.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.UserProfile
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun AuthScreen(vm: AuthViewModel) {
    val state by vm.state.collectAsState()
    val context = LocalContext.current
    var mode by remember { mutableStateOf("login") } // login | signup | reset
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text("ROCK CHAT", style = MaterialTheme.typography.headlineLarge)
        Spacer(Modifier.height(8.dp))
        Text(
            when (mode) {
                "signup" -> "Create your account"
                "reset" -> "Reset your password"
                else -> "Welcome back"
            },
            style = MaterialTheme.typography.titleMedium
        )
        Spacer(Modifier.height(24.dp))
        if (mode == "signup") {
            OutlinedTextField(
                name, { name = it }, label = { Text("Name") },
                modifier = Modifier.fillMaxWidth(), singleLine = true
            )
            Spacer(Modifier.height(12.dp))
        }
        OutlinedTextField(
            email, { email = it }, label = { Text("Email") },
            modifier = Modifier.fillMaxWidth(), singleLine = true
        )
        if (mode != "reset") {
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                password, { password = it }, label = { Text("Password") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                visualTransformation = PasswordVisualTransformation()
            )
        }
        state.error?.let {
            Spacer(Modifier.height(12.dp))
            Text(it, color = MaterialTheme.colorScheme.error)
        }
        state.info?.let {
            Spacer(Modifier.height(12.dp))
            Text(it, color = MaterialTheme.colorScheme.primary)
        }
        Spacer(Modifier.height(20.dp))
        Button(
            onClick = {
                when (mode) {
                    "signup" -> vm.signUp(email, password, name)
                    "reset" -> vm.reset(email)
                    else -> vm.signIn(email, password)
                }
            },
            enabled = !state.busy,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(
                when (mode) {
                    "signup" -> "Sign up"
                    "reset" -> "Send reset email"
                    else -> "Log in"
                }
            )
        }
        Spacer(Modifier.height(12.dp))
        OutlinedButton(
            onClick = { vm.signInWithGoogle(context) },
            enabled = !state.busy,
            modifier = Modifier.fillMaxWidth()
        ) { Text("Continue with Google") }
        Spacer(Modifier.height(16.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            TextButton(onClick = { mode = if (mode == "signup") "login" else "signup" }) {
                Text(if (mode == "signup") "Already have an account? Log in" else "New here? Sign up")
            }
            if (mode != "reset") {
                TextButton(onClick = { mode = "reset" }) { Text("Forgot password?") }
            }
        }
        if (state.busy) {
            Spacer(Modifier.height(16.dp))
            CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally))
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
    var dialog by remember { mutableStateOf<String?>(null) } // dm | group
    var dialogError by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(uid) { vm.start(uid) }

    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Chats", style = MaterialTheme.typography.headlineMedium,
                modifier = Modifier.weight(1f))
            TextButton(onClick = onNotifications) { Text("Notifications") }
            TextButton(onClick = onProfile) { Text("Profile") }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = { dialog = "dm" }) { Text("New DM") }
            OutlinedButton(onClick = { dialog = "group" }) { Text("New group") }
            OutlinedButton(onClick = {
                vm.openSaved(uid) { id, err ->
                    if (id != null) onOpenRoom(id) else dialogError = err
                }
            }) { Text("Saved") }
        }
        dialogError?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error)
        }
        state.error?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error)
        }
        Spacer(Modifier.height(12.dp))
        if (state.loading) {
            CircularProgressIndicator()
        } else if (state.rooms.isEmpty()) {
            Text("No chats yet. Start a DM with a user id, or create a group.")
        } else {
            LazyColumn(Modifier.fillMaxSize()) {
                items(state.rooms, key = { it.id }) { room ->
                    Column(
                        Modifier.fillMaxWidth()
                            .clickable { onOpenRoom(room.id) }
                            .padding(vertical = 12.dp)
                    ) {
                        Text(
                            Logic.roomTitle(room, uid, state.memberNames),
                            style = MaterialTheme.typography.titleMedium
                        )
                        if (room.lastMessage.isNotBlank()) {
                            Text(
                                room.lastMessage,
                                style = MaterialTheme.typography.bodyMedium,
                                maxLines = 1
                            )
                        }
                        Text(
                            "${room.type} · ${room.members.size} member(s)" +
                                if (room.lastAtMillis > 0) " · " + formatTime(room.lastAtMillis)
                                else "",
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    HorizontalDivider()
                }
            }
        }
    }

    if (dialog != null) {
        var first by remember(dialog) { mutableStateOf("") }
        var second by remember(dialog) { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { dialog = null },
            title = { Text(if (dialog == "dm") "New DM" else "New group") },
            text = {
                Column {
                    OutlinedTextField(
                        first, { first = it },
                        label = {
                            Text(if (dialog == "dm") "Other user id (uid)" else "Group name")
                        },
                        singleLine = true
                    )
                    if (dialog == "group") {
                        Spacer(Modifier.height(8.dp))
                        OutlinedTextField(
                            second, { second = it },
                            label = { Text("Member uids, comma separated") },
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
                }) { Text("Create") }
            },
            dismissButton = {
                TextButton(onClick = { dialog = null }) { Text("Cancel") }
            }
        )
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
    var username by remember(profile.uid) { mutableStateOf(profile.username) }
    LaunchedEffect(profile.uid) { vm.start(profile.uid) }

    LazyColumn(Modifier.fillMaxSize().padding(16.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onBack) { Text("‹ Back") }
                Text("Profile & settings", style = MaterialTheme.typography.headlineSmall)
            }
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(name, { name = it }, label = { Text("Name") },
                modifier = Modifier.fillMaxWidth(), singleLine = true)
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(username, { username = it }, label = { Text("Username") },
                modifier = Modifier.fillMaxWidth(), singleLine = true)
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(bio, { bio = it }, label = { Text("Bio") },
                modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(photo, { photo = it }, label = { Text("Photo URL") },
                modifier = Modifier.fillMaxWidth(), singleLine = true)
            Spacer(Modifier.height(12.dp))
            Button(
                onClick = { vm.saveProfile(profile.uid, name, bio, photo, username) },
                enabled = !state.saving,
                modifier = Modifier.fillMaxWidth()
            ) { Text("Save profile") }
            Spacer(Modifier.height(24.dp))
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Notifications", Modifier.weight(1f))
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
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Message preview in notifications", Modifier.weight(1f))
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
            state.error?.let {
                Spacer(Modifier.height(8.dp))
                Text(it, color = MaterialTheme.colorScheme.error)
            }
            state.info?.let {
                Spacer(Modifier.height(8.dp))
                Text(it, color = MaterialTheme.colorScheme.primary)
            }
            Spacer(Modifier.height(24.dp))
            OutlinedButton(onClick = onSignOut, modifier = Modifier.fillMaxWidth()) {
                Text("Log out")
            }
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
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text("‹ Back") }
            Text("Notifications", style = MaterialTheme.typography.headlineSmall)
        }
        if (items.isEmpty()) {
            Spacer(Modifier.height(16.dp))
            Text("No notifications yet.")
        }
        LazyColumn(Modifier.fillMaxSize()) {
            items(items, key = { it.id }) { n ->
                Column(
                    Modifier.fillMaxWidth()
                        .clickable {
                            vm.markRead(n.id)
                            if (n.roomId.isNotBlank()) onOpenRoom(n.roomId)
                        }
                        .padding(vertical = 12.dp)
                ) {
                    Text(
                        (if (n.read) "" else "● ") + n.title.ifBlank { n.type },
                        style = MaterialTheme.typography.titleMedium
                    )
                    if (n.body.isNotBlank()) Text(n.body)
                    if (n.createdAtMillis > 0) {
                        Text(formatTime(n.createdAtMillis),
                            style = MaterialTheme.typography.bodySmall)
                    }
                }
                HorizontalDivider()
            }
        }
    }
}

fun formatTime(millis: Long): String =
    SimpleDateFormat("d MMM, h:mm a", Locale.getDefault()).format(Date(millis))
