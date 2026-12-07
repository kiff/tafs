package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.push.directed
import java.io.File
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A notification's paragraphs read in the direction the shared flow `contracts/flows/rtl-lines.json` gives every app: in a
 * right-to-left language, each paragraph with a right-to-left letter (bidi class R or AL) opens with U+200F, and nothing else in
 * the line changes but direction marks. The file's own cases drive it; its `open` cases aren't settled yet, so they aren't run.
 */
class RtlLinesFlowTest {
  private val flow = KiffClient.json.parseToJsonElement(File("../../contracts/flows/rtl-lines.json").readText()).jsonObject
  private val marks = Regex("[‎‏؜]")

  /** Whether each paragraph of [line] opens with U+200F, in order: a paragraph ends at a character of bidi class B. */
  private fun opensMarked(line: String): List<Boolean> {
    val out = mutableListOf<Boolean>()
    var start = true
    line.codePoints().forEach { c ->
      if (start) out += c == 0x200F
      start = Character.getDirectionality(c) == Character.DIRECTIONALITY_PARAGRAPH_SEPARATOR
    }
    if (start) out += false
    return out
  }

  @Test fun eachCaseIsMarkedAsTheFlowSays() {
    assertEquals("rtl-lines", flow.getValue("flow").jsonPrimitive.content)
    val cases = flow.getValue("cases").jsonArray.map { it.jsonObject }
    for (c in cases) {
      val id = c.getValue("id").jsonPrimitive.content
      val line = c.getValue("line").jsonPrimitive.content
      val got = directed(line, c.getValue("lang").jsonPrimitive.content)
      assertEquals(id, c.getValue("marks").jsonArray.map { it.jsonPrimitive.boolean }, opensMarked(got))
      assertEquals("$id: only direction marks change", line.replace(marks, ""), got.replace(marks, ""))
    }
    assertTrue("the file's cases: ${cases.size}", cases.size >= 15)
  }
}
