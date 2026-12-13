package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.VoiceAudio
import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.kiff.VoiceDialer
import bot.tafs.app.kiff.VoiceLine
import bot.tafs.app.kiff.VoiceLineListener
import bot.tafs.app.kiff.MicCounts
import bot.tafs.app.kiff.VoiceRelay
import bot.tafs.app.kiff.VoiceSession
import bot.tafs.app.kiff.VoiceStart
import java.io.File
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * One call's session (docs/voice.md) against a fake socket and fake audio: the hello goes first, the microphone streams only after
 * it, what the contract doesn't name ends the call, bad audio is dropped, and every end closes the socket and stops the audio.
 */
class VoiceSessionTest {
  private val start = KiffClient.json.decodeFromString<VoiceStart>(
    KiffClient.json.parseToJsonElement(File("../../contracts/voice-call.json").readText()).jsonObject["answer"]!!.jsonObject["start"]!!.jsonObject["answer"]!!.toString(),
  )

  private class FakeLine : VoiceLine {
    val texts = mutableListOf<String>()
    val audio = mutableListOf<ByteArray>()
    var closed = false
    override fun text(message: String) = (!closed).also { if (it) texts += message }
    override fun audio(pcm: ByteArray) = (!closed).also { if (it) audio += pcm }
    override fun close() { closed = true }
  }

  private class FakeAudio(val micWorks: Boolean = true) : VoiceAudio {
    var mic: ((ByteArray, Int) -> Unit)? = null
    val played = mutableListOf<ByteArray>()
    var flushed = 0
    var stopped = false
    override fun startMic(onPcm: (ByteArray, Int) -> Unit) = micWorks.also { if (it) mic = onPcm }
    override fun play(pcm: ByteArray) { played += pcm }
    override fun flush() { flushed++ }
    override fun stop() { stopped = true }
    override fun counts() = MicCounts(buffers = 7, converted = 7, bytes = 33_600, channels = 1, rate = 24_000, peak = 900, played = 4, voiceRms = 1_000, loudRms = 3_900)
  }

  private val line = FakeLine()
  private var dialed: String? = null
  private var listener: VoiceLineListener? = null
  private val dialer = VoiceDialer { url, l -> dialed = url; listener = l; line }

  private fun type(message: String) = KiffClient.json.parseToJsonElement(message).jsonObject["type"]!!.jsonPrimitive.content

  @Test fun theHelloGoesFirstAndTheMicrophoneStreamsOnlyAfterIt() {
    val scope = TestScope()
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, scope)
    session.open()
    assertEquals(start.url, dialed)
    assertEquals(null, audio.mic)
    listener!!.onOpen()
    assertEquals("hello", type(line.texts.single()))
    audio.mic!!(ByteArray(20_000), 20_000)
    assertEquals(listOf(16_384, 3_616), line.audio.map { it.size })
    listener!!.onText("""{"type":"state","state":"listening"}""")
    assertEquals(VoiceCallState.Phase.Open, session.state.value.phase)
  }

  @Test fun mutedTheMicrophoneSendsSilenceNeverNoFrames() {
    val scope = TestScope()
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, scope)
    session.open()
    listener!!.onOpen()
    val speech = ByteArray(4_800) { 7 }
    audio.mic!!(speech, speech.size)
    assertTrue("unmuted, the words go as heard", line.audio.last().all { it == 7.toByte() })
    session.mute(true)
    audio.mic!!(speech, speech.size)
    // Muted: a frame as long, all silence, so the relay keeps the call and a half-said turn ends.
    assertEquals(4_800, line.audio.last().size)
    assertTrue("muted, silence", line.audio.last().all { it == 0.toByte() })
    session.mute(false)
    audio.mic!!(speech, speech.size)
    assertTrue("unmuted again", line.audio.last().all { it == 7.toByte() })
  }

  /** The relay is told each time the person turns the microphone off or on, once per change, in the contract's own words. */
  @Test fun muteTellsTheRelayOncePerChangeAsTheContractWritesIt() {
    val session = VoiceSession(start, dialer, FakeAudio(), TestScope())
    session.open()
    listener!!.onOpen()
    session.mute(true)
    session.mute(true)
    session.mute(false)
    val mutes = line.texts.drop(1)
    assertEquals(2, mutes.size)
    val contract = KiffClient.json.parseToJsonElement(java.io.File("../../contracts/voice-call-socket.json").readText()).jsonObject["answer"]!!.jsonObject["from_app"]!!.jsonArray
    val written = contract.filter { it.jsonObject["type"]?.jsonPrimitive?.content == "mute" }
    assertEquals(written, mutes.map { KiffClient.json.parseToJsonElement(it) })
    // A call that is over sends nothing more.
    session.hangUp()
    val after = line.texts.size
    session.mute(true)
    assertEquals(after, line.texts.size)
  }

  /** A mute pressed while the call is still connecting is told right after the hello, which always goes first; never before. */
  @Test fun aMuteBeforeTheSocketOpensIsToldRightAfterTheHello() {
    val session = VoiceSession(start, dialer, FakeAudio(), TestScope())
    session.open()
    session.mute(true)
    assertTrue("nothing before the open", line.texts.isEmpty())
    listener!!.onOpen()
    assertEquals(listOf("hello", "mute"), line.texts.map { type(it) })
    assertEquals(VoiceRelay.mute(true), line.texts[1])
    // Unmuted again before the open: nothing is told.
    val otherLine = FakeLine()
    var otherListener: VoiceLineListener? = null
    val other = VoiceSession(start, VoiceDialer { _, l -> otherListener = l; otherLine }, FakeAudio(), TestScope())
    other.open()
    other.mute(true)
    other.mute(false)
    otherListener!!.onOpen()
    assertEquals(listOf("hello"), otherLine.texts.map { type(it) })
  }

  /**
   * While the call is open, its own counts go to the relay every 5 s (`mic`), the microphone's and the player's with the socket's
   * sends, in exactly the relay's keys (MIC_KEYS in runtime/src/voice/relay.ts); none before the microphone starts, none after the end.
   */
  @Test fun anOpenCallSendsItsCountsEveryFiveSecondsUntilItEnds() {
    val scope = TestScope()
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, scope)
    session.open()
    listener!!.onOpen()
    audio.mic!!(ByteArray(20_000), 20_000)
    scope.advanceTimeBy(VoiceRelay.MIC_EVERY_MS - 1)
    scope.runCurrent()
    assertTrue("none before 5 s", line.texts.none { type(it) == "mic" })
    scope.advanceTimeBy(2)
    scope.runCurrent()
    val mic = line.texts.filter { type(it) == "mic" }
    assertEquals(1, mic.size)
    val o = KiffClient.json.parseToJsonElement(mic.single()).jsonObject
    val relayKeys = Regex("""MIC_KEYS = \[([^\]]*)\]""").find(File("../../runtime/src/voice/relay.ts").readText())!!.groupValues[1]
      .let { Regex("\"([a-z_]+)\"").findAll(it).map { m -> m.groupValues[1] }.toSet() }
    assertEquals(19, relayKeys.size)
    // pad_ec is an iPad's reason for its raw microphone, and in_port and route_changes are the iPhone's car route: the relay
    // keeps them, and Android sends none of them.
    val appleOnly = setOf("pad_ec", "in_port", "route_changes")
    assertTrue("they're the relay's", relayKeys.containsAll(appleOnly))
    assertTrue("Android sends none of them", appleOnly.none { it in o.keys })
    assertEquals(relayKeys - appleOnly + "type", o.keys)
    // The socket's two frames (20,000 bytes in 16 KB frames), with the audio's own counts.
    assertEquals(2, o["sent"]!!.jsonPrimitive.content.toInt())
    assertEquals(0, o["send_failed"]!!.jsonPrimitive.content.toInt())
    assertEquals(7, o["buffers"]!!.jsonPrimitive.content.toInt())
    assertEquals(3_900, o["loud_rms"]!!.jsonPrimitive.content.toInt())
    scope.advanceTimeBy(VoiceRelay.MIC_EVERY_MS)
    scope.runCurrent()
    assertEquals(2, line.texts.count { type(it) == "mic" })
    // Ended: no more.
    session.hangUp()
    val after = line.texts.size
    scope.advanceTimeBy(VoiceRelay.MIC_EVERY_MS * 3)
    scope.runCurrent()
    assertEquals(after, line.texts.size)
  }

  /**
   * `peak` is the loudest sample sent, as iPhone's is: while muted only silence goes, so nothing of what the microphone hears then
   * is measured, however loud; a sample before the mute counts, and the audio's own counts never set it.
   */
  @Test fun aMutedCallsPeakIsOnlyWhatWasSent() {
    val scope = TestScope()
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, scope)
    session.open()
    listener!!.onOpen()
    fun pcm(sample: Int) = ByteArray(480).also { for (i in it.indices step 2) { it[i] = (sample and 0xFF).toByte(); it[i + 1] = (sample shr 8).toByte() } }
    audio.mic!!(pcm(1_000), 480)
    session.mute(true)
    audio.mic!!(pcm(30_000), 480)
    audio.mic!!(pcm(-32_768), 480)
    scope.advanceTimeBy(VoiceRelay.MIC_EVERY_MS + 1)
    scope.runCurrent()
    val o = KiffClient.json.parseToJsonElement(line.texts.last { type(it) == "mic" }).jsonObject
    assertEquals("1000", o["peak"]!!.jsonPrimitive.content)
    // The reads still count: three buffers came from the microphone (FakeAudio's own counts aside, the session sent three).
    assertEquals(3, o["sent"]!!.jsonPrimitive.content.toInt())
    session.mute(false)
    audio.mic!!(pcm(2_000), 480)
    assertEquals(2_000L, session.counted().peak)
  }

  @Test fun aRefusedMicrophoneSendsNoCounts() {
    val scope = TestScope()
    val session = VoiceSession(start, dialer, FakeAudio(micWorks = false), scope)
    session.open()
    listener!!.onOpen()
    scope.advanceTimeBy(VoiceRelay.MIC_EVERY_MS * 2)
    scope.runCurrent()
    assertTrue(line.texts.none { type(it) == "mic" })
  }

  @Test fun theCountsAreWholeNumbersTheRelayKeeps() {
    val o = KiffClient.json.parseToJsonElement(VoiceRelay.mic(MicCounts(bytes = Long.MAX_VALUE, failed = -3))).jsonObject
    assertEquals(Int.MAX_VALUE.toString(), o["bytes"]!!.jsonPrimitive.content)
    assertEquals("0", o["failed"]!!.jsonPrimitive.content)
    assertEquals("1", o["processed"]!!.jsonPrimitive.content)
    // The input and its changes only where the audio says them, each held to the relay's range.
    assertTrue(o["in_port"] == null && o["route_changes"] == null)
    val car = KiffClient.json.parseToJsonElement(VoiceRelay.mic(MicCounts(inPort = 9, routeChanges = 3))).jsonObject
    assertEquals("4", car["in_port"]!!.jsonPrimitive.content)
    assertEquals("3", car["route_changes"]!!.jsonPrimitive.content)
  }

  @Test fun aStartThatIsntWholeIsNeverDialled() {
    val session = VoiceSession(start.copy(url = "ws://voice.example.test"), dialer, FakeAudio(), TestScope())
    session.open()
    assertEquals(null, dialed)
    assertEquals(VoiceCallState.Phase.Ended, session.state.value.phase)
  }

  @Test fun noOpenWithinThirtySecondsEndsTheCall() {
    val scope = TestScope()
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, scope)
    session.open()
    // A relay waking from zero takes longer than the hello's 5 s: the call is still connecting then.
    scope.advanceTimeBy(VoiceRelay.HELLO_WITHIN_MS + 1)
    scope.runCurrent()
    assertEquals(VoiceCallState.Phase.Connecting, session.state.value.phase)
    assertTrue(!line.closed)
    scope.advanceTimeBy(VoiceRelay.OPEN_WITHIN_MS)
    scope.runCurrent()
    assertTrue(line.closed)
    assertTrue(audio.stopped)
    assertEquals(VoiceCallState.Phase.Ended, session.state.value.phase)
    // A late open sends nothing.
    listener!!.onOpen()
    assertTrue(line.texts.isEmpty())
  }

  /**
   * The relay starting from zero: the first socket fails before it opens, so it's dialled once more after a pause, and the call
   * stays on connecting. The second socket opens and the hello goes on it; a late callback from the first is ignored.
   */
  @Test fun aSocketThatFailsBeforeItOpensIsDialledOnceMore() {
    val scope = TestScope()
    val audio = FakeAudio()
    val lines = mutableListOf<FakeLine>()
    val listeners = mutableListOf<VoiceLineListener>()
    val twice = VoiceDialer { _, l -> listeners += l; FakeLine().also { lines += it } }
    val session = VoiceSession(start, twice, audio, scope)
    session.open()
    listeners[0].onGone()
    assertEquals(VoiceCallState.Phase.Connecting, session.state.value.phase)
    assertTrue(lines[0].closed)
    assertEquals(1, listeners.size)
    scope.advanceTimeBy(VoiceRelay.REDIAL_AFTER_MS + 1)
    scope.runCurrent()
    assertEquals(2, listeners.size)
    // The first socket's late open sends nothing.
    listeners[0].onOpen()
    assertTrue(lines[0].texts.isEmpty())
    listeners[1].onOpen()
    assertEquals("hello", type(lines[1].texts.single()))
    listeners[1].onText("""{"type":"state","state":"listening"}""")
    assertEquals(VoiceCallState.Phase.Open, session.state.value.phase)
  }

  /**
   * The failed socket's own late callbacks during the pause before the redial (a second close, then an open) don't count:
   * the call stays on connecting with nothing sent, and the redial still goes and carries the hello.
   */
  @Test fun theFailedSocketsLateCallbacksDuringThePauseDontEndTheCall() {
    val scope = TestScope()
    val audio = FakeAudio()
    val lines = mutableListOf<FakeLine>()
    val listeners = mutableListOf<VoiceLineListener>()
    val dialer = VoiceDialer { _, l -> listeners += l; FakeLine().also { lines += it } }
    val session = VoiceSession(start, dialer, audio, scope)
    session.open()
    listeners[0].onGone()
    listeners[0].onGone()
    listeners[0].onOpen()
    assertEquals(VoiceCallState.Phase.Connecting, session.state.value.phase)
    assertTrue(lines[0].texts.isEmpty())
    assertEquals(1, listeners.size)
    scope.advanceTimeBy(VoiceRelay.REDIAL_AFTER_MS + 1)
    scope.runCurrent()
    assertEquals(2, listeners.size)
    listeners[1].onOpen()
    assertEquals("hello", type(lines[1].texts.single()))
    listeners[1].onText("""{"type":"state","state":"listening"}""")
    assertEquals(VoiceCallState.Phase.Open, session.state.value.phase)
  }

  /** Only one redial: a second socket that fails before it opens ends the call, and so does an opened socket that goes. */
  @Test fun aSecondFailureOrAnOpenedSocketGoingEndsTheCall() {
    val scope = TestScope()
    val audio = FakeAudio()
    val lines = mutableListOf<FakeLine>()
    val listeners = mutableListOf<VoiceLineListener>()
    val dialer = VoiceDialer { _, l -> listeners += l; FakeLine().also { lines += it } }
    val session = VoiceSession(start, dialer, audio, scope)
    session.open()
    listeners[0].onGone()
    scope.advanceTimeBy(VoiceRelay.REDIAL_AFTER_MS + 1)
    scope.runCurrent()
    listeners[1].onGone()
    assertEquals(VoiceCallState.Phase.Ended, session.state.value.phase)
    scope.advanceTimeBy(VoiceRelay.REDIAL_AFTER_MS + 1)
    scope.runCurrent()
    assertEquals(2, listeners.size)

    val opened = VoiceSession(start, dialer, FakeAudio(), scope)
    opened.open()
    listeners.last().onOpen()
    listeners.last().onGone()
    assertEquals(VoiceCallState.Phase.Ended, opened.state.value.phase)
    scope.advanceTimeBy(VoiceRelay.REDIAL_AFTER_MS + 1)
    scope.runCurrent()
    assertEquals(3, listeners.size)
  }

  /** A type the relay adds later (here made up, and the relay's next ones) never hangs up the call: it's left as it is. */
  @Test fun aMessageOfATypeTheAppDoesntReadYetKeepsTheCall() {
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    listener!!.onText("""{"type":"state","state":"listening"}""")
    for (m in listOf("""{"type":"surprise"}""", """{"type":"open_url","url":"https://example.test"}""",
      """{"type":"next_thing","on":true,"n":3}""")) {
      listener!!.onText(m)
      assertFalse(m, line.closed)
      assertEquals(m, VoiceCallState.Phase.Open, session.state.value.phase)
    }
    assertFalse(audio.stopped)
    assertEquals("listening", session.state.value.state)
  }

  /** The voice's nudge shows until it's answered: Keep going (or "Don't ask again this call") tells the relay and clears it. */
  @Test fun aNudgeIsAnsweredByKeepGoingOrRemindersOff() {
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    assertEquals(VoiceRelay.READS, KiffClient.json.parseToJsonElement(line.texts.first()).jsonObject["reads"]!!.jsonArray.map { it.jsonPrimitive.content })
    listener!!.onText("""{"type":"nudge","on":true}""")
    assertTrue(session.state.value.nudging)
    session.keepGoing()
    assertEquals("keep_going", type(line.texts.last()))
    assertFalse(session.state.value.nudging)
    listener!!.onText("""{"type":"nudge","on":true}""")
    session.remindersOff()
    assertEquals("reminders_off", type(line.texts.last()))
    assertFalse(session.state.value.nudging)
    listener!!.onText("""{"type":"minutes","included_seconds_left":540}""")
    assertEquals(540, session.state.value.includedSecondsLeft)
    assertFalse(line.closed)
    session.hangUp()
    val sent = line.texts.size
    session.keepGoing()
    assertEquals("nothing goes once the call is over", sent, line.texts.size)
  }

  /** What isn't a relay message, or a known type in the wrong shape, still ends the call: the app never acts on what it can't read. */
  @Test fun aTextThatIsntAMessageOrAKnownTypeMisshapedEndsTheCall() {
    for (bad in listOf("not json", """{"no_type":1}""", """{"type":7}""", """{"type":"held"}""", """{"type":"nudge"}""", "[1,2]")) {
      line.closed = false
      val audio = FakeAudio()
      val session = VoiceSession(start, dialer, audio, TestScope())
      session.open(); listener!!.onOpen()
      listener!!.onText(bad)
      assertTrue(bad, line.closed)
      assertTrue(bad, audio.stopped)
      assertEquals(bad, VoiceCallState.Phase.Ended, session.state.value.phase)
    }
  }

  @Test fun onlyWholeAudioFramesOfAtMost16KbArePlayedAndFlushStopsPlaying() {
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    listener!!.onAudio(ByteArray(4_800))
    listener!!.onAudio(ByteArray(4_801))
    listener!!.onAudio(ByteArray(VoiceRelay.MAX_FRAME_BYTES + 2))
    listener!!.onAudio(ByteArray(0))
    assertEquals(listOf(4_800), audio.played.map { it.size })
    listener!!.onText("""{"type":"flush"}""")
    assertEquals(1, audio.flushed)
  }

  @Test fun theRelaysEndClosesEverythingAndKeepsItsReason() {
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    listener!!.onText("""{"type":"ended","reason":"day"}""")
    assertTrue(line.closed)
    assertTrue(audio.stopped)
    assertEquals("day", session.state.value.ended)
    assertEquals(VoiceCallState.Phase.Ended, session.state.value.phase)
  }

  @Test fun aHangUpSendsHangupThenCloses() {
    val audio = FakeAudio()
    val session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    session.stop()
    session.hangUp()
    assertEquals(listOf("hello", "stop", "hangup"), line.texts.map(::type))
    assertTrue(line.closed)
    session.stop()
    assertEquals(3, line.texts.size)
  }

  @Test fun aHangUpWhileTheMicrophoneStartsNeverLeavesItOn() {
    val events = mutableListOf<String>()
    var session: VoiceSession? = null
    val audio = object : VoiceAudio {
      override fun startMic(onPcm: (ByteArray, Int) -> Unit): Boolean {
        // The person hangs up from another thread just as the microphone starts.
        session!!.hangUp()
        events += "mic on"
        return true
      }
      override fun play(pcm: ByteArray) {}
      override fun flush() {}
      override fun stop() { events += "stop" }
    }
    session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    assertEquals("stop", events.last())
    assertTrue(line.closed)
    assertEquals(VoiceCallState.Phase.Ended, session.state.value.phase)
  }

  @Test fun aRefusedMicrophoneSaysSoAndHangsUp() {
    val audio = FakeAudio(micWorks = false)
    val session = VoiceSession(start, dialer, audio, TestScope())
    session.open(); listener!!.onOpen()
    assertEquals(VoiceCallState.Phase.MicRefused, session.state.value.phase)
    assertEquals(listOf("hello", "hangup"), line.texts.map(::type))
    assertTrue(line.closed)
    // A socket that then goes keeps the refusal on the screen.
    listener!!.onGone()
    assertEquals(VoiceCallState.Phase.MicRefused, session.state.value.phase)
    assertTrue(audio.stopped)
  }

  /**
   * A socket that fails is logged as a fixed code with three numbers only, so the next failed call says whether the relay refused
   * the handshake (its status), never answered (0, not opened) or dropped an open call: never a body, an error's text or an address.
   */
  @Test fun aFailedSocketSaysWhichFailureInNumbersOnly() {
    assertEquals("voice_socket_failed status=403 opened=false after_ms=812", bot.tafs.app.kiff.OkHttpVoiceDialer.socketFailedLine(403, false, 812))
    assertEquals("voice_socket_failed status=0 opened=true after_ms=12034", bot.tafs.app.kiff.OkHttpVoiceDialer.socketFailedLine(0, true, 12_034))
    assertEquals("voice_socket_failed status=0 opened=false after_ms=0", bot.tafs.app.kiff.OkHttpVoiceDialer.socketFailedLine(0, false, -5))
  }
}
