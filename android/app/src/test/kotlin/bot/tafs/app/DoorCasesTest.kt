package bot.tafs.app

import bot.tafs.app.kiff.CaseAction
import bot.tafs.app.kiff.CaseProposal
import bot.tafs.app.kiff.CaseReason
import bot.tafs.app.kiff.CaseDraft
import bot.tafs.app.kiff.CaseList
import bot.tafs.app.kiff.CaseView
import bot.tafs.app.kiff.DoorCases
import bot.tafs.app.kiff.KiffClient
import java.io.File
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A door's mail threads as tafs cloud serves them (docs/doors.md#cases): the list and one case read as sent, the buttons drawn
 * only from `actions`, the taf's reason shown only as the taf's, and Send's body bound to the exact text this phone drew.
 */
class DoorCasesTest {
  private val list = """
    {"cases":[
      {"id":"c-1","door":"d-1","app":"email","label":"Email","from":"ana@example.com","name":"Ana","subject":"Refund",
       "status":"waiting_on_you","proposal":"draft","at":"2026-12-06T00:10:00Z","messages":2,
       "actions":[{"id":"send","label":"Send"},{"id":"edit","label":"Edit"},{"id":"reply_myself","label":"Reply myself"},{"id":"close","label":"Close without reply"}]},
      {"id":"c-2","door":"d-1","app":"email","label":"Email","from":"bo@example.com","status":"handled","at":"2026-12-05T23:00:00Z",
       "messages":1,"actions":[{"id":"archive","label":"Archive"}],"later":"a field this build doesn't know"}
    ]}
  """.trimIndent()

  private val view = """
    {"id":"c-1","door":"d-1","app":"email","label":"Email","from":"ana@example.com","name":"Ana","subject":"Refund",
     "status":"waiting_on_you","at":"2026-12-06T00:10:00Z",
     "messages":[{"dir":"in","from":"ana@example.com","to":"door@example.com","subject":"Refund","text":"Can I get a refund?","attachments":1,
                  "attachment_names":["receipt.pdf"],"proof":"pass","at":"2026-12-06T00:09:00Z"}],
     "proposal":{"kind":"draft","reason":{"by":"taf","label":"Note from Refunds","text":"The order is within 30 days."},
                 "draft":{"to":"ana@example.com","name":"Ana","subject":"Re: Refund","text":"Hello Ana, yes.","text_sha256":"${DoorCases.textSha256("Hello Ana, yes.")}"}},
     "actions":[{"id":"send","label":"Send"},{"id":"close","label":"Close without reply"},{"id":"teleport","label":"A later action"}]}
  """.trimIndent()

  @Test fun theListReadsAsTafsCloudSendsItAndKeepsItsOrder() {
    val cases = KiffClient.json.decodeFromString(CaseList.serializer(), list).cases
    assertEquals(listOf("c-1", "c-2"), cases.map { it.id })
    assertEquals("Ana", cases[0].who)
    assertEquals("bo@example.com", cases[1].who)
    assertTrue(cases[0].waitsOnYou)
    assertEquals(listOf("send", "edit", "reply_myself", "close"), DoorCases.drawn(cases[0].actions).map { it.id })
  }

  @Test fun aCaseReadsItsMessagesProposalAndTheTafsReason() {
    val c = KiffClient.json.decodeFromString(CaseView.serializer(), view)
    assertEquals(1, c.messages.size)
    assertTrue(c.messages[0].incoming)
    assertEquals(listOf("receipt.pdf"), c.messages[0].attachmentNames)
    val reason = DoorCases.reasonShown(c.proposal)!!
    assertEquals("Note from Refunds", reason.label)
    assertEquals("The order is within 30 days.", reason.text)
    assertTrue(DoorCases.drawnAsServed(c.proposal!!.draft!!))
  }

  @Test fun onlyTheActionsThisBuildCanTakeAreDrawnInTafsCloudsOrder() {
    val c = KiffClient.json.decodeFromString(CaseView.serializer(), view)
    // An action tafs cloud adds later isn't drawn: never a button this build can't take.
    assertEquals(listOf("send", "close"), DoorCases.drawn(c.actions).map { it.id })
    // No label, no button.
    assertEquals(emptyList<String>(), DoorCases.drawn(listOf(CaseAction("send", " "))).map { it.id })
  }

  @Test fun aReasonIsShownOnlyAsTheTafsWithItsLabelAndText() {
    val c = KiffClient.json.decodeFromString(CaseView.serializer(), view)
    assertNull(DoorCases.reasonShown(c.proposal!!.copy(reason = c.proposal!!.reason!!.copy(by = "kiff"))))
    assertNull(DoorCases.reasonShown(c.proposal!!.copy(reason = c.proposal!!.reason!!.copy(label = ""))))
    assertNull(DoorCases.reasonShown(c.proposal!!.copy(reason = null)))
    assertNull(DoorCases.reasonShown(null))
  }

  @Test fun theHashIsSha256OfTheExactUtf8BytesSoSpacesAndLineEndsCount() {
    assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", DoorCases.textSha256(""))
    // A trailing space, a CRLF and an accent each change the hash: nothing is trimmed or normalised.
    val base = DoorCases.textSha256("Merci")
    for (other in listOf("Merci ", "Merci\r\n", "Merci\n", "Mercí")) assertFalse(other, base == DoorCases.textSha256(other))
  }

  @Test fun sendSignsTheTextThisPhoneDrewOrTheOwnersEditWithItsOwnHash() {
    val d = CaseDraft(to = "ana@example.com", subject = "Re: Refund", text = "Hello Ana, yes.", textSha256 = DoorCases.textSha256("Hello Ana, yes."))
    assertEquals("""{"action":"send","text_sha256":"${DoorCases.textSha256(d.text)}"}""", String(DoorCases.sendBody(d, null)))
    assertEquals(String(DoorCases.sendBody(d, null)), String(DoorCases.sendBody(d, d.text)))
    val edited = "Hello Ana,\nyes, refunded."
    assertEquals("""{"action":"send","text":"Hello Ana,\nyes, refunded.","text_sha256":"${DoorCases.textSha256(edited)}"}""", String(DoorCases.sendBody(d, edited)))
  }

  @Test fun aDraftWhoseHashIsntTheTextDrawnIsNeverSigned() {
    val d = CaseDraft(to = "ana@example.com", subject = "", text = "Hello Ana, yes.", textSha256 = DoorCases.textSha256("Hello Ana, no."))
    assertFalse(DoorCases.drawnAsServed(d))
  }

  @Test fun aSignedActionIsDrawnOnlyWithTafsCloudsPromptWordsAndEditOnlyBesideSend() {
    val base = KiffClient.json.decodeFromString(CaseView.serializer(), view)
    fun with(vararg a: CaseAction) = base.copy(actions = a.toList())
    // tafs cloud marks Send signed, with its prompt: drawn.
    assertEquals(listOf("send", "edit", "close"), DoorCases.drawn(with(CaseAction("send", "Send", signed = true, prompt = "Send this reply?"), CaseAction("edit", "Edit"), CaseAction("close", "Close"))).map { it.id })
    // No prompt words for a signed action: neither it nor Edit, which only leads to it.
    assertEquals(listOf("close"), DoorCases.drawn(with(CaseAction("send", "Send", signed = true), CaseAction("edit", "Edit"), CaseAction("close", "Close"))).map { it.id })
    // Send is signed even when tafs cloud's flag is missing: never sent unsigned for want of it.
    assertTrue(CaseAction("send", "Send").signs)
    assertTrue(CaseAction("later_signed", "Later", signed = true).signs)
    assertFalse(CaseAction("archive", "Archive").signs)
    // An archive proposal offers Archive and Keep.
    assertEquals(listOf("archive", "keep"), DoorCases.drawn(with(CaseAction("archive", "Archive"), CaseAction("keep", "Keep"))).map { it.id })
  }

  @Test fun onlySendAndReplyMyselfAreSigned() {
    assertEquals(setOf("send", "reply_myself"), DoorCases.SIGNED)
    assertEquals("""{"action":"archive"}""", String(DoorCases.body("archive")))
    assertEquals("""{"action":"do_it","say":"Yes, go ahead"}""", String(DoorCases.body("do_it", say = "Yes, go ahead")))
  }

  /** A contract tafs cloud's own tests write (runtime/test/contract.ts), its `answer`. */
  private fun contract(name: String) = KiffClient.json.parseToJsonElement(File("../../contracts/$name").readText()).jsonObject["answer"]!!

  @Test fun theCaseContractReadsWholeAndDrawsEveryActionItOffers() {
    val answer = contract("door-case.json").jsonObject
    val c = KiffClient.json.decodeFromJsonElement(CaseView.serializer(), answer["case"]!!)
    assertTrue(c.messages.isNotEmpty())
    assertNotNull(DoorCases.reasonShown(c.proposal))
    // The draft as served is the draft this phone hashes: Send can sign it.
    assertTrue(DoorCases.drawnAsServed(c.proposal!!.draft!!))
    // Every action the contract offers is one this build draws, in its order; the signed ones carry their prompt.
    assertEquals(c.actions.map { it.id }, DoorCases.drawn(c).map { it.id })
    assertTrue(c.actions.filter { it.signs }.all { !it.prompt.isNullOrBlank() })
  }

  @Test fun everyHashInTheContractIsThisPhonesHashOfThatText() {
    val rows = contract("door-case.json").jsonObject["text_sha256"]!!.jsonArray
    assertTrue(rows.isNotEmpty())
    for (row in rows) {
      val o = row as JsonObject
      val text = o["text"]!!.jsonPrimitive.content
      assertEquals(text, o["text_sha256"]!!.jsonPrimitive.content, DoorCases.textSha256(text))
    }
  }

  @Test fun theTafsReasonIsShownExactlyAsTafsCloudServesIt() {
    val rows = contract("door-case-reason.json").jsonArray
    assertTrue(rows.isNotEmpty())
    for (row in rows) {
      val text = row.jsonObject["text"]!!.jsonPrimitive.content
      val p = CaseProposal(kind = "draft", reason = CaseReason(by = "taf", label = "Note from Refunds", text = text))
      // Drawn as given: the app neither cleans nor rewrites it (an empty one isn't drawn at all).
      assertEquals(text.ifBlank { null }, DoorCases.reasonShown(p)?.text)
    }
  }
}
