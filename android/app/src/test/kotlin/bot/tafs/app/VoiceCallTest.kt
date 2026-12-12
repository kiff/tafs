package bot.tafs.app

import bot.tafs.app.kiff.CloudError
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.VoiceConsentRead
import bot.tafs.app.kiff.VoiceRefusal
import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.kiff.VoiceStart
import java.io.File
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Voice calls with a taf (docs/voice.md): consent A read, given and withdrawn, and a call's start with its refusals, against tafs
 * cloud's own answers in contracts/voice-call.json. The app sends what the person was shown and decides nothing.
 */
class VoiceCallTest {
  private val contract = KiffClient.json.parseToJsonElement(File("../../contracts/voice-call.json").readText()).jsonObject["answer"]!!.jsonObject
  private fun answer(key: String) = contract[key]!!.toString()
  private val transport = FakeTransport()
  private val cloud = TafsCloud(transport, token = "at_1")

  @Test fun consentAReadsAsTafsCloudServesItAndIsDrawnWhole() = runTest {
    transport.answer("GET /v1/me/voice", 200, answer("consent_read"))
    val read = cloud.voiceConsent()
    assertTrue(read.on)
    assertFalse(read.given)
    assertTrue(read.drawable)
    assertEquals("Talk to your tafs", read.words.title)
    assertEquals("Allow voice", read.words.allow)
    assertEquals("Not now", read.words.notNow)
    assertEquals(read.versionInForce, read.words.version)
  }

  @Test fun theYesNamesTheVersionAndHashShownAndIsGivenOnlyForTheWordsInForce() = runTest {
    val shown = KiffClient.json.decodeFromString<VoiceConsentRead>(answer("consent_read")).words
    transport.answer("POST /v1/me/voice/consent", 200, answer("consent_given"))
    val given = cloud.giveVoiceConsent(shown.version, shown.sha256)
    val sent = KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST /v1/me/voice/consent").single().body!!)).jsonObject
    assertEquals(setOf("version", "sha256"), sent.keys)
    assertEquals(shown.version, sent["version"]!!.jsonPrimitive.content)
    assertEquals(shown.sha256, sent["sha256"]!!.jsonPrimitive.content)
    assertTrue(given.given)
    // A consent given for an older version isn't given for the words in force.
    assertFalse(given.copy(versionInForce = "2099-01-01.1").given)
  }

  @Test fun wordsThatChangedAreRefusedByCode() = runTest {
    val changed = contract["consent_changed"]!!.jsonObject
    transport.answer("POST /v1/me/voice/consent", changed["status"]!!.jsonPrimitive.int, changed.toString())
    try {
      cloud.giveVoiceConsent("2026-01-01.1", "0".repeat(64))
      fail("a yes to words no longer in force is refused")
    } catch (e: CloudError) {
      assertEquals(409, e.status)
      assertEquals(VoiceRefusal.CONSENT_CHANGED, e.code)
    }
  }

  @Test fun consentAMissingAPartIsNeverDrawn() {
    val read = KiffClient.json.decodeFromString<VoiceConsentRead>(answer("consent_read"))
    assertFalse(read.copy(words = read.words.copy(body = "")).drawable)
    assertFalse(read.copy(words = read.words.copy(sha256 = "not a hash")).drawable)
    assertFalse(read.copy(words = read.words.copy(version = "2026-01-01.1")).drawable)
    assertFalse(read.copy(words = read.words.copy(notNow = " ")).drawable)
  }

  @Test fun consentAIsDrawnOnlyWhenItsHashIsTheHashOfTheWordsDrawn() {
    val read = KiffClient.json.decodeFromString<VoiceConsentRead>(answer("consent_read"))
    // tafs cloud's own hash of its words is the one the phone computes over what it draws.
    assertEquals(read.words.sha256, read.words.drawnSha256)
    // A served hash that isn't the hash of the served words draws nothing, so a yes never names words not on the screen.
    assertFalse(read.copy(words = read.words.copy(title = "Talk to your taf")).drawable)
    assertFalse(read.copy(words = read.words.copy(allow = "Allow")).drawable)
    assertFalse(read.copy(words = read.words.copy(sha256 = "0".repeat(64))).drawable)
  }

  @Test fun aCallsTicketAndSessionNeverPrint() {
    val start = KiffClient.json.decodeFromString<VoiceStart>(contract["start"]!!.jsonObject["answer"]!!.toString())
    val printed = start.toString()
    assertFalse(printed.contains(start.ticket))
    assertFalse(printed.contains(start.voiceSession))
    assertTrue(printed.contains(start.call))
  }

  @Test fun aStartsLanguageLineReachesTheCallAsItIsAndOnlyWhenSent() {
    val plain = contract["start"]!!.jsonObject["answer"]!!.jsonObject
    assertEquals(null, VoiceCallState.of(KiffClient.json.decodeFromString<VoiceStart>(plain.toString())).languageLine)
    // The contract's low-language start (written by tafs cloud's tests) once it's on main; its shape until then.
    val line = contract["start_language_line"]?.jsonObject?.get("language_line")?.jsonPrimitive?.content
      ?: "Your taf may not understand or speak this language well yet. English works best, or switch to the chat."
    val withLine = kotlinx.serialization.json.JsonObject(plain + ("language_line" to kotlinx.serialization.json.JsonPrimitive(line)))
    assertEquals(line, VoiceCallState.of(KiffClient.json.decodeFromString<VoiceStart>(withLine.toString())).languageLine)
    val blank = kotlinx.serialization.json.JsonObject(plain + ("language_line" to kotlinx.serialization.json.JsonPrimitive(" ")))
    assertEquals(null, VoiceCallState.of(KiffClient.json.decodeFromString<VoiceStart>(blank.toString())).languageLine)
  }

  @Test fun theStartSendsTheSpokenLanguageAndAnswersTheSocketTicketAndSession() = runTest {
    val start = contract["start"]!!.jsonObject
    transport.answer("POST /v1/tafs/taf_1/voice/session", start["status"]!!.jsonPrimitive.int, start["answer"]!!.toString())
    val call = cloud.startVoice("taf_1", "en-GB")
    assertEquals(start["request"]!!.jsonObject, KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST /v1/tafs/taf_1/voice/session").single().body!!)).jsonObject)
    assertTrue(call.openable)
    assertEquals(600, call.maxSeconds)
    // tafs cloud no longer sends a day's cap: a call goes on while the plan or credits pay for it.
    assertEquals(0, call.dayLeftSeconds)
    assertEquals("vs-1", call.voiceSession)
    // Never opened: an address that isn't wss://, or a missing ticket.
    assertFalse(call.copy(url = "ws://voice.example.test").openable)
    assertFalse(call.copy(ticket = "").openable)
  }

  @Test fun everyRefusalOfTheStartIsReadByItsCode() = runTest {
    val codes = mutableListOf<String>()
    for (refused in contract["refused"]!!.jsonArray.map { it.jsonObject }) {
      transport.reset()
      transport.answer("POST /v1/tafs/taf_1/voice/session", refused["status"]!!.jsonPrimitive.int, (refused as JsonObject).toString())
      try {
        cloud.startVoice("taf_1", "en-GB")
        fail("refused: ${refused["code"]}")
      } catch (e: CloudError) {
        assertEquals(refused["status"]!!.jsonPrimitive.int, e.status)
        codes += e.code!!
      }
    }
    assertEquals(
      listOf(VoiceRefusal.CONSENT_A, VoiceRefusal.COACH, VoiceRefusal.VOICE_OPEN, VoiceRefusal.VOICE_CREDITS, VoiceRefusal.COMPANY_LIMIT,
        VoiceRefusal.NO_PLAN),
      codes,
    )
  }

  @Test fun withdrawingSendsADelete() = runTest {
    transport.answer("DELETE /v1/me/voice/consent", 200, answer("consent_read"))
    assertFalse(cloud.withdrawVoiceConsent().given)
    assertEquals(1, transport.requestsTo("DELETE /v1/me/voice/consent").size)
  }

  @Test fun aStartAnswerMissingPartsIsNotOpenable() {
    assertFalse(VoiceStart().openable)
  }
}
