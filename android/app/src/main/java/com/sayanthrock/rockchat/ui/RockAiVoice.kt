package com.sayanthrock.rockchat.ui

/**
 * ROCK AI voice choice (native).
 *
 * Default is the free server Malayalam voice — a natural Malayalam girl
 * voice, the same on every phone, served by the website's existing
 * `/api/ai/tts` route (internet needed, only the reply text is sent).
 * Device voices are the real Android TextToSpeech voices installed on
 * this phone; the picker lists them by their real name. Nothing is
 * pitch-shifted to fake a girl voice.
 */
object RockAiVoice {
    const val SERVER_ML_GIRL = "server-ml-girl"
    const val DEVICE_AUTO = "device-auto"
    const val PREFS = "rock_ai_voice"
    const val KEY_CHOICE = "voice_choice"
    const val KEY_REPLY = "voice_reply"
    const val TTS_URL = "https://rockchat-app.vercel.app/api/ai/tts"
    const val SAMPLE_ML = "ഹലോ, ഞാൻ ROCK AI ആണ്. ഈ ശബ്ദം എങ്ങനെയുണ്ട്?"

    private val femaleHint = Regex(
        "sobhana|meera|female|woman|girl|veena|priya|ananya|kavya|aria|jenny|zira|sonia|nila|thara|anjali",
        RegexOption.IGNORE_CASE
    )
    private val maleHint = Regex(
        "midhun|arjun|male|\\bman\\b|david|george|ravi",
        RegexOption.IGNORE_CASE
    )

    /** Higher is better: Malayalam first, girl voice first, natural first. */
    fun scoreVoice(name: String, languageTag: String, quality: Int = 0, network: Boolean = false): Int {
        val lang = languageTag.lowercase().replace('_', '-')
        var score = when {
            lang == "ml-in" -> 40
            lang.startsWith("ml") -> 28
            lang == "en-in" -> 10
            lang.startsWith("en") -> 4
            else -> 0
        }
        if (femaleHint.containsMatchIn(name)) score += 18
        if (maleHint.containsMatchIn(name)) score -= 18
        if (Regex("natural|neural|premium|enhanced", RegexOption.IGNORE_CASE).containsMatchIn(name)) score += 6
        if (Regex("google|microsoft", RegexOption.IGNORE_CASE).containsMatchIn(name)) score += 3
        // Android Voice.quality: 100 very low .. 500 very high.
        score += (quality / 100).coerceIn(0, 5)
        if (network) score += 1
        return score
    }

    fun hasMalayalamScript(text: String): Boolean =
        text.any { it in '\u0D00'..'\u0D7F' }

    /** Strip markdown/emoji so the voice reads a clean reply. */
    fun cleanForSpeech(text: String): String = text
        .replace(Regex("[*_#>`~]"), "")
        .replace(Regex("[\\uD83C-\\uDBFF][\\uDC00-\\uDFFF]"), "")
        .replace(Regex("\\s+"), " ")
        .trim()
        .take(1200)
}
