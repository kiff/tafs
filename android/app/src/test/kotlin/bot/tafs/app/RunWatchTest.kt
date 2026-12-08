package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.HttpRequest
import bot.tafs.app.kiff.HttpResponse
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.RunWatchFrame
import bot.tafs.app.kiff.Transport
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.RUN_WATCH_AGAIN
import bot.tafs.app.views.RUN_WATCH_HELD
import bot.tafs.app.views.RUN_WATCH_IDLE
import bot.tafs.app.views.RUN_WATCH_STEP
import bot.tafs.app.views.RunWatch
import bot.tafs.app.views.RunWatchActions
import bot.tafs.app.views.RunWatchSheet
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Watching a run in planque's hosted browser (Coach step 4b), as iOS's: the link is planque's own or refused, each poll's
 * answer reads as planque says it (a JPEG under 300 KB with its step, why it's held, nothing running, ended), and the sheet
 * draws each, with Watch again once the link ends.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class RunWatchTest {
  @get:Rule val compose = createAndroidComposeRule<androidx.activity.ComponentActivity>()

  @Before fun phone() {
    RuntimeEnvironment.setQualifiers("en-w393dp-h852dp-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  private val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte())
  private fun b64(s: String) = java.util.Base64.getEncoder().encodeToString(s.toByteArray())

  @Test fun onlyPlanquesOwnWatchLinkIsTaken() {
    val p = PlanqueClient(object : Transport { override suspend fun send(request: HttpRequest) = HttpResponse(500, ByteArray(0)) }, "https://planque.kiff.dev")
    assertTrue(p.ownsRunWatchLink("https://planque.kiff.dev/browser/watch/abc"))
    assertFalse("another host", p.ownsRunWatchLink("https://evil.example/browser/watch/abc"))
    assertFalse("another scheme", p.ownsRunWatchLink("http://planque.kiff.dev/browser/watch/abc"))
    assertFalse("another port", p.ownsRunWatchLink("https://planque.kiff.dev:8443/browser/watch/abc"))
    assertFalse("a query", p.ownsRunWatchLink("https://planque.kiff.dev/browser/watch/abc?x=1"))
    assertFalse("a fragment", p.ownsRunWatchLink("https://planque.kiff.dev/browser/watch/abc#x"))
    assertFalse("no token", p.ownsRunWatchLink("https://planque.kiff.dev/browser/watch/"))
    assertFalse("another path", p.ownsRunWatchLink("https://planque.kiff.dev/oauth/pick"))
    assertFalse("deeper", p.ownsRunWatchLink("https://planque.kiff.dev/browser/watch/abc/frame"))
    assertFalse("a dot token leaves the watch route", p.ownsRunWatchLink("https://planque.kiff.dev/browser/watch/.."))
    assertFalse("a dot token", p.ownsRunWatchLink("https://planque.kiff.dev/browser/watch/."))
    assertFalse("user info", p.ownsRunWatchLink("https://x@planque.kiff.dev/browser/watch/abc"))
  }

  @Test fun aLinkNotPlanquesIsNeverPolled() = runBlocking {
    var asked = 0
    val p = PlanqueClient(object : Transport { override suspend fun send(request: HttpRequest): HttpResponse { asked++; return HttpResponse(200, jpeg) } }, "https://planque.kiff.dev")
    assertEquals(RunWatchFrame.Ended, p.runWatchFrame("https://evil.example/browser/watch/abc"))
    assertEquals(0, asked)
  }

  @Test fun eachAnswerReadsAsPlanqueSaysIt() {
    val pic = RunWatchFrame.read(200, "image/jpeg", b64("Opened the order page"), "2026-12-07T17:00:00Z", jpeg) as RunWatchFrame.Picture
    assertEquals("Opened the order page", pic.step)
    assertEquals(java.time.Instant.parse("2026-12-07T17:00:00Z"), pic.at)
    assertNull("a picture that isn't a JPEG is never shown", RunWatchFrame.read(200, "image/jpeg", null, null, byteArrayOf(1, 2, 3)))
    assertEquals(RunWatchFrame.Held("look_too_big", null), RunWatchFrame.read(200, "image/jpeg", null, null, jpeg + ByteArray(RunWatchFrame.LARGEST)))
    assertEquals(RunWatchFrame.Held("look_payment", "Checkout"), RunWatchFrame.read(200, "application/json", null, null, """{"held":"look_payment","step":"Checkout"}""".toByteArray()))
    assertEquals(RunWatchFrame.Idle, RunWatchFrame.read(200, "application/json", null, null, """{"idle":true}""".toByteArray()))
    assertEquals(RunWatchFrame.Ended, RunWatchFrame.read(200, "application/json", null, null, """{"ended":true}""".toByteArray()))
    assertEquals(RunWatchFrame.Ended, RunWatchFrame.read(404, null, null, null, ByteArray(0)))
    assertNull("any other status is an error", RunWatchFrame.read(500, null, null, null, ByteArray(0)))
    assertNull("an answer of no known shape is an error", RunWatchFrame.read(200, "application/json", null, null, """{"other":1}""".toByteArray()))
  }

  @Test fun offeredOnlyForAHostedConnectionOnKiffToWhoeverManagesTheTaf() {
    assertTrue("on from Android 182, on the owner's yes", RunWatch.ON)
    assertTrue(RunWatch.offered("cloud", Mode.kiff, manages = true, on = true))
    assertFalse("the owner's own Chrome", RunWatch.offered("chrome", Mode.kiff, manages = true, on = true))
    assertFalse("not managing the taf", RunWatch.offered("cloud", Mode.kiff, manages = false, on = true))
    assertFalse("the sample", RunWatch.offered("cloud", Mode.sample, manages = true, on = true))
    assertFalse("switched off", RunWatch.offered("cloud", Mode.kiff, manages = true, on = false))
    assertTrue("on by default", RunWatch.offered("cloud", Mode.kiff, manages = true))
  }

  private fun sheet(frames: MutableList<RunWatchFrame>, starts: MutableList<String> = mutableListOf()) {
    compose.setContent {
      TafsTheme {
        RunWatchSheet("g_1", RunWatchActions(
          start = { starts += it; "https://planque.kiff.dev/browser/watch/t" },
          frame = { if (frames.size > 1) frames.removeAt(0) else frames.first() },
        )) {}
      }
    }
    compose.waitForIdle()
  }

  /** The watched page is never in the recents snapshot, a screenshot or a shared screen: secure while open, and after, not. */
  @Test fun theWatchedPageIsSecureWhileTheSheetIsOpen() {
    val open = androidx.compose.runtime.mutableStateOf(true)
    compose.setContent {
      TafsTheme {
        if (open.value) RunWatchSheet("g_1", RunWatchActions(
          start = { "https://planque.kiff.dev/browser/watch/t" },
          frame = { RunWatchFrame.Idle },
        )) {}
      }
    }
    compose.waitForIdle()
    val secure = android.view.WindowManager.LayoutParams.FLAG_SECURE
    assertTrue("secure while watching", compose.activity.window.attributes.flags and secure != 0)
    open.value = false
    compose.waitForIdle()
    assertEquals("and not once closed", 0, compose.activity.window.attributes.flags and secure)
    // The sheet's own window asks for it too, as the Chrome sheet's does.
    val source = java.io.File("src/main/kotlin/bot/tafs/app/views/RunWatchViews.kt").readText()
    assertTrue(source.contains("containerColor = Theme.background, secure = true)"))
  }

  @Test fun aHeldPageSaysWhyAndShowsItsStep() {
    sheet(mutableListOf(RunWatchFrame.Held("look_payment", "Checkout")))
    compose.onNodeWithTag(RUN_WATCH_HELD).assertIsDisplayed()
    compose.onNodeWithText(Words.WatchRun.payment).assertIsDisplayed()
    compose.onNodeWithTag(RUN_WATCH_STEP).assertIsDisplayed()
  }

  @Test fun nothingRunningSaysSo() {
    sheet(mutableListOf(RunWatchFrame.Idle))
    compose.onNodeWithTag(RUN_WATCH_IDLE).assertIsDisplayed()
  }

  @Test fun anEndedLinkOffersWatchAgainWhichAsksForANewOne() {
    val starts = mutableListOf<String>()
    sheet(mutableListOf(RunWatchFrame.Ended), starts)
    compose.onNodeWithText(Words.WatchRun.ended).assertIsDisplayed()
    compose.onNodeWithTag(RUN_WATCH_AGAIN).performClick()
    compose.waitForIdle()
    assertEquals(listOf("g_1", "g_1"), starts)
  }
}
