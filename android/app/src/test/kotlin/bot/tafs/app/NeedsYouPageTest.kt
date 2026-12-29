@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.kiff.Brief
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Words
import bot.tafs.app.signing.ApprovalSigning
import bot.tafs.app.views.BellPage
import bot.tafs.app.views.ListRead
import bot.tafs.app.views.bellPage
import bot.tafs.app.views.needsYouRead
import java.io.File
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The bell tab, as it was met by hand: Needs you said "Nothing is waiting" for seconds while 25 were still being read, and
 * Your brief was drawn over the list, renaming the tab, with nobody touching it. Each way a read can end has its own
 * words, and once a page is in front only the person moves it (docs/android-app.md, Your brief).
 */
class NeedsYouPageTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer: ApprovalSigning = softwareSigner(auth)

  // MARK: Which page the tab shows

  @Test fun beforeTheBriefIsReadTheTabSaysItsReadingAndDrawsNeitherPage() {
    assertEquals(BellPage.Reading, bellPage(kept = null, briefRead = false, hasBrief = false, listAsked = false))
  }

  @Test fun onceReadItOpensOnTheBriefOrOnNeedsYousList() {
    assertEquals(BellPage.Brief, bellPage(kept = null, briefRead = true, hasBrief = true, listAsked = false))
    assertEquals(BellPage.NeedsYou, bellPage(kept = null, briefRead = true, hasBrief = false, listAsked = false))
  }

  @Test fun aBriefReadAfterTheListIsInFrontNeverCoversIt() {
    // The fault met by hand: the list first, then the brief drawn over it a few seconds later.
    assertEquals(BellPage.NeedsYou, bellPage(kept = BellPage.NeedsYou, briefRead = true, hasBrief = true, listAsked = false))
  }

  @Test fun aKeptBriefThatsGoneGivesWayToTheList() {
    assertEquals(BellPage.Brief, bellPage(kept = BellPage.Brief, briefRead = true, hasBrief = true, listAsked = false))
    assertEquals("its last decision answered", BellPage.NeedsYou, bellPage(kept = BellPage.Brief, briefRead = true, hasBrief = false, listAsked = false))
  }

  @Test fun aHeldCallsAlertOpensTheListEvenBeforeTheBriefIsRead() {
    assertEquals(BellPage.NeedsYou, bellPage(kept = null, briefRead = false, hasBrief = false, listAsked = true))
  }

  @Test fun theTabsNameFollowsThePageItKeeps() {
    val withBrief = AppState(mode = Mode.kiff, brief = Brief.parse(briefJson))
    assertEquals("Your brief", tabTitle(Tab.NeedsYou, withBrief))
    assertEquals("Your brief", tabTitle(Tab.NeedsYou, withBrief, BellPage.Brief))
    assertEquals("a brief read meanwhile doesn't rename the list", Words.NeedsYou.title, tabTitle(Tab.NeedsYou, withBrief, BellPage.NeedsYou))
    assertEquals("the other tabs keep their names", Words.Record.title, tabTitle(Tab.Record, withBrief, BellPage.NeedsYou))
  }

  // MARK: Each way Needs you's read can end

  @Test fun aListNotReadYetIsReadingNeverEmpty() {
    assertEquals(ListRead.Reading, needsYouRead(AppState(mode = Mode.kiff, listLoaded = false)))
  }

  @Test fun aListThatCouldntBeReadSaysSo() {
    assertEquals(ListRead.Unread, needsYouRead(AppState(mode = Mode.kiff, listLoaded = true, listUnread = true)))
  }

  @Test fun onlyAReadListCanBeEmpty() {
    assertEquals(ListRead.Read, needsYouRead(AppState(mode = Mode.kiff, listLoaded = true)))
    assertEquals("the sample's lists are the app's own", ListRead.Read, needsYouRead(AppState(mode = Mode.sample)))
  }

  @Test fun nothingIsWaitingIsDrawnOnlyForAListThatWasRead() {
    val view = File("src/main/kotlin/bot/tafs/app/views/NeedsYouView.kt").readText().replace("\r\n", "\n")
    val emptyLists = view.indexOf("if (heldUnread == 0 && state.held.isEmpty()")
    val read = view.indexOf("val listRead = needsYouRead(state)", emptyLists)
    val notRead = view.indexOf("if (listRead != ListRead.Read) item(key = \"list-not-read\")", read)
    val empty = view.indexOf("Text(Words.NeedsYou.nothingWaiting", read)
    assertTrue("asked where the lists are empty, and only there: what's listed draws as it is", emptyLists > 0 && read > emptyLists && notRead > read)
    assertTrue("the empty page only for a list that was read", empty > notRead && view.substring(notRead, empty).contains("if (listRead == ListRead.Read) item {"))
    assertTrue("reading and unread have their own words", view.contains("Words.Common.loading") && view.contains("Words.Home.couldntLoadFromKiff") && view.contains("Words.Common.tryAgain, onRetry"))
  }

  // MARK: The model's marks

  @Test fun theBriefCountsAsReadOnceItsRouteAnswered() = runTest {
    reads(brief = briefJson)
    val m = model()
    assertTrue(m.briefRead.value)
    assertEquals(ListRead.Read, needsYouRead(m.state.value))
  }

  @Test fun aRefreshThatFailedHasTriedTheBriefAndSaysTheListIsUnread() = runTest {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer"]}""")
    transport.answer("GET /v1/home", 500, """{"error":"internal"}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    val m = model()
    assertTrue("never a tab that waits forever", m.briefRead.value)
    assertEquals(ListRead.Unread, needsYouRead(m.state.value))
  }

  @Test fun theTabKeepsItsPageUntilThePersonMovesIt() {
    val main = File("src/main/kotlin/bot/tafs/app/MainActivity.kt").readText()
    assertTrue("left, it chooses anew", main.contains("LaunchedEffect(tab) { if (tab != Tab.NeedsYou) bellKept = null }"))
    assertTrue("tapped again, too", main.contains("if (tab == Tab.NeedsYou && t == Tab.NeedsYou) { model.closeBriefOpen(); bellKept = null }"))
    assertTrue("a held call's alert keeps the list", main.contains("else bellKept = bot.tafs.app.views.BellPage.NeedsYou"))
    assertTrue("the tab is told its kept page", main.contains("kept = bellKept, onKept = { bellKept = it }"))
    assertTrue("and named by it", main.contains("bell = bellKept)"))
  }

  private fun reads(brief: String?) {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    if (brief != null) transport.answer("GET /v1/brief", 200, brief)
  }

  private suspend fun kotlinx.coroutines.test.TestScope.model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, start = false, scope = backgroundScope).also { it.restore() }
  }

  // BriefTest's brief, as tafs cloud sends it.
  private val briefJson = """{"decisions":[{"id":"d1","question":"Pay 3 supplier bills due Friday?","why":"All three match their orders.",
    "meanwhile":"these three wait.","answers":[{"words":"Pay the 3","answer":"approve","recommended":true},{"words":"Not now","answer":"refuse","decline":true}],
    "later":{"words":"Later"},"ref":{"kind":"hold","id":"ce_1","taf":"id_a-1"}}],"words":{"title":"Your brief"}}"""
}
