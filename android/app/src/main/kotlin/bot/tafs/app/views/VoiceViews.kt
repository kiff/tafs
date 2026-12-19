package bot.tafs.app.views

import bot.tafs.app.R
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.Icon
import androidx.compose.runtime.produceState
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.foundation.background
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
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
import bot.tafs.app.kiff.RelayEvent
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
 * that reads in both themes, with a visible "Talk" under it, since the box's mic stays dictation. Its face is always the Calling
 * still, floating slowly as tafs cloud's `look.mascot_motion` says, with no rings and no Success bounce (`design/voice-f-mockup`,
 * Talk floats over the chat). It floats over the chat ([TafChatScreen]), never in a band of its own.
 * TalkBack reads it as one button, "Talk to {taf}".
 */
@Composable
fun TalkButton(tafName: String?, enabled: Boolean, onTalk: () -> Unit, modifier: Modifier = Modifier) {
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
      Mascot(MascotState.Calling, motion = LocalMascotMotion.current, effects = false)
    }
    Spacer(Modifier.height(3.dp))
    Text(Words.Voice.Bubble.talk, style = scaled(11, FontWeight.SemiBold, Theme.ink))
  }
}

/** The call's own colours: dark in either theme, as the design draws it (Theme's dark values). */
private object CallLook {
  val ground = Color(0xFF141311)
  val ink = Color(0xFFF2EFE9)
  val soft = Color(0xFFA8A49C)
  val panel = Color(0xFF1F1E1B)
  val end = Color(0xFFDB1F25)
  /** The one accent, as everywhere: here the credits-low dot. */
  val amber = Color(0xFFFF8A1F)
}

/** The call's status line, About voice, its one button and the disclosure, for the tests. */
const val CALL_STATUS = "voice-call-status"
const val CALL_UNMUTE = "voice-call-unmute"
const val CALL_SCREEN_MUTE = "voice-call-screen-mute"
const val CALL_AUDIO = "voice-call-audio"
const val CALL_ONLY_OUTPUT = "voice-call-only-output"
const val CALL_OUTPUTS = "voice-call-outputs"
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
const val CALL_SMALL = "voice-call-small"
const val CALL_BAR = "voice-call-bar"
const val CALL_BAR_END = "voice-call-bar-end"
const val CALL_MUTE = "voice-call-mute"
const val CALL_KEEP_GOING = "voice-call-keep-going"
const val CALL_REMINDERS_OFF = "voice-call-reminders-off"
const val CALL_LOW_CREDIT = "voice-call-low-credit"

/**
 * The call made small (the voice F mockup's "During the call, made small"): a bar over its taf's chat with the Calling mascot, the
 * status as on the call screen (or Muted), the call's time, Mute and End call. A tap on the bar opens the full call screen; TalkBack
 * names it "Open the call with {taf}". Mute is a mic in a dark circle; muted, a struck-through mic in a light one, named Unmute.
 */
@Composable
fun VoiceCallBar(ui: VoiceUi, tafName: String?, onOpen: () -> Unit, onMute: (Boolean) -> Unit, onEnd: () -> Unit, now: () -> Long = System::currentTimeMillis) {
  val call = ui.call ?: return
  if (!ui.small) return
  val opened = ui.openedAt
  val seconds by produceState(0L, opened) {
    while (true) {
      value = opened?.let { ((now() - it) / 1000).coerceAtLeast(0) } ?: 0
      kotlinx.coroutines.delay(1000)
    }
  }
  Row(
    Modifier.fillMaxWidth().background(CallLook.ground).padding(horizontal = 12.dp, vertical = 8.dp).testTag(CALL_BAR),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    val open = Words.Voice.Call.barLabel(tafName.orEmpty())
    val status = when {
      call.nudging && call.phase == VoiceCallState.Phase.Open -> Words.Voice.Call.stillThere
      ui.muted -> Words.Voice.Call.muted
      else -> stateWords(call)
    }
    val low = lowCreditLeft(call.lowCredit, now)
    Row(
      // One button for TalkBack, "Open the call with {taf}", with the call's status as its state.
      Modifier.weight(1f).tapping(onClickLabel = open, onClick = onOpen).clearAndSetSemantics { contentDescription = open; stateDescription = status; role = Role.Button },
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
      Mascot(MascotState.Calling, frame = 36.dp, face = 30.dp, motion = LocalMascotMotion.current, effects = false)
      Column {
        Text(status, style = scaled(14, FontWeight.SemiBold, CallLook.ink))
        // Credits low: the line, in ink beside an amber dot, in place of the time (the bar's two lines).
        if (low != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          Box(Modifier.size(8.dp).clip(CircleShape).background(CallLook.amber))
          Text(lowCreditLine(low, null, bar = true), style = scaled(12, color = CallLook.ink), modifier = Modifier.testTag(CALL_LOW_CREDIT))
        } else Text(callTime(seconds), style = scaled(12, color = CallLook.soft))
      }
    }
    val muteName = if (ui.muted) Words.Voice.Call.unmute else Words.Voice.Call.mute
    Box(
      Modifier.size(40.dp).clip(CircleShape).background(if (ui.muted) CallLook.ink else CallLook.panel)
        .tapping(onClickLabel = muteName) { onMute(!ui.muted) }
        .clearAndSetSemantics { contentDescription = muteName; role = Role.Button }.testTag(CALL_MUTE),
      contentAlignment = Alignment.Center,
    ) {
      Icon(painterResource(if (ui.muted) R.drawable.ic_mic_off else R.drawable.ic_mic), contentDescription = null, tint = if (ui.muted) CallLook.ground else CallLook.ink, modifier = Modifier.size(18.dp))
    }
    Box(
      Modifier.heightIn(min = 40.dp).clip(RoundedCornerShape(20.dp)).background(CallLook.end).tapping(onClick = onEnd).padding(horizontal = 16.dp).testTag(CALL_BAR_END),
      contentAlignment = Alignment.Center,
    ) {
      Text(Words.Voice.Call.endCall, style = scaled(14, FontWeight.SemiBold, Color.White))
    }
  }
}

/** The call's time on the bar, minutes and seconds ("0:42"), in the screen's digits. */
internal fun callTime(seconds: Long): String =
  java.text.NumberFormat.getIntegerInstance().format(seconds / 60) + ":" + java.text.DecimalFormat("00").format(seconds % 60)

/**
 * A call with a taf, full screen and dark in either theme: the taf's name, the mascot Calling (a tap on it is the stop), what the
 * relay says it's doing right under it, then the words as heard and the voice's note. Under those, small, the start's minutes
 * line (the plan's included minutes left this month, or with none left the credits a minute; never `day_left_seconds`, the day's
 * safety cap) and tafs cloud's language line. About voice opens the voice's disclosure, tafs cloud's consent A words, over the call.
 * One End call ends it and goes back to the chat, where the results are. The chevron at the top, and Back, make the call small
 * ([onSmall], the call bar over the chat), and never end it. Once the call is over its screen says so, and why, with Chat to go
 * back. A call never runs unseen: when the app leaves the screen (home, another app, the screen off), it ends.
 */
@Composable
fun VoiceCallScreen(
  ui: VoiceUi, tafName: String?, onStop: () -> Unit, onEnd: () -> Unit, onClose: () -> Unit, onSmall: () -> Unit, onMute: (Boolean) -> Unit = {},
  onKeepGoing: () -> Unit = {}, onRemindersOff: () -> Unit = {}, now: () -> Long = System::currentTimeMillis,
  onReadOutputs: () -> Unit = {}, onOutput: (Int) -> Unit = {},
) {
  val call = ui.call ?: return
  // Made small: the bar over the chat stands in for the screen ([VoiceCallBar]).
  if (ui.small) return
  val over = call.phase == VoiceCallState.Phase.Ended || call.phase == VoiceCallState.Phase.MicRefused
  var about by remember { mutableStateOf(false) }
  // Audio's list of outputs, over the call; and the one-output line under the buttons, for a few seconds.
  var listing by remember { mutableStateOf(false) }
  var aloneShown by remember { mutableStateOf(false) }
  LaunchedEffect(aloneShown) {
    if (aloneShown) {
      kotlinx.coroutines.delay(4000)
      aloneShown = false
    }
  }
  // The outputs read as the screen shows, as the iPhone's does on appearing; a device joining or leaving reads them again.
  LaunchedEffect(over) { if (!over) onReadOutputs() }
  DriveDialog(
    onDismissRequest = { if (about) about = false else if (listing) listing = false else if (over) onClose() else onSmall() },
    properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
  ) {
    Box(Modifier.fillMaxSize().background(CallLook.ground)) {
      Column(
        Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
      ) {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
          // Make the call small, at the start side of the taf's name (the voice F mockup). TalkBack names it with its words
          // (`voice.call.minimize`), as a button.
          if (!over) Box(
            Modifier.align(Alignment.CenterStart).size(40.dp).clip(CircleShape).background(CallLook.panel).tapping(onClick = onSmall)
              .semantics { contentDescription = Words.Voice.Call.minimize; role = Role.Button }.testTag(CALL_SMALL),
            contentAlignment = Alignment.Center,
          ) {
            Icon(painterResource(R.drawable.ic_chevron_down), contentDescription = null, tint = CallLook.ink, modifier = Modifier.size(18.dp))
          }
          Text(tafName.orEmpty(), style = scaled(24, FontWeight.Bold, CallLook.ink, display = true), textAlign = TextAlign.Center, modifier = Modifier.padding(horizontal = 48.dp))
        }
        Spacer(Modifier.weight(1f))
        // A tap on the mascot is the stop; TalkBack names it, and reads what the call is doing as its state.
        // Muted from the bar, the screen says so: never "Listening" while the voice hears silence.
        val nudging = call.nudging && !over
        val doing = when {
          nudging -> Words.Voice.Call.stillThere
          ui.muted && !over -> Words.Voice.Call.mutedCantHear
          else -> stateWords(call)
        }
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
        Text(doing, style = scaled(18, FontWeight.SemiBold, CallLook.ink), textAlign = TextAlign.Center, modifier = Modifier.testTag(CALL_STATUS))
        // The voice asks whether to go on, after a stretch with nothing heard: Keep going answers it, and "Don't ask again this
        // call" turns the nudges off. The relay decides when to ask and when to end; the screen only answers.
        if (nudging) {
          Spacer(Modifier.height(12.dp))
          Box(
            Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(24.dp)).background(CallLook.ink).tapping(onClick = onKeepGoing)
              .padding(horizontal = 24.dp).testTag(CALL_KEEP_GOING),
            contentAlignment = Alignment.Center,
          ) {
            Text(Words.Voice.Call.keepGoing, style = scaled(16, FontWeight.SemiBold, CallLook.ground))
          }
          Text(
            Words.Voice.Call.dontAskAgain,
            style = scaled(14, color = CallLook.ink).copy(textDecoration = TextDecoration.Underline),
            modifier = Modifier.tapping(onClick = onRemindersOff).padding(12.dp).testTag(CALL_REMINDERS_OFF),
          )
        }
        if (call.heard.isNotBlank()) {
          Spacer(Modifier.height(8.dp))
          Text(call.heard, style = scaled(16, color = CallLook.ink), textAlign = TextAlign.Center)
        }
        if (call.note.isNotBlank()) {
          Spacer(Modifier.height(6.dp))
          Text(noteLine(call.note), style = scaled(15, color = CallLook.soft), textAlign = TextAlign.Center, modifier = Modifier.testTag(CALL_NOTE))
        }
        // Credits low (the relay says so once, near the end): the line counts down and takes the minutes line's place.
        val low = lowCreditLeft(call.lowCredit, now)
        if (low != null && !over) {
          Spacer(Modifier.height(12.dp))
          Text(lowCreditLine(low, call.lowCredit?.creditsPerMinute, bar = false), style = scaled(13, color = CallLook.ink), textAlign = TextAlign.Center, modifier = Modifier.testTag(CALL_LOW_CREDIT))
        } else minutesLine(call)?.takeIf { !over }?.let {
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
        if (over) {
          Box(
            Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(RoundedCornerShape(26.dp)).background(CallLook.end)
              .tapping(onClick = onClose).testTag(CALL_END),
            contentAlignment = Alignment.Center,
          ) {
            Text(Words.Voice.Call.chat, style = scaled(17, FontWeight.SemiBold, Color.White))
          }
        } else {
          // Mute, End call and Audio (work#907's frame, as the iPhone draws it). Muted, the same button is Unmute, one state
          // with the bar's. Audio's icon and name are the output in use; its tap lists the outputs, switches the phone's
          // earpiece and loudspeaker when they're the only two, or says the one there is the only one for now.
          Row(horizontalArrangement = Arrangement.spacedBy(28.dp), verticalAlignment = Alignment.Top) {
            val muteName = if (ui.muted) Words.Voice.Call.unmute else Words.Voice.Call.mute
            CallControl(
              if (ui.muted) R.drawable.ic_mic_off else R.drawable.ic_mic, muteName,
              fill = if (ui.muted) CallLook.ink else CallLook.panel, ink = if (ui.muted) CallLook.ground else CallLook.ink,
              tag = if (ui.muted) CALL_UNMUTE else CALL_SCREEN_MUTE,
            ) { onMute(!ui.muted) }
            CallControl(R.drawable.ic_close, Words.Voice.Call.endCall, fill = CallLook.end, ink = Color.White, tag = CALL_END, onClick = onEnd)
            val output = ui.output
            val audioName = output?.let(::outputName) ?: Words.Voice.Call.audio
            CallControl(outputIcon(output), audioName, fill = CallLook.panel, ink = CallLook.ink, tag = CALL_AUDIO) {
              when (val tap = audioTap(ui.outputs, output)) {
                AudioTap.List -> listing = true
                is AudioTap.Switch -> onOutput(tap.id)
                AudioTap.Alone -> aloneShown = true
                null -> {}
              }
            }
          }
          if (aloneShown) {
            val alone = Words.Voice.Call.onlyOutputHeadphones(ui.output?.let(::outputName) ?: ui.outputs.firstOrNull()?.let(::outputName) ?: Words.Voice.Call.audio)
            Text(
              alone, style = scaled(13, color = CallLook.ink), textAlign = TextAlign.Center,
              modifier = Modifier.padding(top = 6.dp).semantics { liveRegion = androidx.compose.ui.semantics.LiveRegionMode.Polite }.testTag(CALL_ONLY_OUTPUT),
            )
          }
        }
      }
      if (listing && !over) CallOutputs(ui.outputs, ui.output, onPick = { id -> listing = false; onOutput(id) }) { listing = false }
      if (about) VoiceAbout(ui) { about = false }
    }
  }
}

/** One of the call screen's round controls: an icon in a circle, its name under it; one button for TalkBack, named so. */
@Composable
private fun CallControl(icon: Int, name: String, fill: Color, ink: Color, tag: String, onClick: () -> Unit) {
  Column(
    Modifier.testTag(tag).widthIn(max = 96.dp).tapping(onClickLabel = name, onClick = onClick)
      .clearAndSetSemantics { contentDescription = name; role = Role.Button },
    horizontalAlignment = Alignment.CenterHorizontally,
  ) {
    Box(Modifier.size(64.dp).clip(CircleShape).background(fill), contentAlignment = Alignment.Center) {
      Icon(painterResource(icon), contentDescription = null, tint = ink, modifier = Modifier.size(26.dp))
    }
    Spacer(Modifier.height(6.dp))
    Text(name, style = scaled(13, color = CallLook.ink), textAlign = TextAlign.Center, maxLines = 2)
  }
}

/**
 * An output's name: the device's own, as drawn ([bot.tafs.app.kiff.KiffMapping.visible]: no direction character, controls as
 * spaces, since a nearby device names itself), or the app's word for the phone's earpiece and loudspeaker, and for a device whose
 * name shows nothing.
 */
internal fun outputName(o: bot.tafs.app.kiff.CallOutput): String =
  o.name?.let { bot.tafs.app.kiff.KiffMapping.visible(it).trim() }?.takeIf { bot.tafs.app.kiff.KiffMapping.shows(it) } ?: when (o.kind) {
  bot.tafs.app.kiff.CallOutput.Kind.Phone -> Words.Voice.Call.outputPhone
  bot.tafs.app.kiff.CallOutput.Kind.Speaker -> Words.Voice.Call.outputSpeaker
  else -> Words.Voice.Call.audio
}

/** An output's icon by its kind: the phone, headphones, a car, or the loudspeaker for the rest (and before one is known). */
internal fun outputIcon(o: bot.tafs.app.kiff.CallOutput?): Int = when (o?.kind) {
  bot.tafs.app.kiff.CallOutput.Kind.Phone -> R.drawable.ic_item_phone
  bot.tafs.app.kiff.CallOutput.Kind.Headset -> R.drawable.ic_headphones
  bot.tafs.app.kiff.CallOutput.Kind.Car -> R.drawable.ic_item_car
  else -> R.drawable.ic_speaker
}

/** What a tap on Audio does. */
internal sealed interface AudioTap {
  /** More outputs than the phone's own two: the list, to pick one. */
  data object List : AudioTap
  /** Only the phone's earpiece and loudspeaker: switch to the other, as a phone call does. */
  data class Switch(val id: Int) : AudioTap
  /** One output: the line that it's the only one for now. */
  data object Alone : AudioTap
}

/** Audio's tap for [outputs], [current] the one in use; null when the call's audio hasn't said what's there (nothing happens). */
internal fun audioTap(outputs: kotlin.collections.List<bot.tafs.app.kiff.CallOutput>, current: bot.tafs.app.kiff.CallOutput?): AudioTap? {
  if (outputs.isEmpty()) return null
  if (outputs.size == 1) return AudioTap.Alone
  val pair = outputs.size == 2 && outputs.map { it.kind }.toSet() == setOf(bot.tafs.app.kiff.CallOutput.Kind.Phone, bot.tafs.app.kiff.CallOutput.Kind.Speaker)
  if (pair) return AudioTap.Switch(outputs.first { it.id != current?.id }.id)
  return AudioTap.List
}

/** Audio's list over the call: each output by its icon and name, the one in use marked; a tap plays the call there. */
@Composable
private fun CallOutputs(outputs: kotlin.collections.List<bot.tafs.app.kiff.CallOutput>, current: bot.tafs.app.kiff.CallOutput?, onPick: (Int) -> Unit, onClose: () -> Unit) {
  Box(
    Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.5f)).pointerInput(Unit) { detectTapGestures { onClose() } },
    contentAlignment = Alignment.BottomCenter,
  ) {
    Column(
      Modifier.fillMaxWidth().clip(RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp)).background(CallLook.panel)
        .pointerInput(Unit) { detectTapGestures { } }.navigationBarsPadding().padding(vertical = 12.dp).testTag(CALL_OUTPUTS),
    ) {
      Text(Words.Voice.Call.audio, style = scaled(17, FontWeight.SemiBold, CallLook.ink), modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp).semantics { heading() })
      outputs.forEach { o ->
        val name = outputName(o)
        val on = o.id == current?.id
        Row(
          Modifier.fillMaxWidth().heightIn(min = 52.dp).tapping(onClickLabel = name) { onPick(o.id) }
            .semantics(mergeDescendants = true) { selected = on; role = Role.RadioButton }.padding(horizontal = 24.dp),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
          Icon(painterResource(outputIcon(o)), contentDescription = null, tint = CallLook.ink, modifier = Modifier.size(22.dp))
          Text(name, style = scaled(16, if (on) FontWeight.SemiBold else FontWeight.Normal, CallLook.ink), modifier = Modifier.weight(1f))
          if (on) Box(Modifier.size(10.dp).clip(CircleShape).background(CallLook.amber))
        }
      }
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

/**
 * The seconds left on low credit, counted down from when the relay said so ([low]), or null with none said. The relay says it once,
 * so the screen counts: one tick a second, never below 0.
 */
@Composable
internal fun lowCreditLeft(low: RelayEvent.LowCredit?, now: () -> Long): Int? {
  if (low == null) return null
  val since = remember(low) { now() }
  val left by produceState(low.leftSeconds, low) {
    while (true) {
      value = (low.leftSeconds - ((now() - since) / 1000).toInt()).coerceAtLeast(0)
      kotlinx.coroutines.delay(1000)
    }
  }
  return left
}

/**
 * Credits low in words: under a minute, the last line; else the minutes left rounded down, with the credits a minute on the full
 * screen when the relay gave them ([perMinute]), and the bar's short form ([bar]).
 */
internal fun lowCreditLine(leftSeconds: Int, perMinute: Int?, bar: Boolean): String {
  if (leftSeconds < 60) return Words.Voice.Call.lowCreditLast
  // Rounded down, as the call's minutes line and the iPhone do: a warning never promises more time than is left.
  val minutes = leftSeconds / 60
  return if (bar || perMinute == null) Words.Voice.Call.lowCreditBar(minutes) else Words.Voice.Call.lowCredit(minutes, perMinute.toString())
}

/** Why the call ended, in the app's words for the relay's reason; any other reason is the plain "The call ended." */
internal fun endedWords(reason: String): String = when (reason) {
  "credits" -> Words.Voice.Call.endedCredits
  "time" -> Words.Voice.Call.endedLimit
  "day" -> Words.Voice.minutesOut
  else -> Words.Voice.Call.ended
}
