package com.sayanthrock.rockchat

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.hilt.navigation.compose.hiltViewModel
import com.sayanthrock.rockchat.data.UserProfile
import com.sayanthrock.rockchat.ui.AuthScreen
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
import dagger.hilt.android.AndroidEntryPoint

sealed interface Destination {
    data object Rooms : Destination
    data class Chat(val roomId: String) : Destination
    data object Profile : Destination
    data object Notifications : Destination
}

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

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
                    RockChatRoot(startRoom)
                }
            }
        }
    }
}

@Composable
private fun RockChatRoot(startRoomId: String?) {
    val authVm: AuthViewModel = hiltViewModel()
    val authState by authVm.state.collectAsState()
    var destination by remember {
        mutableStateOf<Destination>(
            if (startRoomId != null) Destination.Chat(startRoomId) else Destination.Rooms
        )
    }

    when {
        authState.loading -> Box(Modifier.fillMaxSize()) {
            CircularProgressIndicator(Modifier.align(Alignment.Center))
        }
        authState.user == null -> AuthScreen(authVm)
        else -> {
            val user = authState.user!!
            // Profile doc may still be loading/creating; fall back to Auth data
            // so sending never waits on a missing profile document.
            val me = authState.profile ?: UserProfile(
                uid = user.uid,
                displayName = user.displayName ?: "",
                photoURL = user.photoUrl?.toString() ?: ""
            )
            when (val dest = destination) {
                Destination.Rooms -> {
                    val roomsVm: RoomsViewModel = hiltViewModel()
                    RoomsScreen(
                        uid = user.uid,
                        vm = roomsVm,
                        onOpenRoom = { destination = Destination.Chat(it) },
                        onProfile = { destination = Destination.Profile },
                        onNotifications = { destination = Destination.Notifications }
                    )
                }
                is Destination.Chat -> {
                    val chatVm: ChatViewModel = hiltViewModel()
                    ChatScreen(
                        roomId = dest.roomId,
                        me = me,
                        vm = chatVm,
                        onBack = { destination = Destination.Rooms }
                    )
                }
                Destination.Profile -> {
                    val profileVm: ProfileViewModel = hiltViewModel()
                    ProfileScreen(
                        profile = me,
                        vm = profileVm,
                        onBack = { destination = Destination.Rooms },
                        onSignOut = { authVm.signOut() }
                    )
                }
                Destination.Notifications -> {
                    val notificationsVm: NotificationsViewModel = hiltViewModel()
                    NotificationsScreen(
                        uid = user.uid,
                        vm = notificationsVm,
                        onBack = { destination = Destination.Rooms },
                        onOpenRoom = { destination = Destination.Chat(it) }
                    )
                }
            }
        }
    }
}
