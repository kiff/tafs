package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupSigns
import java.io.File
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The shared approval flow (contracts/flows/approval.json), read from the file itself, as the iPhone's ApprovalFlowTests
 * reads it: a card is a tap only when it says `takes: "tap"`, and after a refused report the phone does what the flow says.
 */
class ApprovalFlowTest {
  private val flow = KiffClient.json.parseToJsonElement(File("../../contracts/flows/approval.json").readText()).jsonObject

  private fun list(key: String) = flow.getValue(key).jsonArray.map { it.jsonObject }

  private fun expect(case: JsonObject) = case.getValue("expect").jsonObject

  @Test
  fun eachCardIsATapOrTheFingerprintAsTheFlowSays() {
    val cards = list("cards")
    assertTrue(cards.isNotEmpty())
    for (card in cards) {
      val id = card.getValue("id").jsonPrimitive.content
      val takes = expect(card)["takes"]
      val signs = KiffClient.json.decodeFromJsonElement(
        SetupSigns.serializer(),
        buildJsonObject { if (takes != null && takes != JsonNull) put("takes", takes) },
      )
      assertEquals(id, expect(card).getValue("phone").jsonPrimitive.content, if (signs.tap) "tap" else "fingerprint")
    }
  }

  /** The codes the flow names are the ones the app reads, and each refusal the flow sends back to the fingerprint is one. */
  @Test
  fun afterARefusalThePhoneDoesWhatTheFlowSays() {
    val reports = list("reports")
    assertTrue(reports.isNotEmpty())
    for (report in reports) {
      val id = report.getValue("id").jsonPrimitive.content
      val code = expect(report)["code"]?.jsonPrimitive?.contentOrNull ?: continue
      val phone = expect(report)["phone"]?.jsonPrimitive?.contentOrNull
      when (code) {
        KiffClient.CRITICAL_KEY_REQUIRED -> assertEquals(id, "fingerprint", phone)
        // tafs cloud's own: the card shows the refusal, the setup thread is read again, and the owner taps Approve again.
        KiffClient.WINDOW_REQUIRED -> assertEquals(id, "approve_again", phone)
      }
    }
    assertTrue(reports.any { expect(it)["code"]?.jsonPrimitive?.contentOrNull == KiffClient.WINDOW_REQUIRED })
  }

  @Test
  fun theFlowHasNoOpenQuestionLeft() {
    assertEquals(0, flow.getValue("open").jsonArray.size)
  }
}
