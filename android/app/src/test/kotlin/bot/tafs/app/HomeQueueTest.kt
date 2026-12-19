package bot.tafs.app

import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.CardExceptions
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.TafState
import bot.tafs.app.views.TAF_ROW_FACE
import bot.tafs.app.views.TafRow
import bot.tafs.app.views.homeQueue
import androidx.compose.ui.unit.dp
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Home as the design book's page 2 proposes on Android: Needs you's one entrance (the count, then up to two waiting jobs whole,
 * as the iPhone's), and each taf's row on one text edge, its state stacking under the name when a translation is long.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class HomeQueueTest {
  @get:Rule val compose = createComposeRule()

  private fun taf(id: String, name: String, state: TafState = TafState.working) =
    Taf(id = id, name = name, job = name, tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "c-$id", state = state)

  private fun held(id: String, taf: String) = KiffMapping.held(
    KiffClient.json.decodeFromString<CardExceptions>(
      """{"exceptions":[{"id":"$id","subject":"$taf","action":"pay","title":"Pay Atlas Freight","status":"held","reason_text":"Over","created_at":"2026-11-28T19:00:00Z","expires_at":"2099-01-01T00:00:00Z","arguments":{}}]}""",
    ).exceptions.single(),
  ).copy(tafId = taf)

  @Test fun theQueueIsUpToTwoWaitingJobsEachWithItsTaf() {
    val state = AppState(
      mode = Mode.kiff, ready = true,
      tafs = listOf(taf("a", "Bill pay"), taf("b", "Deploys")),
      held = listOf(held("1", "a"), held("2", "gone"), held("3", "b"), held("4", "a")),
    )
    // In Needs you's order, a call whose taf isn't read left out, and two at most: the rest are a tap away.
    assertEquals(listOf("1" to "Bill pay", "3" to "Deploys"), homeQueue(state).map { it.first.kiffId to it.second.name })
    assertTrue(homeQueue(state.copy(held = emptyList())).isEmpty())
  }

  @Test fun theQueueAndTheRowsAreThePagesOwn() {
    val src = File("src/main/kotlin/bot/tafs/app/views/HomeView.kt").readText()
    assertFalse("the one-call strip is gone", "NeedsYouStrip" in src)
    // The whole block is one entrance, the count leads it with a caret that follows the reading direction, and each job is whole.
    assertTrue("homeQueue(state).takeIf { it.isNotEmpty() }?.let { queue -> item { NeedsYouQueue(state.needsYouWords, queue, onNeedsYou) } }" in src)
    assertTrue("bot.tafs.app.design.Caret(bot.tafs.app.design.forward()" in src)
    val queue = src.substring(src.indexOf("private fun NeedsYouQueue(")).let { it.substring(0, it.indexOf("\n}\n")) }
    assertFalse("never cut short", "maxLines" in queue || "Ellipsis" in queue)
    // Said once: the headline drops the count while the block shows it.
    assertTrue("if (homeQueue(state).isEmpty()) Text(state.needsYouWords" in src)
    // One text edge: an 18 dp inset, a 38 dp face and a 12 dp gap.
    assertEquals(38.dp, TAF_ROW_FACE)
    val row = src.substring(src.indexOf("fun TafRow(")).let { it.substring(0, it.indexOf("\n}\n")) }
    assertTrue(".padding(18.dp)," in row)
    assertTrue("Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {\n      bot.tafs.app.design.TafFace(taf, TAF_ROW_FACE)" in row)
  }

  @Config(qualifiers = "en-w220dp-h800dp-port")
  @Test fun aLongNameMovesTheStateUnderItInsteadOfCuttingEither() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val long = "Überfällige Rechnungserinnerungen für Großkunden"
    compose.setContent { TafsTheme { TafRow(taf("a", long)) {} } }
    val name = compose.onNodeWithText(long, useUnmergedTree = true).getBoundsInRoot()
    val state = compose.onNodeWithText(bot.tafs.app.model.Words.Taf.State.working, useUnmergedTree = true).getBoundsInRoot()
    assertTrue("the state is under the name: name=$name state=$state", state.top >= name.bottom)
  }

  @Config(qualifiers = "en-w400dp-h800dp-port")
  @Test fun aShortNameKeepsTheStateBesideIt() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { TafRow(taf("a", "Refunds")) {} } }
    val name = compose.onNodeWithText("Refunds", useUnmergedTree = true).getBoundsInRoot()
    val state = compose.onNodeWithText(bot.tafs.app.model.Words.Taf.State.working, useUnmergedTree = true).getBoundsInRoot()
    assertTrue("the state beside the name: name=$name state=$state", state.left >= name.right && state.top < name.bottom)
  }
}
