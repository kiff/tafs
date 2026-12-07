package bot.tafs.app.views

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.testTag
import bot.tafs.app.design.inScreenDirection
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import bot.tafs.app.app.VoiceUi
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.drive.DriveDialog
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.kiff.VoiceConsentRead
import bot.tafs.app.model.Words

/**
 * Consent A (docs/voice.md): tafs cloud's words, drawn only whole and only when their hash is the hash of what's drawn
 * ([VoiceConsentRead.drawable]). Allow sends the yes for that version and hash; Not now sends nothing.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VoiceConsentSheet(read: VoiceConsentRead, busy: Boolean, error: String?, onAllow: () -> Unit, onNotNow: () -> Unit) {
  if (!read.drawable) return
  DriveSheet(
    onDismissRequest = onNotNow,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    Column(
      Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      Text(read.words.title, style = scaled(22, FontWeight.Bold, Theme.ink, display = true))
      Text(read.words.body, style = scaled(15, color = Theme.soft))
      error?.let { Text(it, style = scaled(13, color = Theme.no)) }
      PrimaryButton(read.words.allow, onAllow, Modifier.fillMaxWidth(), enabled = !busy)
      OutlineButton(read.words.notNow, onNotNow, Modifier.fillMaxWidth(), color = Theme.dim, enabled = !busy)
    }
  }
}

/** The Talk bubble beside the box on a taf's chat, never Coach's: a call with the taf. */
@Composable
fun TalkButton(tafName: String?, onTalk: () -> Unit) {
  Box(
    Modifier
      .height(40.dp)
      .clip(RoundedCornerShape(20.dp))
      .background(Theme.amber.copy(alpha = 0.16f))
      .tapping(onClick = onTalk)
      .semantics { contentDescription = tafName?.let { Words.Voice.Bubble.label(it) } ?: Words.Voice.Bubble.talk }
      .padding(horizontal = 14.dp),
    contentAlignment = Alignment.Center,
  ) {
    Text(Words.Voice.Bubble.talk, style = scaled(15, FontWeight.SemiBold, Theme.amberText))
  }
}

/**
 * A call with a taf, full screen: the taf's name, the line on where the voice goes, what the relay says it's doing, and the words
 * as heard. Tapping the middle is the stop; End hangs up; Chat ends the call and goes back to the chat, where the results are. Once
 * the call is over its screen says so, and why, and closes. The minutes line is the start's: the plan's included minutes left this
 * month, or, with none left, the credits a minute; never the start's `day_left_seconds`, the day's safety cap.
 */
@Composable
fun VoiceCallScreen(ui: VoiceUi, tafName: String?, onStop: () -> Unit, onHangUp: () -> Unit, onChat: () -> Unit, onClose: () -> Unit) {
  val call = ui.call ?: return
  val over = call.phase == VoiceCallState.Phase.Ended || call.phase == VoiceCallState.Phase.MicRefused
  DriveDialog(
    onDismissRequest = { if (over) onClose() else onHangUp() },
    properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
  ) {
    Column(
      Modifier.fillMaxSize().background(Theme.background).statusBarsPadding().navigationBarsPadding().padding(24.dp),
      horizontalAlignment = Alignment.CenterHorizontally,
    ) {
      Text(tafName.orEmpty(), style = scaled(24, FontWeight.Bold, Theme.ink, display = true), textAlign = TextAlign.Center)
      Spacer(Modifier.height(6.dp))
      Text(Words.Voice.Call.line, style = scaled(12, color = Theme.dim), textAlign = TextAlign.Center)
      minutesLine(call)?.takeIf { !over }?.let {
        Spacer(Modifier.height(6.dp))
        Text(it, style = scaled(13, color = Theme.soft), textAlign = TextAlign.Center)
      }
      // tafs cloud's line where a call in the app's language may go badly, as it is (docs/voice.md).
      call.languageLine?.takeIf { !over }?.let {
        Spacer(Modifier.height(10.dp))
        Text(it, style = scaled(14, color = Theme.amberText).inScreenDirection(), textAlign = TextAlign.Center, modifier = Modifier.testTag("voice-language-line"))
      }
      Spacer(Modifier.weight(1f))
      Box(
        Modifier.size(160.dp).clip(CircleShape).background(Theme.amber.copy(alpha = if (call.state == "speaking") 0.32f else 0.16f))
          .tapping(enabled = !over, onClick = onStop),
        contentAlignment = Alignment.Center,
      ) {
        Text(stateWords(call), style = scaled(17, FontWeight.SemiBold, Theme.amberText), textAlign = TextAlign.Center, modifier = Modifier.padding(16.dp))
      }
      Spacer(Modifier.height(20.dp))
      if (call.heard.isNotBlank()) Text(call.heard, style = scaled(17, color = Theme.ink), textAlign = TextAlign.Center)
      if (call.note.isNotBlank()) Text(call.note, style = scaled(14, color = Theme.soft), textAlign = TextAlign.Center)
      Spacer(Modifier.weight(1f))
      if (over) {
        PrimaryButton(Words.Voice.Call.chat, onClose, Modifier.fillMaxWidth())
      } else {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
          OutlineButton(Words.Voice.Call.chat, onChat, Modifier.weight(1f), color = Theme.ink)
          OutlineButton(Words.Voice.Call.end, onHangUp, Modifier.weight(1f).semantics { contentDescription = Words.Voice.Call.endCall }, color = Theme.no)
        }
      }
    }
  }
}

/** What the call is doing, in the app's words for the relay's state; an ended call says so, and a refused microphone why. */
private fun stateWords(call: VoiceCallState): String = when (call.phase) {
  VoiceCallState.Phase.Connecting -> Words.Voice.Call.connecting
  VoiceCallState.Phase.Ended -> endedWords(call.ended)
  VoiceCallState.Phase.MicRefused -> Words.Voice.Call.micRefused
  VoiceCallState.Phase.Open -> when (call.state) {
    "listening" -> Words.Voice.Call.listening
    "speaking" -> Words.Voice.Call.speaking
    else -> Words.Voice.Call.thinking
  }
}

/**
 * The call's minutes, from the start: the included minutes left this month while a whole one is left (rounded down, never up),
 * else the credits a minute when tafs cloud says what a minute costs; nothing from a tafs cloud from before them.
 */
internal fun minutesLine(call: VoiceCallState): String? {
  val included = call.includedSecondsLeft
  val perMinute = call.creditsPerMinute
  return when {
    included != null && included >= 60 -> Words.Voice.Call.minutesLeft((included / 60).toString())
    perMinute != null && perMinute > 0 -> Words.Voice.Call.usesCredits(perMinute.toString())
    else -> null
  }
}

/** Why the call ended, in the app's words for the relay's reason; any other reason is the plain "The call ended." */
internal fun endedWords(reason: String): String = when (reason) {
  "credits" -> Words.Voice.Call.endedCredits
  "time" -> Words.Voice.Call.endedLimit
  "day" -> Words.Voice.minutesOut
  else -> Words.Voice.Call.ended
}
