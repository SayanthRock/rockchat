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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.PrivacyRepository
import com.sayanthrock.rockchat.data.UserProfile
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await

private data class PublicPost(
    val id: String, val text: String, val imageUrl: String, val likes: Int,
    val likedByMe: Boolean = false
)

/**
 * Another user's PUBLIC profile.
 *
 * Privacy contract: this screen reads ONLY the public users/{uid} document
 * through the UserProfile allowlist (displayName, username, photoURL,
 * coverURL, bio, online, lastSeen) plus that user's public feed posts.
 * It never reads the OTHER user's private profile, so their email/Gmail,
 * phone, blocked/closeFriends lists, FCM tokens, DM/E2EE content, ROCK AI
 * history and admin data can never appear here. (It reads only MY OWN
 * private following list to know whether I already follow them.)
 * Private accounts show a locked limited profile to non-approved viewers.
 */
@Composable
fun PublicProfileScreen(
    me: UserProfile,
    uid: String,
    onBack: () -> Unit,
    onOpenRoom: (String) -> Unit,
    onOpenProfile: (String) -> Unit = {}
) {
    var profile by remember(uid) { mutableStateOf<UserProfile?>(null) }
    var publicCounts by remember(uid) { mutableStateOf<List<Pair<String, Long>>>(emptyList()) }
    var posts by remember(uid) { mutableStateOf<List<PublicPost>>(emptyList()) }
    var loading by remember(uid) { mutableStateOf(true) }
    var error by remember(uid) { mutableStateOf<String?>(null) }
    var tab by remember(uid) { mutableStateOf("posts") }
    var profileList by remember(uid) { mutableStateOf<String?>(null) }
    var followingCount by remember(uid) { mutableStateOf<Long?>(null) }
    // Header counts from the same union the lists use (no count/list drift).
    var listFollowersCount by remember(uid) { mutableStateOf<Int?>(null) }
    var listFollowingCount by remember(uid) { mutableStateOf<Int?>(null) }
    var openingDm by remember(uid) { mutableStateOf(false) }
    var largePhoto by remember(uid) { mutableStateOf<String?>(null) }
    var following by remember(uid) { mutableStateOf(false) }
    var requested by remember(uid) { mutableStateOf(false) }
    var followBusy by remember(uid) { mutableStateOf(false) }
    var followNote by remember(uid) { mutableStateOf<String?>(null) }
    var muted by remember(uid) { mutableStateOf(false) }
    var blocked by remember(uid) { mutableStateOf(false) }
    var actionNote by remember(uid) { mutableStateOf<String?>(null) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val privacyRepo = remember {
        PrivacyRepository(FirebaseFirestore.getInstance())
    }

    // Privacy-safe view count (count only, no viewer identity stored).
    LaunchedEffect(uid) { recordProfileView(context, me.uid, uid) }

    // My own private lists decide the Mute/Block button states (and legacy
    // following). The other user's private doc is never read. OR-merge so
    // this cannot clear an approved-follower state set by the loader below.
    LaunchedEffect(uid) {
        if (uid == me.uid) return@LaunchedEffect
        try {
            val priv = FirebaseFirestore.getInstance().collection("users")
                .document(me.uid).collection("private").document("profile")
                .get().await()
            fun has(field: String) =
                ((priv.get(field) as? List<*>)?.filterIsInstance<String>()
                    ?: emptyList()).contains(uid)
            following = following || has("following")
            muted = has("muted") || has("mutedUsers")
            blocked = has("blocked")
        } catch (e: Exception) {
            // Buttons still work; state just starts as off.
        }
    }

    fun togglePrivate(field: String, on: Boolean, after: () -> Unit) {
        scope.launch {
            try {
                FirebaseFirestore.getInstance().collection("users")
                    .document(me.uid).collection("private").document("profile")
                    .set(
                        // Mute is one list: web field mutedUsers + native muted.
                        if (field == "muted") mapOf(
                            "muted" to if (on) FieldValue.arrayUnion(uid)
                            else FieldValue.arrayRemove(uid),
                            "mutedUsers" to if (on) FieldValue.arrayUnion(uid)
                            else FieldValue.arrayRemove(uid)
                        ) else mapOf(
                            field to if (on) FieldValue.arrayUnion(uid)
                            else FieldValue.arrayRemove(uid)
                        ),
                        SetOptions.merge()
                    ).await()
                after()
            } catch (e: Exception) {
                actionNote = e.message ?: "Save ആയില്ല. വീണ്ടും ശ്രമിക്കൂ."
            }
        }
    }

    // Easy one-tap post Like from the profile grid/list (own uid only,
    // same arrayUnion/arrayRemove the web likePost uses).
    fun togglePostLike(post: PublicPost) {
        val next = !post.likedByMe
        posts = posts.map {
            if (it.id == post.id) it.copy(
                likedByMe = next,
                likes = (it.likes + if (next) 1 else -1).coerceAtLeast(0)
            ) else it
        }
        FirebaseFirestore.getInstance().collection("posts").document(post.id)
            .update(
                "likes",
                if (next) FieldValue.arrayUnion(me.uid)
                else FieldValue.arrayRemove(me.uid)
            )
            .addOnFailureListener {
                posts = posts.map {
                    if (it.id == post.id) post else it
                }
                actionNote = "Like save ആയില്ല. Rules publish ആയോ എന്ന് നോക്കൂ."
            }
    }

    LaunchedEffect(uid) {
        val db = FirebaseFirestore.getInstance()
        try {
            val doc = db.collection("users").document(uid).get().await()
            if (!doc.exists()) {
                error = "ഈ profile കണ്ടില്ല."
            } else {
                val loaded = UserProfile.from(doc)
                profile = loaded
                // Approved follower (public followers array) or legacy
                // private following list both count as following.
                val approved = Logic.isApprovedFollower(me.uid, loaded)
                following = approved ||
                    uid in privacyRepo.myFollowing(me.uid)
                if (approved) privacyRepo.syncMyFollowing(me.uid, uid)
                requested = !following &&
                    privacyRepo.hasPendingRequest(uid, me.uid)
                // Only counts stored publicly on the public doc are shown;
                // the private following/closeFriends lists are never read.
                publicCounts = listOf(
                    "Friends" to doc.getLong("friendsCount"),
                    "Followers" to doc.getLong("followersCount"),
                    "Following" to doc.getLong("followingCount")
                ).mapNotNull { (label, value) -> value?.let { label to it } }
            }
        } catch (e: Exception) {
            error = e.message ?: "Profile load ആയില്ല. വീണ്ടും ശ്രമിക്കൂ."
        }
        val loadedProfile = profile
        val lockedNow = loadedProfile != null &&
            Logic.isPrivateLocked(me.uid, loadedProfile) && !following
        if (!lockedNow) try {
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
                    (it.get("likes") as? List<*>)?.size ?: 0,
                    ((it.get("likes") as? List<*>)?.filterIsInstance<String>()
                        ?: emptyList()).contains(me.uid)
                )
            }
        } catch (e: Exception) {
            posts = emptyList()
        }
        if (!lockedNow) try {
            val edges = db.collection("follows")
                .whereEqualTo("followerId", uid).limit(500).get().await()
                .documents.mapNotNull {
                    it.getString("followingId") ?: it.getString("targetId")
                }
            val accepted = runCatching {
                db.collection("users").whereArrayContains("followers", uid)
                    .limit(200).get().await().documents.map { it.id }
            }.getOrDefault(emptyList())
            followingCount = Logic.unionFollowIds(edges, accepted)
                .filter { it != uid }.size.toLong()
        } catch (e: Exception) {
            // Keep the public followingCount fallback below.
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
            val locked = Logic.isPrivateLocked(me.uid, p) && !following
            val safeName = Logic.safePublicName(p.displayName, p.username)
            if (p.deactivated && uid != me.uid) {
                item {
                    Card(
                        shape = RoundedCornerShape(28.dp),
                        colors = CardDefaults.cardColors(containerColor = RockCard),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            Modifier.fillMaxWidth().padding(22.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text("⏸️", style = MaterialTheme.typography.headlineMedium)
                            Spacer(Modifier.height(8.dp))
                            Text(safeName, fontWeight = FontWeight.Bold)
                            Text(
                                "ഈ account deactivated ആണ്. Profile ഇപ്പോൾ കാണില്ല.",
                                color = RockMuted
                            )
                        }
                    }
                }
            } else {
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
                            if (!locked && p.coverURL.isNotBlank()) {
                                // Cover photo is the profile background;
                                // tap it for the large photo.
                                RemoteImage(
                                    p.coverURL,
                                    Modifier.fillMaxSize()
                                        .clickable { largePhoto = p.coverURL }
                                )
                            }
                        }
                        Column(
                            Modifier.fillMaxWidth().padding(22.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            if (Logic.canSeeProfilePic(me.uid, p)) {
                                FramedAvatar(
                                    p.photoURL, safeName, p.profileFrame,
                                    p.frameAnimated, 152
                                ) {
                                    if (p.photoURL.isNotBlank())
                                        largePhoto = p.photoURL
                                }
                            } else {
                                PrivacyAvatar(me.uid, p, safeName, 152)
                            }
                            Spacer(Modifier.height(12.dp))
                            NameWithBadge(safeName, p.verified, style = MaterialTheme.typography.headlineMedium)
                            if (safeUsername.isNotBlank()) {
                                Text("@$safeUsername", color = RockAccent)
                            }
                            Text(
                                if (Logic.isOnlineNow(p)) "🟢 Online"
                                else if (p.lastSeenMillis > 0)
                                    "Last seen ${formatTime(p.lastSeenMillis)}"
                                else "Offline",
                                color = RockMuted,
                                style = MaterialTheme.typography.bodySmall
                            )
                            if (uid != me.uid) {
                                Text(
                                    when {
                                        p.doNotDisturb ->
                                            "🔕 Do not disturb — ഇപ്പോൾ call ചെയ്യരുത്"
                                        p.callWho == "nobody" ->
                                            "📞 Calls off ആണ്"
                                        p.callWho == "following" ->
                                            "📞 അവർ follow ചെയ്യുന്നവർക്ക് മാത്രം call"
                                        else -> "📞 Call ചെയ്യാം"
                                    },
                                    color = RockMuted,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                            if (!locked && p.profileMusic != null) {
                                Spacer(Modifier.height(10.dp))
                                ProfileMusicPlayer(p.profileMusic)
                            }
                            val safeBio = Logic.redactEmails(p.bio)
                            if (!locked && safeBio.isNotBlank()) {
                                Spacer(Modifier.height(6.dp))
                                Text(safeBio, color = RockMuted)
                            }
                            if (locked) {
                                Spacer(Modifier.height(12.dp))
                                Text(
                                    "🔒 Private account. Posts, photos, bio " +
                                        "എന്നിവ approved followers-ന് മാത്രം. " +
                                        "Follow request അയക്കൂ.",
                                    color = RockMuted
                                )
                            } else {
                                Spacer(Modifier.height(16.dp))
                                // Clear tappable counts: tap opens the list.
                                Row(
                                    Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
                                    PublicProfileStat(
                                        "${posts.size}", "Posts",
                                        Modifier.weight(1f)
                                    ) { profileList = "posts" }
                                    PublicProfileStat(
                                        "${listFollowersCount ?: p.followers.distinct().size}",
                                        "Followers",
                                        Modifier.weight(1f)
                                    ) { profileList = "followers" }
                                    PublicProfileStat(
                                        (listFollowingCount?.toLong()
                                            ?: followingCount
                                            ?: publicCounts.firstOrNull {
                                                it.first == "Following"
                                            }?.second)?.toString() ?: "—",
                                        "Following",
                                        Modifier.weight(1f)
                                    ) { profileList = "following" }
                                }
                                Spacer(Modifier.height(10.dp))
                                Row(
                                    Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceEvenly
                                ) {
                                    PublicProfileStat(
                                        "${posts.count { it.imageUrl.isNotBlank() }}",
                                        "Photos"
                                    )
                                    PublicProfileStat("$rockPoints", "ROCK points")
                                }
                                Spacer(Modifier.height(6.dp))
                                Text(
                                    "ROCK points = posts × 10 + likes × 2. " +
                                        "Redeem option ഇല്ല.",
                                    color = RockMuted,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                            Spacer(Modifier.height(16.dp))
                            if (uid == me.uid) {
                                Text("ഇത് നിങ്ങളുടെ profile ആണ്.", color = RockMuted)
                            } else {
                                Button(
                                    onClick = {
                                        if (followBusy) return@Button
                                        followBusy = true
                                        followNote = null
                                        scope.launch {
                                            when {
                                                following ->
                                                    privacyRepo.unfollow(me.uid, uid)
                                                        .fold(
                                                            onSuccess = {
                                                                following = false
                                                                profile = p.copy(
                                                                    followers =
                                                                        p.followers -
                                                                            me.uid
                                                                )
                                                                scope.launch {
                                                                    runCatching {
                                                                        FirebaseFirestore
                                                                            .getInstance()
                                                                            .collection("follows")
                                                                            .document(
                                                                                "${me.uid}_$uid"
                                                                            ).delete().await()
                                                                    }
                                                                }
                                                            },
                                                            onFailure = {
                                                                followNote =
                                                                    "Unfollow ആയില്ല. " +
                                                                    "Rules publish " +
                                                                    "ആയോ എന്ന് നോക്കൂ."
                                                            }
                                                        )
                                                requested ->
                                                    privacyRepo.deleteRequest(
                                                        uid, me.uid
                                                    ).fold(
                                                        onSuccess = {
                                                            requested = false
                                                        },
                                                        onFailure = {
                                                            followNote =
                                                                "Request cancel " +
                                                                "ആയില്ല."
                                                        }
                                                    )
                                                else ->
                                                    privacyRepo.follow(me.uid, p)
                                                        .fold(
                                                            onSuccess = { isRequest ->
                                                                if (isRequest) {
                                                                    requested = true
                                                                    followNote =
                                                                        "Follow request " +
                                                                        "അയച്ചു. Accept " +
                                                                        "ചെയ്താൽ profile " +
                                                                        "കാണാം."
                                                                } else {
                                                                    following = true
                                                                    profile = p.copy(
                                                                        followers =
                                                                            p.followers +
                                                                                me.uid
                                                                    )
                                                                    scope.launch {
                                                                        runCatching {
                                                                            FirebaseFirestore
                                                                                .getInstance()
                                                                                .collection("follows")
                                                                                .document(
                                                                                    "${me.uid}_$uid"
                                                                                ).set(mapOf(
                                                                                    "followerId" to me.uid,
                                                                                    "followingId" to uid,
                                                                                    "createdAt" to FieldValue
                                                                                        .serverTimestamp()
                                                                                )).await()
                                                                        }
                                                                        try {
                                                                            val name =
                                                                                Logic.safePublicName(
                                                                                    me.displayName,
                                                                                    me.username
                                                                                )
                                                                            FirebaseFirestore
                                                                                .getInstance()
                                                                                .collection("notifications")
                                                                                .document(uid)
                                                                                .collection("items")
                                                                                .add(mapOf(
                                                                                    "type" to "follow",
                                                                                    "senderId" to me.uid,
                                                                                    "title" to name,
                                                                                    "body" to "$name നിങ്ങളെ follow ചെയ്തു",
                                                                                    "read" to false,
                                                                                    "createdAt" to
                                                                                        FieldValue.serverTimestamp()
                                                                                )).await()
                                                                        } catch (e: Exception) {
                                                                            actionNote =
                                                                                "Follow ആയി, പക്ഷേ notification പോയില്ല."
                                                                        }
                                                                    }
                                                                }
                                                            },
                                                            onFailure = {
                                                                followNote =
                                                                    "Follow ആയില്ല. " +
                                                                    "പുതിയ Firestore " +
                                                                    "rules publish " +
                                                                    "ആയാൽ work ആകും."
                                                            }
                                                        )
                                            }
                                            followBusy = false
                                        }
                                    },
                                    enabled = !followBusy,
                                    modifier = Modifier.fillMaxWidth().height(60.dp),
                                    shape = RoundedCornerShape(20.dp)
                                ) {
                                    Text(
                                        when {
                                            followBusy -> "കാത്തിരിക്കൂ…"
                                            following -> "Following ✓ (tap = unfollow)"
                                            requested -> "Requested (tap = cancel)"
                                            p.accountPrivacy == "private" ->
                                                "🔒 Follow request അയക്കൂ"
                                            else -> "＋ Follow"
                                        },
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                                followNote?.let {
                                    Spacer(Modifier.height(8.dp))
                                    Text(it, color = RockMuted)
                                }
                                Spacer(Modifier.height(10.dp))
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
                                    modifier = Modifier.fillMaxWidth().height(60.dp),
                                    shape = RoundedCornerShape(20.dp)
                                ) {
                                    Text(
                                        if (openingDm) "Chat തുറക്കുന്നു…"
                                        else "💬 Message",
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                                Spacer(Modifier.height(10.dp))
                                Row(
                                    Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    // Follow is the privacy-aware button above;
                                    // this row is Mute/Block only.
                                    OutlinedButton(
                                        onClick = {
                                            val next = !muted
                                            togglePrivate("muted", next) { muted = next }
                                        },
                                        shape = RoundedCornerShape(16.dp),
                                        modifier = Modifier.weight(1f).height(52.dp)
                                    ) { Text(if (muted) "Unmute" else "🔇 Mute") }
                                    OutlinedButton(
                                        onClick = {
                                            val next = !blocked
                                            togglePrivate("blocked", next) { blocked = next }
                                        },
                                        shape = RoundedCornerShape(16.dp),
                                        modifier = Modifier.weight(1f).height(52.dp)
                                    ) { Text(if (blocked) "Unblock" else "🚫 Block") }
                                }
                                actionNote?.let {
                                    Spacer(Modifier.height(6.dp))
                                    Text(it, color = RockMuted,
                                        style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                }
            }
            if (!locked) item {
                FollowListsSection(
                    me, uid, onOpenProfile,
                    onCounts = { f, g ->
                        listFollowersCount = f
                        listFollowingCount = g
                    }
                )
            }
            if (!locked) item {
                HighlightsSection(me, uid, isOwn = uid == me.uid)
            }
            if (!locked) item {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (tab == "posts") {
                        Button(onClick = { tab = "posts" }, shape = RoundedCornerShape(16.dp), modifier = Modifier.weight(1f).height(52.dp)) {
                            Text("Posts")
                        }
                    } else {
                        OutlinedButton(
                            onClick = { tab = "posts" }, shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.weight(1f).height(52.dp)
                        ) { Text("Posts") }
                    }
                    if (tab == "photos") {
                        Button(onClick = { tab = "photos" }, shape = RoundedCornerShape(16.dp), modifier = Modifier.weight(1f).height(52.dp)) {
                            Text("Photos")
                        }
                    } else {
                        OutlinedButton(
                            onClick = { tab = "photos" }, shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.weight(1f).height(52.dp)
                        ) { Text("Photos") }
                    }
                }
            }
            if (!locked && !loading && shown.isEmpty()) {
                item {
                    Text(
                        if (tab == "photos") "Photo posts ഇല്ല." else "Posts ഇല്ല.",
                        color = RockMuted
                    )
                }
            }
            if (!locked && shown.isNotEmpty()) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        shown.chunked(3).forEach { rowPosts ->
                            Row(
                                Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                rowPosts.forEach { post ->
                                    Box(
                                        Modifier.weight(1f).height(120.dp)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(RockCard)
                                            .clickable { profileList = "posts" }
                                    ) {
                                        if (post.imageUrl.isNotBlank()) {
                                            RemoteImage(
                                                post.imageUrl,
                                                Modifier.fillMaxSize()
                                            )
                                        } else {
                                            Text(
                                                post.text,
                                                Modifier.padding(8.dp),
                                                maxLines = 5
                                            )
                                        }
                                        Button(
                                            onClick = { togglePostLike(post) },
                                            shape = RoundedCornerShape(999.dp),
                                            modifier = Modifier
                                                .align(Alignment.BottomEnd)
                                                .padding(6.dp)
                                                .height(48.dp)
                                        ) {
                                            Text(
                                                if (post.likedByMe)
                                                    "♥ ${post.likes}"
                                                else "♡ ${post.likes} Like",
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                    }
                                }
                                repeat(3 - rowPosts.size) {
                                    Spacer(Modifier.weight(1f))
                                }
                            }
                        }
                    }
                }
            }
            item { Spacer(Modifier.height(40.dp)) }
            }
        }
    }
    profileList?.let { list ->
        AlertDialog(
            onDismissRequest = { profileList = null },
            title = {
                Text(
                    when (list) {
                        "posts" -> "Posts (${posts.size})"
                        "followers" -> "Followers" +
                            (listFollowersCount?.let { " ($it)" } ?: "")
                        else -> "Following" +
                            (listFollowingCount?.let { " ($it)" } ?: "")
                    }
                )
            },
            text = {
                if (list == "posts") {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        if (posts.isEmpty()) {
                            item { Text("Posts ഇല്ല.") }
                        }
                        items(posts, key = { it.id }) { post ->
                            Column {
                                if (post.text.isNotBlank()) Text(post.text)
                                if (post.imageUrl.isNotBlank()) {
                                    RemoteImage(
                                        post.imageUrl,
                                        Modifier.fillMaxWidth().height(180.dp)
                                            .clip(RoundedCornerShape(14.dp))
                                    )
                                }
                                Button(
                                    onClick = { togglePostLike(post) },
                                    shape = RoundedCornerShape(999.dp),
                                    modifier = Modifier.height(52.dp)
                                ) {
                                    Text(
                                        if (post.likedByMe) "♥ ${post.likes} Liked"
                                        else "♡ ${post.likes} Like",
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                        }
                    }
                } else {
                  Column(
                      Modifier.heightIn(max = 520.dp)
                          .verticalScroll(rememberScrollState())
                  ) {
                    FollowListsSection(me, uid, { target ->
                        profileList = null
                        onOpenProfile(target)
                    }, initialTab = list, onCounts = { f, g ->
                        listFollowersCount = f
                        listFollowingCount = g
                    })
                  }
                }
            },
            confirmButton = {
                TextButton(onClick = { profileList = null }) {
                    Text("Close · അടയ്ക്കൂ")
                }
            }
        )
    }
    largePhoto?.let { url ->
        LargePhotoDialog(url, profile?.displayName ?: "ROCK CHAT") { largePhoto = null }
    }
}

@Composable
private fun PublicProfileStat(
    value: String, label: String,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = modifier
            .clip(RoundedCornerShape(16.dp))
            .then(
                if (onClick != null) Modifier.clickable { onClick() }
                else Modifier
            )
            .padding(vertical = 10.dp, horizontal = 4.dp)
    ) {
        Text(
            value, fontWeight = FontWeight.Bold,
            fontSize = MaterialTheme.typography.headlineMedium.fontSize
        )
        Text(label, color = RockMuted, style = MaterialTheme.typography.bodyMedium)
    }
}

/** Small tappable user chip (avatar + name) that opens the public profile. */
@Composable
fun UserTapRow(
    name: String,
    modifier: Modifier = Modifier,
    avatarSize: Int = 42,
    enabled: Boolean = true,
    viewerUid: String = "",
    ownerUid: String = "",
    onClick: () -> Unit,
    content: @Composable () -> Unit
) {
    Row(
        if (enabled) modifier.clickable { onClick() } else modifier,
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (ownerUid.isNotBlank()) {
            PrivacyAvatarByUid(
                viewerUid, ownerUid, Logic.safePublicName(name), avatarSize
            )
        } else {
            AvatarCircle(Logic.safePublicName(name), avatarSize)
        }
        Column(Modifier.padding(start = 10.dp)) { content() }
    }
}
