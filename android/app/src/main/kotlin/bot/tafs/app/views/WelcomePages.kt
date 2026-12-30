package bot.tafs.app.views

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.Panel
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Text
import bot.tafs.app.design.Theme
import bot.tafs.app.design.brandBackground
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.model.FlowWords
import bot.tafs.app.model.WelcomeFlow
import bot.tafs.app.model.Words

internal const val WELCOME_PAGE = "welcome-page"
internal const val WELCOME_LEAVE = "welcome-leave"
internal const val WELCOME_GO = "welcome-go"

/** Where a page's button leads: to the next page by its id, or out of the first pages to Coach's own box. */
internal sealed interface WelcomeStep {
  data class Page(val index: Int) : WelcomeStep
  data object Coach : WelcomeStep
  data object Out : WelcomeStep
}

/** Where [button] leads from the pages [pages]: a page's id is that page, `coach` is Coach, anything else ends them. */
internal fun welcomeStep(pages: List<WelcomeFlow.Page>, button: WelcomeFlow.Button?): WelcomeStep {
  val to = button?.to ?: return WelcomeStep.Out
  val i = pages.indexOfFirst { it.id == to }
  return when {
    i >= 0 -> WelcomeStep.Page(i)
    to == "coach" -> WelcomeStep.Coach
    else -> WelcomeStep.Out
  }
}

/**
 * The first pages after a sign-in (docs/onboarding.md), as the shared flow has them: "First you understand. Then you're asked."
 * Each page's words and order are the flow's; a page whose words this app can't say isn't drawn. Leaving them, by its last
 * button, by Skip or by closing the sheet, is [onDone]: `coach` true when the way out leads to Coach's own box.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun WelcomePages(flow: WelcomeFlow, onDone: (coach: Boolean) -> Unit) {
  if (flow.signedIn.none(FlowWords::canSay)) { InAppSignedIn(onGo = { onDone(false) }); return }
  DriveSheet(
    onDismissRequest = { onDone(false) },
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(24.dp)) {
      WelcomePagesContent(flow, onDone)
    }
  }
}

/**
 * The first pages' content, for a sheet of their own or one already open (the sign-in sheet's, once connected). With no page
 * this app can say, the one page it had before stands in.
 */
@Composable
internal fun WelcomePagesContent(flow: WelcomeFlow, onDone: (coach: Boolean) -> Unit) {
  val pages = flow.signedIn.filter(FlowWords::canSay)
  if (pages.isEmpty()) { SignedInCelebration(onGo = { onDone(false) }); return }
  var at by rememberSaveable { mutableIntStateOf(0) }
  val page = pages[at.coerceIn(0, pages.lastIndex)]
  fun follow(button: WelcomeFlow.Button?) {
    when (val step = welcomeStep(pages, button)) {
      is WelcomeStep.Page -> at = step.index
      WelcomeStep.Coach -> onDone(true)
      WelcomeStep.Out -> onDone(false)
    }
  }
  Column(
    Modifier.fillMaxWidth().testTag(WELCOME_PAGE),
    verticalArrangement = Arrangement.spacedBy(16.dp),
  ) {
    // The way out at the top: Skip, which goes where the flow says.
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
      page.leave?.words?.let(FlowWords::say)?.let { words ->
        Text(
          words, style = scaled(15, FontWeight.SemiBold, Theme.amberText),
          modifier = Modifier.heightIn(min = 44.dp).tapping { follow(page.leave) }.padding(8.dp).testTag(WELCOME_LEAVE),
        )
      }
    }
    WelcomePicture(page)
    page.title?.let(FlowWords::say)?.let { Text(it, style = scaled(28, FontWeight.Bold, Theme.ink, display = true), modifier = Modifier.semantics { heading() }) }
    page.body.mapNotNull(FlowWords::say).forEach { Text(it, style = scaled(16, color = Theme.soft)) }
    page.go?.let { go ->
      PrimaryButton(go.words?.let(FlowWords::say) ?: Words.Common.next, { follow(go) }, Modifier.fillMaxWidth().testTag(WELCOME_GO))
    }
    page.other?.let { other -> other.words?.let(FlowWords::say)?.let { OutlineButton(it, { follow(other) }, Modifier.fillMaxWidth()) } }
  }
}

/** A page's picture: the mascot for a taf, the flow's own example chat for Coach. A picture, not a control. */
@Composable
private fun WelcomePicture(page: WelcomeFlow.Page) {
  if (page.chat.isNotEmpty()) {
    Column(Modifier.widthIn(max = 420.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
      page.chat.forEach { line ->
        val words = FlowWords.say(line.words) ?: return@forEach
        if (line.from == "person") {
          Text(
            words, style = scaled(15, color = androidx.compose.ui.graphics.Color.White),
            modifier = Modifier.align(Alignment.End).clip(RoundedCornerShape(18.dp)).brandBackground().padding(horizontal = 10.dp, vertical = 8.dp),
          )
        } else {
          Panel(Modifier.fillMaxWidth()) {
            Eyebrow(Words.Coach.title)
            Text(words, style = scaled(15, color = Theme.ink))
          }
        }
      }
    }
  } else {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) { bot.tafs.app.design.Mascot(size = 120.dp) }
  }
}

internal const val FIRST_YES_PAGE = "first-yes-page"
internal const val FIRST_YES_GO = "first-yes-go"
internal const val FIRST_YES_LEAVE = "first-yes-leave"

/**
 * "Your fingerprint is your yes" (contracts/flows/welcome.json, `first_yes`; docs/onboarding.md): before a fingerprint this person
 * hasn't been told of, the shared flow's page in this phone's words. Continue goes on to the fingerprint, Not now goes back with
 * nothing approved; closing it is Not now. Opened by "Why?" ([why]), it has Back alone: no way to approve, and nothing kept.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun FirstYesPage(page: WelcomeFlow.Page, why: Boolean, onAnswer: (go: Boolean) -> Unit) {
  DriveSheet(
    onDismissRequest = { onAnswer(false) },
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(24.dp)) {
      FirstYesContent(page, why, onAnswer)
    }
  }
}

/** The page about the yes, for a sheet of its own or a test. */
@Composable
internal fun FirstYesContent(page: WelcomeFlow.Page, why: Boolean, onAnswer: (go: Boolean) -> Unit) {
  val here = page.on[WelcomeFlow.PHONE]
  Column(Modifier.fillMaxWidth().testTag(FIRST_YES_PAGE), verticalArrangement = Arrangement.spacedBy(16.dp)) {
    // The way out at the top: Not now, or Back when it was only opened to read.
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
      val leave = if (why) Words.Common.back else page.leave?.words?.let(FlowWords::say)
      leave?.let { words ->
        Text(
          words, style = scaled(15, FontWeight.SemiBold, Theme.amberText),
          modifier = Modifier.heightIn(min = 44.dp).tapping { onAnswer(false) }.padding(8.dp).testTag(FIRST_YES_LEAVE),
        )
      }
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) { FingerprintPicture() }
    page.titleHere?.let(FlowWords::say)?.let { Text(it, style = scaled(28, FontWeight.Bold, Theme.ink, display = true), modifier = Modifier.semantics { heading() }) }
    page.bodyHere.mapNotNull(FlowWords::say).forEach { Text(it, style = scaled(16, color = Theme.soft)) }
    here?.note?.let { note ->
      Panel(Modifier.fillMaxWidth()) {
        note.title?.let(FlowWords::say)?.let { Text(it, style = scaled(15, FontWeight.SemiBold, Theme.ink)) }
        note.body?.let(FlowWords::say)?.let { Text(it, style = scaled(15, color = Theme.soft)) }
      }
    }
    // Its own words are the approval's, which comes next with its button: this one goes on to it.
    if (!why) PrimaryButton(page.go?.words?.let(FlowWords::say) ?: Words.Common.`continue`, { onAnswer(true) }, Modifier.fillMaxWidth().testTag(FIRST_YES_GO))
  }
}

/** The page's picture: a fingerprint, drawn as nested arcs in the brand's amber. A picture, not a control. */
@Composable
private fun FingerprintPicture() {
  val color = Theme.amber
  androidx.compose.foundation.Canvas(Modifier.padding(8.dp).size(96.dp)) {
    val stroke = androidx.compose.ui.graphics.drawscope.Stroke(width = size.minDimension / 22f, cap = androidx.compose.ui.graphics.StrokeCap.Round)
    for (i in 0 until 5) {
      val inset = size.minDimension * (0.06f + i * 0.09f)
      drawArc(
        color = color, startAngle = 200f - i * 6f, sweepAngle = 140f + i * 12f, useCenter = false,
        topLeft = androidx.compose.ui.geometry.Offset(inset, inset),
        size = androidx.compose.ui.geometry.Size(size.width - 2 * inset, size.height - 2 * inset), style = stroke,
      )
    }
  }
}

internal const val FIRST_CARD_PAGE = "first-card-page"
internal const val FIRST_CARD_GO = "first-card-go"
internal const val FIRST_CARD_OTHER = "first-card-other"
internal const val FIRST_CARD_LEAVE = "first-card-leave"

/**
 * "This is what I may do" (contracts/flows/welcome.json, `first_card`; docs/onboarding.md): at the first approval of a taf's Card,
 * that Card on a page of its own, as KIFF drafted it, with the flow's words. Looks right goes on to the approval (`approve`), Change
 * something to Coach's box (`coach`), Not now back with nothing approved (`back`); closing it is Not now.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun FirstCardPage(page: WelcomeFlow.Page, draft: bot.tafs.app.kiff.AgentDraft, onAnswer: (to: String) -> Unit) {
  DriveSheet(
    onDismissRequest = { onAnswer(BACK) },
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(24.dp)) {
      FirstCardContent(page, draft, onAnswer)
    }
  }
}

/** The first Card's page, for a sheet of its own or a test. */
@Composable
internal fun FirstCardContent(page: WelcomeFlow.Page, draft: bot.tafs.app.kiff.AgentDraft, onAnswer: (to: String) -> Unit) {
  Column(Modifier.fillMaxWidth().testTag(FIRST_CARD_PAGE), verticalArrangement = Arrangement.spacedBy(16.dp)) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
      page.leave?.words?.let(FlowWords::say)?.let { words ->
        Text(
          words, style = scaled(15, FontWeight.SemiBold, Theme.amberText),
          modifier = Modifier.heightIn(min = 44.dp).tapping { onAnswer(BACK) }.padding(8.dp).testTag(FIRST_CARD_LEAVE),
        )
      }
    }
    page.title?.let(FlowWords::say)?.let { Text(it, style = scaled(28, FontWeight.Bold, Theme.ink, display = true), modifier = Modifier.semantics { heading() }) }
    page.body.mapNotNull(FlowWords::say).forEach { Text(it, style = scaled(16, color = Theme.soft)) }
    // Its own Card, as KIFF drafted it: what the approval that follows signs.
    Panel(Modifier.fillMaxWidth()) { DraftCardsView(draft) }
    page.go?.words?.let(FlowWords::say)?.let { PrimaryButton(it, { onAnswer(bot.tafs.app.app.APPROVE_PAGE) }, Modifier.fillMaxWidth().testTag(FIRST_CARD_GO)) }
    page.other?.let { other ->
      other.words?.let(FlowWords::say)?.let { OutlineButton(it, { onAnswer(other.to) }, Modifier.fillMaxWidth().testTag(FIRST_CARD_OTHER)) }
    }
  }
}

/** Where Not now goes: back, with nothing approved. */
private const val BACK = "back"
