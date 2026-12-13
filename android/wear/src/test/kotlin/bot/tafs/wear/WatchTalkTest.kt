package bot.tafs.wear

import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.kiff.VoiceAudio
import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.kiff.VoiceDialer
import bot.tafs.app.kiff.VoiceLine
import bot.tafs.app.kiff.VoiceSession
import bot.tafs.app.kiff.VoiceStart
import bot.tafs.watchlink.NotAccepted
import bot.tafs.watchlink.WatchReply
import bot.tafs.watchlink.WatchRequest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Talk from the wrist, the watch's half (docs/watch-wear.md, Talk): the phone's ticket opens the watch's own call, the phone's and
 * tafs cloud's words say why one can't start, an End while the phone is asked never opens what it started, and a sign-out hangs up.
 * Off, nothing is asked.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = WatchApplication::class)
class WatchTalkTest {
  private val context get() = ApplicationProvider.getApplicationContext<android.content.Context>()
  private val t = 1_763_244_000_000L
  private val ticket = WatchReply.VoiceCall("call_1", "wss://voice.example.test/v1/call", "tk_1", "vs_1", 600)

  @Before fun words() = Res.install(context)

  private class Phone(val answers: (WatchRequest) -> Asked) : PhoneLink {
    val asked = mutableListOf<WatchRequest>()
    override suspend fun ask(request: WatchRequest): Asked = answers(request).also { asked += request }
  }

  private class Line : VoiceLine {
    var closed = false
    override fun text(message: String) = !closed
    override fun audio(pcm: ByteArray) = !closed
    override fun close() { closed = true }
  }

  private class Sound : VoiceAudio {
    override fun startMic(onPcm: (ByteArray, Int) -> Unit) = true
    override fun play(pcm: ByteArray) {}
    override fun flush() {}
    override fun stop() {}
  }

  private val dialled = mutableListOf<String>()
  private val line = Line()
  private val opened = mutableListOf<VoiceStart>()

  private fun CoroutineScope.open(): (VoiceStart) -> VoiceSession = { start ->
    opened += start
    VoiceSession(start, VoiceDialer { url, _ -> dialled += url; line }, Sound(), this)
  }

  @Test fun offNothingIsAskedOfThePhone() = runTest {
    val phone = Phone { Asked.Answered(ticket) }
    val model = WatchModel(phone, now = { t }, talkOn = false)
    model.talk("refunds-1", backgroundScope.open())
    assertNull(model.talk.value)
    assertTrue(phone.asked.isEmpty())
  }

  @Test fun thePhonesTicketOpensTheWatchsOwnCall() = runTest {
    val phone = Phone { Asked.Answered(ticket) }
    val model = WatchModel(phone, now = { t }, talkOn = true)
    model.talk("refunds-1", backgroundScope.open())
    assertEquals(listOf<WatchRequest>(WatchRequest.VoiceStart(t, "refunds-1")), phone.asked)
    val on = model.talk.value as WatchModel.Talk.On
    assertEquals("refunds-1", on.tafId)
    assertEquals(listOf(ticket.url), dialled)
    assertEquals(VoiceStart(ticket.call, ticket.url, ticket.ticket, ticket.voiceSession, ticket.maxSeconds), opened.single())
    assertEquals(Words.Voice.Call.connecting, talkLine(on, on.call.state.value))
    // One call at a time: a second Talk asks nothing.
    model.talk("refunds-1", backgroundScope.open())
    assertEquals(1, phone.asked.size)
    model.endTalk()
    assertTrue("End hangs up", line.closed)
    assertNull(model.talk.value)
  }

  @Test fun aCallThatCantStartSaysWhyInTheWordsItWasGiven() = runTest {
    val cases = listOf(
      Asked.Answered(WatchReply.Failed("A voice call is already open on this account.")) to "A voice call is already open on this account.",
      Asked.Answered(WatchReply.SignedOut) to Words.Watch.signInOnPhone,
      Asked.Answered(WatchReply.Refused(NotAccepted.UNKNOWN_PATH)) to Words.Watch.updatePhone,
      Asked.NotUnderstood to Words.Watch.updatePhone,
      Asked.Unreachable(LinkFailure.NoAnswer) to LinkFailure.NoAnswer.line,
      Asked.Answered(ticket.copy(url = "ws://voice.example.test")) to Words.Watch.openOnPhone,
    )
    for ((asked, words) in cases) {
      val model = WatchModel(Phone { asked }, now = { t }, talkOn = true)
      model.talk("refunds-1", backgroundScope.open())
      assertEquals(asked.toString(), WatchModel.Talk.CantStart("refunds-1", words), model.talk.value)
    }
    assertTrue("nothing dialled", dialled.isEmpty())
  }

  /** Consent A not given: the phone's place for it rides on the line, so the call screen offers Open on phone there. */
  @Test fun aCallWithoutConsentOffersThePhonesPlaceForIt() = runTest {
    val asked = Asked.Answered(WatchReply.Failed("Allow voice on your phone first.", open = "account/voice"))
    val model = WatchModel(Phone { asked }, now = { t }, talkOn = true)
    model.talk("refunds-1", backgroundScope.open())
    assertEquals(WatchModel.Talk.CantStart("refunds-1", "Allow voice on your phone first.", "account/voice"), model.talk.value)
    assertTrue("nothing dialled", dialled.isEmpty())
  }

  @Test fun anEndWhileThePhoneIsAskedNeverOpensTheCall() = runTest {
    lateinit var model: WatchModel
    model = WatchModel(Phone { model.endTalk(); Asked.Answered(ticket) }, now = { t }, talkOn = true)
    model.talk("refunds-1", backgroundScope.open())
    assertNull(model.talk.value)
    assertTrue(opened.isEmpty())
    assertTrue(dialled.isEmpty())
  }

  @Test fun aSignOutHangsUp() = runTest {
    val model = WatchModel(Phone { Asked.Answered(ticket) }, now = { t }, talkOn = true)
    model.talk("refunds-1", backgroundScope.open())
    assertTrue(model.talk.value is WatchModel.Talk.On)
    model.forget()
    assertTrue(line.closed)
    assertNull(model.talk.value)
  }

  @Test fun aRefusedMicrophoneStartsNothing() {
    val model = WatchModel(Phone { Asked.Answered(ticket) }, now = { t }, talkOn = true)
    model.cantTalk("refunds-1", Words.Voice.Call.micRefused)
    assertEquals(WatchModel.Talk.CantStart("refunds-1", Words.Voice.Call.micRefused), model.talk.value)
  }

  @Test fun theCallSaysWhatItsDoingInThePhonesWords() {
    val on = WatchModel.Talk.On("refunds-1", VoiceSession(VoiceStart("c", "wss://x.test", "t", "s", 60), { _, _ -> Line() }, Sound(), CoroutineScope(kotlinx.coroutines.Dispatchers.Unconfined)))
    val open = VoiceCallState(phase = VoiceCallState.Phase.Open)
    assertEquals(Words.Voice.Call.listening, talkLine(on, open.copy(state = "listening")))
    assertEquals(Words.Voice.Call.speaking, talkLine(on, open.copy(state = "speaking")))
    assertEquals(Words.Voice.Call.thinking, talkLine(on, open.copy(state = "thinking")))
    assertEquals(Words.Voice.Call.micRefused, talkLine(on, open.copy(phase = VoiceCallState.Phase.MicRefused)))
    val ended = open.copy(phase = VoiceCallState.Phase.Ended)
    assertEquals(Words.Voice.Call.ended, talkLine(on, ended))
    assertEquals(Words.Voice.Call.endedCredits, talkLine(on, ended.copy(ended = "credits")))
    assertEquals(Words.Voice.Call.endedLimit, talkLine(on, ended.copy(ended = "time")))
    assertEquals(Words.Voice.minutesOut, talkLine(on, ended.copy(ended = "day")))
    assertEquals(Words.Voice.Call.connecting, talkLine(WatchModel.Talk.Asking("refunds-1"), null))
  }

  @Test fun aStartIsSentOnceNeverRetried() {
    assertFalse(PhoneRoute.isRead(WatchRequest.VoiceStart(t, "refunds-1")))
  }
}
