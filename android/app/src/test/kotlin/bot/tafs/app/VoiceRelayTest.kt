package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.RelayEvent
import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.kiff.VoiceRelay
import bot.tafs.app.kiff.VoiceStart
import java.io.File
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A call's socket (docs/voice.md), against tafs cloud's own messages in contracts/voice-call-socket.json: what the app sends is the
 * contract's, every relay message is read by its type, and the call's state keeps what the relay said.
 */
class VoiceRelayTest {
  private val answer = KiffClient.json.parseToJsonElement(File("../../contracts/voice-call-socket.json").readText()).jsonObject["answer"]!!.jsonObject
  private val fromRelay = answer["from_relay"]!!.jsonArray.map { it.toString() }
  private val fromApp = answer["from_app"]!!.jsonArray.map { it.jsonObject }
  private val start = KiffClient.json.decodeFromString<VoiceStart>(
    KiffClient.json.parseToJsonElement(File("../../contracts/voice-call.json").readText()).jsonObject["answer"]!!.jsonObject["start"]!!.jsonObject["answer"]!!.toString(),
  )

  @Test fun theAppSendsTheContractsMessagesAndTheHelloCarriesOnlyTheTicketAndSession() {
    val hello = KiffClient.json.parseToJsonElement(VoiceRelay.hello(start)).jsonObject
    assertEquals(fromApp[0].keys, hello.keys)
    assertEquals("hello", hello["type"]!!.jsonPrimitive.content)
    assertEquals(start.ticket, hello["ticket"]!!.jsonPrimitive.content)
    assertEquals(start.voiceSession, hello["voice_session"]!!.jsonPrimitive.content)
    assertEquals(fromApp[1], KiffClient.json.parseToJsonElement(VoiceRelay.stop).jsonObject)
    assertEquals(fromApp[2], KiffClient.json.parseToJsonElement(VoiceRelay.hangup).jsonObject)
  }

  @Test fun everyRelayMessageInTheContractIsReadByItsType() {
    val events = fromRelay.map { VoiceRelay.read(it) }
    events.forEachIndexed { i, e -> assertTrue("from_relay[$i] read: ${fromRelay[i]}", e != null) }
    assertEquals(RelayEvent.State("sending", 2500), events.first { it is RelayEvent.State && it.state == "sending" })
    assertEquals(RelayEvent.Words("i1", "Book the dentist"), events.first { it is RelayEvent.Words })
    assertEquals(RelayEvent.Ended("hangup"), events.last())
  }

  @Test fun theRelaysOtherMessagesAreReadAndAnUnknownOneIsPassedOver() {
    assertEquals(RelayEvent.Flush, VoiceRelay.read("""{"type":"flush"}"""))
    assertEquals(RelayEvent.Cancelled, VoiceRelay.read("""{"type":"cancelled"}"""))
    assertEquals(RelayEvent.Held("card_1"), VoiceRelay.read("""{"type":"held","card":"card_1"}"""))
    assertNull(VoiceRelay.read("""{"type":"held"}"""))
    assertNull(VoiceRelay.read("""{"type":"something_new"}"""))
    assertNull(VoiceRelay.read("not json"))
  }

  @Test fun theCallKeepsWhatTheRelaySaidFromConnectingToEnded() {
    val call = fromRelay.mapNotNull { VoiceRelay.read(it) }.fold(VoiceCallState.of(start)) { s, e -> s.on(e) }
    assertEquals(VoiceCallState.Phase.Ended, call.phase)
    assertEquals("hangup", call.ended)
    assertEquals(listOf("Book the dentist"), call.sent)
    assertEquals(0, call.dayLeftSeconds) // no day's cap is sent any more
    assertEquals(600, call.maxSeconds)
    // The plan's minutes and a minute's credits are the start's, as tafs cloud sends them.
    assertEquals(start.includedSecondsLeft, call.includedSecondsLeft)
    assertEquals(start.creditsPerMinute, call.creditsPerMinute)
    assertTrue(start.includedSecondsLeft != null && start.creditsPerMinute != null)
    // A send cancelled in its window clears what was heard.
    val cancelled = VoiceCallState().on(RelayEvent.Words("i2", "Cancel that")).on(RelayEvent.Cancelled)
    assertEquals("", cancelled.heard)
    assertEquals(VoiceCallState.Phase.Connecting, VoiceCallState().phase)
    assertEquals(VoiceCallState.Phase.Open, VoiceCallState().on(RelayEvent.State("listening")).phase)
  }

  @Test fun recordedAudioGoesInFramesOfAtMost16KbEachAnEvenSize() {
    val pcm = ByteArray(40_001) { it.toByte() }
    val frames = VoiceRelay.frames(pcm)
    assertTrue(frames.all { it.size <= VoiceRelay.MAX_FRAME_BYTES && it.size % 2 == 0 })
    assertEquals(40_000, frames.sumOf { it.size })
    assertEquals(listOf(16_384, 16_384, 7_232), frames.map { it.size })
    assertEquals(emptyList<ByteArray>(), VoiceRelay.frames(ByteArray(1)))
  }
}
