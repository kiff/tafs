package bot.tafs.app.views

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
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
