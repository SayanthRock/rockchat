package com.sayanthrock.rockchat.ui

import android.content.Context
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.google.firebase.auth.FirebaseUser
import com.sayanthrock.rockchat.data.AppNotification
import com.sayanthrock.rockchat.data.AuthenticationRepository
import com.sayanthrock.rockchat.data.ChatRepository
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.Message
import com.sayanthrock.rockchat.data.MessageRepository
import com.sayanthrock.rockchat.data.NotificationRepository
import com.sayanthrock.rockchat.data.PresenceRepository
import com.sayanthrock.rockchat.data.Room
import com.sayanthrock.rockchat.data.StorageRepository
import com.sayanthrock.rockchat.data.UploadState
import com.sayanthrock.rockchat.data.UserProfile
import com.sayanthrock.rockchat.data.UserRepository
import com.sayanthrock.rockchat.data.UserSettings
import com.sayanthrock.rockchat.data.local.CacheDao
import com.sayanthrock.rockchat.data.local.CachedMessage
import com.sayanthrock.rockchat.data.local.CachedRoom
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class AuthUiState(
    val user: FirebaseUser? = null,
    val profile: UserProfile? = null,
    val loading: Boolean = true,
    val busy: Boolean = false,
    val error: String? = null,
    val info: String? = null
)

@HiltViewModel
class AuthViewModel @Inject constructor(
    private val auth: AuthenticationRepository,
    private val users: UserRepository,
    private val presence: PresenceRepository,
    private val notifications: NotificationRepository
) : ViewModel() {
    private val _state = MutableStateFlow(AuthUiState())
    val state: StateFlow<AuthUiState> = _state.asStateFlow()
    private var profileJob: Job? = null

    init {
        viewModelScope.launch {
            auth.authState().collect { user ->
                _state.update { it.copy(user = user, loading = false) }
                profileJob?.cancel()
                if (user != null) {
                    viewModelScope.launch {
                        users.ensureProfile(
                            user.uid,
                            user.displayName ?: "",
                            user.email ?: "",
                            user.photoUrl?.toString() ?: ""
                        )
                        notifications.registerFcmToken(user.uid)
                    }
                    // Presence stays off until the profile loads and proves
                    // the account is not deactivated (and app is foreground).
                    presence.bindSession(user.uid)
                    profileJob = viewModelScope.launch {
                        users.observeProfile(user.uid)
                            .catch { e -> _state.update { it.copy(error = e.message) } }
                            .collect { p ->
                                _state.update { it.copy(profile = p) }
                                presence.setAllowed(user.uid, p != null && !p.deactivated)
                            }
                    }
                } else {
                    _state.update { it.copy(profile = null) }
                }
            }
        }
    }

    private fun run(block: suspend () -> Result<*>, info: String? = null) {
        viewModelScope.launch {
            _state.update { it.copy(busy = true, error = null, info = null) }
            block().fold(
                onSuccess = { _state.update { s -> s.copy(busy = false, info = info) } },
                onFailure = { e ->
                    _state.update { it.copy(busy = false, error = e.message ?: "Failed.") }
                }
            )
        }
    }

    fun signIn(email: String, password: String) =
        run({ auth.signInWithEmail(email, password) })

    fun signUp(email: String, password: String, name: String) =
        run({ auth.signUpWithEmail(email, password, name) })

    fun reset(email: String) = run(
        { auth.sendPasswordReset(email) },
        info = "Password reset email sent. Check your inbox."
    )

    fun signInWithGoogle(context: Context) = run({ auth.signInWithGoogle(context) })

    fun signOut() {
        viewModelScope.launch {
            // Stop heartbeat + write offline while still signed in, so no
            // late beat can flip the account back online after logout.
            presence.clearSession()
            auth.signOut()
        }
    }

    fun clearMessage() = _state.update { it.copy(error = null, info = null) }
}

data class RoomsUiState(
    val rooms: List<Room> = emptyList(),
    val publicGroups: List<Room> = emptyList(),
    val memberNames: Map<String, String> = emptyMap(),
    val loading: Boolean = true,
    val error: String? = null
)

@HiltViewModel
class RoomsViewModel @Inject constructor(
    private val chats: ChatRepository,
    private val users: UserRepository,
    private val cache: CacheDao
) : ViewModel() {
    private val _state = MutableStateFlow(RoomsUiState())
    val state: StateFlow<RoomsUiState> = _state.asStateFlow()
    private var job: Job? = null

    fun start(uid: String) {
        if (job != null) return
        viewModelScope.launch {
            chats.observePublicGroups().catch { }.collect { groups ->
                _state.update { it.copy(publicGroups = groups) }
            }
        }
        job = viewModelScope.launch {
            chats.observeRooms(uid)
                .catch { e ->
                    _state.update { it.copy(loading = false, error = e.message) }
                }
                .collect { rooms ->
                    cache.upsertRooms(rooms.map { CachedRoom.from(it) })
                    val names = mutableMapOf<String, String>()
                    rooms.flatMap { it.members }.distinct()
                        .filter { it != uid }
                        .forEach { memberUid ->
                            users.getProfile(memberUid)?.let {
                                names[memberUid] = it.displayName
                            }
                        }
                    _state.update {
                        it.copy(rooms = rooms, memberNames = names, loading = false)
                    }
                }
        }
    }

    fun createDm(myUid: String, otherUid: String, onDone: (String?, String?) -> Unit) {
        viewModelScope.launch {
            chats.createOrGetDm(myUid, otherUid.trim()).fold(
                onSuccess = { onDone(it, null) },
                onFailure = { onDone(null, it.message) }
            )
        }
    }

    fun createGroup(
        myUid: String, title: String, membersCsv: String,
        groupVisibility: String = "private",
        onDone: (String?, String?) -> Unit
    ) {
        viewModelScope.launch {
            val members = membersCsv.split(",").map { it.trim() }.filter { it.isNotEmpty() }
            chats.createGroup(myUid, title, members, groupVisibility = groupVisibility).fold(
                onSuccess = { onDone(it, null) },
                onFailure = { onDone(null, it.message) }
            )
        }
    }

    fun joinPublicGroup(roomId: String, uid: String, onDone: (String?) -> Unit) {
        viewModelScope.launch {
            chats.joinPublicGroup(roomId, uid).fold(
                onSuccess = { onDone(null) }, onFailure = { onDone(it.message) }
            )
        }
    }

    fun requestPrivateGroup(
        roomId: String, uid: String, name: String, onDone: (String?) -> Unit
    ) {
        viewModelScope.launch {
            chats.requestPrivateGroupJoin(roomId.trim(), uid, name).fold(
                onSuccess = { onDone(null) }, onFailure = { onDone(it.message) }
            )
        }
    }

    fun openSaved(uid: String, onDone: (String?, String?) -> Unit) {
        viewModelScope.launch {
            chats.ensureSavedRoom(uid).fold(
                onSuccess = { onDone(it, null) },
                onFailure = { onDone(null, it.message) }
            )
        }
    }
}

data class ChatUiState(
    val room: Room? = null,
    val messages: List<Message> = emptyList(),
    val typingUids: List<String> = emptyList(),
    val loading: Boolean = true,
    val sending: Boolean = false,
    val uploadFraction: Float? = null,
    val error: String? = null
)

@HiltViewModel
class ChatViewModel @Inject constructor(
    private val chats: ChatRepository,
    private val messagesRepo: MessageRepository,
    private val storage: StorageRepository,
    private val cache: CacheDao
) : ViewModel() {
    private val _state = MutableStateFlow(ChatUiState())
    val state: StateFlow<ChatUiState> = _state.asStateFlow()
    private var startedRoom: String? = null
    private var older: List<Message> = emptyList()

    fun start(roomId: String, myUid: String) {
        if (startedRoom == roomId) return
        startedRoom = roomId
        older = emptyList()
        _state.value = ChatUiState()
        viewModelScope.launch {
            _state.update { it.copy(room = chats.getRoom(roomId)) }
        }
        viewModelScope.launch {
            messagesRepo.observeMessages(roomId)
                .catch { e -> _state.update { it.copy(loading = false, error = e.message) } }
                .collect { latest ->
                    val all = Logic.dedupeMessages(older + latest)
                        .filter { myUid !in it.deletedFor }
                    cache.upsertMessages(latest.map { CachedMessage.from(it) })
                    cache.trimMessages(roomId, 200)
                    _state.update { it.copy(messages = all, loading = false) }
                    val unread = latest
                        .filter { it.senderId != myUid && myUid !in it.readBy }
                        .map { it.id }
                    if (unread.isNotEmpty()) {
                        messagesRepo.markRead(roomId, unread, myUid)
                    }
                }
        }
        viewModelScope.launch {
            messagesRepo.observeTyping(roomId, myUid)
                .catch { }
                .collect { typing -> _state.update { it.copy(typingUids = typing) } }
        }
    }

    fun loadOlder(roomId: String) {
        val oldest = _state.value.messages.firstOrNull()?.createdAtMillis ?: return
        viewModelScope.launch {
            messagesRepo.loadOlder(roomId, oldest).fold(
                onSuccess = { page ->
                    older = Logic.dedupeMessages(page + older)
                    _state.update {
                        it.copy(messages = Logic.dedupeMessages(older + it.messages))
                    }
                },
                onFailure = { e -> _state.update { it.copy(error = e.message) } }
            )
        }
    }

    fun send(
        roomId: String, me: UserProfile, text: String, replyTo: String,
        topicId: String = ""
    ) {
        viewModelScope.launch {
            _state.update { it.copy(sending = true, error = null) }
            messagesRepo.send(
                roomId, me, text, replyTo = replyTo, topicId = topicId
            ).fold(
                onSuccess = { _state.update { it.copy(sending = false) } },
                onFailure = { e ->
                    _state.update { it.copy(sending = false, error = e.message) }
                }
            )
            messagesRepo.setTyping(roomId, me.uid, Logic.safePublicName(me.displayName, me.username), false)
        }
    }

    fun sendAttachment(
        roomId: String, me: UserProfile, uri: Uri, caption: String,
        topicId: String = ""
    ) {
        viewModelScope.launch {
            _state.update { it.copy(uploadFraction = 0f, error = null) }
            storage.uploadToRoom(roomId, uri).collect { upload ->
                when (upload) {
                    is UploadState.Progress ->
                        _state.update { it.copy(uploadFraction = upload.fraction) }
                    is UploadState.Done -> {
                        _state.update { it.copy(uploadFraction = null) }
                        messagesRepo.send(
                            roomId, me, caption,
                            attachment = upload.attachment, topicId = topicId
                        ).onFailure { e -> _state.update { it.copy(error = e.message) } }
                    }
                    is UploadState.Failed ->
                        _state.update { it.copy(uploadFraction = null, error = upload.message) }
                }
            }
        }
    }

    fun edit(roomId: String, message: Message, myUid: String, text: String) = act {
        messagesRepo.edit(roomId, message, myUid, text)
    }

    fun deleteEveryone(
        roomId: String, message: Message, myUid: String, isAdmin: Boolean = false
    ) = act {
        messagesRepo.deleteForEveryone(roomId, message, myUid, isAdmin)
    }

    fun deleteForMe(roomId: String, messageId: String, uid: String) = act {
        messagesRepo.deleteForMe(roomId, messageId, uid)
    }

    fun react(roomId: String, message: Message, uid: String, emoji: String) = act {
        messagesRepo.toggleReaction(roomId, message, uid, emoji)
    }

    fun typing(roomId: String, uid: String, name: String, isTyping: Boolean) {
        viewModelScope.launch { messagesRepo.setTyping(roomId, uid, name, isTyping) }
    }

    private fun act(block: suspend () -> Result<Unit>) {
        viewModelScope.launch {
            block().onFailure { e -> _state.update { it.copy(error = e.message) } }
        }
    }

    fun clearError() = _state.update { it.copy(error = null) }
}

data class ProfileUiState(
    val settings: UserSettings = UserSettings(),
    val saving: Boolean = false,
    val error: String? = null,
    val info: String? = null
)

@HiltViewModel
class ProfileViewModel @Inject constructor(
    private val users: UserRepository
) : ViewModel() {
    private val _state = MutableStateFlow(ProfileUiState())
    val state: StateFlow<ProfileUiState> = _state.asStateFlow()
    private var started = false

    fun start(uid: String) {
        if (started) return
        started = true
        viewModelScope.launch {
            users.observeSettings(uid).catch { }.collect { settings ->
                _state.update { it.copy(settings = settings) }
            }
        }
    }

    fun saveProfile(
        uid: String, name: String, bio: String, photo: String, username: String,
        cover: String = ""
    ) {
        viewModelScope.launch {
            _state.update { it.copy(saving = true, error = null, info = null) }
            users.updateProfile(uid, name, bio, photo, username, cover).fold(
                onSuccess = {
                    _state.update { it.copy(saving = false, info = "Profile saved.") }
                },
                onFailure = { e ->
                    _state.update { it.copy(saving = false, error = e.message) }
                }
            )
        }
    }

    fun saveSettings(uid: String, settings: UserSettings) {
        viewModelScope.launch {
            users.updateSettings(uid, settings).fold(
                onSuccess = { _state.update { it.copy(settings = settings, info = "Settings saved.") } },
                onFailure = { e -> _state.update { it.copy(error = e.message) } }
            )
        }
    }
}

@HiltViewModel
class NotificationsViewModel @Inject constructor(
    private val repo: NotificationRepository
) : ViewModel() {
    private val _items = MutableStateFlow<List<AppNotification>>(emptyList())
    val items: StateFlow<List<AppNotification>> = _items.asStateFlow()
    private var started = false
    private var myUid: String = ""

    fun start(uid: String) {
        if (started) return
        started = true
        myUid = uid
        viewModelScope.launch {
            repo.observeNotifications(uid).catch { }.collect { _items.value = it }
        }
    }

    fun markRead(id: String) {
        viewModelScope.launch { repo.markRead(myUid, id) }
    }
}
