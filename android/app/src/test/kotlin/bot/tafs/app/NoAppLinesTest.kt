package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * A taf with no app whose draft holds Cards (a phone line's number and its month): its card is approved under KIFF's own lines,
 * drawn whole, as any Card's, and never under the Cards' terms alone or a line this phone can't place. tafs cloud sends such a
 * card with a title and no text of its own, since KIFF's lines say what it sets up.
 */
class NoAppLinesTest {
  private fun card(text: String? = null) = KiffClient.json.decodeFromString<SetupComponent>(
    """{"type":"approval","id":"ap1","draft":"dr_1","signs":{"card":true,"takes":"fingerprint"},"title":"Set up Front desk's phone line"""" +
      (text?.let { ""","text":"$it"""" } ?: "") + ""","draft_version":"v3"}""",
  )

  private val phoneCard = """{"id":"front-desk-line","subject":"front-desk","grants":[{"action":"claim_number","max_per_action":1}],"lines":["Claim one phone number, once"]}"""
  private val lines = """[{"group":"goes_ahead","category":"phone","words":"Claims one phone number, once"},{"group":"cant","category":"closed","words":"Can't claim another number"}]"""

  private fun draft(cards: String = "[$phoneCard]", categoryLines: String? = lines) = KiffClient.json.decodeFromString<AgentDraft>(
    """{"id":"dr_1","agent_id":"front-desk","status":"draft","version":"v3","cards":$cards""" +
      (categoryLines?.let { ""","category_lines":$it""" } ?: "") + "}",
  )

  @Test fun aCardWithKiffsLinesDrawnWholeIsApprovedWithNoTextOfItsOwn() {
    val offered = AppModel.noAppApprovable(card(), draft())
    assertNotNull(offered)
    assertNull("its words are KIFF's lines, not a text of tafs cloud's", offered!!.text)
    assertEquals("v3", offered.draftVersion)
    assertNull(AppModel.noAppRefused(card(), draft()))
  }

  @Test fun aCardWithoutKiffsLinesIsNeverApproved() {
    assertNull(AppModel.noAppApprovable(card(), draft(categoryLines = null)))
    assertNull(AppModel.noAppApprovable(card("No app is connected. Approve to set it up."), draft(categoryLines = null)))
    assertEquals("lines_not_read", AppModel.noAppRefused(card(), draft(categoryLines = null)))
  }

  @Test fun oneLineThisPhoneCantPlaceAndThereIsNoApprove() {
    val unplaced = """[{"group":"goes_ahead","category":"phone","words":"Claims one phone number, once"},{"group":"later","category":"phone","words":"Claims more"}]"""
    val read = draft(categoryLines = unplaced)
    assertNull("a line in a group this build doesn't know makes the whole list unread", read.lines)
    assertNull(AppModel.noAppApprovable(card(), read))
  }

  @Test fun aCardWithTermsAndNoWordsOfKiffsIsNeverApprovedWhateverTheLines() {
    val unworded = """[{"id":"front-desk-line","subject":"front-desk","grants":[{"action":"claim_number","max_per_action":1}]}]"""
    assertNull(AppModel.noAppApprovable(card(), draft(cards = unworded)))
    assertEquals("card_words_missing", AppModel.noAppRefused(card(), draft(cards = unworded)))
  }

  /** tafs cloud's text is what it says of a draft with no Card: beside KIFF's Cards it isn't so, and nobody signs over it. */
  @Test fun aTextBesideCardsIsNeverApproved() {
    val text = card("It has no Card, so it can't move money.")
    assertNull(AppModel.noAppApprovable(text, draft()))
    assertEquals("text_beside_cards", AppModel.noAppRefused(text, draft()))
    assertNotNull("the same Cards with no text of tafs cloud's are approved", AppModel.noAppApprovable(card(), draft()))
  }

  @Test fun noCardAndNoTextIsNothingToApprove() {
    assertNull(AppModel.noAppApprovable(card(), draft(cards = "[]", categoryLines = null)))
    assertEquals("no_text_no_card", AppModel.noAppRefused(card(), draft(cards = "[]", categoryLines = null)))
    assertNotNull("with its text, a draft with no Card is approved as before", AppModel.noAppApprovable(card("No app is connected. Approve to set it up."), draft(cards = "[]", categoryLines = null)))
  }

  @Test fun aSignedDraftOrAnotherVersionIsNeverApproved() {
    val signed = KiffClient.json.decodeFromString<AgentDraft>("""{"id":"dr_1","agent_id":"front-desk","status":"confirmed","version":"v3","cards":[$phoneCard],"category_lines":$lines}""")
    assertNull(AppModel.noAppApprovable(card(), signed))
    val other = KiffClient.json.decodeFromString<AgentDraft>("""{"id":"dr_1","agent_id":"front-desk","status":"draft","version":"v4","cards":[$phoneCard],"category_lines":$lines}""")
    assertNull(AppModel.noAppApprovable(card(), other))
  }
}
