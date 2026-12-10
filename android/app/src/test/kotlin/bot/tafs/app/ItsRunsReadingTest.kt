package bot.tafs.app

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.app.SourcePages
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.TafRunsPage
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.RUNS_NONE
import bot.tafs.app.views.RUNS_READING
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TafActivityList
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * ITS RUNS on a taf's Activity: while its first page is read it says so, read with none it says there's nothing yet, and when
 * what was read is dropped (a change of the account's time zone drops every list, to read it again in the new zone) it's read
 * again, never left empty or loading.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class ItsRunsReadingTest {
  @get:Rule val compose = createComposeRule()

  private val reads = mutableListOf<String>()
  private val taf = Taf(id = "refunds-1", name = "Refunds", job = "Refund", tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1")

  private val actions = tafActions { id, more, all -> reads += "$id more=$more all=$all" }

  private fun tafActions(loadRuns: suspend (String, Boolean, Boolean) -> Unit) = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({}, { false }),
    loadRuns = loadRuns,
  )

  private val base = AppState(
    mode = Mode.kiff, ready = true, tafs = listOf(taf), kiffAccount = Account("t_01", "acme"),
    access = mapOf("refunds-1" to Access(use = true, oversee = true, manage = false)),
  )

  @Test fun itsRunsSaysItReadsThenNothingYetAndReadsAgainWhenWhatWasReadIsDropped() {
    RuntimeEnvironment.setQualifiers("en-w411dp-h891dp-port-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val state = mutableStateOf(base)
    compose.setContent { TafsTheme { TafActivityList(taf, state.value, actions, selection = "", clearSelection = {}) } }
    compose.waitForIdle()
    assertEquals(listOf("refunds-1 more=false all=false"), reads)
    compose.onNodeWithTag(RUNS_READING, useUnmergedTree = true).assertExists()

    // Read, with no run: it says so.
    state.value = base.copy(runPages = mapOf("refunds-1:false" to SourcePages(listOf(TafRunsPage()))))
    compose.waitForIdle()
    compose.onNodeWithTag(RUNS_NONE, useUnmergedTree = true).assertExists()
    compose.onNodeWithTag(RUNS_READING, useUnmergedTree = true).assertDoesNotExist()

    // The account's time zone changed: every list is dropped, and ITS RUNS is read again.
    state.value = base
    compose.waitForIdle()
    assertEquals(2, reads.count { it == "refunds-1 more=false all=false" })
    compose.onNodeWithTag(RUNS_READING, useUnmergedTree = true).assertExists()
  }

  @Test fun readAgainOverAnEmptyPageItSaysItReadsNotNothingYet() {
    show(base.copy(runPages = mapOf("refunds-1:false" to SourcePages(listOf(TafRunsPage()), loading = true))))
    compose.onNodeWithTag(RUNS_READING, useUnmergedTree = true).assertExists()
    compose.onNodeWithTag(RUNS_NONE, useUnmergedTree = true).assertDoesNotExist()
  }

  @Test fun aFailedReadShowsItsErrorAndNoSpinner() {
    show(base.copy(runPages = mapOf("refunds-1:false" to SourcePages<TafRunsPage>(error = "Couldn't read its runs."))))
    compose.onNodeWithText("Couldn't read its runs.", useUnmergedTree = true).assertExists()
    compose.onNodeWithTag(RUNS_READING, useUnmergedTree = true).assertDoesNotExist()
    compose.onNodeWithTag(RUNS_NONE, useUnmergedTree = true).assertDoesNotExist()
  }

  @Test fun theAllRunsSheetIsReadAgainWhenWhatItReadIsDropped() {
    val state = show(base.copy(runPages = mapOf("refunds-1:false" to SourcePages(listOf(TafRunsPage())))))
    compose.onNodeWithText(bot.tafs.app.model.Words.Taf.showAllRuns, useUnmergedTree = true).performClick()
    compose.waitForIdle()
    assertEquals(1, reads.count { it == "refunds-1 more=false all=true" })
    // Read, then dropped (the account's time zone changed): the open sheet reads it again, never left loading.
    state.value = state.value.copy(runPages = state.value.runPages + ("refunds-1:true" to SourcePages(listOf(TafRunsPage()))))
    compose.waitForIdle()
    state.value = state.value.copy(runPages = state.value.runPages - "refunds-1:true")
    compose.waitForIdle()
    assertEquals(2, reads.count { it == "refunds-1 more=false all=true" })
  }

  /**
   * As the app's model reads: the read first marks the list as being read, then waits on tafs cloud. That mark changes what the
   * view keys its first read on, so a read run inside that effect was cancelled by its own mark, leaving an empty list that was
   * never read again (a spinner for good). Both the card and the all-runs sheet.
   */
  @Test fun aReadIsNotCancelledByMarkingItselfUnderWay() {
    RuntimeEnvironment.setQualifiers("en-w411dp-h891dp-port-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val state = mutableStateOf(base)
    val answers = mapOf("refunds-1:false" to kotlinx.coroutines.CompletableDeferred<Unit>(), "refunds-1:true" to kotlinx.coroutines.CompletableDeferred<Unit>())
    val cancelled = mutableListOf<String>()
    val reading = tafActions { id, _, all ->
      val key = "$id:$all"
      state.value = state.value.copy(runPages = state.value.runPages + (key to SourcePages<TafRunsPage>(loading = true)))
      try { answers.getValue(key).await() } catch (e: kotlinx.coroutines.CancellationException) { cancelled += key; throw e }
      state.value = state.value.copy(runPages = state.value.runPages + (key to SourcePages(listOf(TafRunsPage()))))
    }
    compose.setContent { TafsTheme { TafActivityList(taf, state.value, reading, selection = "", clearSelection = {}) } }
    compose.waitForIdle()
    compose.onNodeWithTag(RUNS_READING, useUnmergedTree = true).assertExists()
    answers.getValue("refunds-1:false").complete(Unit)
    compose.waitForIdle()
    assertEquals(emptyList<String>(), cancelled)
    compose.onNodeWithTag(RUNS_NONE, useUnmergedTree = true).assertExists()
    compose.onNodeWithTag(RUNS_READING, useUnmergedTree = true).assertDoesNotExist()

    compose.onNodeWithText(bot.tafs.app.model.Words.Taf.showAllRuns, useUnmergedTree = true).performClick()
    compose.waitForIdle()
    assertEquals(SourcePages<TafRunsPage>(loading = true), state.value.runPages["refunds-1:true"])
    answers.getValue("refunds-1:true").complete(Unit)
    compose.waitForIdle()
    assertEquals(emptyList<String>(), cancelled)
    assertEquals(SourcePages(listOf(TafRunsPage())), state.value.runPages["refunds-1:true"])
  }

  private fun show(at: AppState): androidx.compose.runtime.MutableState<AppState> {
    RuntimeEnvironment.setQualifiers("en-w411dp-h891dp-port-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val state = mutableStateOf(at)
    compose.setContent { TafsTheme { TafActivityList(taf, state.value, actions, selection = "", clearSelection = {}) } }
    compose.waitForIdle()
    return state
  }
}
