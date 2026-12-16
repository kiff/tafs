package bot.tafs.app

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.app.TafDoors
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.ActivitySection
import bot.tafs.app.kiff.CaseAction
import bot.tafs.app.kiff.CaseRow
import bot.tafs.app.kiff.CaseView
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Knock
import bot.tafs.app.kiff.SectionRead
import bot.tafs.app.model.Card
import bot.tafs.app.model.HeldCall
import bot.tafs.app.model.ProposedAction
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.KnocksPanel
import bot.tafs.app.views.RECORD_LINK
import bot.tafs.app.views.RECORD_MORE
import bot.tafs.app.views.RECORD_RETRY
import bot.tafs.app.views.RECORD_ROW
import bot.tafs.app.views.RECORD_ROW
import bot.tafs.app.views.RECORD_SECTION
import bot.tafs.app.views.RECORD_STATE
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TafActivityList
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant

/**
 * Activity as the record (the support taf's frames, frame 5): its served sections under their own titles, grouped by the
 * served day, with no buttons; a row opens its case or its door, and a case's one link opens the chat. A held call, a currency
 * request and a knock aren't answered here: Needs you, the chat and the door in Setup are where they are. An open case is its
 * own screen, with Back. Where tafs cloud serves no sections yet, the case list is drawn as it's served, without its buttons.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class ActivityRecordTest {
  @get:Rule val compose = createComposeRule()

  private val now = Instant.parse("2026-12-16T00:00:00Z")
  private val taf = Taf(id = "support-1", name = "Support", job = "Support", tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1")

  private val reads = mutableListOf<String>()
  private val opened = mutableListOf<String>()
  private var chats = 0
  private var doorsOpened = 0

  private val cases = """{"kind":"cases","title":"Cases","entries":[
    {"id":"c12","kind":"case","title":"Case 12","subject":"My order never came","line":"Needs you","source_line":"From Email","time":"09:10","day_title":"Today","at":"2026-12-15T09:10:00Z","open":{"screen":"case","taf":"taf_1","case":"c12"},"link":"Answer in Support's chat"},
    {"id":"c11","kind":"case","title":"Case 11","subject":"Refund please","line":"Handled","source_line":"From Email","time":"Yesterday 18:00","day_title":"Yesterday","at":"2026-12-14T18:00:00Z","open":{"screen":"case","taf":"taf_1","case":"c11"}}],
    "next":"cur-2"}"""
  private val more = """{"kind":"cases","title":"Cases","entries":[
    {"id":"c10","kind":"case","title":"Case 10","line":"Closed","time":"Sun 13 Dec","day_title":"Sun 13 Dec","at":"2026-12-13T10:00:00Z","open":{"screen":"case","taf":"taf_1","case":"c10"}}]}"""
  private val unknown = """{"kind":"unknown","title":"Unknown senders","entries":[
    {"id":"k1","kind":"knock","title":"A knock by email, not paired","time":"08:00","day_title":"Today","at":"2026-12-15T08:00:00Z","open":{"screen":"door","taf":"taf_1","door":"d1"}}]}"""

  private fun section(json: String) = KiffClient.json.decodeFromString(ActivitySection.serializer(), json)

  /** Sections served, or (when [served] is false) the 404 of a tafs cloud that serves none yet. */
  private fun actions(served: Boolean = true, load: (suspend (String, String, String?) -> SectionRead)? = null) = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {},
      openCase = { t, c -> opened += "$t/$c" }),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({}, { false }),
    loadSection = load ?: { id, kind, cursor ->
      reads += "$id $kind ${cursor ?: "-"}"
      when {
        !served -> SectionRead()
        kind == "cases" && cursor == "cur-2" -> SectionRead(section(more))
        kind == "cases" -> SectionRead(section(cases))
        else -> SectionRead(section(unknown))
      }
    },
  )

  private val held = HeldCall(
    id = "h1", tafId = "support-1", proposed = ProposedAction(action = "send_reply", summary = "Send the refund reply"),
    reason = "A reply to a customer", heldAt = now.minusSeconds(60), expiresAt = now.plusSeconds(3600), kiffId = "ce_1", accountingVersion = 3,
  )
  private val knock = Knock(id = "kn1", door = "d1", app = "email", from = "someone@example.com", subject = "Who answers here?", at = now)
  private val row = CaseRow(id = "c9", door = "d1", label = "Email", from = "writer@example.com", subject = "Where is my parcel", status = "waiting_on_you",
    at = "2026-12-15T07:00:00Z", actions = listOf(CaseAction("close", "Close"), CaseAction("do_it", "Do it")))

  private fun state(doors: TafDoors = TafDoors(knocks = listOf(knock), cases = listOf(row))) = AppState(
    mode = Mode.kiff, ready = true, tafs = listOf(taf), kiffAccount = Account("t_01", "acme"), held = listOf(held),
    access = mapOf("support-1" to Access(use = true, oversee = true, manage = true)), doors = mapOf("support-1" to doors),
  )

  @Before fun words() {
    RuntimeEnvironment.setQualifiers("en-w411dp-h891dp-port-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  private fun show(s: AppState, a: TafActions = actions()) {
    compose.setContent {
      TafsTheme { TafActivityList(taf, s, a, selection = "", clearSelection = {}, onOpenChat = { chats++ }, onOpenDoor = { doorsOpened++ }) }
    }
    compose.waitForIdle()
  }

  @Test fun theSectionsAreDrawnUnderTheirTitlesByDayWithNoButtons() {
    show(state())
    // Each section's head, then the cases' next page as their end comes into view (the unknown senders have no next).
    assertEquals(listOf("taf_1 cases -", "taf_1 cases cur-2", "taf_1 unknown -").sorted(), reads.map { it.replace("support-1", "taf_1") }.sorted())
    compose.onNodeWithTag(RECORD_SECTION + "cases", useUnmergedTree = true).assertExists()
    compose.onNodeWithTag(RECORD_SECTION + "unknown", useUnmergedTree = true).assertExists()
    compose.onNodeWithText("Case 12", useUnmergedTree = true).assertExists()
    compose.onNodeWithText("My order never came", useUnmergedTree = true).assertExists()
    compose.onNodeWithText("Yesterday", useUnmergedTree = true).assertExists()
    compose.onNodeWithText("A knock by email, not paired", useUnmergedTree = true).assertExists()
    // Each case's state is a chip in tafs cloud's words; the knock's row serves none.
    compose.onAllNodesWithTag(RECORD_STATE, useUnmergedTree = true).assertCountEquals(3)
    // Nothing to answer here: no held call, no knock card, no case buttons.
    compose.onAllNodesWithText("Send the refund reply", useUnmergedTree = true).assertCountEquals(0)
    compose.onAllNodesWithText("Who answers here?", useUnmergedTree = true).assertCountEquals(0)
    listOf("Approve", "Refuse", "Close", "Do it", "Ignore").forEach {
      compose.onAllNodesWithText(it, useUnmergedTree = true).assertCountEquals(0)
    }
  }

  @Test fun aRowOpensItsCaseOrItsDoorAndTheLinkOpensTheChat() {
    show(state())
    compose.onNodeWithTag(RECORD_ROW + "c11", useUnmergedTree = true).performClick()
    compose.waitForIdle()
    assertEquals(listOf("support-1/c11"), opened)
    compose.onNodeWithTag(RECORD_ROW + "k1", useUnmergedTree = true).performClick()
    compose.waitForIdle()
    assertEquals(1, doorsOpened)
    compose.onNodeWithTag(RECORD_LINK + "c12", useUnmergedTree = true).performClick()
    compose.waitForIdle()
    assertEquals(1, chats)
  }

  // Every list pages the same way: the next 20 are read as the section's end comes into view, under one quiet Loading… row, with
  // no button, and once.
  @Test fun theNextTwentyAreReadOnceAsTheSectionsEndComesIntoView() {
    show(state())
    compose.waitForIdle()
    assertEquals(1, reads.count { it.endsWith("cases cur-2") })
    compose.onNodeWithText("Case 10", useUnmergedTree = true).assertExists()
    compose.onNodeWithText("Case 12", useUnmergedTree = true).assertExists()
    compose.onNodeWithTag(RECORD_MORE + "cases", useUnmergedTree = true).assertDoesNotExist()
    compose.onAllNodesWithText("More", useUnmergedTree = true).assertCountEquals(0)
  }

  // A row that moved between two reads is drawn once, as its newest read has it.
  @Test fun aRowOnTwoPagesIsDrawnOnceAsItsNewestRead() {
    val moved = """{"kind":"cases","title":"Cases","entries":[
      {"id":"c11","kind":"case","title":"Case 11","line":"Closed","time":"Yesterday 19:00","day_title":"Yesterday","at":"2026-12-14T19:00:00Z","open":{"screen":"case","taf":"taf_1","case":"c11"}},
      {"id":"c10","kind":"case","title":"Case 10","line":"Closed","time":"Sun 13 Dec","day_title":"Sun 13 Dec","at":"2026-12-13T10:00:00Z","open":{"screen":"case","taf":"taf_1","case":"c10"}}]}"""
    val a = actions(load = { id, kind, cursor ->
      reads += "$id $kind ${cursor ?: "-"}"
      when {
        kind == "cases" && cursor == "cur-2" -> SectionRead(section(moved))
        kind == "cases" -> SectionRead(section(cases))
        else -> SectionRead(section(unknown))
      }
    })
    show(state(), a)
    compose.waitForIdle()
    compose.onAllNodesWithTag(RECORD_ROW + "c11", useUnmergedTree = true).assertCountEquals(1)
    compose.onNodeWithText("Yesterday 19:00", useUnmergedTree = true).assertExists()
    compose.onAllNodesWithText("Handled", useUnmergedTree = true).assertCountEquals(0)
  }

  // A next page that can't be read says why, with Try again, which reads it again.
  @Test fun aFailedNextPageSaysWhyAndTryAgainReadsItAgain() {
    var fail = true
    val a = actions(load = { id, kind, cursor ->
      reads += "$id $kind ${cursor ?: "-"}"
      when {
        kind == "cases" && cursor == "cur-2" && fail -> SectionRead(error = "No connection")
        kind == "cases" && cursor == "cur-2" -> SectionRead(section(more))
        kind == "cases" -> SectionRead(section(cases))
        else -> SectionRead(section(unknown))
      }
    })
    show(state(), a)
    compose.waitForIdle()
    compose.onNodeWithText("No connection", useUnmergedTree = true).assertExists()
    assertEquals(1, reads.count { it.endsWith("cases cur-2") })
    fail = false
    compose.onNodeWithTag(RECORD_RETRY + "cases", useUnmergedTree = true).performClick()
    compose.waitForIdle()
    assertEquals(2, reads.count { it.endsWith("cases cur-2") })
    compose.onNodeWithText("Case 10", useUnmergedTree = true).assertExists()
    compose.onAllNodesWithText("No connection", useUnmergedTree = true).assertCountEquals(0)
  }

  @Test fun withNoSectionsServedTheCaseListIsTheRecordWithoutItsButtons() {
    show(state(), actions(served = false))
    compose.onNodeWithTag(RECORD_SECTION + "cases", useUnmergedTree = true).assertDoesNotExist()
    compose.onNodeWithText("Where is my parcel", useUnmergedTree = true).assertExists()
    compose.onNodeWithTag("case-card-action-close", useUnmergedTree = true).assertDoesNotExist()
    compose.onNodeWithTag("case-card-action-do_it", useUnmergedTree = true).assertDoesNotExist()
    compose.onNodeWithTag("case-c9", useUnmergedTree = true).performClick()
    compose.waitForIdle()
    assertEquals(listOf("support-1/c9"), opened)
  }

  @Test fun anOpenCaseIsItsOwnScreenWithBack() {
    val open = CaseView(id = "c12", door = "d1", label = "Email", from = "writer@example.com", subject = "My order never came", status = "waiting_on_you", at = "2026-12-15T09:10:00Z")
    show(state(TafDoors(cases = listOf(row), openCase = open)))
    compose.onNodeWithTag("case-back", useUnmergedTree = true).assertExists()
    compose.onNodeWithTag(RECORD_SECTION + "cases", useUnmergedTree = true).assertDoesNotExist()
  }

  /** The door, in Setup: its knocks answered there, and none of Activity's cases. */
  @Test fun atTheDoorTheKnocksAreAnsweredAndTheCasesArentDrawn() {
    val s = mutableStateOf(state())
    compose.setContent { TafsTheme { KnocksPanel(taf, s.value, actions().doors) } }
    compose.waitForIdle()
    compose.onNodeWithText("Who answers here?", substring = true, useUnmergedTree = true).assertExists()
    compose.onNodeWithTag("case-c9", useUnmergedTree = true).assertDoesNotExist()
  }
}
