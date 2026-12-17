package bot.tafs.app.views

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.Text
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.kiff.SettingSheet
import bot.tafs.app.model.Words

/**
 * A switch's ⓘ (docs/android-app.md, "A switch's ⓘ sheet"): drawn only with a sheet tafs cloud serves whole ([SettingSheet.read]),
 * named for a screen reader by the sheet's title, and opening it: the title, then each section's heading and text, in tafs cloud's
 * words, and Done. The app adds none of its own; a switch with no sheet has no ⓘ.
 */
@Composable
internal fun SheetInfo(sheet: SettingSheet?, tag: String, modifier: Modifier = Modifier) {
  if (sheet == null) return
  var open by rememberSaveable(sheet.title) { mutableStateOf(false) }
  Icon(
    painterResource(bot.tafs.app.R.drawable.ic_info), contentDescription = sheet.title, tint = Theme.dim,
    modifier = modifier.size(44.dp).tapping { open = true }.padding(12.dp).testTag(tag),
  )
  if (open) SettingSheetDialog(sheet) { open = false }
}

/** The sheet itself: its title, then its sections, each a heading and its text, scrolled when long; Done closes it. */
@Composable
internal fun SettingSheetDialog(sheet: SettingSheet, onDone: () -> Unit) {
  bot.tafs.app.drive.DriveAlert(
    onDismissRequest = onDone,
    containerColor = Theme.panel,
    title = { Text(sheet.title, style = scaled(18, FontWeight.SemiBold, Theme.ink)) },
    text = {
      Column(Modifier.verticalScroll(rememberScrollState()).testTag(SETTING_SHEET), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        sheet.sections.forEach { section ->
          Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(section.heading, style = scaled(14, FontWeight.SemiBold, Theme.ink))
            Text(section.text, style = scaled(14, color = Theme.soft))
          }
        }
      }
    },
    confirmButton = { TextButton(onDone) { Text(Words.Common.done, color = Theme.amberText) } },
  )
}

/** Test tags: the open sheet, and each switch's ⓘ. */
const val SETTING_SHEET = "setting-sheet"
const val SHEET_PROVEN_SENDERS = "sheet-proven-senders"
const val SHEET_REPLIES = "sheet-replies"
const val SHEET_PAIR = "sheet-pair"
const val SHEET_PAUSE = "sheet-pause"
const val SHEET_HALT = "sheet-halt"
