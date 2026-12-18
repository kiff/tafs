package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.HeldReply
import bot.tafs.app.kiff.HeldReplyWords
import bot.tafs.app.kiff.Home
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.Res
import bot.tafs.app.views.HeldReplyCard
import bot.tafs.app.views.NeedsYouView
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A held door reply as the owner sees it (docs/doors.md): tafs cloud's line, the exact text that would go, Send and Don't send in
 * tafs cloud's words; and in Needs you, the taf listed with its newest reply's line, opening it where the reply is answered.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class HeldReplyCardTest {
  @get:Rule val compose = createComposeRule()

  private val reply = HeldReply(
    run = "run_7", door = "door_1", to = "Ben", subject = "Re: refund",
    text = "Hello Ben,\n\nYour refund for order T-3001 is on its way.", at = Instant.parse("2026-10-28T08:59:00Z"), textSha256 = "a".repeat(64),
    words = HeldReplyWords("Refunds wrote a reply to Ben. It waits for you to send it.", "Send", "Don't send", "Send this reply to Ben", "It changed."),
  )

  @Test fun theCardShowsTheExactTextAndTafsCloudsButtons() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val pressed = mutableListOf<String>()
    compose.setContent {
      TafsTheme { HeldReplyCard(reply, busy = false, send = { pressed += "send"; true }, discard = { pressed += "discard"; true }) }
    }
    compose.onNodeWithText(reply.words!!.line).assertExists()
    compose.onNodeWithText("Re: refund").assertExists()
    compose.onNodeWithTag("reply-text").assertExists()
    compose.onNodeWithText(reply.text).assertExists()
    compose.onNodeWithText("Don't send").performClick()
    compose.onNodeWithText("Send").performClick()
    compose.waitForIdle()
    assertEquals(listOf("discard", "send"), pressed)
  }

  @Test fun aReplyHeldOverAConcernSaysWhyInTafsCloudsWords() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    // As tafs cloud sends it: the reasons in the person's language, one not text (left out), and a host carrying a direction mark.
    val read = KiffClient.json.decodeFromString<bot.tafs.app.kiff.DoorsRead>(
      """{"replies":[{"run":"run_8","door":"door_1","to":"Ana","text":"Is it ours?","at":"2026-12-01T11:25:30Z","text_sha256":"${"b".repeat(64)}",
        "words":{"line":"KIFF support wrote a reply to Ana. It waits for you to send it.","send":"Send","discard":"Don't send","prompt":"Send it","changed":"It changed."},
        "concerns":["it links a site this door doesn't allow (kiff-login.\u202Eexample)",7]}]}""",
    )
    val held = read.replies.single()
    // Drawn with no direction character; the entry that isn't text is left out, and said.
    assertEquals(listOf("it links a site this door doesn't allow (kiff-login.example)"), held.concerns)
    assertEquals(true, held.heldConcerns.unread)
    compose.setContent { TafsTheme { HeldReplyCard(held, busy = false, send = { true }, discard = { true }) } }
    compose.onAllNodesWithTag("reply-concern").assertCountEquals(1)
    compose.onNodeWithText("it links a site this door doesn't allow (kiff-login.example)").assertExists()
    compose.onNodeWithTag("reply-concern-unread").assertExists()
    compose.onNodeWithText(bot.tafs.app.model.Words.Door.heldReasonUnread).assertExists()
  }

  @Test fun reasonsThatArentAListSayTheyCouldntBeRead() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val read = KiffClient.json.decodeFromString<bot.tafs.app.kiff.DoorsRead>(
      """{"replies":[{"run":"run_9","door":"door_1","to":"Ana","text":"Hi","at":"2026-12-01T11:25:30Z","text_sha256":"${"c".repeat(64)}",
        "words":{"line":"KIFF support wrote a reply to Ana. It waits for you to send it.","send":"Send","discard":"Don't send","prompt":"Send it","changed":"It changed."},
        "concerns":{"code":"off_list_link"}}]}""",
    )
    val held = read.replies.single()
    assertEquals(emptyList<String>(), held.concerns)
    assertEquals(true, held.heldConcerns.unread)
    compose.setContent { TafsTheme { HeldReplyCard(held, busy = false, send = { true }, discard = { true }) } }
    compose.onAllNodesWithTag("reply-concern").assertCountEquals(0)
    compose.onNodeWithTag("reply-concern-unread").assertExists()
  }

  @Test fun aReplyHeldOnlyBecauseRepliesAskFirstHasNoReasonLine() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { HeldReplyCard(reply, busy = false, send = { true }, discard = { true }) } }
    compose.onAllNodesWithTag("reply-concern").assertCountEquals(0)
    compose.onAllNodesWithTag("reply-concern-unread").assertCountEquals(0)
  }

  @Test fun needsYouListsATafWithAHeldReplyInItsOwnLine() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val taf = KiffMapping.taf(
      KiffClient.json.decodeFromString<Home>(
        """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true},
          "doors":[{"app":"email","replies":1,"reply_line":"Refunds wrote a reply to Ben. It waits for you to send it."}]}]}""",
      ).tafs.single(),
      "You",
    )
    val opened = mutableListOf<String>()
    compose.setContent { TafsTheme { NeedsYouView(AppState(mode = Mode.kiff, tafs = listOf(taf)), onAnswer = { _, _ -> }, onOpenKnocks = { opened += it }) } }
    compose.onNodeWithText("Refunds wrote a reply to Ben. It waits for you to send it.").assertExists()
    compose.onAllNodesWithTag("knocked-${taf.id}").assertCountEquals(0)
    compose.onNodeWithTag("replying-${taf.id}").performClick()
    assertEquals(listOf(taf.id), opened)
    // No run or no words from tafs cloud: no Set aside on the row.
    compose.onAllNodesWithTag("set-aside-reply-${taf.id}").assertCountEquals(0)
  }

  // A held reply's row sets it aside in tafs cloud's words, for that reply's run: nothing is sent, and the row doesn't open the taf.
  @Test fun aHeldRepliesRowSetsItAsideInTafsCloudsWords() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val taf = KiffMapping.taf(
      KiffClient.json.decodeFromString<Home>(
        """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true},
          "doors":[{"app":"email","replies":1,"reply_line":"Refunds wrote a reply to Ben. It waits for you to send it.","reply_run":"run_7","reply_set_aside":"Set aside"}]}]}""",
      ).tafs.single(),
      "You",
    )
    assertEquals("run_7", taf.heldReplyRun)
    val setAside = mutableListOf<String>()
    val opened = mutableListOf<String>()
    compose.setContent {
      TafsTheme { NeedsYouView(AppState(mode = Mode.kiff, tafs = listOf(taf)), onAnswer = { _, _ -> }, onOpenKnocks = { opened += it }, onSetAsideReply = { setAside += it }) }
    }
    compose.onNodeWithTag("set-aside-reply-${taf.id}").assertTextEquals("Set aside").performClick()
    assertEquals(listOf(taf.id), setAside)
    assertEquals(emptyList<String>(), opened)
    // Words without a run, or a run without words: neither is drawn.
    val noRun = KiffMapping.taf(
      KiffClient.json.decodeFromString<Home>(
        """{"tafs":[{"id":"taf_2","name":"Bills","kiff_agent":"bills-1","color":1,"state":"idle","card":{"ids":["c2"],"active":true},
          "doors":[{"app":"email","replies":1,"reply_line":"Bills wrote a reply.","reply_set_aside":"Set aside"}]}]}""",
      ).tafs.single(),
      "You",
    )
    assertEquals(null, noRun.heldReplyRun)
    assertEquals(null, noRun.heldReplySetAside)
    val noWords = KiffMapping.taf(
      KiffClient.json.decodeFromString<Home>(
        """{"tafs":[{"id":"taf_3","name":"Bills","kiff_agent":"bills-1","color":1,"state":"idle","card":{"ids":["c3"],"active":true},
          "doors":[{"app":"email","replies":1,"reply_line":"Bills wrote a reply.","reply_run":"run_8"}]}]}""",
      ).tafs.single(),
      "You",
    )
    assertEquals(null, noWords.heldReplyRun)
    assertEquals(null, noWords.heldReplySetAside)
  }

  private fun setAsideTaf() = KiffMapping.taf(
    KiffClient.json.decodeFromString<Home>(
      """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true},
        "doors":[{"app":"email","replies":1,"reply_line":"Refunds wrote a reply to Ben.","reply_run":"run_7","reply_set_aside":"Set aside"}]}]}""",
    ).tafs.single(),
    "You",
  )

  // With nothing to set it aside with (not KIFF mode), the row has no Set aside.
  @Test fun setAsideIsLeftOutWithNoAction() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val taf = setAsideTaf()
    compose.setContent { TafsTheme { NeedsYouView(AppState(mode = Mode.kiff, tafs = listOf(taf)), onAnswer = { _, _ -> }, onOpenKnocks = { }, onSetAsideReply = null) } }
    // The row itself is drawn: only its Set aside is left out.
    compose.onAllNodesWithTag("replying-${taf.id}").assertCountEquals(1)
    compose.onAllNodesWithTag("set-aside-reply-${taf.id}").assertCountEquals(0)
  }

  // One that didn't go says why under the row, in the person's words; the Set aside stays to try again.
  @Test fun aSetAsideThatDidntGoIsSaidUnderTheRow() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val taf = setAsideTaf()
    compose.setContent {
      TafsTheme {
        NeedsYouView(
          AppState(mode = Mode.kiff, tafs = listOf(taf)), onAnswer = { _, _ -> }, onOpenKnocks = { }, onSetAsideReply = { },
          setAsideErrors = mapOf(taf.id to "Not done: didn't reach the server."),
        )
      }
    }
    compose.onNodeWithTag("set-aside-reply-${taf.id}").assertTextEquals("Set aside")
    compose.onNodeWithTag("set-aside-error-${taf.id}", useUnmergedTree = true).assertTextEquals("Not done: didn't reach the server.")
  }
}
