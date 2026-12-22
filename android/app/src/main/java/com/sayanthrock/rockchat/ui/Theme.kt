package com.sayanthrock.rockchat.ui

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

// Website പോലെ premium dark theme എപ്പോഴും.
private val DarkColors = darkColorScheme(
    primary = Color(0xFF2E7CF6),
    onPrimary = Color.White,
    primaryContainer = Color(0xFF1D4ED8),
    onPrimaryContainer = Color.White,
    secondary = Color(0xFF7C4DFF),
    background = Color(0xFF0B1220),
    onBackground = Color(0xFFE8EEF5),
    surface = Color(0xFF111A2B),
    onSurface = Color(0xFFE8EEF5),
    surfaceVariant = Color(0xFF1B2942),
    onSurfaceVariant = Color(0xFFC7D3E4),
    outline = Color(0xFF33465F)
)

@Composable
fun RockChatTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = DarkColors,
        shapes = Shapes(
            small = RoundedCornerShape(14.dp),
            medium = RoundedCornerShape(20.dp),
            large = RoundedCornerShape(28.dp)
        ),
        content = content
    )
}
