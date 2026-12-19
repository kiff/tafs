package bot.tafs.app

import bot.tafs.app.kiff.CardException
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import java.io.File
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A hold is approved only as it's shown, against the table every app reads (vectors/held-shown.json): each row is a hold as KIFF
 * serves it, and what's drawn for it. KIFF's reason_text exactly as drawn, else KIFF's outcome in the shared words, KIFF's line
 * breaks kept on the card, and Approve once only where KIFF's words read and KIFF allows it. A row this phone answers otherwise is
 * this phone's bug.
 */
class HeldShownVectorTest {
  private val rows: List<JsonObject> =
    KiffClient.json.parseToJsonElement(File("../../vectors/held-shown.json").readText()).jsonObject.getValue("rows").jsonArray
      .map { it.jsonObject }

  private fun hold(row: JsonObject): CardException =
    KiffClient.json.decodeFromJsonElement(CardException.serializer(), row.getValue("hold"))

  @Test fun everyHoldIsDrawnAsTheTableSays() {
    assertTrue("the table has its rows", rows.size >= 12)
    for (row in rows) {
      val id = row.getValue("id").jsonPrimitive.content
      val want = row.getValue("expect").jsonObject
      val held = KiffMapping.held(hold(row))
      val reason = want["reason"]?.jsonPrimitive?.content
        ?: KiffMapping.outcomeText(want.getValue("outcome").jsonPrimitive.content.ifEmpty { null })
      assertEquals("$id reason", reason, held.reason)
      assertEquals("$id reason lines", want["reason_lines"]?.jsonPrimitive?.content, held.reasonLines)
      val once = want.getValue("approve_once").jsonPrimitive.boolean
      assertEquals("$id Approve once", once, held.approvableOnce)
      // No words of KIFF's is Refuse only, whatever KIFF says of Approve once.
      if ("outcome" in want) assertTrue("$id: no words of KIFF's, Refuse only", held.unreadable)
    }
  }

  /**
   * The table holds each case the shared rule names: KIFF's words (spaces as sent, CR and the separators as breaks, a character
   * that draws nothing inside words), none, invisible ones (direction marks, controls, every character that draws nothing), and
   * which breach decides.
   */
  @Test fun theTableHoldsEveryCase() {
    val ids = rows.map { it.getValue("id").jsonPrimitive.content }.toSet()
    for (id in listOf("B1a", "B1b", "B1c", "B1d", "B1e", "B1f", "B1g", "B1h", "B2a", "B2b", "B2c", "B2d", "B2e", "B2f", "B2g", "B2h", "B3a",
      "B3b", "B3c")) {
      assertTrue("row $id", id in ids)
    }
    assertFalse("rows are named once", ids.size != rows.size)
  }
}
