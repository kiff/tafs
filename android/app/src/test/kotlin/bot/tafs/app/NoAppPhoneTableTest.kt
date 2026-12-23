package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import java.io.File
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf with no app, against the no-app rows of the table the iPhone reads too (vectors/cards-for-the-phone.json, N1 to N7):
 * this phone offers Approve exactly where a computer hands the card to it (`asks` is `card`): with no Card, or with Cards and
 * KIFF's own lines for them drawn whole, in English and in German. A line in a group this phone doesn't draw, a Card unread or
 * with no lines, or another version: no Approve. Both phones answer each row the same, or one of them is wrong.
 */
class NoAppPhoneTableTest {
  private val rows: List<JsonObject> =
    KiffClient.json.parseToJsonElement(File("../../vectors/cards-for-the-phone.json").readText()).jsonObject.getValue("cards").jsonArray
      .map { it.jsonObject }.filter { it.getValue("name").jsonPrimitive.content.startsWith("N") }

  /** KIFF's draft as `KiffClient.draft` reads it: decoded, and refused where KIFF sent terms with no lines of its own. */
  private fun read(draft: JsonObject?): AgentDraft? {
    if (draft == null) return null
    val read = KiffClient.json.decodeFromString<AgentDraft>(draft.toString())
    return if (!read.signed && read.opensUnworded) null else read
  }

  /** The row's approval card, as tafs cloud sends it in Coach's chat. */
  private fun card(row: JsonObject): SetupComponent {
    val id = row.getValue("card").jsonPrimitive.content
    val shown = row.getValue("thread").jsonArray.map { it.jsonObject }.first { it["component"]?.jsonObject?.get("id")?.jsonPrimitive?.content == id }
    return KiffClient.json.decodeFromString<SetupComponent>(shown.getValue("component").toString())
  }

  @Test fun eachNoAppRowIsApprovedOnThisPhoneExactlyWhereAComputerHandsItOver() {
    assertTrue("N1 to N7", rows.size >= 7)
    val approved = rows.mapNotNull { row ->
      val name = row.getValue("name").jsonPrimitive.content
      val want = (row["asks"]?.takeUnless { it is JsonNull }?.jsonPrimitive?.content) == "card"
      val draft = row["draft"]?.takeUnless { it is JsonNull }?.jsonObject
      val got = AppModel.noAppApprovable(card(row), read(draft)) != null
      assertEquals(name, want, got)
      name.take(2).takeIf { got }
    }
    assertEquals("no Card, and Cards with KIFF's lines in English and in German", listOf("N1", "N5", "N7"), approved.sorted())
  }
}
