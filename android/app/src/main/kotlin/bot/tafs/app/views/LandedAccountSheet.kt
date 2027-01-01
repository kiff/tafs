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
import bot.tafs.app.kiff.LandedView
import bot.tafs.app.model.Words

/** The tag on the landed account's sheet ([LandedAccountSheet]). */
internal const val LANDED_ACCOUNT = "landed-account"

/**
 * A sign-in planque holds after the vendor's page, before its fingerprint: the account it landed on, by its name where planque
 * has one and else by the id or login it binds; whether it's live or in test mode, as planque read it ("none" for an app without
 * modes says nothing); and each connection a yes brings back onto it, by its taf's name in planque's order. Every line is the
 * shared words', never the app's own. **Yes, use this account** goes on to the fingerprint, whose yes signs exactly what's drawn;
 * **Not this account** ends it, nothing sent.
 */
@Composable
fun LandedAccountSheet(app: String, view: LandedView, onAnswer: (Boolean) -> Unit) {
  DriveAlert(
    onDismissRequest = { onAnswer(false) },
    modifier = Modifier.testTag(LANDED_ACCOUNT),
    title = { Text(Words.Connect.landedSignedInAs(app, landedAccountName(view)), style = scaled(18, FontWeight.Bold, Theme.ink)) },
    text = { LandedLines(view) },
    confirmButton = { TextButton(onClick = { onAnswer(true) }) { Text(Words.Connect.landedYes) } },
    dismissButton = { TextButton(onClick = { onAnswer(false) }) { Text(Words.Connect.landedNotThis) } },
  )
}

/**
 * What a yes over a landed account signs, under its title: the mode's line, then each connection it brings back onto that account,
 * by its taf's name in planque's order. Drawn by the phone's own sheet and by a computer's ask alike.
 */
@Composable
fun LandedLines(view: LandedView) {
  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    landedModeLine(view.mode)?.let { Text(it, style = scaled(14, FontWeight.SemiBold, Theme.ink)) }
    Text(Words.Connect.landedBringsBack, style = scaled(14, color = Theme.ink))
    view.list.forEach { move ->
      Text("• " + move.taf.ifBlank { Words.Connect.freshNoTaf }, style = scaled(14, FontWeight.SemiBold, Theme.ink))
    }
  }
}

/** The account as the sheet names it: its name where planque has one, else the id or login the yes binds. */
internal fun landedAccountName(view: LandedView): String =
  view.accountName?.takeIf { it.isNotBlank() } ?: view.vendorAccount.orEmpty()

/**
 * The mode's line: live or test in the shared words; none for an app without modes ("none"); and for "unread", or a mode this app
 * doesn't know, that it couldn't be read, never taken as test.
 */
internal fun landedModeLine(mode: String): String? = when (mode) {
  "live" -> Words.Connect.landedModeLive
  "test" -> Words.Connect.landedModeTest
  "none" -> null
  else -> Words.Connect.landedModeUnread
}
