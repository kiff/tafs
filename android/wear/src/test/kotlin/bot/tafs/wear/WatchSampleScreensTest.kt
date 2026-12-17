package bot.tafs.wear

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.wear.compose.foundation.pager.rememberPagerState
import androidx.wear.compose.material3.MaterialTheme
import bot.tafs.watchlink.HeldLine
import bot.tafs.watchlink.TafLine
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The sample's tag on every page, and the two first screens with no tafs to answer (docs/watch-wear.md): what tafs on the watch
 * needs first, then why; a phone without tafs offers tafs's Play page on it, a target fixed on the watch.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], application = WatchApplication::class)
class WatchSampleScreensTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() {
    Res.install(ApplicationProvider.getApplicationContext())
  }

  private val did = mutableListOf<String>()

  private fun actions(sample: Boolean = false) = Actions(
    openOnPhone = { did += "phone $it" }, tryAgain = { did += "again" }, refuse = {}, halt = {}, askHaltAll = {}, confirmHaltAll = {},
    cancelHaltAll = {}, listen = {}, closeVoice = {}, retry = {}, open = {}, hear = {}, reply = {}, closeResult = {}, dismiss = {},
    openStoreOnPhone = { did += "store" }, sample = sample,
  )

  private val read = WatchModel.Shown.Read(
    WatchModel.NeedsYouRead(1, "1 held call needs you", listOf(HeldLine("sample:h1", "Late parcels", "Reship order #5098", "€12", "Reships wait for your yes", refusable = true))),
    WatchModel.TafsRead(listOf(TafLine("sample:t1", "Late parcels", "Ready", halted = false)), allHalted = false),
  )

  private fun show(shown: WatchModel.Shown, act: Actions, page: Page = Page.Tafs) = compose.setContent {
    MaterialTheme {
      val pages = pages(false)
      WatchPages(
        shown, outcome = null, confirmingHaltAll = false, voice = null, result = null, working = emptyList(), ready = emptyList(), act = act,
        pages = pages, pager = rememberPagerState(initialPage = pages.indexOf(page)) { pages.size },
      )
    }
  }

  @Test fun theSampleIsTaggedOnItsPages() {
    show(read, actions(sample = true))
    compose.onNodeWithTag(SAMPLE_TAG).assertExists()
    compose.onNodeWithText(Words.Watch.sampleTag).assertExists()
  }

  @Test fun anAccountsPagesCarryNoTag() {
    show(read, actions(sample = false))
    compose.onAllNodesWithTag(SAMPLE_TAG).assertCountEquals(0)
  }

  @Test fun noPhoneSaysWhatTafsOnTheWatchNeedsThenWhyAndTryAgain() {
    show(WatchModel.Shown.PhoneUnreachable(LinkFailure.NotReachable), actions(), Page.Coach)
    compose.onNodeWithText(Words.Watch.needsPhoneTafs).assertExists()
    compose.onNodeWithText(Words.Watch.phoneNotReachable).assertExists()
    compose.onAllNodesWithTag(OPEN_STORE_ON_PHONE).assertCountEquals(0)
    compose.onNodeWithText(Words.Common.tryAgain).performClick()
    assertEquals(listOf("again"), did)
  }

  @Test fun aPhoneWithoutTafsOffersItsPlayPageThere() {
    show(WatchModel.Shown.PhoneUnreachable(LinkFailure.NoApp), actions(), Page.Coach)
    compose.onNodeWithText(Words.Watch.needsPhoneTafs).assertExists()
    compose.onNodeWithText(Words.Watch.phoneNoApp).assertExists()
    compose.onNodeWithTag(OPEN_STORE_ON_PHONE).performClick()
    // The watch's own target, never a route from a reply.
    assertEquals(listOf("store"), did)
    compose.onNodeWithText(Words.Common.tryAgain).assertExists()
  }
}
