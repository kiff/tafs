package bot.tafs.wear

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.foundation.lazy.ScalingLazyListScope
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.ListHeader
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import bot.tafs.app.kiff.VoiceCallState
import kotlinx.coroutines.flow.MutableStateFlow

internal const val TALK_BUTTON = "talk"
internal const val TALK_END = "talk_end"
internal const val TALK_OPEN_ON_PHONE = "talk_open_on_phone"

/**
 * Talk on a taf's page (design/watch-talk-mockup, frame 4): the taf's Calling face and Talk, under its name and state, only where
 * Talk is on, and never on a halted taf. The phone and tafs cloud decide whether a call starts; the watch draws what they say.
 */
internal fun ScalingLazyListScope.talkButton(tafId: String, name: String, act: Actions) {
  item {
    Button(onClick = { act.callTaf(tafId) }, modifier = Modifier.fillMaxWidth().testTag(TALK_BUTTON), colors = neutralButton(),
      icon = { Image(painterResource(R.drawable.mascot_calling), contentDescription = null, modifier = Modifier.size(24.dp)) }) {
      Text(Words.Voice.Bubble.talk, modifier = Modifier.padding(start = 2.dp))
    }
  }
}

/**
 * The call (frames 5, 9 and 10): the taf's name, its Calling face, what the call is doing in the phone's words for it, the watch's
 * line on where the voice goes while it's open (true on both routes: its own connection or the phone's), and End. A call that can't start says why, in the phone's or tafs cloud's words, with Close.
 * Back ends the call, as End does; nothing of it stays once it's left.
 */
@Composable
internal fun TalkScreen(talk: WatchModel.Talk, name: String, act: Actions) {
  BackHandler { act.endCall() }
  val state by ((talk as? WatchModel.Talk.On)?.call?.state ?: MutableStateFlow<VoiceCallState?>(null)).collectAsState()
  val over = talk is WatchModel.Talk.CantStart || state?.phase == VoiceCallState.Phase.Ended || state?.phase == VoiceCallState.Phase.MicRefused
  WatchList {
    item { ListHeader { Text(name, textAlign = TextAlign.Center) } }
    item { Image(painterResource(R.drawable.mascot_calling), contentDescription = null, modifier = Modifier.size(56.dp)) }
    item {
      Text(talkLine(talk, state), style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center,
        color = if (talk is WatchModel.Talk.CantStart) Look.danger else Look.dim, modifier = Modifier.fillMaxWidth())
    }
    // Consent A not given: the phone named Account's Voice, where it's given, and the watch opens it there.
    (talk as? WatchModel.Talk.CantStart)?.open?.let { where ->
      item {
        Button(onClick = { act.openOnPhone(where) }, modifier = Modifier.fillMaxWidth().testTag(TALK_OPEN_ON_PHONE), colors = neutralButton()) {
          Text(Words.Watch.openOnPhone)
        }
      }
    }
    if (talk is WatchModel.Talk.On && !over) {
      item {
        Text(Words.Watch.talkLine, style = MaterialTheme.typography.labelSmall, color = Look.dim, textAlign = TextAlign.Center,
          modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp))
      }
    }
    item {
      Button(onClick = act.endCall, modifier = Modifier.fillMaxWidth().testTag(TALK_END), colors = if (over) neutralButton() else dangerButton()) {
        Text(if (over) Words.Common.close else Words.Voice.Call.endCall)
      }
    }
  }
}

/** What the call is doing, in the phone's words for the relay's state (as the phone's call screen says it); why it ended or didn't start. */
internal fun talkLine(talk: WatchModel.Talk, state: VoiceCallState?): String = when (talk) {
  is WatchModel.Talk.Asking -> Words.Voice.Call.connecting
  is WatchModel.Talk.CantStart -> talk.words
  is WatchModel.Talk.On -> when (state?.phase) {
    null, VoiceCallState.Phase.Connecting -> Words.Voice.Call.connecting
    VoiceCallState.Phase.MicRefused -> Words.Voice.Call.micRefused
    VoiceCallState.Phase.Ended -> when (state.ended) {
      "credits" -> Words.Voice.Call.endedCredits
      "time" -> Words.Voice.Call.endedLimit
      "day" -> Words.Voice.minutesOut
      else -> Words.Voice.Call.ended
    }
    VoiceCallState.Phase.Open -> when (state.state) {
      "listening" -> Words.Voice.Call.listening
      "speaking" -> Words.Voice.Call.speaking
      else -> Words.Voice.Call.thinking
    }
  }
}
