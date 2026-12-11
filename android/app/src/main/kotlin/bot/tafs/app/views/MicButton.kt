package bot.tafs.app.views

import bot.tafs.app.design.tapping
import bot.tafs.app.model.Words
import bot.tafs.app.drive.DriveAlert
import android.Manifest
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import bot.tafs.app.design.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import bot.tafs.app.R
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import androidx.compose.ui.text.font.FontWeight
import bot.tafs.app.voice.Dictation
import bot.tafs.app.voice.SpeechLanguage

/**
 * The mic in a chat's message bar (kiff/tafs#208, as iOS's `MicButton`), the same in a taf's chat and in Coach: tap to
 * dictate into the box, tap again (or send) to stop. Nothing is sent by voice: the words wait in the box until the owner
 * sends them. The microphone is asked for at the first tap.
 */
@Composable
fun MicButton(dictation: Dictation, text: String, onText: (String) -> Unit, enabled: Boolean = true) {
  val context = LocalContext.current
  val state by dictation.state.collectAsState()
  val listening = state == Dictation.State.Listening
  val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { _ ->
    // Allowed: it dictates at once. Refused: it says so, with the way to the phone's settings.
    dictation.start(text, onText)
  }
  val languages by dictation.languages.collectAsState()
  val chosen by dictation.language.collectAsState()
  Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
  // The language, a switch among the owner's own (their keyboards', then the phone's), before dictating or while, as on iOS.
  if (languages.size > 1) {
    val now = chosen?.takeIf { it in languages } ?: languages.first()
    Box(
      Modifier
        .sizeIn(minWidth = 40.dp, minHeight = 40.dp)
        .tapping { dictation.switchLanguage(text, onText) }
        .semantics { contentDescription = Words.Voice.dictationIn(SpeechLanguage.name(now)) },
      contentAlignment = Alignment.Center,
    ) {
      Box(
        Modifier.height(28.dp).border(BorderStroke(1.dp, Theme.line), CircleShape).padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center,
      ) {
        Text(SpeechLanguage.label(now), style = scaled(12, FontWeight.SemiBold, Theme.ink, mono = true))
      }
    }
  }
  Box(
    Modifier
      .requiredSize(40.dp)
      // Off and dimmed while a call holds the microphone (the voice F mockup): dictation and a call never listen together.
      .alpha(if (enabled) 1f else 0.4f)
      .clip(CircleShape)
      .background(if (listening) Theme.no else Theme.panel)
      .border(BorderStroke(1.dp, Theme.line), CircleShape)
      .tapping(enabled = enabled) {
        if (listening) dictation.stop()
        else if (!dictation.mayListen && dictation.available) ask.launch(Manifest.permission.RECORD_AUDIO)
        else dictation.start(text, onText)
      }
      .semantics { contentDescription = if (listening) Words.Voice.stop else Words.Voice.dictate },
    contentAlignment = Alignment.Center,
  ) {
    if (listening) {
      Box(Modifier.size(12.dp).clip(RoundedCornerShape(2.dp)).background(Theme.panel))
    } else {
      Icon(painterResource(R.drawable.ic_mic), contentDescription = null, tint = Theme.ink, modifier = Modifier.size(18.dp))
    }
  }
  }
  (state as? Dictation.State.Blocked)?.let { blocked ->
    DriveAlert(
      onDismissRequest = dictation::dismiss,
      title = { Text(Words.Voice.title) },
      text = { Text(blocked.why) },
      confirmButton = {
        if (blocked.settings) {
          TextButton({
            dictation.dismiss()
            context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
          }) { Text(Words.Voice.openSettings, color = Theme.amberText) }
        } else {
          TextButton(dictation::dismiss) { Text(Words.Common.ok, color = Theme.amberText) }
        }
      },
      dismissButton = if (blocked.settings) ({ TextButton(dictation::dismiss) { Text(Words.Common.ok, color = Theme.soft) } }) else null,
      containerColor = Theme.panel,
    )
  }
}
