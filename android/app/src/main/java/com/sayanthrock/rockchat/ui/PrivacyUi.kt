package com.sayanthrock.rockchat.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.firebase.firestore.FirebaseFirestore
import com.sayanthrock.rockchat.data.FollowRequest
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.PrivacyRepository
import com.sayanthrock.rockchat.data.UserProfile
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await

/**
 * Profile photo honoring profilePicVisibility: friends-only photos are
 * shown only to approved followers (and self); everyone else sees the
 * initial placeholder. Never renders an email (safePublicName guard).
 */
@Composable
fun PrivacyAvatar(
    viewerUid: String,
    owner: UserProfile?,
    fallbackName: String,
    size: Int = 52
) {
    val name = Logic.safePublicName(
        owner?.displayName ?: fallbackName, owner?.username ?: ""
    )
    if (owner != null && owner.photoURL.isNotBlank() &&
        Logic.canSeeProfilePic(viewerUid, owner)
    ) {
        RemoteImage(owner.photoURL, Modifier.size(size.dp).clip(CircleShape))
    } else {
        AvatarCircle(name, size)
    }
}

/**
 * Live public profiles for a set of author uids (feed/story gating +
 * verified badge). Snapshot listeners, so an author going private or
 * deactivating hides their content without leaving the screen. Authors
 * whose doc is missing stay absent from the map (hidden by
 * Logic.canSeeAuthorContent, except own content).
 */
@Composable
fun rememberAuthorProfiles(authorUids: List<String>): Map<String, UserProfile> {
    var profiles by remember { mutableStateOf<Map<String, UserProfile>>(emptyMap()) }
    val key = authorUids.distinct().filter { it.isNotBlank() }.sorted().joinToString(",")
    androidx.compose.runtime.DisposableEffect(key) {
        val uids = key.split(",").filter { it.isNotBlank() }
        if (uids.isEmpty()) {
            profiles = emptyMap()
            onDispose { }
        } else {
            val db = FirebaseFirestore.getInstance()
            val regs = uids.map { uid ->
                db.collection("users").document(uid)
                    .addSnapshotListener { snap, _ ->
                        profiles = if (snap != null && snap.exists()) {
                            profiles + (uid to UserProfile.from(snap))
                        } else {
                            profiles - uid
                        }
                    }
            }
            onDispose { regs.forEach { it.remove() } }
        }
    }
    return profiles
}

/** Same, loading the owner's public doc by uid (feed/stories/chats/groups).
 *  Any failure (incl. unpublished rules) falls back to the initial. */
@Composable
fun PrivacyAvatarByUid(
    viewerUid: String,
    ownerUid: String,
    fallbackName: String,
    size: Int = 52
) {
    var owner by remember(ownerUid) { mutableStateOf<UserProfile?>(null) }
    LaunchedEffect(ownerUid) {
        if (ownerUid.isBlank()) return@LaunchedEffect
        owner = runCatching {
            FirebaseFirestore.getInstance().collection("users")
                .document(ownerUid).get().await()
                .takeIf { it.exists() }?.let { UserProfile.from(it) }
        }.getOrNull()
    }
    PrivacyAvatar(viewerUid, owner, fallbackName, size)
}

/**
 * Settings/Profile privacy card: Public/Private account, profile photo
 * Everyone/Friends, and incoming follow requests (accept/reject).
 * Saves are real Firestore writes; a rules denial shows a note, no crash.
 */
@Composable
fun PrivacySettingsSection(me: UserProfile) {
    val scope = rememberCoroutineScope()
    val repo = remember { PrivacyRepository(FirebaseFirestore.getInstance()) }
    var isPrivate by remember(me.uid) {
        mutableStateOf(me.accountPrivacy == "private")
    }
    var picFriendsOnly by remember(me.uid) {
        mutableStateOf(me.profilePicVisibility == "friends")
    }
    var requests by remember(me.uid) { mutableStateOf<List<FollowRequest>>(emptyList()) }
    var requesters by remember(me.uid) {
        mutableStateOf<Map<String, UserProfile>>(emptyMap())
    }
    var note by remember(me.uid) { mutableStateOf<String?>(null) }
    var busy by remember(me.uid) { mutableStateOf(false) }

    // Fresh own values (the passed profile may predate a web-side change).
    LaunchedEffect(me.uid) {
        runCatching {
            FirebaseFirestore.getInstance().collection("users")
                .document(me.uid).get().await()
                .takeIf { it.exists() }?.let { UserProfile.from(it) }
        }.getOrNull()?.let { fresh ->
            isPrivate = fresh.accountPrivacy == "private"
            picFriendsOnly = fresh.profilePicVisibility == "friends"
        }
    }
    LaunchedEffect(me.uid) {
        repo.observeIncomingRequests(me.uid)
            .catch {
                note = "Follow requests load ആയില്ല. പുതിയ Firestore rules " +
                    "publish ആയാൽ work ആകും."
            }
            .collect { list ->
                requests = list
                val loaded = mutableMapOf<String, UserProfile>()
                list.forEach { req ->
                    runCatching {
                        FirebaseFirestore.getInstance().collection("users")
                            .document(req.requesterUid).get().await()
                            .takeIf { it.exists() }?.let { UserProfile.from(it) }
                    }.getOrNull()?.let { loaded[req.requesterUid] = it }
                }
                requesters = loaded
            }
    }

    fun save(nextPrivate: Boolean, nextPicFriends: Boolean) {
        if (busy) return
        busy = true
        note = null
        scope.launch {
            repo.updatePrivacy(
                me.uid,
                if (nextPrivate) "private" else "public",
                if (nextPicFriends) "friends" else "everyone"
            ).fold(
                onSuccess = {
                    isPrivate = nextPrivate
                    picFriendsOnly = nextPicFriends
                    note = "✅ Privacy save ആയി"
                },
                onFailure = {
                    note = "Save ആയില്ല. പുതിയ Firestore rules publish " +
                        "ആയാൽ work ആകും. (${it.message ?: ""})"
                }
            )
            busy = false
        }
    }

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("🔒 Privacy", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(if (isPrivate) "Private account" else "Public account")
                    Text(
                        if (isPrivate)
                            "Follow ചെയ്യാൻ നിങ്ങളുടെ അനുവാദം വേണം. Posts/photos " +
                                "approved followers-ന് മാത്രം."
                        else "ആർക്കും follow ചെയ്യാം, profile കാണാം.",
                        color = RockMuted, style = MaterialTheme.typography.bodySmall
                    )
                }
                Switch(
                    checked = isPrivate, enabled = !busy,
                    onCheckedChange = { save(it, picFriendsOnly) }
                )
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(
                        if (picFriendsOnly) "Profile photo: Friends only"
                        else "Profile photo: Everyone"
                    )
                    Text(
                        if (picFriendsOnly)
                            "Approved followers-ന് മാത്രം photo കാണാം. " +
                                "മറ്റുള്ളവർക്ക് പേരിന്റെ ആദ്യ അക്ഷരം."
                        else "എല്ലാവർക്കും profile photo കാണാം.",
                        color = RockMuted, style = MaterialTheme.typography.bodySmall
                    )
                }
                Switch(
                    checked = picFriendsOnly, enabled = !busy,
                    onCheckedChange = { save(isPrivate, it) }
                )
            }
            Spacer(Modifier.height(4.dp))
            Text(
                "Follow requests (${requests.size})",
                fontWeight = FontWeight.Bold
            )
            if (requests.isEmpty()) {
                Text("പുതിയ follow requests ഇല്ല.", color = RockMuted)
            }
            requests.forEach { req ->
                val requester = requesters[req.requesterUid]
                val name = Logic.safePublicName(
                    requester?.displayName ?: "", requester?.username ?: ""
                )
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    PrivacyAvatar(me.uid, requester, name, 42)
                    Column(Modifier.padding(start = 10.dp).weight(1f)) {
                        Text(name, fontWeight = FontWeight.Bold)
                        val handle = Logic.safePublicUsername(requester?.username ?: "")
                        if (handle.isNotBlank()) {
                            Text("@$handle", color = RockAccent)
                        }
                    }
                    Button(
                        onClick = {
                            if (busy) return@Button
                            busy = true
                            scope.launch {
                                repo.acceptRequest(me.uid, req.requesterUid).fold(
                                    onSuccess = { note = "✅ $name follow ചെയ്യാം" },
                                    onFailure = {
                                        note = "Accept ആയില്ല. Rules publish " +
                                            "ആയോ എന്ന് നോക്കൂ. (${it.message ?: ""})"
                                    }
                                )
                                busy = false
                            }
                        },
                        enabled = !busy, shape = RoundedCornerShape(14.dp)
                    ) { Text("Accept") }
                    OutlinedButton(
                        onClick = {
                            if (busy) return@OutlinedButton
                            busy = true
                            scope.launch {
                                repo.deleteRequest(me.uid, req.requesterUid).fold(
                                    onSuccess = { note = "Request ഒഴിവാക്കി." },
                                    onFailure = {
                                        note = "Reject ആയില്ല. (${it.message ?: ""})"
                                    }
                                )
                                busy = false
                            }
                        },
                        enabled = !busy, shape = RoundedCornerShape(14.dp)
                    ) { Text("Reject") }
                }
            }
            note?.let { Text(it, color = RockMuted) }
        }
    }
}
