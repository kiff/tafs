package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import java.io.File
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf with no app, against the table every app reads (vectors/approve-offered.json): each row's approval card as tafs cloud
 * sends it, KIFF's draft as this phone reads it (null: not read), and whether the no-app rule ([AppModel.noAppApprovable])
 * offers Approve. A row answered otherwise is this phone's bug: on a false row it would sign what no one drew. No network: the
 * card and the draft are the row's own, the draft read as `KiffClient.draft` reads it.
 */
class ApproveOfferedVectorTest {
  private val rows: List<JsonObject> =
    KiffClient.json.parseToJsonElement(File("../../vectors/approve-offered.json").readText()).jsonObject.getValue("rows").jsonArray.map { it.jsonObject }

  /** KIFF's draft as `KiffClient.draft` reads it: decoded, refused where KIFF sent terms without its lines, its Cards kept as sent. */
  private fun read(draft: JsonObject?): AgentDraft? {
    if (draft == null) return null
    val read = KiffClient.json.decodeFromString<AgentDraft>(draft.toString()).copy(rawCards = draft["cards"] as? JsonArray)
    return if (!read.signed && read.opensUnworded) null else read
  }

  @Test
  fun everyRowIsAnsweredAsTheTableSays() {
    assertTrue("the table has its rows", rows.size >= 16)
    for (row in rows) {
      val name = row.getValue("name").jsonPrimitive.content
      val card = KiffClient.json.decodeFromString<SetupComponent>(row.getValue("card").toString())
      val draft = row["draft"]?.takeUnless { it is JsonNull }?.jsonObject
      val want = row.getValue("no_app_approve").jsonPrimitive.booleanOrNull
      assertEquals(name, want, AppModel.noAppApprovable(card, read(draft)) != null)
    }
  }

  /** The table holds the one shape that's approved and the refusals, so neither side goes untested. */
  @Test
  fun theTableApprovesOnceAndRefusesTheRest() {
    val said = rows.map { it.getValue("no_app_approve").jsonPrimitive.booleanOrNull }
    assertEquals("one row approves", 1, said.count { it == true })
    assertTrue("every other row refuses", said.count { it == false } >= 15)
  }
}
