package bot.tafs.app

import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.font.FontStyle
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.app.VoiceCalls
import bot.tafs.app.design.MascotState
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.VoiceAudio
import bot.tafs.app.kiff.VoiceDialer
import bot.tafs.app.kiff.VoiceLine
import bot.tafs.app.kiff.VoiceLineListener
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.TafState
import bot.tafs.app.model.Words
import bot.tafs.app.views.CALL_ABOUT
import bot.tafs.app.views.CALL_DISCLOSURE
import bot.tafs.app.views.CALL_END
import bot.tafs.app.views.CALL_NOTE
import bot.tafs.app.views.CALL_STATUS
import bot.tafs.app.views.noteLine
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.TALK_BUTTON
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TafChatView
import bot.tafs.app.kiff.RunResult
import bot.tafs.app.views.talkFace
import bot.tafs.app.views.resultArrived
import java.io.File
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * Talk and the call as the voice design draws them (F as refined, 6 Dec): Talk is the mascot just above the box, never in it, with
 * the taf's state on its face; the call has one End call, which ends it and lands in the chat; About voice shows tafs cloud's
 * consent words over the call; and a call ends when the app leaves the screen. Driven by tafs cloud's own voice answers
 * (contracts/voice-call.json) on a fake transport.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class VoiceDesignTest {
  @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

  private val contract = KiffClient.json.parseToJsonElement(File("../../contracts/voice-call.json").readText()).jsonObject["answer"]!!.jsonObject
  private val transport = FakeTransport()
  private val scope = TestScope()
  private var listener: VoiceLineListener? = null
  private val sent = mutableListOf<String>()

  private val voice = VoiceCalls(
    TafsCloud(transport, token = "at_1"), scope,
    audio = { object : VoiceAudio {
      override fun startMic(onPcm: (ByteArray, Int) -> Unit) = true
      override fun play(pcm: ByteArray) {}
      override fun flush() {}
      override fun stop() {}
    } },
    dialer = VoiceDialer { _, l -> listener = l; object : VoiceLine {
      override fun text(message: String) = true.also { sent += message }
      override fun audio(pcm: ByteArray) = true
      override fun close() {}
    } },
    language = { "en" }, cloudId = { "taf_1" },
  )

  private fun taf(state: TafState = TafState.idle) = Taf(
    id = "inbox-1", name = "Inbox summaries", job = "Summarise the inbox", tools = emptyList(), colorIndex = 1,
    card = Card(emptyList(), "You"), cloudId = "taf_1", state = state,
  )
  private val state = AppState(
    mode = Mode.kiff, ready = true, tafs = listOf(taf()), kiffAccount = Account("t_01", "acme", capabilities = listOf("cards.manage")),
    access = mapOf("inbox-1" to Access(use = true, oversee = true, manage = true)),
  )
  private val actions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}, openPlan = {}),
    connections = ConnectionActions({}, { false }),
    voice = voice,
  )

  private val given = JsonObject(contract["consent_read"]!!.jsonObject + ("consent" to contract["consent_given"]!!.jsonObject["consent"]!!))

  @Before fun words() {
    RuntimeEnvironment.setQualifiers("en-w384dp-h682dp-port-450dpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  private fun chat(read: JsonObject = given) {
    transport.answer("GET /v1/me/voice", 200, read.toString())
    voice.offered("inbox-1", true)
    compose.setContent { TafsTheme { TafChatView("inbox-1", state, actions) } }
    scope.runCurrent()
    compose.waitForIdle()
  }

  /** A call to the taf, open and thinking, with the person's words heard. */
  private fun call() {
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, contract["start"]!!.jsonObject["answer"]!!.toString())
    voice.talk("inbox-1")
    scope.runCurrent()
    listener!!.onOpen()
    listener!!.onText("""{"type":"state","state":"thinking"}""")
    listener!!.onText("""{"type":"words","turn":"t1","text":"What came in this afternoon?"}""")
    scope.runCurrent()
    compose.waitForIdle()
  }

  @Test fun talksFaceIsTheTafsStateAsTafsCloudNamesIt() {
    assertEquals(MascotState.Working, talkFace(TafState.working))
    assertEquals(MascotState.NeedsYou, talkFace(TafState.waiting))
    for (other in listOf(TafState.idle, TafState.paused, TafState.revoked, TafState.halted, null)) assertEquals(MascotState.Idle, talkFace(other))
  }

  @Test fun successIsAResultArrivingInTheChatNeverOneAlreadyThere() {
    fun run(state: RunResult.State, answer: String? = "Three new mails.") =
      RunResult(id = "result.r1", at = "2026-12-08T05:00:00Z", session = "s1", run = "r1", from = "By hand", state = state, answer = answer)
    val working = mapOf("result.r1" to RunResult.State.working)
    assertTrue("working, then done with an answer", resultArrived(working, listOf(run(RunResult.State.done))))
    assertTrue("waiting, then done", resultArrived(mapOf("result.r1" to RunResult.State.waiting), listOf(run(RunResult.State.done))))
    assertFalse("first seen already done: nothing says it arrived now", resultArrived(emptyMap(), listOf(run(RunResult.State.done))))
    assertFalse("done, read again", resultArrived(mapOf("result.r1" to RunResult.State.done), listOf(run(RunResult.State.done))))
    assertFalse("stopped isn't a result", resultArrived(working, listOf(run(RunResult.State.stopped))))
    assertFalse("done with nothing to show", resultArrived(working, listOf(run(RunResult.State.done, answer = null))))
    assertFalse("done with a blank answer", resultArrived(working, listOf(run(RunResult.State.done, answer = ""))))
    assertFalse("done with only spaces and a line break", resultArrived(working, listOf(run(RunResult.State.done, answer = "  \n"))))
    val card = bot.tafs.app.kiff.TafResult(bot.tafs.app.kiff.TafResult.Kind.summary, "Inbox", "Three new mails.")
    assertTrue("done with a result card and no answer", resultArrived(working, listOf(run(RunResult.State.done, answer = null).copy(result = card))))
    assertFalse("still working", resultArrived(working, listOf(run(RunResult.State.working))))
  }

  @Test fun aResultThatCameWhileTheChatWasAwayDoesntBounceTalkOnReturn() {
    fun run(id: String, state: RunResult.State) =
      RunResult(id = id, at = "2026-12-08T05:00:00Z", session = "s1", run = id, from = "By hand", state = state, answer = "Three new mails.")
    val seen = bot.tafs.app.views.RunsSeen()
    assertFalse("first read", seen.read(listOf(run("result.r1", RunResult.State.working))))
    // The app goes out of sight, the run finishes meanwhile, and the first read back only sets what's shown.
    seen.stopped()
    assertFalse("finished while away", seen.read(listOf(run("result.r1", RunResult.State.done))))
    // On screen again, a run that finishes in view still bounces it.
    assertFalse(seen.read(listOf(run("result.r1", RunResult.State.done), run("result.r2", RunResult.State.working))))
    assertTrue("finished in view", seen.read(listOf(run("result.r1", RunResult.State.done), run("result.r2", RunResult.State.done))))
    // Without the stop, the same finish would bounce it.
    val stayed = bot.tafs.app.views.RunsSeen()
    stayed.read(listOf(run("result.r1", RunResult.State.working)))
    assertTrue(stayed.read(listOf(run("result.r1", RunResult.State.done))))
  }

  @Test fun talkIsTheMascotJustAboveTheBoxNeverInIt() {
    chat()
    val talk = compose.onNodeWithTag(TALK_BUTTON)
    talk.assertContentDescriptionEquals(Words.Voice.Bubble.label("Inbox summaries")).assertHasClickAction().assertIsDisplayed()
    // Above the box: Talk ends where the box's first line starts, or higher.
    val box = compose.onNodeWithText(Words.Chat.messageTaf("Inbox summaries")).getUnclippedBoundsInRoot()
    assertTrue("Talk sits above the box", talk.getUnclippedBoundsInRoot().bottom <= box.top)
    // One Talk, and its word under the mascot, not a word inside the box's row.
    compose.onNodeWithText(Words.Voice.Bubble.talk).assertDoesNotExist() // merged into Talk's one button for TalkBack
  }

  @Test fun noTalkUntilTafsCloudTurnsCallsOn() {
    chat(JsonObject(given + ("on" to JsonPrimitive(false))))
    compose.onNodeWithTag(TALK_BUTTON).assertDoesNotExist()
  }

  @Test fun talkIsDrawnOnlyWhereTheTafsChatReadSaysACallWouldStart() {
    chat()
    compose.onNodeWithTag(TALK_BUTTON).assertIsDisplayed()
    voice.offered("inbox-1", false)
    compose.waitForIdle()
    compose.onNodeWithTag(TALK_BUTTON).assertDoesNotExist()
    // Another taf's word changes nothing here.
    voice.offered("other-1", true)
    compose.waitForIdle()
    compose.onNodeWithTag(TALK_BUTTON).assertDoesNotExist()
    voice.offered("inbox-1", true)
    compose.waitForIdle()
    compose.onNodeWithTag(TALK_BUTTON).assertIsDisplayed()
    // A read that doesn't say: no Talk, never a guess.
    voice.offered("inbox-1", null)
    compose.waitForIdle()
    compose.onNodeWithTag(TALK_BUTTON).assertDoesNotExist()
  }

  @Test fun theChatReadsVoiceAvailableAsTafsCloudSendsIt() {
    val thread = KiffClient.json.parseToJsonElement(File("../../contracts/coach-conversation.json").readText()).jsonObject["answer"]!!.jsonObject
    fun read(voice: String?): Boolean? {
      // tafs cloud's own answer carries a voice field (here not available, "off"); a read without one is built by taking it out.
      val body = if (voice == null) JsonObject(thread - "voice") else JsonObject(thread + ("voice" to KiffClient.json.parseToJsonElement(voice)))
      val t = FakeTransport()
      t.answer("GET /v1/tafs/taf_1/conversation", 200, body.toString())
      return kotlinx.coroutines.runBlocking { TafsCloud(t, token = "at_1").conversation("taf_1") }.voice
    }
    assertEquals(true, read("""{"available":true}"""))
    assertEquals(false, read("""{"available":false,"why":"no_agent"}"""))
    assertNull(read(null))
    assertEquals("tafs cloud's own Coach answer", false, kotlinx.coroutines.runBlocking { TafsCloud(FakeTransport().apply { answer("GET /v1/tafs/taf_1/conversation", 200, thread.toString()) }, token = "at_1").conversation("taf_1") }.voice)
    // One the app can't read is no Talk, never a guess.
    for (odd in listOf("""{"available":"true"}""", """{}""", "5", """{"available":null}""")) assertEquals(odd, false, read(odd))
  }

  /**
   * The voice's note is drawn labelled, as the redrawn mockup has it: "The voice's note · not sent to your taf" first, upright and
   * semibold, then the note in italic, so nobody reads it as the taf's answer. No note, no line. Fails on the unlabelled note.
   */
  @Test fun theVoicesNoteIsLabelledNeverBare() {
    chat()
    call()
    compose.onNodeWithTag(CALL_NOTE).assertDoesNotExist()
    listener!!.onText("""{"type":"note","text":"checking your inbox"}""")
    scope.runCurrent()
    compose.waitForIdle()
    compose.onNodeWithTag(CALL_NOTE).assertIsDisplayed().assertTextEquals(Words.Voice.Call.noteLabel + " checking your inbox")
    val line = noteLine("checking your inbox")
    val label = Words.Voice.Call.noteLabel
    assertTrue("the label comes first", line.text.startsWith(label))
    assertEquals("the label is semibold", FontWeight.SemiBold, line.spanStyles.single { it.start == 0 }.item.fontWeight)
    assertEquals("the note is in italic", FontStyle.Italic, line.spanStyles.single { it.start == label.length + 1 }.item.fontStyle)
  }

  @Test fun oneEndCallEndsTheCallAndLandsInTheChat() {
    chat()
    call()
    compose.onNodeWithTag(CALL_STATUS).assertIsDisplayed()
    compose.onNodeWithText(Words.Voice.Call.chat).assertDoesNotExist()
    compose.onNodeWithTag(CALL_END).performClick()
    scope.runCurrent()
    compose.waitForIdle()
    assertTrue("hung up", sent.any { it.contains("\"hangup\"") })
    assertNull(voice.ui.value.call)
    compose.onNodeWithTag(CALL_END).assertDoesNotExist()
    compose.onNodeWithTag(TALK_BUTTON).assertExists()
  }

  @Test fun aboutVoiceShowsTafsCloudsConsentWordsOverTheCall() {
    chat()
    call()
    compose.onNodeWithTag(CALL_DISCLOSURE).assertDoesNotExist()
    compose.onNodeWithTag(CALL_ABOUT).performClick()
    compose.waitForIdle()
    val words = contract["consent_read"]!!.jsonObject["words"]!!.jsonObject
    compose.onNodeWithTag(CALL_DISCLOSURE).assertIsDisplayed()
    compose.onNodeWithText(words["body"]!!.jsonPrimitive.content).assertExists()
    compose.onNodeWithText(Words.Common.close).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(CALL_DISCLOSURE).assertDoesNotExist()
    // The call goes on.
    compose.onNodeWithTag(CALL_END).assertExists()
    assertTrue(sent.none { it.contains("\"hangup\"") })
  }

  @Test fun aTurnedPhoneKeepsTheCall() {
    chat()
    call()
    // A recreate (a turned phone, another theme or language) stops the activity, but nobody left the screen.
    compose.activityRule.scenario.recreate()
    scope.runCurrent()
    assertTrue("no hang-up on a recreate", sent.none { it.contains("\"hangup\"") })
    assertNotNull(voice.ui.value.call)
  }

  @Test fun aStartThatLandsOffScreenOpensNothing() {
    chat()
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, contract["start"]!!.jsonObject["answer"]!!.toString())
    voice.talk("inbox-1")
    // The person leaves the app before tafs cloud answers the start.
    compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
    scope.runCurrent()
    assertNull("no socket dialled out of sight", listener)
    assertNull(voice.ui.value.call)
    assertFalse(voice.ui.value.busy)
  }

  /** Back to Home inside the app, with a start on its way: only the chat draws the call, so nothing opens; back in it, Talk starts. */
  @Test fun aStartThatLandsAfterLeavingTheChatOpensNothing() {
    transport.answer("GET /v1/me/voice", 200, given.toString())
    voice.offered("inbox-1", true)
    val showChat = androidx.compose.runtime.mutableStateOf(true)
    compose.setContent { TafsTheme { if (showChat.value) TafChatView("inbox-1", state, actions) } }
    scope.runCurrent()
    compose.waitForIdle()
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, contract["start"]!!.jsonObject["answer"]!!.toString())
    voice.talk("inbox-1")
    showChat.value = false
    compose.waitForIdle()
    scope.runCurrent()
    assertNull("no socket dialled with no chat to draw the call", listener)
    assertNull(voice.ui.value.call)
    // Back in the chat, the next tap starts the call.
    showChat.value = true
    compose.waitForIdle()
    voice.talk("inbox-1")
    scope.runCurrent()
    assertNotNull(listener)
  }

  @Test fun aCallEndsWhenTheAppLeavesTheScreen() {
    chat()
    call()
    compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
    scope.runCurrent()
    compose.waitForIdle()
    assertTrue("hung up when the app left the screen", sent.any { it.contains("\"hangup\"") })
    assertNull(voice.ui.value.call)
  }
}
