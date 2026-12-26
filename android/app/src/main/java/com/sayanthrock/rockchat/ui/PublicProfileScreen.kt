package com.sayanthrock.rockchat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.UserProfile
import kotlinx.coroutines.tasks.await

private data class PublicPost(
    val id: String, val text: String, val imageUrl: String, val likes: Int
)

/**
 * Another user's PUBLIC profile.
 *
 * Privacy contract: this screen reads ONLY the public users/{uid} document
 * through the UserProfile allowlist (displayName, username, photoURL,
 * coverURL, bio, online, lastSeen) plus that user's public feed posts.
 * It never reads users/{uid}/private/profile, so email/Gmail, phone,
 * blocked/following/closeFriends lists, FCM tokens, DM/E2EE content,
 * ROCK AI history and admin data can never appear here. Friends/following
 * are private in the shared schema, so a count is shown only when a public
 * numeric count field exists on the public document itself.
 */
@Composable
fun PublicProfileScreen(
    me: UserProfile,
    uid: String,
    onBack: () -> Unit,
    onOpenRoom: (String) -> Unit
) {
    var profile by remember(uid) { mutableStateOf<UserProfile?>(null) }
    var publicCounts by remember(uid) { mutableStateOf<List<Pair<String, Long>>>(emptyList()) }
    var posts by remember(uid) { mutableStateOf<List<PublicPost>>(emptyList()) }
    var loading by remember(uid) { mutableStateOf(true) }
    var error by remember(uid) { mutableStateOf<String?>(null) }
    var tab by remember(uid) { mutableStateOf("posts") }
    var openingDm by remember(uid) { mutableStateOf(false) }
    val now = rememberNowMillis()

    // Live public doc, so online/last-seen updates while the profile is
    // open instead of freezing at the first load.
    DisposableEffect(uid) {
        val reg = FirebaseFirestore.getInstance().collection("users").document(uid)
            .addSnapshotListener { doc, e ->
                loading = false
                if (e != null) {
                    error = e.message ?: "Profile load ആയില്ല. വീണ്ടും ശ്രമിക്കൂ."
                } else if (doc == null || !doc.exists()) {
                    error = "ഈ profile കണ്ടില്ല."
                } else {
                    profile = UserProfile.from(doc)
                    // Only counts stored publicly on the public doc are
                    // shown; private following/closeFriends never read.
                    publicCounts = listOf(
                        "Friends" to doc.getLong("friendsCount"),
                        "Followers" to doc.getLong("followersCount"),
                        "Following" to doc.getLong("followingCount")
                    ).mapNotNull { (label, value) -> value?.let { label to it } }
                }
            }
        onDispose { reg.remove() }
    }

    LaunchedEffect(uid) {
        val db = FirebaseFirestore.getInstance()
        try {
            val snap = try {
                db.collection("posts").whereEqualTo("uid", uid)
                    .orderBy("createdAt", Query.Direction.DESCENDING).limit(50)
                    .get().await()
            } catch (e: Exception) {
                db.collection("posts").whereEqualTo("uid", uid).limit(50).get().await()
            }
            posts = snap.documents.map {
                PublicPost(
                    it.id,
                    Logic.redactEmails(it.getString("text") ?: ""),
                    it.getString("imageUrl") ?: "",
                    (it.get("likes") as? List<*>)?.size ?: 0
                )
            }
        } catch (e: Exception) {
            posts = emptyList()
        }
        loading = false
    }

    val shown = if (tab == "photos") posts.filter { it.imageUrl.isNotBlank() } else posts
    // Same formula the own-profile screen already shows publicly.
    val rockPoints = posts.size * 10 + posts.sumOf { it.likes } * 2

    LazyColumn(
        Modifier.fillMaxSize().padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onBack) { Text("‹ പിന്നോട്ട്") }
                Text(
                    "Profile", style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold
                )
            }
        }
        if (loading) {
            item { CircularProgressIndicator() }
        }
        error?.let { item { Text(it, color = MaterialTheme.colorScheme.error) } }
        profile?.let { p ->
            val safeName = Logic.safePublicName(p.displayName, p.username)
            val safeUsername = Logic.safePublicUsername(p.username)
            item {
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
                            if (p.coverURL.isNotBlank()) {
                                RemoteImage(p.coverURL, Modifier.fillMaxSize())
                            }
                        }
                        Column(
                            Modifier.fillMaxWidth().padding(22.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Box {
                                if (p.photoURL.isNotBlank()) {
                                    RemoteImage(
                                        p.photoURL,
                                        Modifier.size(92.dp).clip(CircleShape)
                                    )
                                } else {
                                    AvatarCircle(safeName, 92)
                                }
                                Box(
                                    Modifier.align(Alignment.BottomEnd)
                                        .size(26.dp)
                                        .clip(CircleShape)
                                        .background(
                                            if (p.isOnlineNow(now)) RockOnline
                                            else RockOfflineDot
                                        )
                                )
                            }
                            Spacer(Modifier.height(12.dp))
                            Text(
                                safeName,
                                style = MaterialTheme.typography.headlineSmall,
                                fontWeight = FontWeight.Bold
                            )
                            if (safeUsername.isNotBlank()) {
                                Text("@$safeUsername", color = RockAccent)
                            }
                            PresenceLabel(p, now)
                            if (!p.isOnlineNow(now) && p.lastSeenMillis > 0) {
                                Text(
                                    formatTime(p.lastSeenMillis),
                                    color = RockMuted,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                            val safeBio = Logic.redactEmails(p.bio)
                            if (safeBio.isNotBlank()) {
                                Spacer(Modifier.height(6.dp))
                                Text(safeBio, color = RockMuted)
                            }
                            Spacer(Modifier.height(16.dp))
                            Row(
                                Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceEvenly
                            ) {
                                publicCounts.forEach { (label, value) ->
                                    PublicProfileStat("$value", label)
                                }
                                PublicProfileStat("${posts.size}", "Posts")
                                PublicProfileStat(
                                    "${posts.count { it.imageUrl.isNotBlank() }}", "Photos"
                                )
                                PublicProfileStat("$rockPoints", "ROCK points")
                            }
                            Spacer(Modifier.height(6.dp))
                            Text(
                                "ROCK points = posts × 10 + likes × 2. Redeem option ഇല്ല.",
                                color = RockMuted,
                                style = MaterialTheme.typography.bodySmall
                            )
                            Spacer(Modifier.height(16.dp))
                            if (uid == me.uid) {
                                Text("ഇത് നിങ്ങളുടെ profile ആണ്.", color = RockMuted)
                            } else {
                                Button(
                                    onClick = {
                                        if (openingDm) return@Button
                                        openingDm = true
                                        error = null
                                        // Same deterministic DM the Contacts
                                        // screen creates; opens the real chat.
                                        val roomId = Logic.dmRoomId(me.uid, uid)
                                        FirebaseFirestore.getInstance()
                                            .collection("rooms").document(roomId)
                                            .set(
                                                mapOf(
                                                    "title" to safeName,
                                                    "type" to "dm",
                                                    "members" to listOf(me.uid, uid),
                                                    "lastAt" to
                                                        FieldValue.serverTimestamp()
                                                ),
                                                SetOptions.merge()
                                            )
                                            .addOnSuccessListener {
                                                openingDm = false
                                                onOpenRoom(roomId)
                                            }
                                            .addOnFailureListener {
                                                openingDm = false
                                                error = it.message
                                                    ?: "Chat തുറക്കാൻ കഴിഞ്ഞില്ല."
                                            }
                                    },
                                    enabled = !openingDm,
                                    modifier = Modifier.fillMaxWidth().height(52.dp),
                                    shape = RoundedCornerShape(18.dp)
                                ) {
                                    Text(
                                        if (openingDm) "Chat തുറക്കുന്നു…"
                                        else "💬 Message",
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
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
                        OutlinedButton(
                            onClick = { tab = "posts" }, shape = RoundedCornerShape(14.dp)
                        ) { Text("Posts") }
                    }
                    if (tab == "photos") {
                        Button(onClick = { tab = "photos" }, shape = RoundedCornerShape(14.dp)) {
                            Text("Photos")
                        }
                    } else {
                        OutlinedButton(
                            onClick = { tab = "photos" }, shape = RoundedCornerShape(14.dp)
                        ) { Text("Photos") }
                    }
                }
            }
            if (!loading && shown.isEmpty()) {
                item {
                    Text(
                        if (tab == "photos") "Photo posts ഇല്ല." else "Posts ഇല്ല.",
                        color = RockMuted
                    )
                }
            }
            items(shown, key = { it.id }) { post ->
                Card(
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = RockCard),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        if (post.text.isNotBlank()) Text(post.text)
                        if (post.imageUrl.isNotBlank()) {
                            RemoteImage(
                                post.imageUrl,
                                Modifier.fillMaxWidth().height(220.dp)
                                    .clip(RoundedCornerShape(16.dp))
                            )
                        }
                        Text("♥ ${post.likes}", color = RockMuted)
                    }
                }
            }
            item { Spacer(Modifier.height(40.dp)) }
        }
    }
}

@Composable
private fun PublicProfileStat(value: String, label: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(value, fontWeight = FontWeight.Bold, fontSize = MaterialTheme.typography.titleLarge.fontSize)
        Text(label, color = RockMuted, style = MaterialTheme.typography.bodySmall)
    }
}

/** Small tappable user chip (avatar + name) that opens the public profile. */
@Composable
fun UserTapRow(
    name: String,
    modifier: Modifier = Modifier,
    avatarSize: Int = 42,
    enabled: Boolean = true,
    online: Boolean? = null,
    onClick: () -> Unit,
    content: @Composable () -> Unit
) {
    Row(
        if (enabled) modifier.clickable { onClick() } else modifier,
        verticalAlignment = Alignment.CenterVertically
    ) {
        AvatarWithPresence(Logic.safePublicName(name), avatarSize, online = online)
        Column(Modifier.padding(start = 10.dp)) { content() }
    }
}
