package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.VoiceCalls
import bot.tafs.app.kiff.CloudError
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.VoiceAudio
import bot.tafs.app.kiff.VoiceDialer
import bot.tafs.app.model.Words
import bot.tafs.app.watch.WatchRelay
import bot.tafs.watchlink.WatchLink
import bot.tafs.watchlink.WatchReply
import bot.tafs.watchlink.WatchRequest
import java.io.File
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Talk from the wrist, the phone's half (docs/watch-wear.md, Talk): the phone starts the call with its own session and hands the
 * watch that call's ticket alone. It opens nothing itself, starts nothing while Talk is off or without the sign-in's own mark, and
 * passes tafs cloud's refusal on in its own words.
 */
class WatchTalkPhoneTest {
  private val contract = KiffClient.json.parseToJsonElement(File("../../contracts/voice-call.json").readText()).jsonObject["answer"]!!.jsonObject
  private val start = contract["start"]!!.jsonObject["answer"]!!.toString()
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val now = 1_763_244_000_000L
  private val session = "POST /v1/tafs/taf_1/voice/session"

  private class Sound : VoiceAudio {
    var started = false
    override fun startMic(onPcm: (ByteArray, Int) -> Unit) = true.also { started = true }
    override fun play(pcm: ByteArray) {}
    override fun flush() {}
    override fun stop() {}
  }

  private val sound = Sound()
  private var dialled = 0
  private val voice = VoiceCalls(TafsCloud(transport, token = "at_1"), TestScope(), audio = { sound },
    dialer = VoiceDialer { _, _ -> dialled++; error("the phone never dials a call it started for the watch") },
    language = { "fr" }, cloudId = { it })

  @Test fun theWatchsStartIsTheCallsTicketAloneAndThePhoneOpensNothing() = runTest {
    transport.answer(session, 200, start)
    val started = voice.startForWatch("taf_1")!!
    assertTrue(started.openable)
    val sent = KiffClient.json.parseToJsonElement(String(transport.requestsTo(session).single().body!!)).jsonObject
    assertEquals("the app's language, as the phone's own call", "fr", sent["lang"]!!.jsonPrimitive.content)
    assertEquals("no socket on the phone", 0, dialled)
    assertFalse("no microphone on the phone", sound.started)
    assertNull("no call on the phone's screen", voice.ui.value.call)
  }

  @Test fun coachIsNeverCalledFromTheWrist() = runTest {
    assertNull(voice.startForWatch(bot.tafs.app.app.COACH_CHAT))
    assertTrue(transport.requests.isEmpty())
  }

  @Test fun everyRefusalReachesTheWatchInTafsCloudsWords() = runTest {
    for (refused in contract["refused"]!!.jsonArray.map { it.jsonObject }) {
      transport.reset()
      transport.answer(session, refused["status"]!!.jsonPrimitive.int, (refused as JsonObject).toString())
      try {
        voice.startForWatch("taf_1")
        fail("refused: ${refused["code"]}")
      } catch (e: CloudError) {
        assertEquals(refused["code"]!!.jsonPrimitive.content, e.code)
      }
    }
  }

  private fun reads() {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}""")
    // One taf, as the phone names it (its KIFF agent, refunds-1) and as tafs cloud does (taf_1).
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
  }

  private suspend fun TestScope.signedIn(): AppModel {
    reads()
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, start = false, scope = backgroundScope).also { it.restore() }
  }

  private fun starts() = transport.requests.count { it.method == "POST" && it.url.contains("/voice/session") }

  @Test fun withTalkOnTheWatchGetsTheCallsTicketUnderItsOwnMark() = runTest {
    val m = signedIn()
    transport.answer(session, 200, start)
    val (path, data) = WatchLink.encode(WatchRequest.VoiceStart(now, "refunds-1"), m.watchMark())
    val reply = WatchRelay(model = { m }, now = { now }, talk = true, near = true).answer(path, data) as WatchReply.VoiceCall
    val answer = contract["start"]!!.jsonObject["answer"]!!.jsonObject
    assertEquals(answer["ticket"]!!.jsonPrimitive.content, reply.ticket)
    assertEquals(answer["voice_session"]!!.jsonPrimitive.content, reply.voiceSession)
    assertEquals(answer["url"]!!.jsonPrimitive.content, reply.url)
    assertEquals("started once, for tafs cloud's id of the phone's taf", 1, transport.requestsTo(session).size)
  }

  @Test fun aRefusedStartReachesTheWatchInTafsCloudsLine() = runTest {
    val m = signedIn()
    val refused = contract["refused"]!!.jsonArray.map { it.jsonObject }.first { it["code"]!!.jsonPrimitive.content == "voice_open" }
    transport.answer(session, refused["status"]!!.jsonPrimitive.int, refused.toString())
    val (path, data) = WatchLink.encode(WatchRequest.VoiceStart(now, "refunds-1"), m.watchMark())
    assertEquals(WatchReply.Failed(refused["line"]!!.jsonPrimitive.content), WatchRelay(model = { m }, now = { now }, talk = true, near = true).answer(path, data))
  }

  /** Consent A not given: the watch is told where on the phone it's given (Account's Voice), from tafs cloud's code alone. */
  @Test fun noConsentAPointsTheWatchToAccountsVoice() = runTest {
    val m = signedIn()
    val refused = contract["refused"]!!.jsonArray.map { it.jsonObject }.first { it["code"]!!.jsonPrimitive.content == "consent_a" }
    transport.answer(session, refused["status"]!!.jsonPrimitive.int, refused.toString())
    val (path, data) = WatchLink.encode(WatchRequest.VoiceStart(now, "refunds-1"), m.watchMark())
    val reply = WatchRelay(model = { m }, now = { now }, talk = true, near = true).answer(path, data) as WatchReply.Failed
    assertEquals(bot.tafs.app.model.AppRoute.AccountVoice.pattern, reply.open)
    assertEquals("account/voice", reply.open)
    // And the phone opens it: a route both apps know.
    assertEquals(bot.tafs.app.model.AppRoute.AccountVoice, bot.tafs.app.model.AppRoute.match(reply.open!!)?.first)
  }

  /** Any other refusal names no place on the phone: only the one step the phone knows is missing is offered. */
  @Test fun anOtherRefusalOffersNothingMore() = runTest {
    val m = signedIn()
    val refused = contract["refused"]!!.jsonArray.map { it.jsonObject }.first { it["code"]!!.jsonPrimitive.content == "voice_open" }
    transport.answer(session, refused["status"]!!.jsonPrimitive.int, refused.toString())
    val (path, data) = WatchLink.encode(WatchRequest.VoiceStart(now, "refunds-1"), m.watchMark())
    assertNull((WatchRelay(model = { m }, now = { now }, talk = true, near = true).answer(path, data) as WatchReply.Failed).open)
  }

  /** A start from a watch that isn't near this phone (through the cloud's relay of the link): nothing starts, on the phone's side too. */
  @Test fun aStartFromAWatchThatIsntNearStartsNothing() = runTest {
    val m = signedIn()
    transport.answer(session, 200, start)
    val (path, data) = WatchLink.encode(WatchRequest.VoiceStart(now, "refunds-1"), m.watchMark())
    assertEquals(WatchReply.Failed(Words.Watch.openOnPhone), WatchRelay(model = { m }, now = { now }, talk = true, near = false).answer(path, data))
    assertEquals(WatchReply.Failed(Words.Watch.openOnPhone), WatchRelay(model = { m }, now = { now }, talk = true).answer(path, data))
    assertEquals(0, starts())
  }

  @Test fun whileTalkIsOffThePhoneStartsNoCallForAWatch() = runTest {
    val m = signedIn()
    transport.answer(session, 200, start)
    val (path, data) = WatchLink.encode(WatchRequest.VoiceStart(now, "refunds-1"), m.watchMark())
    assertEquals(WatchReply.Failed(Words.Watch.openOnPhone), WatchRelay(model = { m }, now = { now }, talk = false).answer(path, data))
    assertEquals(0, starts())
  }

  @Test fun aStartWithoutThisSignInsOwnMarkIsSignedOut() = runTest {
    val m = signedIn()
    transport.answer(session, 200, start)
    val relay = WatchRelay(model = { m }, now = { now }, talk = true, near = true)
    val (bare, bareData) = WatchLink.encode(WatchRequest.VoiceStart(now, "refunds-1"))
    assertEquals("no mark: never a person's act on this account", WatchReply.SignedOut, relay.answer(bare, bareData))
    val (other, otherData) = WatchLink.encode(WatchRequest.VoiceStart(now, "refunds-1"), AppModel.newWatchMark())
    assertEquals("another sign-in's mark", WatchReply.SignedOut, relay.answer(other, otherData))
    val (none, noneData) = WatchLink.encode(WatchRequest.VoiceStart(now, "refunds-1"), m.watchMark())
    assertEquals(WatchReply.SignedOut, WatchRelay(model = { null }, now = { now }, talk = true, near = true).answer(none, noneData))
    assertEquals(0, starts())
  }

  @Test fun aTafThePhoneDoesntListStartsNothing() = runTest {
    val m = signedIn()
    val (path, data) = WatchLink.encode(WatchRequest.VoiceStart(now, "taf_unknown"), m.watchMark())
    assertEquals(WatchReply.Failed(Words.Watch.openOnPhone), WatchRelay(model = { m }, now = { now }, talk = true, near = true).answer(path, data))
    assertEquals(0, starts())
  }
}
