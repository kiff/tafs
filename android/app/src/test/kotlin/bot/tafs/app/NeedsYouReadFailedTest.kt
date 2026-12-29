package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.NEEDS_YOU_READ_FAILED
import bot.tafs.app.views.NeedsYouView
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLog

/**
 * Needs you after a read that failed: what it shows is the read before, so it says the last one failed, where the list is
 * drawn, with Try again; never a list from before drawn as if it were now (one answer for two states).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class NeedsYouReadFailedTest {
  @get:Rule val compose = createComposeRule()

  private fun draw(state: AppState, refreshed: MutableList<Int>) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { NeedsYouView(state, onAnswer = { _, _ -> }, onRefresh = { refreshed += 1 }) } }
  }

  @Test fun aListReadBeforeSaysTheLastReadFailedWithTryAgain() {
    val refreshed = mutableListOf<Int>()
    draw(AppState(mode = Mode.kiff, listLoaded = true, unreachable = "Can't reach KIFF"), refreshed)
    compose.onNodeWithTag(NEEDS_YOU_READ_FAILED).assertIsDisplayed()
    compose.onNodeWithText("Can't reach KIFF").assertIsDisplayed()
    compose.onNodeWithText(Words.Common.tryAgain).performClick()
    compose.waitForIdle()
    assertEquals(1, refreshed.size)
  }

  @Test fun aReadThatWorkedSaysNothingOfIt() {
    draw(AppState(mode = Mode.kiff, listLoaded = true), mutableListOf())
    compose.onNodeWithTag(NEEDS_YOU_READ_FAILED).assertDoesNotExist()
  }

  /** A list never read says so its own way (it's reading, or couldn't be read): the line isn't said twice. */
  @Test fun aListNeverReadSaysItsOwnWayNotTwice() {
    draw(AppState(mode = Mode.kiff, listLoaded = true, listUnread = true, unreachable = "Can't reach KIFF"), mutableListOf())
    compose.onNodeWithTag(NEEDS_YOU_READ_FAILED).assertDoesNotExist()
  }

  /** The model: a later refresh whose held list fails says so, and the device's log says which read, by class, numbers only. */
  @Test fun aHeldListThatFailsLaterIsSaidAndLoggedByWhichRead() = runTest {
    ShadowLog.clear()
    val transport = FakeTransport()
    val secrets = InMemorySecretStore()
    val auth = FakeAuthenticator()
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 500, """{"error":"no"}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    val m = testModel(auth = auth, transport = transport, secrets = secrets, clock = { Instant.parse("2026-12-29T16:00:00Z") }, signer = softwareSigner(auth), start = false)
    m.restore()
    m.refresh()
    assertTrue(m.state.value.listLoaded)
    assertNotNull("the failed read is said", m.state.value.unreachable)
    val line = ShadowLog.getLogsForTag(AppModel.REFRESH_LOG).map { it.msg }
    assertTrue(line.toString(), line.any { it.startsWith("held read failed: ") && it.contains(" ms") })
  }
}
