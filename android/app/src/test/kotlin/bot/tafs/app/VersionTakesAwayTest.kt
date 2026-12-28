package bot.tafs.app

import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.OwnWords
import bot.tafs.app.model.Words
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * A version that takes a Card away is given a yes here only where KIFF's lines were read: the app never works out by itself what
 * goes. A sheet that would draw nothing gives no yes either. Refused once, where a draft is read, so Coach's chat and Versions
 * hold it alike.
 */
class VersionTakesAwayTest {
  private val transport = FakeTransport()
  private fun client() = KiffClient(transport, token = "tok").also { it.tenant = "t_01" }

  private val retires = """"retires":[{"id":"c1","current":{"grants":[{"action":"read_one_email"}],"lines":["Read one email"]}}]"""
  private val cards = """"cards":[{"lines":["Read in Outlook"],"grants":[{"action":"read_one_email"}]}]"""

  private fun draft(extra: String) = KiffClient.json.decodeFromString<AgentDraft>("""{"id":"d1","status":"draft","version":"v2",$cards,$extra}""")

  @Test fun aVersionThatTakesACardAwayWithNoLineReadIsRefusedWhereItsRead() = runTest {
    transport.answer("GET /v1/me/agent-drafts/d1", 200, """{"id":"d1","status":"draft","version":"v2",$cards,$retires}""")
    try {
      client().draft("d1")
      fail("a version that takes a Card away, with no line of KIFF's read, was read as one to approve")
    } catch (e: OwnWords) {
      assertEquals(Words.Coach.cardOtherDevice, e.message)
    }
  }

  @Test fun aChangeThatMovesASumIsSaidByItsLinesAndRead() = runTest {
    // A sum that moves retires its Card with neither "No longer" nor "As before": its new lines say it, and the yes stays possible.
    transport.answer(
      "GET /v1/me/agent-drafts/d1", 200,
      """{"id":"d1","status":"draft","version":"v2",$cards,$retires,"category_lines":[
        {"group":"goes_ahead","category":"read","words":"Read in Outlook: up to 2 a day, then it asks you"}]}""",
    )
    val read = client().draft("d1")
    assertFalse(read.takesAwayUnsaid)
    assertTrue(read.drawable)
  }

  @Test fun theRuleAsksWhetherLinesWereReadAndNotWhich() {
    assertTrue("retires, no lines", draft(retires).takesAwayUnsaid)
    assertTrue("retires, an empty list", draft("""$retires,"category_lines":[]""").takesAwayUnsaid)
    assertFalse(
      "retires, a line read",
      draft("""$retires,"category_lines":[{"group":"cant","category":"no_longer","words":"No longer: Read one email"}]""").takesAwayUnsaid,
    )
    assertFalse("nothing retired", draft(""""label":"x"""").takesAwayUnsaid)
    // A signed draft is read as it is: nothing more is signed on it.
    KiffClient.json.decodeFromString<AgentDraft>("""{"id":"d1","status":"confirmed","version":"v2",$cards,$retires}""").let { assertTrue(it.signed && it.takesAwayUnsaid) }
  }

  @Test fun aSheetThatWouldDrawNothingGivesNoYes() {
    assertTrue("a Card with a line", draft(""""label":"x"""").drawable)
    val none = KiffClient.json.decodeFromString<AgentDraft>("""{"id":"d1","status":"draft","version":"v2","cards":[]}""")
    assertTrue(none.drawsNothing)
    assertFalse("an empty list of Cards isn't a Card that stands there", none.drawable)
    // Served lines that are none read as none served (DraftLines), so the Cards are drawn: not a blank sheet.
    assertTrue("an empty list of lines, its Cards drawn", draft(""""category_lines":[]""").drawable)
    assertFalse("Cards not read", KiffClient.json.decodeFromString<AgentDraft>("""{"id":"d1","status":"draft","version":"v2"}""").drawable)
  }
}
