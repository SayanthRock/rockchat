package com.sayanthrock.rockchat.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.sayanthrock.rockchat.data.UserProfile
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext

/**
 * Loads an image with no extra dependency: plain https URLs directly, and
 * "firestore-upload:{id}" (the shared free-upload scheme) by reading the
 * chunks back from Firestore, exactly like the website does.
 */
@Composable
fun RemoteImage(url: String, modifier: Modifier = Modifier) {
    val bitmap by produceState<Bitmap?>(initialValue = null, url) {
        value = withContext(Dispatchers.IO) { runCatching { loadBitmap(url) }.getOrNull() }
    }
    val bmp = bitmap
    if (bmp != null) {
        Image(
            bmp.asImageBitmap(), contentDescription = null,
            modifier = modifier, contentScale = ContentScale.Crop
        )
    } else {
        Box(
            modifier.background(RockCard),
            contentAlignment = Alignment.Center
        ) { Text("📷", fontSize = 28.sp) }
    }
}

private suspend fun loadBitmap(url: String): Bitmap? {
    val bytes: ByteArray = if (url.startsWith("firestore-upload:")) {
        val id = url.removePrefix("firestore-upload:")
        val db = FirebaseFirestore.getInstance()
        val meta = db.collection("uploads").document(id).get().await()
        val count = (meta.getLong("chunkCount") ?: 0L).toInt()
        if (count <= 0) return null
        val snap = db.collection("uploads").document(id).collection("chunks")
            .orderBy("index").get().await()
        if (snap.size() != count) return null
        val joined = snap.documents.joinToString("") { it.getString("data") ?: "" }
        Base64.decode(joined, Base64.DEFAULT)
    } else {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 15000
        conn.readTimeout = 30000
        conn.inputStream.use { it.readBytes() }
    }
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
}

fun inviteLink(me: UserProfile): String {
    // Web resolves ?invite= as a username only; a UID there finds nobody,
    // so without a username share the plain app link (same as web).
    val who = me.username.trim()
    return if (who.isBlank()) "https://rockchat-app.vercel.app/"
    else "https://rockchat-app.vercel.app/?invite=$who"
}

/**
 * Invite a friend: real link with username, copy, Android share sheet, and
 * direct WhatsApp/Telegram/SMS/Email intents only when that app is present.
 * No QR library is bundled, so link + copy is the honest fallback.
 */
@Composable
fun InviteCard(me: UserProfile) {
    val context = LocalContext.current
    var note by remember { mutableStateOf<String?>(null) }
    val link = inviteLink(me)
    val message = "ROCK CHAT-ൽ എന്നോടൊപ്പം ചേരൂ! $link"

    fun sendIntent(intent: Intent) {
        try {
            context.startActivity(intent)
        } catch (e: Exception) {
            note = "ആ app തുറക്കാൻ പറ്റിയില്ല / Could not open that app. Share ഉപയോഗിക്കൂ."
        }
    }
    fun appIntent(pkg: String): Intent? {
        if (context.packageManager.getLaunchIntentForPackage(pkg) == null) return null
        return Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            setPackage(pkg)
            putExtra(Intent.EXTRA_TEXT, message)
        }
    }
    val whatsApp = remember { appIntent("com.whatsapp") }
    val telegram = remember { appIntent("org.telegram.messenger") }
    val sms = remember {
        Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:")).apply {
            putExtra("sms_body", message)
        }.takeIf { it.resolveActivity(context.packageManager) != null }
    }
    val email = remember {
        Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:")).apply {
            putExtra(Intent.EXTRA_SUBJECT, "ROCK CHAT invite")
            putExtra(Intent.EXTRA_TEXT, message)
        }.takeIf { it.resolveActivity(context.packageManager) != null }
    }

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("സുഹൃത്തിനെ ക്ഷണിക്കൂ ✉️", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(
                "നിങ്ങളുടെ invite link അയച്ചാൽ സുഹൃത്തിന് ROCK CHAT-ൽ ചേരാം.",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
            Text(link, color = RockAccent, style = MaterialTheme.typography.bodyMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = {
                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE)
                        as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText("ROCK CHAT invite", link))
                    note = "Link copy ആയി ✅"
                }, shape = RoundedCornerShape(14.dp)) { Text("Copy") }
                OutlinedButton(onClick = {
                    val share = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_TEXT, message)
                    }
                    sendIntent(Intent.createChooser(share, "Invite share ചെയ്യൂ"))
                }, shape = RoundedCornerShape(14.dp)) { Text("Share") }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (whatsApp != null) {
                    OutlinedButton(onClick = { sendIntent(whatsApp) },
                        shape = RoundedCornerShape(14.dp)) { Text("WhatsApp") }
                }
                if (telegram != null) {
                    OutlinedButton(onClick = { sendIntent(telegram) },
                        shape = RoundedCornerShape(14.dp)) { Text("Telegram") }
                }
                if (sms != null) {
                    OutlinedButton(onClick = { sendIntent(sms) },
                        shape = RoundedCornerShape(14.dp)) { Text("SMS") }
                }
                if (email != null) {
                    OutlinedButton(onClick = { sendIntent(email) },
                        shape = RoundedCornerShape(14.dp)) { Text("Email") }
                }
            }
            note?.let { Text(it, color = RockMuted, style = MaterialTheme.typography.bodySmall) }
        }
    }
}

private data class LinkedDevice(
    val id: String, val label: String, val platform: String,
    val lastActiveMillis: Long, val isThis: Boolean
)

/**
 * Linked devices: registers this Android phone under
 * users/{uid}/devices/{stable local id} and lists/unlinks the owner's own
 * records. Honest limits: unlinking only removes the record (it re-adds on
 * next login/open of this screen) and does not force sign-out anywhere.
 * Until the web phase publishes the devices Firestore rules, reads/writes
 * fail gracefully with a plain note instead of crashing.
 */
@Composable
fun LinkedDevicesSection(me: UserProfile) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var devices by remember { mutableStateOf<List<LinkedDevice>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }

    val thisId = remember {
        val prefs = context.getSharedPreferences("rockchat_devices", Context.MODE_PRIVATE)
        prefs.getString("device_id", null) ?: UUID.randomUUID().toString().also {
            prefs.edit().putString("device_id", it).apply()
        }
    }

    fun refresh() {
        scope.launch {
            try {
                val db = FirebaseFirestore.getInstance()
                val col = db.collection("users").document(me.uid).collection("devices")
                val mine = col.document(thisId)
                val existing = mine.get().await()
                val data = mutableMapOf<String, Any>(
                    "label" to "${Build.MANUFACTURER} ${Build.MODEL}".trim(),
                    "platform" to "Android ${Build.VERSION.RELEASE}",
                    "lastActiveAt" to FieldValue.serverTimestamp()
                )
                if (!existing.exists()) data["createdAt"] = FieldValue.serverTimestamp()
                mine.set(data, SetOptions.merge()).await()
                val snap = col.get().await()
                devices = snap.documents.map { d ->
                    LinkedDevice(
                        d.id,
                        d.getString("label") ?: "Device",
                        d.getString("platform") ?: "",
                        d.getTimestamp("lastActiveAt")?.toDate()?.time ?: 0L,
                        d.id == thisId
                    )
                }.sortedByDescending { it.lastActiveMillis }
                error = null
            } catch (e: Exception) {
                error = "Linked devices ഇപ്പോൾ ലഭ്യമല്ല — പുതിയ rules publish ആയാൽ " +
                    "work ആകും. (${e.message ?: "permission denied"})"
            }
        }
    }

    LaunchedEffect(me.uid) { refresh() }

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Linked devices 📱", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(
                "Unlink ചെയ്താൽ record മാത്രം പോകും; ആ phone-ൽ വീണ്ടും login/open " +
                    "ചെയ്യുമ്പോൾ തിരികെ വരും. Force sign-out അല്ല.",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
            error?.let { Text(it, color = RockMuted) }
            note?.let { Text(it, color = RockAccent) }
            devices.forEach { d ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            d.label + if (d.isThis) " (ഈ phone)" else "",
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            listOf(d.platform,
                                if (d.lastActiveMillis > 0)
                                    "Last active ${formatTime(d.lastActiveMillis)}" else "")
                                .filter { it.isNotBlank() }.joinToString(" • "),
                            color = RockMuted, style = MaterialTheme.typography.bodySmall
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    TextButton(onClick = {
                        scope.launch {
                            try {
                                FirebaseFirestore.getInstance()
                                    .collection("users").document(me.uid)
                                    .collection("devices").document(d.id)
                                    .delete().await()
                                note = "Unlink ആയി."
                                refresh()
                            } catch (e: Exception) {
                                error = "Unlink പറ്റിയില്ല: ${e.message ?: "permission denied"}"
                            }
                        }
                    }) { Text("Unlink") }
                }
            }
            if (devices.isEmpty() && error == null) {
                Text("Devices load ചെയ്യുന്നു…", color = RockMuted)
            }
        }
    }
    Spacer(Modifier.height(4.dp))
}
