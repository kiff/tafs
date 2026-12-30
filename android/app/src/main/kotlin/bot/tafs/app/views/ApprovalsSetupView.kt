package bot.tafs.app.views

import bot.tafs.app.design.tapping
import bot.tafs.app.drive.confirms
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.Mode
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.model.ApprovalReadiness
import bot.tafs.app.model.ApprovalWords

/** Whether this phone can approve now, read again each time the app comes back (MainActivity). Ready in previews and tests. */
val LocalApprovalReadiness = compositionLocalOf { ApprovalReadiness.Ready }

/** Reads it again at once: Check again. */
val LocalRecheckApprovals = compositionLocalOf<() -> Unit> { {} }

/** No internet (AppModel.offline), signed in: an approval never waits and never goes by itself, so Approve is off until it's back. */
val LocalOffline = compositionLocalOf { false }

/**
 * What the approval buttons see: the phone's own answer with KIFF. The sample signs nothing (its approvals are local
 * demonstrations), so there it's always Ready, whatever the phone has.
 */
fun gateReadiness(mode: Mode, device: ApprovalReadiness): ApprovalReadiness = if (mode == Mode.kiff) device else ApprovalReadiness.Ready

/** Gives the screens below [gateReadiness] and Check again. */
@Composable
fun ProvideApprovalReadiness(mode: Mode, device: ApprovalReadiness, recheck: () -> Unit, offline: Boolean = false, content: @Composable () -> Unit) {
  CompositionLocalProvider(
    LocalApprovalReadiness provides gateReadiness(mode, device), LocalRecheckApprovals provides recheck,
    LocalOffline provides (offline && mode == Mode.kiff), content = content,
  )
}

/** The phone's own answer: a biometric it counts as strong, the only one the approval key opens with. */
fun approvalReadiness(context: Context): ApprovalReadiness =
  ApprovalReadiness.of(BiometricManager.from(context).canAuthenticate(BIOMETRIC_STRONG))

/** The phone's own screen to add a fingerprint, asking for a strong one; its security settings where that screen isn't there. */
fun openApprovalSettings(context: Context) {
  val enroll = Intent(Settings.ACTION_BIOMETRIC_ENROLL)
    .putExtra(Settings.EXTRA_BIOMETRIC_AUTHENTICATORS_ALLOWED, BIOMETRIC_STRONG)
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
  runCatching { context.startActivity(enroll) }.onFailure {
    runCatching { context.startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
  }
}

/**
 * In an approval button's place while this phone can't approve: its state in one line, and what to do. Never a button that
 * would only fail at the prompt.
 */
@Composable
fun ApprovalsUnavailable(readiness: ApprovalReadiness, modifier: Modifier = Modifier) {
  val context = LocalContext.current
  val recheck = LocalRecheckApprovals.current
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Text(ApprovalWords.cantApprove(readiness), style = scaled(14, color = Theme.amberText))
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
      if (readiness == ApprovalReadiness.NoneEnrolled) {
        Text(
          ApprovalWords.OPEN_SETTINGS,
          style = scaled(14, FontWeight.SemiBold, Theme.amberText),
          modifier = Modifier.heightIn(min = 44.dp).tapping { openApprovalSettings(context) }.padding(vertical = 12.dp),
        )
      }
      if (readiness != ApprovalReadiness.Unsupported) {
        Text(
          ApprovalWords.CHECK_AGAIN,
          style = scaled(14, FontWeight.SemiBold, Theme.dim),
          modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = recheck).padding(vertical = 12.dp),
        )
      }
    }
  }
}

/**
 * With no fingerprint on this phone (`AppState.noApprovalKeyHere`): the phone's own screen to add one, and Check again, which
 * registers the approval key a new fingerprint gives (`AppModel.approvalsRechecked`). Never Sign in again here: a new sign-in on
 * a phone with no fingerprint makes no key either.
 */
@Composable
fun AddFingerprintActions(modifier: Modifier = Modifier) {
  val context = LocalContext.current
  val recheck = LocalRecheckApprovals.current
  Row(modifier, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
    Text(
      ApprovalWords.OPEN_SETTINGS,
      style = scaled(14, FontWeight.SemiBold, Theme.amberText),
      modifier = Modifier.heightIn(min = 44.dp).tapping { openApprovalSettings(context) }.padding(vertical = 12.dp),
    )
    Text(
      ApprovalWords.CHECK_AGAIN,
      style = scaled(14, FontWeight.SemiBold, Theme.dim),
      modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = recheck).padding(vertical = 12.dp),
    )
  }
}

/** An approval's button, or, while this phone can't approve, what to do instead. */
@Composable
fun ApprovalGate(content: @Composable () -> Unit) {
  val readiness = LocalApprovalReadiness.current
  // What signs with the approval key confirms: a driven touch on it is refused (docs/drive.md, "Coach never confirms").
  val offline = LocalOffline.current
  if (readiness == ApprovalReadiness.Ready && !offline) androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.confirms()) { content() }
  else if (readiness != ApprovalReadiness.Ready) ApprovalsUnavailable(readiness)
  // No internet: it stays where it is, taking no tap.
  else ApprovalOffline(content)
}

/**
 * No internet (design/no-internet-mockup, a card is open): the approval stays where it is, dimmed, and takes no tap, with the line
 * that says it works again once the internet is back. An approval never waits and never goes by itself.
 */
@Composable
private fun ApprovalOffline(content: @Composable () -> Unit) {
  androidx.compose.foundation.layout.Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    androidx.compose.foundation.layout.Box(
      Modifier.alpha(0.4f).clearAndSetSemantics { testTag = APPROVE_OFFLINE },
    ) {
      content()
      // Over it, every touch is taken, so nothing under it is pressed.
      androidx.compose.foundation.layout.Box(
        Modifier.matchParentSize().pointerInput(Unit) {
          awaitPointerEventScope {
            while (true) awaitPointerEvent(androidx.compose.ui.input.pointer.PointerEventPass.Initial).changes.forEach { it.consume() }
          }
        },
      )
    }
    Text(bot.tafs.app.model.Words.Chat.Offline.approve, style = scaled(13, color = Theme.soft))
  }
}

/** An approval that's off for no internet. */
const val APPROVE_OFFLINE = "approve-offline"
