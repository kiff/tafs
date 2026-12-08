package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.push.BidiRAl
import bot.tafs.app.push.holdsStrongRightToLeft
import java.io.File
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Android's right-to-left check reads the shared table (contracts/unicode/bidi-r-al.json), the same on every app and every
 * Android version. Fails when the copy in `BidiRAl` drifts from the file (plant: one range dropped), or when the check reads the
 * platform's own data or the search misses a range's end (plant: `Character.getDirectionality` back in, or `<=` for `<`).
 */
class BidiRAlTableTest {
  private val file = KiffClient.json.parseToJsonElement(File("../../contracts/unicode/bidi-r-al.json").readText()).jsonObject
  private val ranges = file.getValue("ranges").jsonArray.map { r -> r.jsonArray.let { it[0].jsonPrimitive.int to it[1].jsonPrimitive.int } }
  private val marks = setOf(0x200E, 0x200F, 0x061C)

  @Test fun theCopyIsTheSharedFile() {
    assertEquals(file.getValue("unicode").jsonPrimitive.content, BidiRAl.UNICODE)
    assertEquals(ranges, BidiRAl.RANGES.toList().chunked(2).map { it[0] to it[1] })
  }

  @Test fun everyCodePointReadsAsTheTableSays() {
    val wrong = mutableListOf<String>()
    for (cp in 0..0x10FFFF) {
      if (cp in 0xD800..0xDFFF) continue
      val inTable = cp !in marks && ranges.any { (a, b) -> cp in a..b }
      if (holdsStrongRightToLeft(String(Character.toChars(cp))) != inTable) wrong += "U+%04X".format(cp)
      if (wrong.size > 20) break
    }
    assertEquals(emptyList<String>(), wrong)
  }
}
