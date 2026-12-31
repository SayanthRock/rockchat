package com.sayanthrock.rockchat

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import com.sayanthrock.rockchat.data.PresenceRepository
import com.sayanthrock.rockchat.data.UserProfile
import javax.inject.Inject
import com.sayanthrock.rockchat.ui.AiScreen
import com.sayanthrock.rockchat.ui.AuthScreen
import com.sayanthrock.rockchat.ui.HomeScreen
import com.sayanthrock.rockchat.ui.MaintenanceScreen
import com.sayanthrock.rockchat.ui.rememberMaintenanceState
import com.sayanthrock.rockchat.ui.StoriesScreen
import com.sayanthrock.rockchat.ui.AuthViewModel
import com.sayanthrock.rockchat.ui.ChatScreen
import com.sayanthrock.rockchat.ui.ChatViewModel
import com.sayanthrock.rockchat.ui.NotificationsScreen
import com.sayanthrock.rockchat.ui.NotificationsViewModel
import com.sayanthrock.rockchat.ui.ProfileScreen
import com.sayanthrock.rockchat.ui.ProfileViewModel
import com.sayanthrock.rockchat.ui.RockChatTheme
import com.sayanthrock.rockchat.ui.RoomsScreen
import com.sayanthrock.rockchat.ui.RoomsViewModel
import com.sayanthrock.rockchat.ui.CommunitiesScreen
import com.sayanthrock.rockchat.ui.CommunityDetailScreen
import com.sayanthrock.rockchat.ui.BroadcastScreen
import com.sayanthrock.rockchat.ui.ContactsScreen
import com.sayanthrock.rockchat.ui.FeedScreen
import com.sayanthrock.rockchat.ui.CallsScreen
import com.sayanthrock.rockchat.ui.AdminScreen
import com.sayanthrock.rockchat.ui.PublicProfileScreen
import com.sayanthrock.rockchat.ui.ReactivateScreen
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import dagger.hilt.android.AndroidEntryPoint

sealed interface Destination {
    data object Home : Destination
    data object Rooms : Destination
    data object Stories : Destination
    data object Ai : Destination
    data class Chat(val roomId: String) : Destination
    data object Profile : Destination
    data object Notifications : Destination
    data object Contacts : Destination
    data object Communities : Destination
    data class CommunityDetail(val communityId: String) : Destination
    data object Broadcast : Destination
    data object Feed : Destination
    data object Calls : Destination
    data object Admin : Destination
    data class PublicProfile(val uid: String) : Destination
}

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    @Inject lateinit var presence: PresenceRepository

    private val notificationPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        val startRoom = intent?.getStringExtra("roomId")
        setContent {
            RockChatTheme {
                Surface(Modifier.fillMaxSize()) {
                    if (FirebaseSetup.isConfigured(this@MainActivity)) {
                        RockChatRoot(startRoom)
                    } else {
                        SetupPendingScreen()
                    }
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        // Foreground only: background/kill must not look online.
        if (::presence.isInitialized) presence.setForeground(true)
    }

    override fun onStop() {
        if (::presence.isInitialized) presence.setForeground(false)
        super.onStop()
    }
}

@Composable
private fun RockChatRoot(startRoomId: String?) {
    val authVm: AuthViewModel = hiltViewModel()
    val authState by authVm.state.collectAsState()
    val maintenanceState = rememberMaintenanceState(authState.user?.uid ?: "")
    var destination by remember {
        mutableStateOf<Destination>(
            if (startRoomId != null) Destination.Chat(startRoomId) else Destination.Home
        )
    }
    // Where Back from a public profile returns to (the screen it was opened from).
    var profileReturn by remember { mutableStateOf<Destination>(Destination.Home) }
    fun openProfile(uid: String) {
        if (uid.isBlank()) return
        if (destination !is Destination.PublicProfile) profileReturn = destination
        destination = Destination.PublicProfile(uid)
    }

    when {
        authState.loading -> Box(Modifier.fillMaxSize()) {
            CircularProgressIndicator(Modifier.align(Alignment.Center))
        }
        authState.user == null -> AuthScreen(authVm)
        // Deactivated account: only reactivate / log out until reactivated.
        authState.profile?.deactivated == true -> ReactivateScreen(
            me = authState.profile!!,
            onSignOut = { authVm.signOut() }
        )
        maintenanceState.maintenance && maintenanceState.checked && !maintenanceState.isAdmin ->
            MaintenanceScreen(
                announcement = maintenanceState.announcement,
                onSignOut = { authVm.signOut() }
            )
        else -> {
            val user = authState.user!!
            // Profile doc may still be loading/creating; fall back to Auth data
            // so sending never waits on a missing profile document.
            val me = authState.profile ?: UserProfile(
                uid = user.uid,
                displayName = user.displayName ?: "",
                photoURL = user.photoUrl?.toString() ?: ""
            )
            val dest = destination
            Column(Modifier.fillMaxSize()) {
                Box(Modifier.weight(1f)) {
                    when (dest) {
                        Destination.Home -> {
                            val roomsVm: RoomsViewModel = hiltViewModel()
                            HomeScreen(
                                profile = me, vm = roomsVm,
                                onOpenRoom = { destination = Destination.Chat(it) },
                                onOpenProfile = { openProfile(it) },
                                onTab = { tab ->
                                    destination = when (tab) {
                                        "chats" -> Destination.Rooms
                                        "community" -> Destination.Communities
                                        "stories" -> Destination.Stories
                                        "ai" -> Destination.Ai
                                        else -> Destination.Profile
                                    }
                                }
                            )
                        }
                        Destination.Rooms -> {
                            val roomsVm: RoomsViewModel = hiltViewModel()
                            RoomsScreen(
                                uid = user.uid, vm = roomsVm,
                                onOpenRoom = { destination = Destination.Chat(it) },
                                onOpenProfile = { openProfile(it) },
                                onProfile = { destination = Destination.Profile },
                                onNotifications = { destination = Destination.Notifications }
                            )
                        }
                        Destination.Contacts -> ContactsScreen(me, { destination = Destination.Chat(it) }) { openProfile(it) }
                        Destination.Communities -> CommunitiesScreen(me) {
                            destination = Destination.CommunityDetail(it)
                        }
                        is Destination.CommunityDetail -> CommunityDetailScreen(
                            me = me, communityId = dest.communityId,
                            onBack = { destination = Destination.Communities },
                            onOpenRoom = { destination = Destination.Chat(it) },
                            onOpenProfile = { openProfile(it) }
                        )
                        Destination.Broadcast -> BroadcastScreen(me)
                        Destination.Feed -> FeedScreen(me) { openProfile(it) }
                        Destination.Calls -> CallsScreen(me)
                        Destination.Admin -> AdminScreen(me)
                        Destination.Stories -> StoriesScreen(me) { openProfile(it) }
                        Destination.Ai -> AiScreen(me)
                        is Destination.Chat -> {
                            val chatVm: ChatViewModel = hiltViewModel()
                            ChatScreen(
                                roomId = dest.roomId, me = me, vm = chatVm,
                                onBack = { destination = Destination.Rooms },
                                onOpenProfile = { openProfile(it) }
                            )
                        }
                        Destination.Profile -> {
                            val profileVm: ProfileViewModel = hiltViewModel()
                            ProfileScreen(
                                profile = me, vm = profileVm,
                                profileLoaded = authState.profile != null,
                                onBack = { destination = Destination.Home },
                                onSignOut = { authVm.signOut() },
                                onOpenProfile = { openProfile(it) }
                            )
                        }
                        is Destination.PublicProfile -> PublicProfileScreen(
                            me = me, uid = dest.uid,
                            onBack = { destination = profileReturn },
                            onOpenRoom = { destination = Destination.Chat(it) },
                            onOpenProfile = { openProfile(it) }
                        )
                        Destination.Notifications -> {
                            val notificationsVm: NotificationsViewModel = hiltViewModel()
                            NotificationsScreen(
                                uid = user.uid, vm = notificationsVm,
                                onBack = { destination = Destination.Rooms },
                                onOpenRoom = { destination = Destination.Chat(it) },
                                onOpenProfile = { openProfile(it) }
                            )
                        }
                    }
                }
                if (dest !is Destination.Chat && dest !is Destination.PublicProfile) {
                    BottomNav(dest) { destination = it }
                }
            }
        }
    }
}


@Composable
private fun SetupPendingScreen() {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text("ROCK CHAT", style = MaterialTheme.typography.headlineLarge)
        Spacer(Modifier.height(16.dp))
        Text(
            "App open ആയി ✅ Login setup ബാക്കിയുണ്ട്.",
            style = MaterialTheme.typography.titleMedium
        )
        Spacer(Modifier.height(12.dp))
        Text(
            "Firebase setup കഴിഞ്ഞാൽ Google login ഇതിൽ work ആകും. " +
                "Firebase setup കഴിഞ്ഞാൽ Google login ഇതിൽ work ആകും."
        )
    }
}


@Composable
private fun BottomNav(current: Destination, onSelect: (Destination) -> Unit) {
    val tabs = listOf(
        Triple(Destination.Home, "🏠", "Home"),
        Triple(Destination.Rooms, "💬", "Chats"),
        Triple(Destination.Contacts, "👥", "Contacts"),
        Triple(Destination.Communities, "🏘️", "Community"),
        Triple(Destination.Broadcast, "📢", "Broadcast"),
        Triple(Destination.Calls, "📞", "Calls"),
        Triple(Destination.Stories, "📸", "Story"),
        Triple(Destination.Feed, "▦", "Feed"),
        Triple(Destination.Ai, "🤖", "AI"),
        Triple(Destination.Profile, "⚙️", "Settings"),
        Triple(Destination.Admin, "🛡️", "Admin")
    )
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp).horizontalScroll(rememberScrollState())
            .clip(RoundedCornerShape(28.dp))
            .background(Color(0xFF162033))
            .padding(horizontal = 6.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        tabs.forEach { (dest, emoji, label) ->
            val selected = current == dest ||
                (dest == Destination.Rooms && current == Destination.Notifications) ||
                (dest == Destination.Communities &&
                    current is Destination.CommunityDetail)
            Column(
                Modifier.width(76.dp).clip(RoundedCornerShape(20.dp))
                    .background(if (selected) Color(0xFF2E7CF6) else Color.Transparent)
                    .clickable { onSelect(dest) }
                    .padding(vertical = 7.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(emoji)
                Text(
                    label,
                    color = if (selected) Color.White else Color(0xFF9FB0C3),
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                    style = MaterialTheme.typography.labelSmall
                )
            }
        }
    }
}
