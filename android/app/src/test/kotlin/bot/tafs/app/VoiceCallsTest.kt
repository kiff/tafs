package bot.tafs.app

import bot.tafs.app.app.COACH_CHAT
import bot.tafs.app.app.VoiceCalls
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.VoiceAudio
import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.kiff.VoiceDialer
import bot.tafs.app.kiff.VoiceLine
import bot.tafs.app.kiff.VoiceLineListener
import java.io.File
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Talking to a taf (docs/voice.md), as the app drives it against tafs cloud's own answers: consent A is asked only for words drawn
 * whole, the yes then calls the taf, Coach is never called, Account's switch withdraws and hangs up, and sign-out leaves nothing.
 */
class VoiceCallsTest {
  private val contract = KiffClient.json.parseToJsonElement(File("../../contracts/voice-call.json").readText()).jsonObject["answer"]!!.jsonObject
  private fun answer(key: String) = contract[key]!!.toString()
  private val start = contract["start"]!!.jsonObject["answer"]!!.toString()
  private val transport = FakeTransport()
  private val cloud = TafsCloud(transport, token = "at_1")
  private val scope = TestScope()

  private class Line : VoiceLine {
    val texts = mutableListOf<String>()
    var closed = false
    override fun text(message: String) = (!closed).also { if (it) texts += message }
    override fun audio(pcm: ByteArray) = !closed
    override fun close() { closed = true }
  }

  private class Sound : VoiceAudio {
    override fun startMic(onPcm: (ByteArray, Int) -> Unit) = true
    override fun play(pcm: ByteArray) {}
    override fun flush() {}
    override fun stop() {}
  }

  private val line = Line()
  private var listener: VoiceLineListener? = null
  private val voice = VoiceCalls(cloud, scope, audio = { Sound() }, dialer = VoiceDialer { _, l -> listener = l; line }, language = { "fr" }, cloudId = { it })

  private fun given(): String {
    val read = contract["consent_read"]!!.jsonObject
    return JsonObject(read + ("consent" to contract["consent_given"]!!.jsonObject["consent"]!!)).toString()
  }

  @Test fun consentAIsAskedFirstThenTheYesCallsTheTaf() {
    transport.answer("GET /v1/me/voice", 200, answer("consent_read"))
    scope.runCurrent()
    kotlinx.coroutines.runBlocking { voice.load() }
    assertTrue(voice.ui.value.talkable)
    voice.talk("taf_1")
    assertEquals("taf_1", voice.ui.value.asking)
    assertTrue(transport.requestsTo("POST /v1/tafs/taf_1/voice/session").isEmpty())
    transport.answer("POST /v1/me/voice/consent", 200, answer("consent_given"))
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, start)
    kotlinx.coroutines.runBlocking { voice.allow() }
    assertNull(voice.ui.value.asking)
    val sent = KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST /v1/tafs/taf_1/voice/session").single().body!!)).jsonObject
    // The start speaks the language it's given: the app's own, wired in AppModel.
    assertEquals("fr", sent["lang"]!!.jsonPrimitive.content)
    assertEquals("taf_1", voice.ui.value.tafId)
    listener!!.onOpen()
    scope.runCurrent()
    assertTrue(line.texts.first().contains("\"hello\""))
    assertEquals(VoiceCallState.Phase.Connecting, voice.ui.value.call?.phase)
  }

  @Test fun notNowSendsNothingAndCallsNoTafAndAsksAgainNextTime() {
    transport.answer("GET /v1/me/voice", 200, answer("consent_read"))
    kotlinx.coroutines.runBlocking { voice.load() }
    voice.talk("taf_1")
    assertEquals("taf_1", voice.ui.value.asking)
    voice.notNow()
    scope.runCurrent()
    assertNull(voice.ui.value.asking)
    assertTrue(transport.requests.none { it.method == "POST" })
    assertNull(listener)
    // The next tap asks again, with nothing given.
    voice.talk("taf_1")
    assertEquals("taf_1", voice.ui.value.asking)
  }

  @Test fun theChatsAllowGivesTheYesAndCallsOnlyThroughItsOwnTalk() {
    // The chat asks for the microphone after the yes (TafChatView's Talk): its Allow gives consent A and starts no call itself.
    transport.answer("GET /v1/me/voice", 200, answer("consent_read"))
    kotlinx.coroutines.runBlocking { voice.load() }
    voice.talk("taf_1")
    transport.answer("POST /v1/me/voice/consent", 200, answer("consent_given"))
    assertTrue(kotlinx.coroutines.runBlocking { voice.allow(call = false) })
    scope.runCurrent()
    assertEquals(1, transport.requestsTo("POST /v1/me/voice/consent").size)
    assertTrue(transport.requestsTo("POST /v1/tafs/taf_1/voice/session").isEmpty())
    assertNull(listener)
    // Its Talk then calls, once the microphone is allowed.
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, start)
    voice.talk("taf_1")
    scope.runCurrent()
    assertEquals(1, transport.requestsTo("POST /v1/tafs/taf_1/voice/session").size)
  }

  @Test fun theChatsTalkAsksConsentBeforeTheMicrophone() {
    // Source check on TafChatView: without consent A given, Talk opens the consent sheet before any microphone prompt.
    val view = File("src/main/kotlin/bot/tafs/app/views/TafChatView.kt").readText()
    val talk = view.substringAfter("val talk: () -> Unit = {").substringBefore("\n  }")
    assertTrue(talk, talk.indexOf("read?.given != true) voice?.talk(tafId)") in 0 until talk.indexOf("askMic.launch"))
    assertTrue(view.contains("onAllow = { voiceScope.launch { if (voice.allow(call = false)) talk() } }"))
  }

  @Test fun theBubbleIsntOfferedUntilTafsCloudTurnsCallsOn() {
    val off = JsonObject(contract["consent_read"]!!.jsonObject + ("on" to JsonPrimitive(false))).toString()
    transport.answer("GET /v1/me/voice", 200, off)
    kotlinx.coroutines.runBlocking { voice.load() }
    assertFalse(voice.ui.value.talkable)
    voice.talk("taf_1")
    assertNull(voice.ui.value.asking)
  }

  @Test fun coachIsNeverCalled() {
    transport.answer("GET /v1/me/voice", 200, given())
    kotlinx.coroutines.runBlocking { voice.load() }
    voice.talk(COACH_CHAT)
    scope.runCurrent()
    assertTrue(transport.requests.none { it.url.contains("/voice/session") })
  }

  @Test fun aRefusedStartShowsTafsCloudsWordsAndOpensNothing() {
    transport.answer("GET /v1/me/voice", 200, given())
    kotlinx.coroutines.runBlocking { voice.load() }
    transport.answer("POST /v1/tafs/taf_1/voice/session", 409, """{"code":"voice_open","error":"A call is already open.","words":"A call is already open."}""")
    voice.talk("taf_1")
    scope.runCurrent()
    assertEquals("A call is already open.", voice.ui.value.error)
    assertNull(voice.ui.value.call)
    assertNull(listener)
  }

  @Test fun aRefusedStartShowsTafsCloudsLineElseItsMessage() {
    transport.answer("GET /v1/me/voice", 200, given())
    kotlinx.coroutines.runBlocking { voice.load() }
    // A tafs cloud from before `line`: its message, never an app line of its own for the code.
    transport.answer("POST /v1/tafs/taf_1/voice/session", 402, """{"code":"no_plan","error":"a voice call needs a plan"}""")
    voice.talk("taf_1")
    scope.runCurrent()
    assertEquals("a voice call needs a plan", voice.ui.value.error)
    transport.answer("POST /v1/tafs/taf_1/voice/session", 402, """{"code":"voice_credits","error":"there aren't enough voice minutes or credits left for a call"}""")
    voice.talk("taf_1")
    scope.runCurrent()
    assertEquals("there aren't enough voice minutes or credits left for a call", voice.ui.value.error)
    assertNull(voice.ui.value.call)
    // tafs cloud's own line, in the app's language, comes before the app's.
    transport.answer("POST /v1/tafs/taf_1/voice/session", 402, """{"code":"no_plan","error":"a voice call needs a plan","line":"Les appels vocaux viennent avec un forfait."}""")
    voice.talk("taf_1")
    scope.runCurrent()
    assertEquals("Les appels vocaux viennent avec un forfait.", voice.ui.value.error)
  }

  @Test fun aRefusalBelongsToTheScreenThatAskedNeverAnotherTafsChat() {
    transport.answer("GET /v1/me/voice", 200, given())
    kotlinx.coroutines.runBlocking { voice.load() }
    transport.answer("POST /v1/tafs/taf_1/voice/session", 402, """{"code":"no_plan","error":"a voice call needs a plan","line":"Voice calls come with a plan."}""")
    voice.talk("taf_1")
    scope.runCurrent()
    // Only taf_1's chat draws it: another taf's chat, and Account, see a line that isn't theirs.
    assertEquals("Voice calls come with a plan.", voice.ui.value.error)
    assertEquals("taf_1", voice.ui.value.errorFor)
    // The microphone refused on another taf's chat: that chat's line now, not taf_1's.
    voice.refuseMic("taf_2", "The microphone is off for tafs.")
    assertEquals("taf_2", voice.ui.value.errorFor)
    // A new try clears it before asking again.
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, start)
    voice.talk("taf_1")
    scope.runCurrent()
    assertNull(voice.ui.value.error)
    assertNull(voice.ui.value.errorFor)
    voice.hangUp()
    scope.runCurrent()
    // Account's switch refused: Account's line, on no taf's chat.
    transport.answer("DELETE /v1/me/voice/consent", 503, """{"error":"try again"}""")
    kotlinx.coroutines.runBlocking { voice.withdraw() }
    assertEquals(VoiceCalls.ACCOUNT, voice.ui.value.errorFor)
  }

  private val reloaded = mutableListOf<String>()
  private val reading = VoiceCalls(cloud, scope, audio = { Sound() }, dialer = VoiceDialer { _, l -> listener = l; line }, language = { "fr" }, cloudId = { it }, ended = { reloaded += it })

  private fun openCall() {
    transport.answer("GET /v1/me/voice", 200, given())
    kotlinx.coroutines.runBlocking { reading.load() }
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, start)
    reading.talk("taf_1")
    scope.runCurrent()
    listener!!.onOpen()
    scope.runCurrent()
  }

  /** Each message the call sends to the taf reads its chat once, so the run it starts is followed; nothing else does. */
  @Test fun eachMessageSentDuringACallReadsItsChatOnce() {
    openCall()
    assertTrue("nothing read again before anything goes to the taf", reloaded.isEmpty())
    listener!!.onText("""{"type":"words","turn":"t1","text":"Hello"}""")
    scope.runCurrent()
    assertTrue("words only heard aren't in the chat", reloaded.isEmpty())
    listener!!.onText("""{"type":"sent","message":"m1","text":"What is on my calendar?"}""")
    scope.runCurrent()
    assertEquals(listOf("taf_1"), reloaded)
    // A state after it reads nothing more; a second message reads once more.
    listener!!.onText("""{"type":"state","state":"working"}""")
    scope.runCurrent()
    assertEquals(listOf("taf_1"), reloaded)
    listener!!.onText("""{"type":"sent","message":"m2","text":"And tomorrow?"}""")
    scope.runCurrent()
    assertEquals(listOf("taf_1", "taf_1"), reloaded)
  }

  /** A call that ends on its own reads its taf's chat again at once, not only after a tab switch. */
  @Test fun aCallThatEndsReadsItsChatAgainAtOnce() {
    openCall()
    assertTrue("nothing read again while nothing went to the taf", reloaded.isEmpty())
    listener!!.onText("""{"type":"ended","reason":"time"}""")
    scope.runCurrent()
    assertEquals(VoiceCallState.Phase.Ended, reading.ui.value.call?.phase)
    assertEquals(listOf("taf_1"), reloaded)
    // Its screen closing reads nothing more: the chat was read when the call ended.
    reading.close()
    scope.runCurrent()
    assertEquals(listOf("taf_1"), reloaded)
  }

  /** End call, Back or the app leaving the screen after a call that already ended reads nothing more. */
  @Test fun leavingACallThatAlreadyEndedReadsItsChatOnce() {
    openCall()
    listener!!.onText("""{"type":"ended","reason":"time"}""")
    scope.runCurrent()
    reading.leave()
    scope.runCurrent()
    assertEquals(listOf("taf_1"), reloaded)
  }

  /** End call (or Back) on an open call reads its taf's chat again too. */
  @Test fun leavingAnOpenCallReadsItsChatAgain() {
    openCall()
    reading.leave()
    scope.runCurrent()
    assertEquals(listOf("taf_1"), reloaded)
  }

  /**
   * End call on an open call tells tafs cloud too (`POST /v1/me/voice/end`), beside the relay's hang-up, since that socket may be
   * gone: otherwise the account's call can stay open and the next Talk is refused `voice_open`. A refusal changes nothing.
   */
  @Test fun endingAnOpenCallTellsTafsCloudTooAndARefusalChangesNothing() {
    openCall()
    reading.leave()
    scope.runCurrent()
    assertTrue("the relay hears the hang-up", line.texts.any { it.contains("hangup") })
    val end = transport.requestsTo("POST /v1/me/voice/end").single()
    // Named by the id the start answered, so tafs cloud ends only this call.
    val callId = kotlinx.serialization.json.Json.parseToJsonElement(start).let { (it as kotlinx.serialization.json.JsonObject)["call"]!!.toString().trim('"') }
    assertEquals("""{"call":"$callId"}""", String(end.body!!))
    assertEquals(1, transport.requestsTo("POST /v1/me/voice/end").size)
    assertNull(reading.ui.value.call)
    assertNull("a 404 there is no error on the screen", reading.ui.value.error)
  }

  @Test fun aHangUpOnAnOpenCallTellsTafsCloudOnceAndAnEndedCallNever() {
    openCall()
    transport.answer("POST /v1/me/voice/end", 200, """{"ended":true}""")
    reading.hangUp()
    scope.runCurrent()
    assertEquals(1, transport.requestsTo("POST /v1/me/voice/end").size)
    reading.leave()
    scope.runCurrent()
    assertEquals("a call already ended isn't ended again", 1, transport.requestsTo("POST /v1/me/voice/end").size)
  }

  @Test fun leavingACallThatEndedOnItsOwnTellsTafsCloudNothing() {
    openCall()
    listener!!.onText("""{"type":"ended","reason":"time"}""")
    scope.runCurrent()
    reading.leave()
    scope.runCurrent()
    assertTrue(transport.requestsTo("POST /v1/me/voice/end").isEmpty())
  }

  /** Leaving with no call reads nothing. */
  @Test fun leavingWithNoCallReadsNothing() {
    reading.leave()
    scope.runCurrent()
    assertTrue(reloaded.isEmpty())
  }

  /** The call and a taf's message, sent or streamed, carry this phone's IANA zone, so tafs cloud says dates and times in it, not in UTC. */
  @Test fun theCallAndAMessageCarryThisPhonesTimeZone() {
    val was = java.util.TimeZone.getDefault()
    java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("Pacific/Kiritimati"))
    try {
      openCall()
      assertEquals("Pacific/Kiritimati", transport.requestsTo("POST /v1/tafs/taf_1/voice/session").single().headers["X-Time-Zone"])
      transport.answer("POST /v1/tafs/taf_1/messages", 200, "{}")
      kotlinx.coroutines.runBlocking { runCatching { cloud.sendMessage("taf_1", "what's the date?") } }
      assertEquals("Pacific/Kiritimati", transport.requestsTo("POST /v1/tafs/taf_1/messages").single().headers["X-Time-Zone"])
      // The app's usual send streams the message, and a run is resumed the same way: both carry it.
      transport.answer("POST /v1/tafs/taf_1/messages/stream", 200, "")
      transport.answer("GET /v1/tafs/taf_1/runs/run_1/stream", 200, "")
      kotlinx.coroutines.runBlocking {
        runCatching { cloud.streamMessage("taf_1", "what's the date?") }
        runCatching { cloud.resumeRun("taf_1", "run_1") }
      }
      assertEquals("Pacific/Kiritimati", transport.requestsTo("POST /v1/tafs/taf_1/messages/stream").single().headers["X-Time-Zone"])
      assertEquals("Pacific/Kiritimati", transport.requestsTo("GET /v1/tafs/taf_1/runs/run_1/stream").single().headers["X-Time-Zone"])
    } finally {
      java.util.TimeZone.setDefault(was)
    }
  }

  /** A call that closes brings the chat back at its newest, following again, where the call's words and the answer are. */
  @Test fun theChatComesBackAtItsNewestAfterACall() {
    val chat = java.io.File("src/main/kotlin/bot/tafs/app/views/TafChatView.kt").readText()
    assertTrue(chat.contains("val inCall = voiceUi?.tafId == tafId"))
    assertTrue(chat.contains("else if (wasInCall) { wasInCall = false; pinned = null; pinText = null; room = 0; following = true; toEnd(animated = false) }"))
  }

  /** Each screen draws the voice line only when it's its own: a taf's chat for that taf, Account for Account's switch. */
  @Test fun eachScreenDrawsOnlyItsOwnVoiceLine() {
    val chat = java.io.File("src/main/kotlin/bot/tafs/app/views/TafChatView.kt").readText()
    val settings = java.io.File("src/main/kotlin/bot/tafs/app/views/SettingsView.kt").readText()
    assertTrue(chat.contains("voiceUi?.error?.takeIf { voiceUi.errorFor == tafId &&"))
    assertTrue(chat.contains("voice?.refuseMic(tafId, "))
    assertTrue(settings.contains("voiceUi.error?.takeIf { voiceUi.errorFor == bot.tafs.app.app.VoiceCalls.ACCOUNT &&"))
  }

  @Test fun accountsSwitchOffWithdrawsAndHangsUp() {
    transport.answer("GET /v1/me/voice", 200, given())
    kotlinx.coroutines.runBlocking { voice.load() }
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, start)
    voice.talk("taf_1")
    scope.runCurrent()
    listener!!.onOpen()
    transport.answer("DELETE /v1/me/voice/consent", 200, answer("consent_read"))
    kotlinx.coroutines.runBlocking { voice.withdraw() }
    assertTrue(line.texts.last().contains("\"hangup\""))
    assertTrue(line.closed)
    assertFalse(voice.ui.value.read!!.given)
  }

  @Test fun accountsSwitchOnAsksConsentAAndCallsNoTaf() {
    transport.answer("GET /v1/me/voice", 200, answer("consent_read"))
    kotlinx.coroutines.runBlocking { voice.load() }
    voice.askFromAccount()
    assertEquals(VoiceCalls.ACCOUNT, voice.ui.value.asking)
    transport.answer("POST /v1/me/voice/consent", 200, answer("consent_given"))
    kotlinx.coroutines.runBlocking { voice.allow() }
    assertTrue(voice.ui.value.read!!.given)
    assertTrue(transport.requests.none { it.url.contains("/voice/session") })
  }

  @Test fun signingOutHangsUpAndLeavesNothing() {
    transport.answer("GET /v1/me/voice", 200, given())
    kotlinx.coroutines.runBlocking { voice.load() }
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, start)
    voice.talk("taf_1")
    scope.runCurrent()
    listener!!.onOpen()
    voice.signedOut()
    assertTrue(line.closed)
    assertNull(voice.ui.value.read)
    assertNull(voice.ui.value.call)
  }

  // The app keys a taf by its KIFF agent; tafs cloud's routes take tafs cloud's own id, as the chat's reads do. The call starts
  // with that id (a call on the agent's was refused not_your_taf on a real phone), and the app goes on keying the call by its own.
  @Test fun theCallStartsWithTafsCloudsIdForTheTafNotItsAgent() {
    val calls = VoiceCalls(cloud, scope, audio = { Sound() }, dialer = VoiceDialer { _, l -> listener = l; line }, language = { "fr" },
      cloudId = { mapOf("day-assistant-agent" to "taf_1")[it] })
    transport.answer("GET /v1/me/voice", 200, given())
    scope.runCurrent()
    kotlinx.coroutines.runBlocking { calls.load() }
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, start)
    calls.talk("day-assistant-agent")
    scope.runCurrent()
    assertEquals(1, transport.requestsTo("POST /v1/tafs/taf_1/voice/session").size)
    assertTrue(transport.requests.none { it.url.contains("day-assistant-agent") })
    assertEquals("day-assistant-agent", calls.ui.value.tafId)
    // A taf tafs cloud doesn't run: nothing is asked.
    calls.hangUp()
    scope.runCurrent()
    val before = transport.requests.size
    calls.talk("an-agent-tafs-doesnt-run")
    scope.runCurrent()
    assertTrue(transport.requests.drop(before).none { it.url.contains("/voice/session") })
  }
}
