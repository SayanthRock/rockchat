package com.sayanthrock.rockchat.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val RockBlue = Color(0xFF2E7CF6)
private val DarkColors = darkColorScheme(
    primary = RockBlue,
    background = Color(0xFF0B0F14),
    surface = Color(0xFF141B24),
    onBackground = Color(0xFFE8EEF5),
    onSurface = Color(0xFFE8EEF5)
)
private val LightColors = lightColorScheme(
    primary = RockBlue,
    background = Color(0xFFF6F8FB),
    surface = Color.White
)

@Composable
fun RockChatTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) DarkColors else LightColors,
        content = content
    )
}
