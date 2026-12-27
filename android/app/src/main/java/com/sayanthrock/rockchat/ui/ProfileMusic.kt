package com.sayanthrock.rockchat.ui

import android.content.Context
import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.sayanthrock.rockchat.data.FirestoreChunkUpload
import com.sayanthrock.rockchat.data.Logic
import com.sayanthrock.rockchat.data.ProfileMusic
import com.sayanthrock.rockchat.data.UserProfile
import com.sayanthrock.rockchat.data.UserRepository
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Profile music (native): owner picks a copyright-safe song — Jamendo
 * Creative Commons via the website's /api/music/search, or their own
 * uploaded audio after confirming rights — and selects their favourite
 * part (start/end seconds). Profile visitors tap Play and hear only that
 * part, looping. Same Firestore field as web: users/{uid}.profileMusic.
 */

private fun fmtSec(sec: Int): String = "${sec / 60}:${(sec % 60).toString().padStart(2, '0')}"

/** Resolve a stream URL to something MediaPlayer can open: https directly,
 *  firestore-upload:{id} by downloading chunks to a cache file. */
private suspend fun resolveAudioSource(context: Context, url: String): String {
    if (!url.startsWith("firestore-upload:")) return url
    val id = url.removePrefix("firestore-upload:")
    val cache = File(context.cacheDir, "profile-music-$id.audio")
    if (cache.exists() && cache.length() > 0) return cache.absolutePath
    val db = FirebaseFirestore.getInstance()
    val meta = db.collection("uploads").document(id).get().await()
    val count = (meta.getLong("chunkCount") ?: 0L).toInt()
    require(count > 0) { "Upload not found" }
    val snap = db.collection("uploads").document(id).collection("chunks")
        .orderBy("index").get().await()
    require(snap.size() == count) { "Upload is incomplete" }
    val joined = snap.documents.joinToString("") { it.getString("data") ?: "" }
    val bytes = Base64.decode(joined, Base64.DEFAULT)
    withContext(Dispatchers.IO) { cache.writeBytes(bytes) }
    return cache.absolutePath
}

@Composable
fun ProfileMusicPlayer(music: ProfileMusic) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var player by remember(music.streamUrl) { mutableStateOf<MediaPlayer?>(null) }
    var playing by remember(music.streamUrl) { mutableStateOf(false) }
    var error by remember(music.streamUrl) { mutableStateOf(false) }

    DisposableEffect(music.streamUrl) {
        onDispose { player?.release(); player = null }
    }

    Card(
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Button(onClick = {
                scope.launch {
                    try {
                        if (playing) {
                            player?.pause(); playing = false; return@launch
                        }
                        error = false
                        val mp = player ?: MediaPlayer().apply {
                            setDataSource(resolveAudioSource(context, music.streamUrl))
                            withContext(Dispatchers.IO) { prepare() }
                        }.also { player = it }
                        val posSec = mp.currentPosition / 1000
                        if (posSec < music.startSec || posSec >= music.endSec) {
                            mp.seekTo(music.startSec * 1000)
                        }
                        mp.start(); playing = true
                        // Loop only the favourite part.
                        while (playing && player === mp) {
                            delay(250)
                            if (mp.currentPosition >= music.endSec * 1000) {
                                mp.seekTo(music.startSec * 1000)
                            }
                        }
                    } catch (e: Exception) {
                        playing = false; error = true
                    }
                }
            }) { Text(if (playing) "⏸ Pause" else "▶ Play") }
            Column(Modifier.weight(1f)) {
                Text(
                    "🎵 ${music.title} · ${music.artist}",
                    fontWeight = FontWeight.Bold, fontSize = 14.sp
                )
                Text(
                    "ഇഷ്ട ഭാഗം ${fmtSec(music.startSec)}–${fmtSec(music.endSec)}" +
                        if (music.source == "jamendo") " · Jamendo (Creative Commons)" else "",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
                if (error) Text(
                    "Play ചെയ്യാൻ പറ്റിയില്ല / Could not play.",
                    color = RockMuted, style = MaterialTheme.typography.bodySmall
                )
            }
        }
    }
}

private data class MusicTrack(
    val title: String, val artist: String, val streamUrl: String,
    val pageUrl: String, val duration: Int
)

private suspend fun searchJamendo(query: String): Pair<Boolean, List<MusicTrack>> {
    val token = FirebaseAuth.getInstance().currentUser
        ?.getIdToken(false)?.await()?.token
        ?: throw IllegalStateException("Login വേണം / Sign in first.")
    val q = URLEncoder.encode(query.trim().take(80), "UTF-8")
    val body = withContext(Dispatchers.IO) {
        val conn = URL("https://rockchat-app.vercel.app/api/music/search?q=$q")
            .openConnection() as HttpURLConnection
        conn.setRequestProperty("Authorization", "Bearer $token")
        conn.connectTimeout = 15000; conn.readTimeout = 20000
        val stream = if (conn.responseCode in 200..299) conn.inputStream
            else conn.errorStream
        stream.bufferedReader().use { it.readText() }
    }
    val json = JSONObject(body)
    if (json.optBoolean("configured", true) == false) return false to emptyList()
    val arr = json.optJSONArray("tracks") ?: return true to emptyList()
    val tracks = mutableListOf<MusicTrack>()
    for (i in 0 until arr.length()) {
        val t = arr.optJSONObject(i) ?: continue
        val stream = t.optString("streamUrl")
        if (stream.isBlank()) continue
        tracks += MusicTrack(
            title = t.optString("title", "Song"),
            artist = t.optString("artist", "Jamendo artist"),
            streamUrl = stream,
            pageUrl = t.optString("pageUrl"),
            duration = t.optInt("duration", 0)
        )
    }
    return true to tracks
}

@Composable
fun ProfileMusicCard(profile: UserProfile) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repo = remember { UserRepository(FirebaseFirestore.getInstance()) }
    var query by remember { mutableStateOf("") }
    var tracks by remember { mutableStateOf<List<MusicTrack>>(emptyList()) }
    var configured by remember { mutableStateOf<Boolean?>(null) }
    var picked by remember { mutableStateOf<ProfileMusic?>(null) }
    var duration by remember { mutableStateOf(0) }
    var start by remember { mutableStateOf(0f) }
    var end by remember { mutableStateOf(30f) }
    var rights by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<String?>(null) }

    fun pick(music: ProfileMusic, dur: Int) {
        picked = music; duration = dur
        val (s, e) = Logic.clampProfileMusicTrim(0, 30, dur)
        start = s.toFloat(); end = e.toFloat(); note = null
    }

    val audioPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        if (!rights) {
            note = "ആദ്യം അവകാശം ഉറപ്പാക്കുന്ന box tick ചെയ്യൂ / Tick the rights box first."
            return@rememberLauncherForActivityResult
        }
        busy = true; note = null
        scope.launch {
            try {
                val dur = withContext(Dispatchers.IO) {
                    runCatching {
                        val r = MediaMetadataRetriever()
                        r.setDataSource(context, uri)
                        val ms = r.extractMetadata(
                            MediaMetadataRetriever.METADATA_KEY_DURATION
                        )?.toLongOrNull() ?: 0L
                        r.release(); (ms / 1000).toInt()
                    }.getOrDefault(0)
                }
                val result = FirestoreChunkUpload.uploadUri(
                    context, profile.uid, uri, "profile"
                ) { }
                pick(
                    ProfileMusic(
                        title = result.name.substringBeforeLast('.')
                            .ifBlank { "My audio" },
                        artist = profile.displayName.ifBlank { "ROCK CHAT user" },
                        streamUrl = result.url, pageUrl = "",
                        startSec = 0, endSec = 30, source = "own"
                    ), dur
                )
            } catch (e: Exception) {
                note = e.message ?: "Audio upload failed."
            } finally { busy = false }
        }
    }

    Card(
        shape = RoundedCornerShape(24.dp),
        colors = CardDefaults.cardColors(containerColor = RockCard),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            Modifier.padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text("🎵 Profile music · പ്രൊഫൈൽ പാട്ട്",
                fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(
                "ഇഷ്ട പാട്ടിന്റെ ഇഷ്ട ഭാഗം profile-ൽ വെക്കാം. Free Creative " +
                    "Commons പാട്ടുകളോ അവകാശമുള്ള സ്വന്തം audio-യോ മാത്രം.",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
            val current = profile.profileMusic
            if (current != null && picked == null) {
                ProfileMusicPlayer(current)
                OutlinedButton(
                    enabled = !busy,
                    onClick = {
                        busy = true
                        scope.launch {
                            repo.setProfileMusic(profile.uid, null).fold(
                                onSuccess = { note = "Profile music നീക്കി / Removed." },
                                onFailure = { note = it.message ?: "Remove failed." }
                            )
                            busy = false
                        }
                    }
                ) { Text("Profile music നീക്കൂ · Remove") }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = rights, onCheckedChange = { rights = it })
                Text(
                    "സ്വന്തം audio upload ചെയ്യുമ്പോൾ: ഈ audio ഉപയോഗിക്കാൻ " +
                        "എനിക്ക് അവകാശമുണ്ട്.",
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.weight(1f)
                )
            }
            OutlinedButton(
                enabled = !busy,
                onClick = { audioPicker.launch(arrayOf("audio/*")) }
            ) { Text("എന്റെ audio upload ചെയ്യൂ · Upload my audio (free, 5 MB)") }

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedTextField(
                    query, { query = it },
                    label = { Text("പാട്ട് search / Search songs") },
                    modifier = Modifier.weight(1f), singleLine = true,
                    shape = RoundedCornerShape(18.dp)
                )
                Button(enabled = !busy, onClick = {
                    busy = true; note = null
                    scope.launch {
                        try {
                            val (ok, found) = searchJamendo(query)
                            configured = ok; tracks = found
                            if (ok && found.isEmpty()) {
                                note = "പാട്ട് കിട്ടിയില്ല — വേറെ പേര് try ചെയ്യൂ."
                            }
                        } catch (e: Exception) {
                            note = e.message ?: "Music search failed."
                        } finally { busy = false }
                    }
                }) { Text("Search") }
            }
            if (configured == false) Text(
                "Free music search setup ചെയ്തിട്ടില്ല (JAMENDO_CLIENT_ID " +
                    "Vercel env-ൽ വേണം). സ്വന്തം audio upload ചെയ്യാം.",
                color = RockMuted, style = MaterialTheme.typography.bodySmall
            )
            tracks.take(10).forEach { t ->
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(t.title, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Text(
                            t.artist + if (t.duration > 0)
                                " · ${fmtSec(t.duration)}" else "",
                            color = RockMuted,
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    OutlinedButton(onClick = {
                        pick(
                            ProfileMusic(
                                t.title, t.artist, t.streamUrl, t.pageUrl,
                                0, 30, "jamendo"
                            ), t.duration
                        )
                    }) { Text("Use") }
                }
            }

            val p = picked
            if (p != null) {
                val maxSec = if (duration > 0) duration else 600
                val (trimStart, trimEnd) = Logic.clampProfileMusicTrim(
                    start.toInt(), end.toInt(), duration
                )
                Text("🎵 ${p.title} · ${p.artist}", fontWeight = FontWeight.Bold)
                Text("തുടക്കം / Start: ${fmtSec(trimStart)}")
                Slider(
                    value = start,
                    onValueChange = { start = it },
                    valueRange = 0f..maxOf(1, maxSec - 3).toFloat()
                )
                Text("അവസാനം / End: ${fmtSec(trimEnd)} (${trimEnd - trimStart}s)")
                Slider(
                    value = end,
                    onValueChange = { end = it },
                    valueRange = 3f..maxSec.toFloat()
                )
                ProfileMusicPlayer(
                    p.copy(startSec = trimStart, endSec = trimEnd)
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(enabled = !busy, onClick = {
                        busy = true
                        scope.launch {
                            repo.setProfileMusic(
                                profile.uid,
                                p.copy(startSec = trimStart, endSec = trimEnd)
                            ).fold(
                                onSuccess = {
                                    picked = null
                                    note = "Profile music set ചെയ്തു / Saved."
                                },
                                onFailure = {
                                    note = it.message ?: "Save failed."
                                }
                            )
                            busy = false
                        }
                    }) { Text("Save profile music") }
                    OutlinedButton(enabled = !busy, onClick = { picked = null }) {
                        Text("Cancel")
                    }
                }
            }
            if (note != null) Text(
                note!!, color = RockMuted,
                style = MaterialTheme.typography.bodySmall
            )
            Spacer(Modifier.height(2.dp))
        }
    }
}
