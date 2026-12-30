package bot.tafs.app

import bot.tafs.app.kiff.FreshMove
import bot.tafs.app.kiff.FreshMoves
import bot.tafs.app.kiff.KiffClient
import java.io.File
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The hash a fresh sign-in's yes signs of the list the phone drew (`with_sha256`), from the cases planque and every phone that
 * draws the list read byte for byte (`vectors/fresh-moves.json`).
 */
class FreshMovesTest {
  private val cases = KiffClient.json.parseToJsonElement(File("../../vectors/fresh-moves.json").readText()).jsonObject.getValue("cases").jsonArray

  @Test fun eachSharedCaseHashesAsTheFileSays() {
    assertTrue("the shared file has its cases", cases.size >= 4)
    for (case in cases) {
      val c = case.jsonObject
      val moves = c.getValue("moves").jsonArray.map { m ->
        FreshMove(m.jsonObject.getValue("id").jsonPrimitive.content, m.jsonObject.getValue("taf").jsonPrimitive.content)
      }
      assertEquals(c.getValue("name").jsonPrimitive.content, c.getValue("sha256").jsonPrimitive.content, FreshMoves.sha256(moves))
    }
  }

  /** The list's order is part of it: the same connections in another order are another list. */
  @Test fun theOrderCounts() {
    val a = listOf(FreshMove("grt_a1", "Office pens buyer"), FreshMove("grt_b2", "Invoices"))
    assertNotEquals(FreshMoves.sha256(a), FreshMoves.sha256(a.reversed()))
  }
}
