package com.sayanthrock.rockchat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.UserProfile
import kotlinx.coroutines.delay

/** Green used for every online dot/label (same green as web #30d158). */
val RockOnline = Color(0xFF30D158)
val RockOfflineDot = Color(0xFF6B7A8D)

fun UserProfile.isOnlineNow(nowMillis: Long): Boolean =
    Logic.isOnlineNow(online, lastSeenMillis, nowMillis)

/** Recomposes every 15s so stale online dots turn off without new data. */
@Composable
fun rememberNowMillis(): Long {
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(15_000)
            now = System.currentTimeMillis()
        }
    }
    return now
}

data class PresenceUsers(
    val users: List<UserProfile> = emptyList(),
    val loading: Boolean = true,
    val error: String? = null
)

/**
 * Live public profiles of everyone else (users/{uid} allowlist only, via
 * UserProfile.from — no email/phone/private fields are ever read), online
 * first, then by safe display name. Same 200-doc cap Contacts already used.
 */
@Composable
fun rememberPresenceUsers(myUid: String): PresenceUsers {
    var state by remember(myUid) { mutableStateOf(PresenceUsers()) }
    DisposableEffect(myUid) {
        val reg = FirebaseFirestore.getInstance().collection("users").limit(200)
            .addSnapshotListener { snap, e ->
                state = if (e != null) {
                    PresenceUsers(loading = false, error = e.message)
                } else {
                    val now = System.currentTimeMillis()
                    val users = snap?.documents
                        ?.map { UserProfile.from(it) }
                        ?.filter { it.uid.isNotBlank() && it.uid != myUid }
                        ?.sortedWith(
                            compareByDescending<UserProfile> { it.isOnlineNow(now) }
                                .thenBy {
                                    Logic.safePublicName(it.displayName, it.username)
                                        .lowercase()
                                }
                        ) ?: emptyList()
                    PresenceUsers(users = users, loading = false)
                }
            }
        onDispose { reg.remove() }
    }
    return state
}

/** Avatar with a clear presence dot: green = online now, grey = offline. */
@Composable
fun AvatarWithPresence(name: String, size: Int = 52, online: Boolean? = null) {
    Box {
        AvatarCircle(name, size)
        if (online != null) {
            Box(
                Modifier.align(Alignment.BottomEnd)
                    .size(maxOf(13, size / 3).dp)
                    .clip(CircleShape)
                    .background(if (online) RockOnline else RockOfflineDot)
                    .border(2.dp, Color.White, CircleShape)
            )
        }
    }
}

/** "🟢 Online now" in green, or muted "Last seen …" / "Offline". */
@Composable
fun PresenceLabel(
    online: Boolean,
    lastSeenMillis: Long,
    nowMillis: Long,
    modifier: Modifier = Modifier
) {
    val onlineNow = Logic.isOnlineNow(online, lastSeenMillis, nowMillis)
    Text(
        if (onlineNow) "🟢 Online now · ഇപ്പോൾ ഓൺലൈൻ"
        else Logic.presenceLabel(online, lastSeenMillis, nowMillis),
        color = if (onlineNow) RockOnline else RockMuted,
        fontWeight = if (onlineNow) FontWeight.Bold else FontWeight.Normal,
        style = MaterialTheme.typography.bodySmall,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier
    )
}

@Composable
fun PresenceLabel(profile: UserProfile, nowMillis: Long, modifier: Modifier = Modifier) =
    PresenceLabel(profile.online, profile.lastSeenMillis, nowMillis, modifier)

/** Opens (creating if needed) the deterministic 1-1 DM, like Contacts did. */
fun openDmWith(
    myUid: String,
    other: UserProfile,
    onOpenRoom: (String) -> Unit,
    onError: (String) -> Unit
) {
    val roomId = Logic.dmRoomId(myUid, other.uid)
    FirebaseFirestore.getInstance().collection("rooms").document(roomId)
        .set(
            mapOf(
                "title" to Logic.safePublicName(other.displayName, other.username),
                "type" to "dm",
                "members" to listOf(myUid, other.uid),
                "lastAt" to FieldValue.serverTimestamp()
            ), SetOptions.merge()
        )
        .addOnSuccessListener { onOpenRoom(roomId) }
        .addOnFailureListener { onError(it.message ?: "Chat തുറക്കാൻ കഴിഞ്ഞില്ല.") }
}

/**
 * Clear "Online now" list with count. Tap a person = public profile,
 * 💬 = message. Honest empty/loading/error states; names are sanitized
 * so an email stored as a display name is never shown.
 */
@Composable
fun OnlineNowSection(
    presence: PresenceUsers,
    nowMillis: Long,
    maxRows: Int = Int.MAX_VALUE,
    onOpenProfile: (String) -> Unit,
    onMessage: ((UserProfile) -> Unit)? = null
) {
    val onlineUsers = presence.users.filter { it.isOnlineNow(nowMillis) }
    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "🟢 Online now · ഇപ്പോൾ ഓൺലൈൻ",
                    fontWeight = FontWeight.Bold,
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.weight(1f)
                )
                Text(
                    "${onlineUsers.size} online",
                    color = RockOnline,
                    fontWeight = FontWeight.Bold
                )
            }
            Spacer(Modifier.height(8.dp))
            when {
                presence.loading -> Text(
                    "Online ആരൊക്കെയെന്ന് നോക്കുന്നു…", color = RockMuted
                )
                presence.error != null -> Text(
                    "Online list load ആയില്ല. Internet നോക്കി വീണ്ടും ശ്രമിക്കൂ.",
                    color = MaterialTheme.colorScheme.error
                )
                onlineUsers.isEmpty() -> Text(
                    "ഇപ്പോൾ ആരും online അല്ല. ആരെങ്കിലും app തുറന്നാൽ " +
                        "ഇവിടെ പച്ച dot-ഓടെ കാണാം.",
                    color = RockMuted
                )
                else -> {
                    onlineUsers.take(maxRows).forEach { user ->
                        val safeName = Logic.safePublicName(user.displayName, user.username)
                        val handle = Logic.safePublicUsername(user.username)
                        Row(
                            Modifier.fillMaxWidth()
                                .clickable { onOpenProfile(user.uid) }
                                .padding(vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            AvatarWithPresence(safeName, 48, online = true)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(
                                    safeName, fontWeight = FontWeight.Bold,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    (if (handle.isNotBlank()) "@$handle · " else "") +
                                        "Online now",
                                    color = RockOnline,
                                    style = MaterialTheme.typography.bodySmall,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis
                                )
                            }
                            if (onMessage != null) {
                                Button(
                                    onClick = { onMessage(user) },
                                    shape = RoundedCornerShape(14.dp)
                                ) { Text("💬") }
                            }
                        }
                    }
                    if (onlineUsers.size > maxRows) {
                        Text(
                            "+${onlineUsers.size - maxRows} പേർ കൂടി online — " +
                                "Contacts-ൽ എല്ലാവരെയും കാണാം.",
                            color = RockMuted,
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                }
            }
        }
    }
}
