package bot.tafs.app.views

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.model.Words

const val ALERTS_INTRO = "alerts-intro"
const val ALERTS_INTRO_ON = "alerts-intro.on"
const val ALERTS_INTRO_NOT_NOW = "alerts-intro.not-now"

/**
 * What alerts are for, before Android's own prompt (app 1.2, approved by the owner with the plans and the checklist): why a taf
 * needs to reach the person, three things alerts bring (a yes needed now, the watch, a stuck job), no marketing, then Turn on
 * alerts or Not now, and that the phone asks next. Shown only while Android hasn't been asked yet; Turn on alerts goes on to the
 * same steps as Settings' switch.
 */
@Composable
internal fun AlertsIntro(onTurnOn: () -> Unit, onNotNow: () -> Unit, busy: Boolean = false, modifier: Modifier = Modifier) {
  Column(
    modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 24.dp).testTag(ALERTS_INTRO),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    Text(Words.AlertsIntro.title, style = scaled(24, FontWeight.Bold, Theme.ink))
    Text(Words.AlertsIntro.lead, style = scaled(15, color = Theme.soft))
    Reason(Words.AlertsIntro.rightAway, Words.AlertsIntro.rightAwayBody)
    Reason(Words.AlertsIntro.watch, Words.AlertsIntro.watchBody)
    Reason(Words.AlertsIntro.stuck, Words.AlertsIntro.stuckBody)
    Text(Words.AlertsIntro.noAds, style = scaled(13, color = Theme.dim))
    PrimaryButton(Words.NeedsYou.turnAlerts, onTurnOn, enabled = !busy, modifier = Modifier.fillMaxWidth().testTag(ALERTS_INTRO_ON))
    OutlineButton(Words.Common.notNow, onNotNow, modifier = Modifier.fillMaxWidth().testTag(ALERTS_INTRO_NOT_NOW))
    Text(Words.AlertsIntro.phoneAsks, style = scaled(12, color = Theme.dim))
  }
}

@Composable
private fun Reason(title: String, body: String) {
  Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
    Text(title, style = scaled(16, FontWeight.SemiBold, Theme.ink))
    Text(body, style = scaled(14, color = Theme.soft))
  }
}

/** The alerts screen as a sheet over Home, from "Get tafs ready"'s alerts step: closing it is Not now. */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
internal fun AlertsIntroSheet(busy: Boolean, onTurnOn: () -> Unit, onNotNow: () -> Unit) {
  bot.tafs.app.drive.DriveSheet(
    onDismissRequest = onNotNow,
    sheetState = androidx.compose.material3.rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    AlertsIntro(onTurnOn = onTurnOn, onNotNow = onNotNow, busy = busy, modifier = Modifier.navigationBarsPadding())
  }
}
