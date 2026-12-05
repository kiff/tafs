package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.HoldAllow
import kotlinx.serialization.json.JsonArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A held call is approved only when everything the person must see before saying yes reads: KIFF's line, amount, every argument
 * (where a send's recipient is) and the mail. One that was sent and doesn't read is listed with Refuse only; the taf's own words
 * count neither way. iOS's fixtures (KIFFTests.testAHeldCallReadOnlyInPartIsRefusedOnly), so both apps hold the same list.
 */
class HeldPartlyReadTest {
  private fun call(id: String, extra: String) =
    """{"id":"$id","subject":"mail-taf","action":"OUTLOOK_REPLY","entity_id":"call_1","status":"held",""" +
      """"created_at":"2026-12-05T11:03:00Z","reason_text":"Over 10 sends a day",""" +
      """"breaches":[{"outcome":"limit_reached","quantity":"count","limit":10,"used":10,"draw":1,"window":"calendar_day"}]$extra}"""

  private val lines = ""","summary":"Reply to an email","details":["to: ana@example.com","subject: Re: invoice"]"""
  private val arguments = ""","arguments":{"to":"ana@example.com","subject":"Re: invoice"}"""
  // KIFF's mail whole, as it sends it (HeldMail.read takes every part or none).
  private val mail = ""","mail":{"to":["ana@example.com"],"subject":"Re: invoice","body":"Hi","format":"text","signature":false,"reply":true,"draft":false}"""

  private fun read(vararg calls: String) =
    KiffClient.readHeld(KiffClient.json.parseToJsonElement("[" + calls.joinToString(",") + "]") as JsonArray)

  @Test fun aHeldCallReadOnlyInPartIsListedWithRefuseOnly() {
    val held = read(
      call("ce_whole", lines + arguments + mail + ""","taf_about":7"""),
      call("ce_no_args", lines + ""","arguments":"to ana""""),
      call("ce_details_only", lines),
      call("ce_unavailable", ""","summary":"Reply to an email","details":[],"arguments_unavailable":true"""),
      call("ce_mail", lines + arguments + ""","mail":{"subject":"Re: invoice","body":"Hi","format":"text","signature":false,"reply":true,"draft":false}"""),
      call("ce_amount", lines + arguments + ""","amount":"€5"""" + mail),
      call("ce_summary", ""","summary":["Reply"],"details":[]"""),
      call("ce_detail_shape", ""","summary":"Reply to an email","details":["to: ana@example.com",{"to":"ana"}]""" + arguments),
    )
    assertEquals("each is listed: read in part isn't left out", 0, held.unread)
    val shown = held.exceptions.map { KiffMapping.held(it) }
    val whole = shown.first()
    assertFalse("everything reads; the taf's own words that don't read count neither way", whole.unreadable)
    assertTrue(whole.approvableOnce)
    shown.drop(1).forEach { call ->
      assertTrue("${call.kiffId}", call.unreadable)
      assertFalse("${call.kiffId}: never Approve once", call.approvableOnce)
      assertFalse("${call.kiffId}: no standing rule allows it", HoldAllow.allowable(call))
    }
    assertNotNull("the mail read; only the amount didn't", shown.first { it.kiffId == "ce_amount" }.mail)
  }

  /** A send whose `to` is in `arguments`, with KIFF's lines that don't read, is never approved. */
  @Test fun aSendWhoseRecipientLineDoesntReadIsNeverApproved() {
    val call = KiffMapping.held(read(call("ce_to", ""","summary":"Reply to an email","details":{"to":"ana@example.com"}""" + arguments)).exceptions.single())
    assertTrue(call.unreadable)
    assertFalse(call.approvableOnce)
  }

  /** A hold from a KIFF that sends none of these fields reads as before: the app draws its own lines from the call. */
  @Test fun aHoldWithNoHeldWordsReadsAsBefore() {
    val call = KiffMapping.held(read(call("ce_old", arguments)).exceptions.single())
    assertFalse(call.unreadable)
    assertTrue(call.approvableOnce)
    assertEquals(listOf("subject: Re: invoice", "to: ana@example.com"), call.details)
  }

  /** An amount KIFF sends whole reads; a null field is no field. */
  @Test fun anAmountSentWholeReadsAndANullFieldIsNone() {
    val call = KiffMapping.held(
      read(call("ce_money", lines + arguments + ""","amount":{"minor":500,"unit":"EUR","scale":2},"amount_text":"€5.00","mail":null,"arguments_unavailable":false""")).exceptions.single(),
    )
    assertFalse(call.unreadable)
  }
}
