package bot.tafs.app.views

import bot.tafs.app.drive.confirms
import bot.tafs.app.design.tapping
import bot.tafs.app.model.Words
import bot.tafs.app.drive.DriveSheet
import android.content.ClipData
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import bot.tafs.app.design.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import bot.tafs.app.app.AppModel
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.Panel
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Signing in with your other phone, a tablet's second way under the welcome's Continue (docs/onboarding.md): its QR, which the
 * person's phone scans to add this one. KIFF's own way is the welcome's Continue, after its tick; there is no other, so every
 * sign-in on this device carries the terms version the person ticked.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SignInSheet(
  model: AppModel,
  onClose: () -> Unit,
  /** The terms version the welcome showed ticked, sent with the claim so KIFF records it for this device. */
  termsVersion: String,
  /** KIFF said the terms changed since the tick; the sheet closes and the welcome asks the tick again. */
  onTermsChanged: () -> Unit = {},
) {
  val close = onClose
  // Signed in: "You're connected." until the person taps Let's go.
  var connected by remember { mutableStateOf(false) }
  // The QR on show, whether the last one expired, and why it stopped.
  var offer by remember { mutableStateOf<bot.tafs.app.kiff.PairOffer?>(null) }
  var renewed by remember { mutableStateOf(false) }
  var pairProblem by remember { mutableStateOf<String?>(null) }
  var pairAttempt by remember { mutableIntStateOf(0) }

  // Back in the app: ask KIFF at once.
  LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { model.nudgeSignIn() }

  // "You're connected." the moment the session is taken, as Home draws under it: the account's own loads (its tafs, AI
  // consent, the approval key, alerts) go on behind it, never before it.
  val signedInToKiff = model.state.collectAsState().value.mode == bot.tafs.app.app.Mode.kiff
  LaunchedEffect(signedInToKiff) { if (signedInToKiff) connected = true }
  // Whether that celebration is this person's first (docs/onboarding.md): tafs cloud says, once per person, read the moment the
  // session is taken. Until it answers the sheet shows a wait; told no, the sheet closes onto the app with no celebration.
  val welcome = model.welcome.collectAsState().value
  // Asked again whenever it's back to unread, such as a new session taken while already signed in, so the wait always ends.
  LaunchedEffect(signedInToKiff, welcome) { if (signedInToKiff && welcome == AppModel.Welcome.Unread) model.loadWelcome() }
  LaunchedEffect(connected, welcome) { if (connected && welcome == AppModel.Welcome.Skip) close() }

  LaunchedEffect(pairAttempt) {
    pairProblem = null
    offer = null
    // A new offer each time the last one runs out, until the other phone approves one or the person leaves.
    while (true) {
      val o = try {
        model.startPairSignIn()
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        pairProblem = bot.tafs.app.model.ErrorWords.of(e).ifBlank { Words.SignIn.didntWork }
        return@LaunchedEffect
      }
      offer = o
      try {
        model.finishPairSignIn(o, termsVersion)
        connected = true
        return@LaunchedEffect
      } catch (e: bot.tafs.app.kiff.AppSignInRefused) {
        // Terms that changed since the tick: nothing was claimed; the sheet closes and the welcome asks the tick again.
        if (e.error == AppModel.TERMS_OUTDATED) { close(); onTermsChanged() } else pairProblem = Words.SignIn.didntWork
        return@LaunchedEffect
      } catch (e: CancellationException) {
        throw e
      } catch (_: bot.tafs.app.kiff.KiffError.Expired) {
        renewed = true
      } catch (e: Exception) {
        pairProblem = bot.tafs.app.model.ErrorWords.of(e).ifBlank { Words.SignIn.didntWork }
        return@LaunchedEffect
      }
    }
  }

  DriveSheet(
    onDismissRequest = close,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    Column(Modifier.fillMaxWidth().navigationBarsPadding()) {
      // Once connected, Let's go is the one way on: no Cancel above it. Its row keeps its height, so the sheet doesn't shrink
      // and show the screen behind it cut at its edge.
      if (!connected) Text(
        Words.Common.cancel,
        style = scaled(17, color = Theme.amber),
        modifier = Modifier.padding(horizontal = 24.dp).heightIn(min = 44.dp).tapping(onClick = close).padding(top = 8.dp),
      ) else androidx.compose.foundation.layout.Spacer(Modifier.padding(horizontal = 24.dp).heightIn(min = 44.dp).padding(top = 8.dp))
      Column(
        Modifier.verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
      ) {
        if (connected) {
          // The first pages, as the shared flow has them, in this sheet; with the flow unreadable, the page that was here before.
          if (welcome == AppModel.Welcome.Show) {
            val context = androidx.compose.ui.platform.LocalContext.current
            val flow = remember(context) { bot.tafs.app.model.WelcomeFlow.read(context) }
            val done: (Boolean) -> Unit = { coach -> model.welcomeSeen(); close(); if (coach) model.openCoachEmpty() }
            if (flow != null) WelcomePagesContent(flow, onDone = done) else SignedInCelebration(onGo = { done(false) })
          }
          else androidx.compose.material3.CircularProgressIndicator(Modifier.align(androidx.compose.ui.Alignment.CenterHorizontally).testTag(SIGNED_IN_WAIT), color = Theme.amber)
          return@Column
        }
        PairSignInContent(
          offer, renewed, pairProblem, onTryAgain = { renewed = false; pairAttempt += 1 },
          title = Words.SignIn.withPhone, lead = Words.SignIn.scanWithTafs,
        )

        Text(
          buildAnnotatedString {
            // The links sit where the sentence puts them, in any language.
            Words.SignIn.agree(terms = "\u0001", privacy = "\u0002").forEach { c ->
              when (c) {
                '\u0001' -> link(Words.Settings.terms, bot.tafs.app.model.Legal.terms())
                '\u0002' -> link(Words.Settings.privacyPolicy, bot.tafs.app.model.Legal.privacy())
                else -> append(c)
              }
            }
          },
          style = scaled(12, color = Theme.dim),
        )
        // A country that asks for more than 16 is told its own age before signing in (India, Brazil, Indonesia), also before
        // the new welcome's switch is on; anywhere else, the sheet is as it was (docs/onboarding.md).
        bot.tafs.app.model.raisedAgeLine()?.let { Text(it, style = scaled(12, color = Theme.dim), modifier = Modifier.testTag(SIGN_IN_AGE)) }
      }
    }
  }
}

internal const val SIGN_IN_AGE = "sign_in.age"
internal const val SIGNED_IN = "sign_in.connected"
internal const val SIGNED_IN_WAIT = "sign_in.connected.wait"

/**
 * Signed in, either way: the owner's celebration (16 Nov), not a sheet that just closes. The mascot, which carries no words
 * (rule 14), "You're connected.", the line under it, and Let's go, which closes the sheet onto the app.
 */
@Composable
internal fun SignedInCelebration(onGo: () -> Unit) {
  Column(
    Modifier.fillMaxWidth().padding(vertical = 24.dp).testTag(SIGNED_IN),
    horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(16.dp),
  ) {
    bot.tafs.app.design.Mascot(size = 120.dp)
    Text(Words.SignIn.connected, style = scaled(30, FontWeight.Bold, Theme.ink, display = true))
    Text(Words.SignIn.connectedLine, style = scaled(16, color = Theme.soft))
    PrimaryButton(Words.SignIn.letsGo, onGo, Modifier.fillMaxWidth())
  }
}

/** Signed in inside tafs (docs/onboarding.md): the sign-in sheet's own celebration, in a sheet of its own, closed by Let's go. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun InAppSignedIn(onGo: () -> Unit) {
  DriveSheet(
    onDismissRequest = onGo,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(24.dp)) {
      SignedInCelebration(onGo = onGo)
    }
  }
}

/** Whether the sign-in offers being added from the person's phone: on a tablet only, never on a phone. */
internal fun offersPairSignIn(tablet: Boolean): Boolean = tablet

private fun androidx.compose.ui.text.AnnotatedString.Builder.link(text: String, url: String) {
  withLink(LinkAnnotation.Url(url, TextLinkStyles(SpanStyle(color = Theme.amberText)))) { append(text) }
}
