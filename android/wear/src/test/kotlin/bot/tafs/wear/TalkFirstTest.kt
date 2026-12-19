package bot.tafs.wear

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.wear.compose.foundation.pager.rememberPagerState
import androidx.wear.compose.material3.MaterialTheme
import bot.tafs.watchlink.TafLine
import bot.tafs.watchlink.WatchReply
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** Talk first on the watch's first screen, and Pin on a taf's page (design/watch-talk-mockup, frames 0 to 0e; option B). */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], application = WatchApplication::class)
class TalkFirstTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() {
    RuntimeEnvironment.setQualifiers("en-w192dp-h2400dp-watch-xhdpi")
    Res.install(ApplicationProvider.getApplicationContext())
  }

  private val tafs = WatchModel.TafsRead(
    listOf(TafLine("taf_1", "Late parcels", "Waiting for you", halted = false), TafLine("taf_2", "Supplier follow-up", "Ready", halted = false)),
    allHalted = false,
  )
  private val read = WatchModel.Shown.Read(WatchModel.NeedsYouRead(0, "", emptyList()), tafs)
  private val did = mutableListOf<String>()

  private fun actions(pins: List<String> = emptyList(), lately: List<String> = emptyList(), unlocked: Boolean = true) = Actions(
    openOnPhone = {}, tryAgain = {}, refuse = {}, halt = {}, askHaltAll = {}, confirmHaltAll = {}, cancelHaltAll = {}, listen = {}, closeVoice = {},
    retry = {}, open = {}, hear = {}, reply = {}, closeResult = {}, dismiss = {},
    callTaf = { did += "call $it" }, pins = pins, lately = lately, pinTaf = { did += "pin $it" }, unpinTaf = { did += "unpin $it" },
    unlocked = unlocked,
  )

  private fun home(act: Actions) {
    val pages = pages()
    compose.setContent {
      MaterialTheme {
        WatchPages(read, outcome = null, confirmingHaltAll = false, voice = null, result = null, working = emptyList(), ready = emptyList(), act = act,
          pages = pages, pager = rememberPagerState(initialPage = pages.indexOf(Page.Coach)) { pages.size })
      }
    }
  }

  @Test fun thePinnedTafsComeFirstAndOneTapCallsIt() {
    home(actions(pins = listOf("taf_2", "taf_1")))
    compose.onNodeWithText(Words.Watch.pinned).assertExists()
    compose.onNodeWithTag(TALK_ROW + "taf_2").assertExists()
    compose.onNodeWithText("Supplier follow-up").performClick()
    assertEquals(listOf("call taf_2"), did)
    compose.onAllNodesWithText(Words.Watch.pinHint).assertCountEquals(0)
  }

  @Test fun withNothingPinnedTheOnesTalkedToLatelyShowWithHowToPin() {
    home(actions(lately = listOf("taf_1")))
    compose.onNodeWithText(Words.Watch.talkedLately).assertExists()
    compose.onNodeWithText("Late parcels").assertExists()
    compose.onNodeWithText(Words.Watch.pinHint).assertExists()
  }

  @Test fun lockedNoTafsNameShowsOnlyHowToUnlock() {
    home(actions(pins = listOf("taf_1"), unlocked = false))
    compose.onNodeWithTag(TALK_LOCKED).assertExists()
    compose.onAllNodesWithText("Late parcels").assertCountEquals(0)
    compose.onAllNodesWithText(Words.Watch.pinned).assertCountEquals(0)
  }

  @Test fun withNothingPinnedAndNoCallYetTheFirstScreenIsAsBefore() {
    home(actions())
    compose.onAllNodesWithText(Words.Watch.pinned).assertCountEquals(0)
    compose.onAllNodesWithText(Words.Watch.talkedLately).assertCountEquals(0)
    compose.onAllNodesWithText(Words.Watch.unlockToCall).assertCountEquals(0)
  }

  private val page = WatchReply.TafPage("taf_1", "Late parcels", "Working", halted = false, job = "Reships parcels that are late")

  @Test fun aTafPageOffersPinAndUnpinUnderTalk() {
    compose.setContent { MaterialTheme { TafScreen(WatchModel.OpenTaf("taf_1", null, WatchModel.TafRead.Read(page)), null, actions(), openInbox = {}, pager = rememberPagerState(initialPage = 1) { 3 }) } }
    compose.onNodeWithTag(TAF_PIN).performClick()
    assertEquals(listOf("pin taf_1"), did)
  }

  @Test fun aPinnedTafsPageOffersUnpin() {
    compose.setContent { MaterialTheme { TafScreen(WatchModel.OpenTaf("taf_1", null, WatchModel.TafRead.Read(page)), null, actions(pins = listOf("taf_1")), openInbox = {}, pager = rememberPagerState(initialPage = 1) { 3 }) } }
    compose.onNodeWithText(Words.Watch.unpin).performClick()
    assertEquals(listOf("unpin taf_1"), did)
  }

  @Test fun withFourPinnedAnotherTafOffersNoPin() {
    compose.setContent { MaterialTheme { TafScreen(WatchModel.OpenTaf("taf_1", null, WatchModel.TafRead.Read(page)), null, actions(pins = listOf("a", "b", "c", "d")), openInbox = {}, pager = rememberPagerState(initialPage = 1) { 3 }) } }
    compose.onAllNodesWithText(Words.Watch.pinToCall).assertCountEquals(0)
  }
}
