package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SignCheck
import java.io.File
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Shown = signed, against the table every app reads (vectors/sign-check.json): each row's exact draft bytes, KIFF's answer to this
 * phone's own preview of them (null: it failed) and the step's agent, and what SignCheck must say. Either KIFF's lines for each Card
 * in the draft's order, or a refusal with its reason. A row this phone answers otherwise is this phone's bug.
 */
class SignCheckVectorTest {
  private val rows: List<JsonObject> =
    KiffClient.json.parseToJsonElement(File("../../vectors/sign-check.json").readText()).jsonObject.getValue("rows").jsonArray
      .map { it.jsonObject }

  private fun out(row: JsonObject): SignCheck.Out {
    val preview = row.getValue("preview").let { if (it is JsonNull) null else it.jsonObject }
    // The draft and version the approval card showed, where the row names them: a replaces must equal both.
    val card = row["card_draft"]?.jsonPrimitive?.content?.let { SignCheck.Replaces(it, row["card_version"]?.jsonPrimitive?.content) }
    return SignCheck.draft(row.getValue("draft").jsonPrimitive.content, preview, SignCheck.Expected(row.getValue("agent").jsonPrimitive.content, card))
  }

  @Test fun everyRowIsAnsweredAsTheTableSays() {
    assertTrue("the table has its rows", rows.size >= 30)
    for (row in rows) {
      val name = row.getValue("name").jsonPrimitive.content
      val want = row.getValue("out").jsonObject
      val got = out(row)
      when {
        "sign" in want -> {
          val lines = want.getValue("sign").jsonArray.map { c -> (c as JsonArray).map { it.jsonPrimitive.content } }
          assertEquals(name, SignCheck.Out.Sign(lines), got)
        }
        else -> assertEquals(name, SignCheck.Out.Refuse(want.getValue("refuse").jsonPrimitive.content), got)
      }
    }
  }

  /** Each reason SignCheck can give is in the table at least once, so none goes untested. */
  @Test fun theTableHoldsEveryRefusal() {
    val said = rows.mapNotNull { it.getValue("out").jsonObject["refuse"]?.jsonPrimitive?.content }.toSet()
    assertEquals(setOf("canonical", "preview", "keys", "agent", "digest", "unworded", "replaces"), said)
    assertTrue("it signs too", rows.any { "sign" in it.getValue("out").jsonObject })
  }
}
