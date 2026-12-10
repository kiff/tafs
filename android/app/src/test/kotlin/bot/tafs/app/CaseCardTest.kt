package bot.tafs.app

import bot.tafs.app.kiff.CaseList
import bot.tafs.app.kiff.DoorCases
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A case's card in Activity (frame 2 of the typed-items mockup, docs/doors.md#cases): the actions it offers right there, and the
 * state, quote and facts tafs cloud serves on the case row in an item's own shapes, read leniently. Fails when a signed or
 * draft-bound action reaches the card (plant: [DoorCases.onCard] keeps every drawn action), or when a field that doesn't read
 * fails the whole list.
 */
class CaseCardTest {
  private fun cases(json: String) = KiffClient.json.decodeFromString(CaseList.serializer(), json).cases

  private val row = """
    {"id":"c-1","door":"d-1","app":"email","label":"Email","from":"lea@example.com","name":"Léa Martin","subject":"Refund for a torn jacket",
     "status":"waiting_on_you","at":"2026-12-10T09:12:00Z","messages":1,
     "actions":[{"id":"send","label":"Send"},{"id":"edit","label":"Edit"},{"id":"reply_myself","label":"Reply myself","signed":true,"prompt":"Reply to Léa"},
                {"id":"connect_app","label":"Connect an app"},{"id":"do_it","label":"Do it"},{"id":"pair","label":"Pair"},
                {"id":"close","label":"Close"},{"id":"archive","label":"Archive"},{"id":"keep","label":"Keep it"},{"id":"undo","label":"Undo"},
                {"id":"later","label":"Something new"}]
     EXTRA}
  """.trimIndent()

  private fun one(extra: String = "") = cases("""{"cases":[${row.replace("EXTRA", extra)}]}""").single()

  @Test fun theCardOffersOnlyWhatNeedsNoDraftAndNoFingerprint() {
    assertEquals(listOf("do_it", "pair", "close", "archive", "keep", "undo"), DoorCases.onCard(one()).map { it.id })
  }

  @Test fun aSignedActionIsNeverOnTheCardEvenOneItUsuallyTakes() {
    val signedDoIt = cases(
      """{"cases":[{"id":"c-2","door":"d-1","from":"a@example.com","status":"waiting_on_you","at":"2026-12-10T09:12:00Z",
        "actions":[{"id":"do_it","label":"Do it","signed":true,"prompt":"Do it for Ana"},{"id":"close","label":""}]}]}""",
    ).single()
    // Signed: left for the thread. A blank label: not drawn anywhere.
    assertTrue(DoorCases.onCard(signedDoIt).isEmpty())
  }

  @Test fun theStateQuoteAndCardFactsReadInTheItemsShapes() {
    val c = one(
      ""","state":{"code":"waiting_on_you","label":"Needs you","tone":"waiting_on_you"},
        "preview":{"type":"text","text":"The jacket arrived torn. Can I get a refund?","by":"them"},
        "facts":[{"label":{"text":"Order","by":"tafs"},"display":"#4821","card":true},{"label":{"text":"Amount","by":"tafs"},"display":"€64.00","card":true},
                 {"label":{"text":"Sent from","by":"tafs"},"display":"a phone"}]""",
    )
    assertEquals(TafItem.State("waiting_on_you", "Needs you", "waiting_on_you"), c.pill)
    val quote = c.preview as TafItem.Preview.Text
    assertEquals("The jacket arrived torn. Can I get a refund?", quote.line.text)
    assertTrue(quote.line.quoted)
    // Only the facts tafs cloud marks for the card; the rest are the thread's.
    assertEquals(listOf("#4821", "€64.00"), c.cardFacts.map { it.display })
  }

  @Test fun aStatusLineAloneIsANeutralPill() {
    val c = one(""","status_line":"  Needs you  """")
    assertEquals(TafItem.State("waiting_on_you", "Needs you", "neutral"), c.pill)
  }

  @Test fun withNoneServedTheCardHasNoPillQuoteOrFacts() {
    val c = one()
    assertNull(c.pill)
    assertNull(c.preview)
    assertTrue(c.cardFacts.isEmpty())
  }

  @Test fun aGivenUpReplySaysWhyItWaitsInTafsCloudsWords() {
    val c = one(""","unsent":true,"unsent_line":"  Your reply to Léa wasn't sent. You can send it again from Refunds.  ","knock_gone_line":"   """")
    assertEquals(listOf("Your reply to Léa wasn't sent. You can send it again from Refunds."), c.whyLines)
    assertTrue(one().whyLines.isEmpty())
  }

  @Test fun aShapeThatDoesntReadIsLeftOutNeverTheList() {
    val c = one(""","state":"needs you","preview":"a string, not a preview","facts":{"order":"#1"},"status_line":"   """")
    assertNull(c.pill)
    assertNull(c.preview)
    assertTrue(c.cardFacts.isEmpty())
    // A preview of a type this build doesn't know is no preview, as on an item's card.
    assertNull(one(""","preview":{"type":"hologram","text":"x"}""").preview)
  }
}
