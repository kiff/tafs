package bot.tafs.app

import bot.tafs.app.kiff.FreshMove
import bot.tafs.app.kiff.FreshMoves
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.LandedAccount
import bot.tafs.app.kiff.LandedView
import java.io.File
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The hash a yes over the account a fresh sign-in landed on signs (`landed_sha256`), from the cases planque and every phone
 * that draws it read byte for byte (`vectors/fresh-landed.json`), and when the phone gives no yes at all.
 */
class LandedAccountTest {
  private val cases = KiffClient.json.parseToJsonElement(File("../../vectors/fresh-landed.json").readText()).jsonObject.getValue("cases").jsonArray

  private fun moves(c: kotlinx.serialization.json.JsonObject) = c.getValue("moves").jsonArray.map { m ->
    FreshMove(m.jsonObject.getValue("id").jsonPrimitive.content, m.jsonObject.getValue("taf").jsonPrimitive.content)
  }

  @Test fun eachSharedCaseHashesAsTheFileSays() {
    assertTrue("the shared file has its cases", cases.size >= 5)
    for (case in cases) {
      val c = case.jsonObject
      val name = c.getValue("name").jsonPrimitive.content
      assertEquals(name, c.getValue("list_sha256").jsonPrimitive.content, FreshMoves.sha256(moves(c)))
      val sha = LandedAccount.sha256(c.getValue("account").jsonPrimitive.content, c.getValue("mode").jsonPrimitive.content, moves(c))
      assertEquals(name, c.getValue("sha256").jsonPrimitive.content, sha)
    }
  }

  private val list = listOf(FreshMove("grt_a1", "Office pens buyer"))
  private val theirs = LandedAccount.sha256("acct_1Synthetic0A", "test", list)
  private val view = LandedView(accountName = "Shop", vendorAccount = "acct_1Synthetic0A", mode = "test", list = list, landedSha256 = theirs)

  @Test fun aYesSignsOurOwnHashWhenPlanquesAgrees() {
    assertEquals(theirs, LandedAccount.yesSha256(view))
  }

  /** planque serves no hash when the list couldn't be read now: no yes, and the person tries again. */
  @Test fun noHashNoYes() {
    assertNull(LandedAccount.yesSha256(view.copy(landedSha256 = null)))
  }

  /** What planque hashed isn't what the phone draws: another mode, another account or another list. No yes over any of them. */
  @Test fun aHashOverSomethingElseGetsNoYes() {
    assertNull(LandedAccount.yesSha256(view.copy(mode = "live")))
    assertNull(LandedAccount.yesSha256(view.copy(vendorAccount = "acct_1Synthetic0B")))
    assertNull(LandedAccount.yesSha256(view.copy(list = list + FreshMove("grt_b2", "Invoices"))))
  }

  /** A display name is shown and never bound: with no id or login for the account there's nothing a yes could name. */
  @Test fun anAccountWithNoIdGetsNoYes() {
    assertNull(LandedAccount.yesSha256(view.copy(vendorAccount = null)))
    assertNull(LandedAccount.yesSha256(view.copy(vendorAccount = " ")))
  }

  @Test fun planquesLandedViewReads() {
    val read = KiffClient.json.decodeFromString(LandedView.serializer(),
      """{"account_name":"Shop","vendor_account":"acct_1Synthetic0A","mode":"test","list":[{"id":"grt_a1","taf":"Office pens buyer"}],"landed_sha256":"$theirs","until":"2027-01-01T04:00:00Z"}""")
    assertEquals(view.copy(until = "2027-01-01T04:00:00Z"), read)
  }
}
