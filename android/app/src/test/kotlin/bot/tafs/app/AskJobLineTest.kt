package bot.tafs.app

import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.views.askJobLine
import bot.tafs.app.views.draftAskTitle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * What a computer's ask draws of what its taf is for: the job, quoted, wherever the ask's own title doesn't hold it word for word.
 * KIFF's title names the taf ("Thursday discount emails' Card", 27 December) and isn't taken to say its job.
 */
class AskJobLineTest {
  private fun draft(json: String) = KiffClient.json.decodeFromString<AgentDraft>(json)

  /** The 27 December card: a title that names the taf alone, so the job is drawn under it. */
  @Test fun aTitleThatNamesTheTafAloneHasTheJobDrawn() {
    val d = draft("""{"id":"dr_1","status":"draft","card_title":"Thursday discount emails' Card","job":"Every Thursday, list this week's emails that offer a discount"}""")
    val title = draftAskTitle(d)
    assertEquals("Thursday discount emails' Card", title)
    assertEquals("“Every Thursday, list this week's emails that offer a discount”", askJobLine(d, title))
  }

  /** A title that quotes the job already: it isn't said twice. */
  @Test fun aTitleThatHoldsTheJobDrawsItOnce() {
    val d = draft("""{"id":"dr_2","status":"draft","card_title":"“List this week's discount emails”: its Card","job":"List this week's discount emails"}""")
    assertNull(askJobLine(d, draftAskTitle(d)))
  }

  /** No job with the draft: nothing to draw, and nothing made up. */
  @Test fun noJobDrawsNoLine() {
    val d = draft("""{"id":"dr_3","status":"draft","card_title":"Weekly report's Card"}""")
    assertNull(askJobLine(d, draftAskTitle(d)))
  }

  /** No title of KIFF's: the phone's own words head it, and the job is drawn under them. */
  @Test fun noTitleHasTheJobDrawnUnderThePhonesWords() {
    val d = draft("""{"id":"dr_4","status":"draft","job":"Read my invoices"}""")
    assertEquals("“Read my invoices”", askJobLine(d, draftAskTitle(d)))
  }
}
