package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Ready
import bot.tafs.app.model.Res
import bot.tafs.app.views.READY_HIDE
import bot.tafs.app.views.READY_OPTIONAL_TOGGLE
import bot.tafs.app.views.ReadyChecklist
import bot.tafs.app.views.readyGoTag
import bot.tafs.app.views.readyStepTag
import bot.tafs.app.views.readyWorkingTag
import bot.tafs.app.views.readsReadyOnReturn
import bot.tafs.app.views.showsReady
import java.io.File
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * "Get tafs ready" on Home (app 1.2): tafs cloud's steps, ticked only where tafs cloud says done, the optional ones behind Show,
 * gone once every required step is done or this phone hid it.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h1600dp-port")
class ReadyChecklistTest {
  @get:Rule val compose = createComposeRule()

  private fun ready(name: String): Ready = KiffClient.json.decodeFromJsonElement(
    Ready.serializer(), KiffClient.json.parseToJsonElement(File("../../contracts/$name.json").readText()).jsonObject["answer"]!!,
  )

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  @Test fun aNewAccountSeesFiveStepsToDoAndNoOptionalOnesUntilShow() {
    val r = ready("tafs-ready")
    compose.setContent { TafsTheme { ReadyChecklist(r, onStep = {}, onHide = {}) } }
    compose.onNodeWithText("Get tafs ready").assertIsDisplayed()
    compose.onNodeWithText("0 of 5 done").assertIsDisplayed()
    listOf("plan", "alerts", "app", "job", "card").forEach { compose.onNodeWithTag(readyGoTag(it)).assertIsDisplayed() }
    compose.onAllNodesWithTag(readyStepTag("watch")).assertCountEquals(0)
    compose.onNodeWithTag(READY_OPTIONAL_TOGGLE).performClick()
    listOf("chrome", "computer", "watch").forEach { compose.onNodeWithTag(readyStepTag(it)).assertIsDisplayed() }
  }

  @Test fun aStepTafsCloudCouldntReadIsStillToDo() {
    val r = ready("tafs-ready-some")
    compose.setContent { TafsTheme { ReadyChecklist(r, onStep = {}, onHide = {}) } }
    compose.onNodeWithText("3 of 5 done").assertIsDisplayed()
    // app is unknown: its button stays; plan is done: no button.
    compose.onNodeWithTag(readyGoTag("app")).assertIsDisplayed()
    compose.onAllNodesWithTag(readyGoTag("plan")).assertCountEquals(0)
  }

  @Test fun aStepThatsRunningShowsItsSpinnerInPlaceOfItsButton() {
    val r = ready("tafs-ready")
    val tapped = mutableListOf<String>()
    compose.setContent { TafsTheme { ReadyChecklist(r, onStep = { tapped += it }, onHide = {}, working = "alerts") } }
    compose.onNodeWithTag(readyWorkingTag("alerts")).assertIsDisplayed()
    compose.onAllNodesWithTag(readyGoTag("alerts")).assertCountEquals(0)
    // The other steps keep their buttons.
    compose.onNodeWithTag(readyGoTag("card")).assertIsDisplayed()
    compose.onAllNodesWithTag(readyWorkingTag("card")).assertCountEquals(0)
    compose.onNodeWithTag(readyStepTag("alerts")).performClick()
    assertTrue(tapped.isEmpty())
  }

  @Test fun homeReadsTheStepsAgainOnlyWhenItsBackWithAStepToDo() {
    val some = ready("tafs-ready-some")
    val done = ready("tafs-ready").let { r -> Ready(r.steps.map { if (it.optional) it else it.copy(state = "done") }) }
    assertTrue(done.complete)
    // Back on Home after a step's screen, a step still to do: read again.
    assertTrue(readsReadyOnReturn(left = true, ready = some, hidden = false))
    // Every step done, or the checklist hidden on this phone: nothing to read.
    assertFalse(readsReadyOnReturn(left = true, ready = done, hidden = false))
    assertFalse(readsReadyOnReturn(left = true, ready = some, hidden = true))
    // Home never left (the first draw): the refresh already read them.
    assertFalse(readsReadyOnReturn(left = false, ready = some, hidden = false))
    // No steps read yet (the first read failed): tried again on the way back.
    assertTrue(readsReadyOnReturn(left = true, ready = null, hidden = false))
  }

  @Test fun homeAsksTheModelToReadTheStepsWhenItsShownAgain() {
    // SignedInView's return to Home goes through readsReadyOnReturn to model.reloadReady(): never a local tick.
    val main = File("src/main/kotlin/bot/tafs/app/MainActivity.kt").readText()
    val effect = main.substringAfter("LaunchedEffect(homeShown) {").substringBefore("\n  }\n")
    assertTrue(effect, effect.contains("readsReadyOnReturn(homeWasLeft, planAndReady.readySteps, planAndReady.readyHidden)"))
    assertTrue(effect, effect.contains("if (read) model.reloadReady()"))
  }

  @Test fun aStepsButtonSaysWhichStepAndHideHidesIt() {
    val r = ready("tafs-ready")
    val tapped = mutableListOf<String>()
    var hidden = false
    compose.setContent { TafsTheme { ReadyChecklist(r, onStep = { tapped += it }, onHide = { hidden = true }) } }
    compose.onNodeWithTag(readyGoTag("card")).performClick()
    compose.onNodeWithTag(READY_HIDE).performClick()
    assertEquals(listOf("card"), tapped)
    assertTrue(hidden)
  }

  /** A step tafs cloud lists twice is drawn and counted once, the first listed: "N of 5" never counts a repeat. */
  @Test fun aRepeatedStepIsDrawnAndCountedOnceTheFirstListed() {
    val r = ready("tafs-ready")
    val plan = r.steps.first { it.id == "plan" }
    val twice = Ready(listOf(plan.copy(state = "done")) + r.steps + listOf(plan.copy(state = "todo")))
    assertEquals(r.shown.map { it.id }, twice.shown.map { it.id })
    assertEquals(1, twice.shown.count { it.id == "plan" })
    assertTrue("the first listed wins", twice.shown.first { it.id == "plan" }.done)
    assertEquals(r.required.size, twice.required.size)
    assertEquals(r.done + if (plan.done) 0 else 1, twice.done)
  }

  @Test fun itLeavesHomeOnceDoneOrHidden() {
    val r = ready("tafs-ready")
    assertTrue(showsReady(r, hidden = false))
    assertFalse(showsReady(r, hidden = true))
    assertFalse(showsReady(null, hidden = false))
    val done = Ready(r.steps.map { if (it.optional) it else it.copy(state = "done") })
    assertFalse(showsReady(done, hidden = false))
  }
}
