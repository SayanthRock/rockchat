package com.sayanthrock.rockchat.ui

import android.app.DatePickerDialog
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.TimePickerDialog
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationCompat
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.sayanthrock.rockchat.MainActivity
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.UserProfile
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit

/**
 * Group events (native): same Firestore model as web —
 * rooms/{roomId}/events/{eventId} with title/place/startsAtMs/reminderMins
 * and an rsvps map (uid -> going|maybe|no). Rules enforce member-only
 * access and own-RSVP-only updates; creator/group-admin/app-Admin moderate.
 * Reminder uses WorkManager so it can fire with the app closed (subject to
 * Android battery limits and notification permission).
 */
data class GroupEventItem(
    val id: String = "",
    val title: String = "",
    val description: String = "",
    val place: String = "",
    val startsAtMs: Long = 0L,
    val endsAtMs: Long = 0L,
    val reminderMins: Long = 0L,
    val createdBy: String = "",
    val createdByName: String = "",
    val cancelled: Boolean = false,
    val rsvps: Map<String, String> = emptyMap(),
    val rsvpNames: Map<String, String> = emptyMap()
)

fun formatEventWhenNative(ms: Long): String {
    val fmt = SimpleDateFormat("EEE d MMM yyyy, hh:mm a", Locale.ENGLISH)
    fmt.timeZone = TimeZone.getTimeZone("Asia/Kolkata")
    return fmt.format(Date(ms)) + " IST"
}

class EventReminderWorker(
    context: Context,
    params: WorkerParameters
) : Worker(context, params) {
    override fun doWork(): Result {
        val title = inputData.getString("title") ?: "ROCK CHAT event"
        val body = inputData.getString("body") ?: return Result.success()
        val roomId = inputData.getString("roomId")
        val manager = applicationContext
            .getSystemService(NotificationManager::class.java) ?: return Result.success()
        val channelId = "events"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(
                    channelId, "Event reminders",
                    NotificationManager.IMPORTANCE_HIGH
                )
            )
        }
        val intent = Intent(applicationContext, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            if (roomId != null) putExtra("roomId", roomId)
        }
        val pending = PendingIntent.getActivity(
            applicationContext, (roomId ?: title).hashCode(), intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(applicationContext, channelId)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("📅 $title")
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        manager.notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), notification)
        return Result.success()
    }
}

private fun scheduleEventReminder(
    context: Context, roomId: String, event: GroupEventItem
) {
    val workName = "event-reminder-$roomId-${event.id}"
    val fireAt = event.startsAtMs - event.reminderMins * 60000L
    val delay = fireAt - System.currentTimeMillis()
    if (event.reminderMins <= 0L || delay <= 0L || event.cancelled) {
        WorkManager.getInstance(context).cancelUniqueWork(workName)
        return
    }
    val body = buildString {
        append(formatEventWhenNative(event.startsAtMs))
        if (event.place.isNotBlank()) append(" · ${event.place}")
    }
    val request = OneTimeWorkRequestBuilder<EventReminderWorker>()
        .setInitialDelay(delay, TimeUnit.MILLISECONDS)
        .setInputData(
            Data.Builder()
                .putString("title", event.title)
                .putString("body", body)
                .putString("roomId", roomId)
                .build()
        )
        .build()
    WorkManager.getInstance(context).enqueueUniqueWork(
        workName, ExistingWorkPolicy.REPLACE, request
    )
}

@Composable
fun GroupEventsDialog(
    roomId: String,
    roomTitle: String,
    me: UserProfile,
    canModerate: Boolean,
    onClose: () -> Unit,
    onAnnounce: (String) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var events by remember(roomId) { mutableStateOf<List<GroupEventItem>>(emptyList()) }
    var error by remember(roomId) { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var showForm by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<GroupEventItem?>(null) }
    var title by remember { mutableStateOf("") }
    var place by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var startsAtMs by remember { mutableStateOf(0L) }
    var reminderMins by remember { mutableStateOf(60L) }
    var busy by remember { mutableStateOf(false) }
    val myName = Logic.safePublicName(me.displayName, me.username)

    DisposableEffect(roomId) {
        val reg = FirebaseFirestore.getInstance().collection("rooms")
            .document(roomId).collection("events")
            .orderBy("startsAtMs")
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    error = (err.message ?: "Events load ആയില്ല.") +
                        " (Firestore rules publish ചെയ്ത ശേഷം മാത്രം events work ചെയ്യും.)"
                } else if (snap != null) {
                    error = null
                    events = snap.documents.map { doc ->
                        @Suppress("UNCHECKED_CAST")
                        val rsvps = (doc.get("rsvps") as? Map<String, Any?>)
                            ?.mapValues { it.value?.toString() ?: "" } ?: emptyMap()
                        @Suppress("UNCHECKED_CAST")
                        val names = (doc.get("rsvpNames") as? Map<String, Any?>)
                            ?.mapValues { it.value?.toString() ?: "" } ?: emptyMap()
                        GroupEventItem(
                            id = doc.id,
                            title = doc.getString("title") ?: "",
                            description = doc.getString("description") ?: "",
                            place = doc.getString("place") ?: "",
                            startsAtMs = doc.getLong("startsAtMs") ?: 0L,
                            endsAtMs = doc.getLong("endsAtMs") ?: 0L,
                            reminderMins = doc.getLong("reminderMins") ?: 0L,
                            createdBy = doc.getString("createdBy") ?: "",
                            createdByName = doc.getString("createdByName") ?: "",
                            cancelled = doc.getBoolean("cancelled") ?: false,
                            rsvps = rsvps,
                            rsvpNames = names
                        )
                    }
                }
            }
        onDispose { reg.remove() }
    }

    fun eventsRef() = FirebaseFirestore.getInstance().collection("rooms")
        .document(roomId).collection("events")

    fun resetForm() {
        editing = null; title = ""; place = ""; description = ""
        startsAtMs = 0L; reminderMins = 60L; showForm = false
    }

    fun pickDateTime() {
        val cal = Calendar.getInstance().apply {
            timeInMillis = if (startsAtMs > 0L) startsAtMs
            else System.currentTimeMillis() + 3600000L
        }
        DatePickerDialog(
            context,
            { _, year, month, day ->
                TimePickerDialog(
                    context,
                    { _, hour, minute ->
                        cal.set(year, month, day, hour, minute, 0)
                        cal.set(Calendar.MILLISECOND, 0)
                        startsAtMs = cal.timeInMillis
                    },
                    cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE), false
                ).show()
            },
            cal.get(Calendar.YEAR), cal.get(Calendar.MONTH),
            cal.get(Calendar.DAY_OF_MONTH)
        ).show()
    }

    fun saveEvent() {
        val cleanTitle = title.trim().take(120)
        when {
            cleanTitle.isBlank() -> error = "Event-ന് പേര് വേണം."
            startsAtMs <= 0L -> error = "സമയം തിരഞ്ഞെടുക്കൂ."
            editing == null && startsAtMs < System.currentTimeMillis() - 60000L ->
                error = "സമയം കഴിഞ്ഞുപോയി — ഭാവിയിലെ സമയം തിരഞ്ഞെടുക്കൂ."
            busy -> Unit
            else -> {
                busy = true
                scope.launch {
                    runCatching {
                        val fields = mapOf<String, Any>(
                            "title" to cleanTitle,
                            "description" to description.trim().take(500),
                            "place" to place.trim().take(200),
                            "startsAtMs" to startsAtMs,
                            "endsAtMs" to (editing?.endsAtMs ?: 0L),
                            "reminderMins" to reminderMins,
                            "updatedAt" to FieldValue.serverTimestamp()
                        )
                        val target = editing
                        if (target != null) {
                            eventsRef().document(target.id).update(fields).await()
                            scheduleEventReminder(
                                context, roomId,
                                target.copy(
                                    title = cleanTitle, place = place.trim(),
                                    startsAtMs = startsAtMs,
                                    reminderMins = reminderMins
                                )
                            )
                            note = "Event update ചെയ്തു."
                        } else {
                            val doc = eventsRef().add(
                                fields + mapOf<String, Any>(
                                    "createdBy" to me.uid,
                                    "createdByName" to myName.take(80),
                                    "cancelled" to false,
                                    "rsvps" to mapOf(me.uid to "going"),
                                    "rsvpNames" to mapOf(me.uid to myName.take(80)),
                                    "createdAt" to FieldValue.serverTimestamp()
                                )
                            ).await()
                            scheduleEventReminder(
                                context, roomId,
                                GroupEventItem(
                                    id = doc.id, title = cleanTitle,
                                    place = place.trim(), startsAtMs = startsAtMs,
                                    reminderMins = reminderMins, createdBy = me.uid
                                )
                            )
                            note = "Event ഉണ്ടാക്കി. അംഗങ്ങൾക്ക് RSVP ചെയ്യാം."
                            onAnnounce(
                                buildString {
                                    append("📅 Event: $cleanTitle\n")
                                    append("🕐 ${formatEventWhenNative(startsAtMs)}")
                                    if (place.isNotBlank()) {
                                        append("\n📍 ${place.trim().take(200)}")
                                    }
                                    if (description.isNotBlank()) {
                                        append("\n${description.trim().take(500)}")
                                    }
                                    append(
                                        "\nGroup-ൽ 📅 Events തുറന്ന് " +
                                            "Going / Maybe / Can't RSVP ചെയ്യൂ."
                                    )
                                }
                            )
                        }
                        resetForm()
                    }.onFailure { error = it.message ?: "Event save ആയില്ല." }
                    busy = false
                }
            }
        }
    }

    fun rsvp(event: GroupEventItem, value: String) {
        scope.launch {
            runCatching {
                eventsRef().document(event.id).update(
                    mapOf<String, Any>(
                        "rsvps.${me.uid}" to value,
                        "rsvpNames.${me.uid}" to myName.take(80),
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                ).await()
                if (value == "going" || value == "maybe") {
                    scheduleEventReminder(context, roomId, event)
                } else {
                    WorkManager.getInstance(context)
                        .cancelUniqueWork("event-reminder-$roomId-${event.id}")
                }
                note = when (value) {
                    "going" -> "Going എന്ന് mark ചെയ്തു."
                    "maybe" -> "Maybe എന്ന് mark ചെയ്തു."
                    else -> "Can't എന്ന് mark ചെയ്തു."
                }
            }.onFailure { error = it.message ?: "RSVP save ആയില്ല." }
        }
    }

    val now = System.currentTimeMillis()
    val upcoming = events.filter { !it.cancelled && it.startsAtMs >= now - 2 * 3600000L }
    val past = events.filter { it.cancelled || it.startsAtMs < now - 2 * 3600000L }
        .takeLast(5).reversed()

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("📅 Events · പരിപാടികൾ") },
        text = {
            Column(
                Modifier
                    .fillMaxWidth()
                    .heightIn(max = 560.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    roomTitle, style = MaterialTheme.typography.bodySmall,
                    color = RockMuted
                )
                error?.let {
                    Text(it, color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall)
                }
                note?.let {
                    Text(it, color = RockMuted,
                        style = MaterialTheme.typography.bodySmall)
                }
                if (!showForm) {
                    Button(
                        onClick = {
                            showForm = true
                            if (startsAtMs <= 0L) {
                                startsAtMs = System.currentTimeMillis() + 3600000L
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Event ഉണ്ടാക്കൂ · Create event") }
                } else {
                    Text(
                        if (editing != null) "Event edit ചെയ്യൂ" else "പുതിയ event",
                        fontWeight = FontWeight.Bold
                    )
                    OutlinedTextField(
                        title, { title = it }, label = { Text("പേര് · Title") },
                        modifier = Modifier.fillMaxWidth(), singleLine = true
                    )
                    OutlinedButton(
                        onClick = { pickDateTime() },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            if (startsAtMs > 0L) "🕐 ${formatEventWhenNative(startsAtMs)}"
                            else "സമയം തിരഞ്ഞെടുക്കൂ · Pick date & time"
                        )
                    }
                    OutlinedTextField(
                        place, { place = it }, label = { Text("സ്ഥലം · Place") },
                        modifier = Modifier.fillMaxWidth(), singleLine = true
                    )
                    OutlinedTextField(
                        description, { description = it },
                        label = { Text("വിവരണം · Description") },
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text("Reminder", style = MaterialTheme.typography.bodySmall)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(0L to "ഇല്ല", 15L to "15m", 60L to "1h", 1440L to "1d")
                            .forEach { (mins, label) ->
                                OutlinedButton(onClick = { reminderMins = mins }) {
                                    Text(if (reminderMins == mins) "✅ $label" else label)
                                }
                            }
                    }
                    Text(
                        "Reminder notification ആയി കിട്ടും (notification permission വേണം).",
                        style = MaterialTheme.typography.bodySmall, color = RockMuted
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { saveEvent() }, enabled = !busy) {
                            Text(if (editing != null) "Update" else "Event ഉണ്ടാക്കൂ")
                        }
                        TextButton(onClick = { resetForm() }) { Text("വേണ്ട") }
                    }
                }
                if (upcoming.isEmpty() && error == null) {
                    Text(
                        "ഇനി വരാനുള്ള events ഇല്ല.",
                        style = MaterialTheme.typography.bodySmall, color = RockMuted
                    )
                }
                (upcoming + past).forEach { event ->
                    val going = event.rsvps.filterValues { it == "going" }.keys
                    val maybe = event.rsvps.filterValues { it == "maybe" }.keys
                    val no = event.rsvps.filterValues { it == "no" }.keys
                    fun names(uids: Set<String>) = uids.joinToString(", ") { uid ->
                        if (uid == me.uid) "You" else event.rsvpNames[uid] ?: "Member"
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            "📅 ${event.title}" +
                                if (event.cancelled) " · Cancelled" else "",
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            "🕐 ${formatEventWhenNative(event.startsAtMs)}",
                            style = MaterialTheme.typography.bodySmall
                        )
                        if (event.place.isNotBlank()) {
                            Text("📍 ${event.place}",
                                style = MaterialTheme.typography.bodySmall)
                        }
                        if (event.description.isNotBlank()) {
                            Text(event.description,
                                style = MaterialTheme.typography.bodySmall)
                        }
                        Text(
                            "ഉണ്ടാക്കിയത്: " +
                                if (event.createdBy == me.uid) "You"
                                else event.createdByName.ifBlank { "Member" },
                            style = MaterialTheme.typography.bodySmall, color = RockMuted
                        )
                        Text("✅ Going (${going.size})" +
                            if (going.isNotEmpty()) ": ${names(going)}" else "",
                            style = MaterialTheme.typography.bodySmall)
                        Text("🤔 Maybe (${maybe.size})" +
                            if (maybe.isNotEmpty()) ": ${names(maybe)}" else "",
                            style = MaterialTheme.typography.bodySmall)
                        Text("❌ Can't (${no.size})" +
                            if (no.isNotEmpty()) ": ${names(no)}" else "",
                            style = MaterialTheme.typography.bodySmall)
                        if (!event.cancelled) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf(
                                    "going" to "✅ Going",
                                    "maybe" to "🤔 Maybe",
                                    "no" to "❌ Can't"
                                ).forEach { (value, label) ->
                                    OutlinedButton(onClick = { rsvp(event, value) }) {
                                        Text(
                                            if (event.rsvps[me.uid] == value) {
                                                "● $label"
                                            } else label
                                        )
                                    }
                                }
                            }
                        }
                        if (event.createdBy == me.uid || canModerate) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                if (!event.cancelled) {
                                    TextButton(onClick = {
                                        editing = event; title = event.title
                                        place = event.place
                                        description = event.description
                                        startsAtMs = event.startsAtMs
                                        reminderMins = event.reminderMins
                                        showForm = true
                                    }) { Text("Edit") }
                                    TextButton(onClick = {
                                        scope.launch {
                                            runCatching {
                                                eventsRef().document(event.id).update(
                                                    "cancelled", true,
                                                    "updatedAt",
                                                    FieldValue.serverTimestamp()
                                                ).await()
                                                WorkManager.getInstance(context)
                                                    .cancelUniqueWork(
                                                        "event-reminder-$roomId-${event.id}"
                                                    )
                                                note = "Event cancel ചെയ്തു."
                                            }.onFailure {
                                                error = it.message ?: "Cancel ആയില്ല."
                                            }
                                        }
                                    }) { Text("Cancel event") }
                                }
                                TextButton(onClick = {
                                    scope.launch {
                                        runCatching {
                                            eventsRef().document(event.id)
                                                .delete().await()
                                            WorkManager.getInstance(context)
                                                .cancelUniqueWork(
                                                    "event-reminder-$roomId-${event.id}"
                                                )
                                            note = "Event delete ചെയ്തു."
                                        }.onFailure {
                                            error = it.message ?: "Delete ആയില്ല."
                                        }
                                    }
                                }) { Text("Delete") }
                            }
                        }
                    }
                    Spacer(Modifier.height(2.dp))
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onClose) { Text("അടയ്ക്കൂ · Close") }
        }
    )
}
