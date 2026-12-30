package bot.tafs.app.views

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.drive.DriveAlert
import bot.tafs.app.kiff.FreshMove
import bot.tafs.app.model.Words

/** The tag on a fresh sign-in's sheet ([FreshSignInSheet]). */
internal const val FRESH_SIGN_IN = "fresh-sign-in"

/**
 * A new sign-in that brings back more than the connection tapped, before its fingerprint: each connection planque would move with
 * it, by its taf's name in planque's order ("A connection no taf uses" for one with none), and that the account signed in to can't
 * be compared with the one before. **Sign in again** goes on to the fingerprint, whose yes signs exactly this list; **Not now**
 * ends it, nothing sent.
 */
@Composable
fun FreshSignInSheet(moves: List<FreshMove>, onAnswer: (Boolean) -> Unit) {
  DriveAlert(
    onDismissRequest = { onAnswer(false) },
    modifier = Modifier.testTag(FRESH_SIGN_IN),
    title = { Text(Words.Connect.signInAgain, style = scaled(18, FontWeight.Bold, Theme.ink)) },
    text = { Column(verticalArrangement = Arrangement.spacedBy(6.dp)) { FreshMovesLines(moves) } },
    confirmButton = { TextButton(onClick = { onAnswer(true) }) { Text(Words.Connect.signInAgain) } },
    dismissButton = { TextButton(onClick = { onAnswer(false) }) { Text(Words.Common.notNow) } },
  )
}

/**
 * What a new sign-in brings back, in planque's order: each connection by its taf's name ("A connection no taf uses" for one with
 * none), and that the account signed in to can't be compared with the one before. On the phone's own sheet and on a computer's ask.
 */
@Composable
fun FreshMovesLines(moves: List<FreshMove>) {
  Text(Words.Connect.freshBringsBack, style = scaled(14, color = Theme.ink))
  moves.forEach { move ->
    Text("• " + move.taf.ifBlank { Words.Connect.freshNoTaf }, style = scaled(14, FontWeight.SemiBold, Theme.ink))
  }
  Text(Words.Connect.freshNotCompared, style = scaled(13, color = Theme.soft))
}
