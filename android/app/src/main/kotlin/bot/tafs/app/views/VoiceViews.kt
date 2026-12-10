package bot.tafs.app.views

import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.foundation.background
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.heightIn
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.style.TextDecoration
import bot.tafs.app.design.LocalMascotMotion
import bot.tafs.app.design.Mascot
import bot.tafs.app.design.MascotState
import bot.tafs.app.design.MascotTiming
import bot.tafs.app.model.TafState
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
import bot.tafs.app.design.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.testTag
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

/** Talk's tag, for the tests. */
const val TALK_BUTTON = "voice-talk"

/**
 * Talk on a taf's chat, never Coach's (the voice design, F as refined on 6 Dec): the 56 dp mascot, cut out over a soft round surface
 * that reads in both themes, with a visible "Talk" under it, since the box's mic stays dictation. Its face is the taf's state
 * ([talkFace]), moved as tafs cloud's `look.mascot_motion` says. TalkBack reads it as one button, "Talk to {taf}".
 */
@Composable
fun TalkButton(tafName: String?, face: MascotState, enabled: Boolean, onTalk: () -> Unit, modifier: Modifier = Modifier) {
  val label = tafName?.let { Words.Voice.Bubble.label(it) } ?: Words.Voice.Bubble.talk
  Column(
    modifier
      .testTag(TALK_BUTTON)
      .tapping(enabled = enabled, onClick = onTalk)
      // One button for TalkBack, "Talk to {taf}": the mascot and the word under it aren't read on their own.
      .clearAndSetSemantics { contentDescription = label; role = Role.Button; if (!enabled) disabled() },
    horizontalAlignment = Alignment.CenterHorizontally,
  ) {
    Box(
      Modifier.size(MascotTiming.BUTTON_FRAME.dp)
        .shadow(6.dp, CircleShape, ambientColor = Theme.ink.copy(alpha = 0.12f), spotColor = Theme.ink.copy(alpha = 0.12f))
        .clip(CircleShape).background(Theme.panel).border(BorderStroke(1.dp, Theme.line), CircleShape),
      contentAlignment = Alignment.Center,
    ) {
      Mascot(face, motion = LocalMascotMotion.current)
    }
    Spacer(Modifier.height(3.dp))
    Text(Words.Voice.Bubble.talk, style = scaled(11, FontWeight.SemiBold, Theme.ink))
  }
}

/** Talk's face for a taf in [state], as tafs cloud names it: Working while it runs, Needs you while it waits, else Idle. */
fun talkFace(state: TafState?): MascotState = bot.tafs.app.design.mascotFace(state)

/**
 * Whether a result just arrived in the chat (the mascot's Success): a run the chat showed working or waiting ([before], by id) is
 * now done with something to show. A run first seen already done isn't one: nothing says it arrived while the chat was open.
 */
fun resultArrived(before: Map<String, bot.tafs.app.kiff.RunResult.State>, now: List<bot.tafs.app.kiff.RunResult>): Boolean = now.any {
  !it.empty && it.state == bot.tafs.app.kiff.RunResult.State.done &&
    before[it.id].let { was -> was == bot.tafs.app.kiff.RunResult.State.working || was == bot.tafs.app.kiff.RunResult.State.waiting }
}

/**
 * The runs a taf's chat has shown, by id, for Talk's Success: [read] says whether a result arrived since the last read. The chat
 * going out of sight ([stopped]) forgets them, so a run that finished while the app was away doesn't bounce Talk on return: the
 * first read back only sets what's shown.
 */
class RunsSeen {
  private var seen = emptyMap<String, bot.tafs.app.kiff.RunResult.State>()

  fun read(now: List<bot.tafs.app.kiff.RunResult>): Boolean {
    val arrived = resultArrived(seen, now)
    seen = now.associate { it.id to it.state }
    return arrived
  }

  fun stopped() {
    seen = emptyMap()
  }
}

/** The call's own colours: dark in either theme, as the design draws it (Theme's dark values). */
private object CallLook {
  val ground = Color(0xFF141311)
  val ink = Color(0xFFF2EFE9)
  val soft = Color(0xFFA8A49C)
  val panel = Color(0xFF1F1E1B)
  val end = Color(0xFFDB1F25)
}

/** The call's status line, About voice, its one button and the disclosure, for the tests. */
const val CALL_STATUS = "voice-call-status"
const val CALL_NOTE = "voice-call-note"

/**
 * The voice's note as the mockup draws it (design/voice-f-mockup, redrawn 8 Dec): its label first, upright and in the words'
 * colour, then the note in italic. The label says what the note is: the voice's own, never sent to the taf, so nobody reads it as
 * the taf's answer or as what they said.
 */
internal fun noteLine(note: String): AnnotatedString = buildAnnotatedString {
  withStyle(SpanStyle(fontWeight = FontWeight.SemiBold, color = CallLook.ink)) { append(Words.Voice.Call.noteLabel) }
  append(" ")
  withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { append(note) }
}
const val CALL_ABOUT = "voice-call-about"
const val CALL_END = "voice-call-end"
const val CALL_DISCLOSURE = "voice-call-disclosure"

/**
 * A call with a taf, full screen and dark in either theme: the taf's name, the mascot Calling (a tap on it is the stop), what the
 * relay says it's doing right under it, then the words as heard and the voice's note. Under those, small, the start's minutes
 * line (the plan's included minutes left this month, or with none left the credits a minute; never `day_left_seconds`, the day's
 * safety cap) and tafs cloud's language line. About voice opens the voice's disclosure, tafs cloud's consent A words, over the call.
 * One End call ends it and goes back to the chat, where the results are, and so does Back. Once the call is over its screen says
 * so, and why, with Chat to go back. A call never runs unseen: when the app leaves the screen (home, another app, the screen off),
 * it ends.
 */
@Composable
fun VoiceCallScreen(ui: VoiceUi, tafName: String?, onStop: () -> Unit, onEnd: () -> Unit, onClose: () -> Unit) {
  val call = ui.call ?: return
  val over = call.phase == VoiceCallState.Phase.Ended || call.phase == VoiceCallState.Phase.MicRefused
  var about by remember { mutableStateOf(false) }
  DriveDialog(
    onDismissRequest = { if (about) about = false else if (over) onClose() else onEnd() },
    properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
  ) {
    Box(Modifier.fillMaxSize().background(CallLook.ground)) {
      Column(
        Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
      ) {
        Text(tafName.orEmpty(), style = scaled(24, FontWeight.Bold, CallLook.ink, display = true), textAlign = TextAlign.Center)
        Spacer(Modifier.weight(1f))
        // A tap on the mascot is the stop; TalkBack names it, and reads what the call is doing as its state.
        val doing = stateWords(call)
        Box(
          Modifier.tapping(enabled = !over, onClickLabel = Words.Chat.stop, onClick = onStop)
            .semantics { if (!over) { contentDescription = Words.Chat.stop; stateDescription = doing } },
          contentAlignment = Alignment.Center,
        ) {
          Mascot(
            if (over) MascotState.Idle else MascotState.Calling,
            frame = MascotTiming.CALL_FRAME.dp, face = MascotTiming.CALL_FACE.dp, motion = LocalMascotMotion.current,
          )
        }
        Spacer(Modifier.height(16.dp))
        Text(stateWords(call), style = scaled(18, FontWeight.SemiBold, CallLook.ink), textAlign = TextAlign.Center, modifier = Modifier.testTag(CALL_STATUS))
        if (call.heard.isNotBlank()) {
          Spacer(Modifier.height(8.dp))
          Text(call.heard, style = scaled(16, color = CallLook.ink), textAlign = TextAlign.Center)
        }
        if (call.note.isNotBlank()) {
          Spacer(Modifier.height(6.dp))
          Text(noteLine(call.note), style = scaled(15, color = CallLook.soft), textAlign = TextAlign.Center, modifier = Modifier.testTag(CALL_NOTE))
        }
        minutesLine(call)?.takeIf { !over }?.let {
          Spacer(Modifier.height(12.dp))
          Text(it, style = scaled(12, color = CallLook.soft), textAlign = TextAlign.Center)
        }
        // tafs cloud's line where a call in the app's language may go badly, as it is (docs/voice.md).
        call.languageLine?.takeIf { !over }?.let {
          Spacer(Modifier.height(6.dp))
          Text(it, style = scaled(12, color = CallLook.soft), textAlign = TextAlign.Center, modifier = Modifier.testTag("voice-language-line"))
        }
        Spacer(Modifier.weight(1f))
        Text(
          Words.Voice.Call.about,
          style = scaled(15, color = CallLook.ink).copy(textDecoration = TextDecoration.Underline),
          modifier = Modifier.tapping { about = true }.padding(12.dp).testTag(CALL_ABOUT),
        )
        Spacer(Modifier.height(12.dp))
        Box(
          Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(RoundedCornerShape(26.dp)).background(CallLook.end)
            .tapping(onClick = if (over) onClose else onEnd).testTag(CALL_END),
          contentAlignment = Alignment.Center,
        ) {
          Text(if (over) Words.Voice.Call.chat else Words.Voice.Call.endCall, style = scaled(17, FontWeight.SemiBold, Color.White))
        }
      }
      if (about) VoiceAbout(ui) { about = false }
    }
  }
}

/** About voice, over the call: tafs cloud's consent A words (its title and body, as given), or the app's short line before they're read. */
@Composable
private fun VoiceAbout(ui: VoiceUi, onClose: () -> Unit) {
  // Consent A's words only where they can be drawn whole (their hash checked), as the sheet draws them; else the app's line.
  val words = ui.read?.takeIf { it.drawable }?.words
  // A tap on the dim area closes it; taps on the panel stay there. Neither is a button for TalkBack: Close is.
  Box(
    Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.5f)).pointerInput(Unit) { detectTapGestures { onClose() } },
    contentAlignment = Alignment.BottomCenter,
  ) {
    Column(
      Modifier.fillMaxWidth().clip(RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp)).background(CallLook.panel)
        .pointerInput(Unit) { detectTapGestures { } }.navigationBarsPadding().verticalScroll(rememberScrollState()).padding(20.dp).testTag(CALL_DISCLOSURE),
      verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      words?.title?.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(20, FontWeight.Bold, CallLook.ink, display = true)) }
      Text(words?.body?.takeIf { it.isNotBlank() } ?: Words.Voice.Call.line, style = scaled(15, color = CallLook.soft))
      Box(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(24.dp)).border(BorderStroke(1.dp, CallLook.soft), RoundedCornerShape(24.dp))
          .tapping(onClick = onClose),
        contentAlignment = Alignment.Center,
      ) {
        Text(Words.Common.close, style = scaled(16, FontWeight.SemiBold, CallLook.ink))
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
