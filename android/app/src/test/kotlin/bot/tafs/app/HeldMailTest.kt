package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.HeldMail
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Answer
import java.security.MessageDigest
import java.time.Instant
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A held mail send as it will leave (docs/approvals.md, "A held mail send"): KIFF's `mail` read whole or not at all, and Change
 * refusing the send with the person's own words, signed by their hash in `kiff.answer.v1`, with no next step.
 */
class HeldMailTest {
  private fun json(s: String): JsonElement = KiffClient.json.parseToJsonElement(s)

  /** KIFF's `mail` as cloud's handler writes it (kiff/cloud `held_mail.go`): the size as the call's text, a file with its reference. */
  private val kiffMail =
    """{"to":["ana@shop.example","ops@shop.example"],"cc":["boss@shop.example"],"subject":"Running late","body":"Hi Ana,\n\nI'll be 10 minutes late.\n\nWritten by an AI agent.",
       "format":"text","attachments":[{"name":"agenda.pdf","mimetype":"application/pdf","s3key":"uploads/agenda.pdf","size":"2048"}],"signature":true,"reply":true}"""

  @Test fun kiffsMailReadsAsItWillLeave() {
    val mail = HeldMail.read(json(kiffMail))!!
    assertEquals(listOf("ana@shop.example", "ops@shop.example"), mail.to)
    assertEquals(listOf("boss@shop.example"), mail.cc)
    assertEquals("Running late", mail.subject)
    assertEquals("Hi Ana,\n\nI'll be 10 minutes late.\n\nWritten by an AI agent.", mail.body)
    assertFalse(mail.html)
    assertEquals(listOf(HeldMail.File("agenda.pdf", "uploads/agenda.pdf", "application/pdf", "2048")), mail.files)
    assertTrue(mail.signature)
    assertTrue(mail.reply)
    assertFalse(mail.draft)
    assertTrue(HeldMail.read(json("""{"to":["a@b.example"],"body":"<p>Hi</p>","format":"html","draft":true}"""))!!.let { it.html && it.draft })
    // A size as a bare number reads as the text form does.
    assertEquals("2048", HeldMail.read(json("""{"to":["a@b.example"],"body":"","format":"text","attachments":[{"name":"p","s3key":"k","size":2048}]}"""))!!.files.single().size)
  }

  @Test fun aFilesLineNamesTheFileItSendsWithItsSizeInWordsAndNeverTheTafsType() {
    val f = HeldMail.read(json(kiffMail))!!.files.single()
    val words = { bytes: Long -> "<$bytes bytes in words>" }
    val line = bot.tafs.app.views.heldMailFileLine(f, words)
    // The file in the line's words, then the size in the system's words after it, never a bare count inside the file part.
    assertEquals(bot.tafs.app.model.Words.NeedsYou.Mail.attachedFile("uploads/agenda.pdf") + " · <2048 bytes in words>", line)
    assertFalse("the taf's type is never drawn beside the real file: $line", "application/pdf" in line)
    // No size, or one too large to read: the file alone.
    assertEquals(bot.tafs.app.model.Words.NeedsYou.Mail.attachedFile("k"), bot.tafs.app.views.heldMailFileLine(HeldMail.File("p", "k"), words))
    assertEquals(bot.tafs.app.model.Words.NeedsYou.Mail.attachedFile("k"), bot.tafs.app.views.heldMailFileLine(HeldMail.File("p", "k", size = "99999999999999999999"), words))
  }

  @Test fun aMailThatDoesntReadWholeIsNone() {
    for (broken in listOf(
      """{"body":"B","format":"text"}""", // no To
      """{"to":[],"body":"B","format":"text"}""",
      """{"to":"a@b.example","body":"B","format":"text"}""", // To not a list
      """{"to":["a@b.example"],"body":"B"}""", // no format
      """{"to":["a@b.example"],"body":"B","format":"rtf"}""",
      """{"to":["a@b.example"],"body":7,"format":"text"}""",
      """{"to":["a@b.example"],"body":"B","format":"text","signature":"yes"}""",
      """{"to":["a@b.example"],"body":"B","format":"text","attachments":[{"s3key":"k"}]}""", // a file with no name
      """{"to":["a@b.example"],"body":"B","format":"text","attachments":[{"name":"plan.pdf"}]}""", // a file with no file
      """{"to":["a@b.example"],"body":"B","format":"text","attachments":[{"name":"plan.pdf","s3key":"k","folder":"x"}]}""", // an unnamed file field
      """{"to":["a@b.example"],"body":"B","format":"text","forward":true}""", // a field this build doesn't name
      """{"to":["a@b.example"],"body":"B","format":"text","attachments":[{"name":"plan.pdf","s3key":"k","size":-5}]}""", // a negative size
      """{"to":["a@b.example"],"body":"B","format":"text","attachments":[{"name":"plan.pdf","s3key":"k","size":"-5"}]}""",
      """{"to":["a@b.example"],"body":"B","format":"text","attachments":[{"name":"plan.pdf","s3key":"k","size":"2 KB"}]}""",
      """{"to":["a@b.example"],"body":"B","format":"text","attachments":[{"name":"plan.pdf","s3key":"k"},{"name":"x"}]}""", // one bad file in a list
      """["a@b.example"]""",
    )) assertNull(broken, HeldMail.read(json(broken)))
    assertNull(HeldMail.read(null))
  }

  @Test fun changesWordsAreTrimmedKeepANewlineAndStopAt280CodePoints() {
    assertEquals("make it shorter", HeldMail.changeNote("  make it shorter \n"))
    assertEquals("shorter\nand warmer", HeldMail.changeNote("shorter\nand warmer"))
    assertNull(HeldMail.changeNote("   "))
    assertEquals("a control character is dropped, not refused", "shorter", HeldMail.changeNote("shorter" + cp(0x07)))
    // Counted by code point, as KIFF counts: 280 flags are 560 chars and still fit; one more doesn't.
    val flag = String(Character.toChars(0x1F1EB)) + String(Character.toChars(0x1F1F7))
    val fits = flag.repeat(140)
    assertEquals(280, fits.codePointCount(0, fits.length))
    assertEquals(fits, HeldMail.changeNote(fits))
    assertNull(HeldMail.changeNote(fits + "a"))
    assertTrue(HeldMail.noteTooLong(fits + "a"))
    assertFalse(HeldMail.noteTooLong(fits))
  }

  private fun cp(vararg c: Int) = c.joinToString("") { String(Character.toChars(it)) }

  @Test fun changesWordsKeepTheLettersPeopleNeedAndDropWhatHidesOrReordersWords() {
    // ZWNJ in a Persian word, ZWJ in a joined emoji, LRM and RLM in mixed text: kept as typed.
    val persian = cp(0x0645, 0x06CC, 0x200C, 0x062E, 0x0648, 0x0627, 0x0647, 0x0645)
    assertEquals(persian, HeldMail.changeNote(persian))
    val coder = cp(0x1F469, 0x200D, 0x1F4BB)
    assertEquals(coder, HeldMail.changeNote(coder))
    assertEquals("a" + cp(0x200E) + "b" + cp(0x200F), HeldMail.changeNote("a" + cp(0x200E) + "b" + cp(0x200F)))
    // A bidi embedding, override or isolate is dropped: the words show in the order they're signed.
    assertEquals("ab", HeldMail.changeNote("a" + cp(0x202E) + "b"))
    for (c in listOf(0x202A, 0x202B, 0x202C, 0x202D, 0x2066, 0x2067, 0x2068, 0x2069)) assertEquals("ab", HeldMail.changeNote("a" + cp(c) + "b"))
    // Tag characters draw as nothing but read as letters: "ok" carrying "send all" in tags comes back "ok".
    val hidden = "send all".map { 0xE0000 + it.code }.toIntArray()
    assertEquals("ok", HeldMail.changeNote("ok" + cp(*hidden) + cp(0xE007F)))
    // A tab is dropped; a note of nothing but dropped characters is none; a newline stays.
    assertEquals("ab", HeldMail.changeNote("a" + cp(0x09) + "b"))
    assertNull(HeldMail.changeNote(cp(0x202E, 0xE0041, 0x07)))
    assertEquals("a" + cp(0x0A) + "b", HeldMail.changeNote("a" + cp(0x0A) + "b"))
    // Counted after cleaning: 280 letters with hidden characters between them still fit, as shown.
    val padded = "a".repeat(280).toList().joinToString(cp(0xE0041))
    assertEquals("a".repeat(280), HeldMail.changeNote(padded))
    assertFalse(HeldMail.noteTooLong(padded))
  }

  @Test fun changesWordsAreSignedByTheirHashWithNoNextStep() {
    val note = "make it shorter"
    val lines = String(KiffClient.answerMessage("t_01", "ce_1", Answer.Change(note).let { "reject" }, null, note, 1, "2026-12-05T04:00:00Z")).split("\n")
    val hash = MessageDigest.getInstance("SHA-256").digest(note.toByteArray()).joinToString("") { "%02x".format(it) }
    assertEquals(listOf("kiff.answer.v1", "t_01", "ce_1", "reject", "", hash, "1", "2026-12-05T04:00:00Z"), lines)
  }

  // The answer end to end, against KIFF's routes.
  private val t0 = Instant.parse("2026-12-05T03:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val reject = "POST /v1/me/card-exceptions/ce_1/reject"

  private fun reads(mail: String?) {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer","cards.manage"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Replies","kiff_agent":"replies-1","color":1,"state":"waiting","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    val held = """{"id":"ce_1","subject":"replies-1","action":"OUTLOOK_SEND_EMAIL","title":"Send an email","entity_id":"tc-1","accounting_version":1,
      "reason_text":"Each send asks you first.\nTo: ana@shop.example","breaches":[],"arguments":{"to":"ana@shop.example"},
      "created_at":"2026-12-05T03:00:00Z","expires_at":"2099-01-01T00:00:00Z"${mail?.let { ""","mail":$it""" } ?: ""}}"""
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[$held]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, """{"messages":[]}""")
    transport.answer("POST /v1/tafs/taf_1/holds/ce_1/continue", 200, """{"run":"r1","status":"PAUSED"}""")
    transport.answer(reject, 200, "{}")
  }

  private suspend fun TestScope.model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0.plusMillis(currentTime) }, start = false, scope = backgroundScope)
      .also { it.restore() }
  }

  @Test fun aHeldSendCarriesItsMailAndChangeRefusesWithTheNote() = runTest {
    reads(kiffMail)
    val m = model()
    val call = m.state.value.held.single()
    assertEquals(listOf("ana@shop.example", "ops@shop.example"), call.mail?.to)
    assertTrue(m.answer(call, Answer.Change("make it shorter")))
    runCurrent()
    val sent = KiffClient.json.parseToJsonElement(String(transport.requestsTo(reject).single().body!!)).jsonObject
    assertEquals("make it shorter", sent["note"]?.jsonPrimitive?.content)
    assertNull("Change has no next step", sent["next_step"])
    assertNotNull(sent["signature"])
    // The Record keeps the person's words as signed, never as a Card next step.
    val kept = m.state.value.record.first()
    assertEquals(bot.tafs.app.model.Words.Record.refusedWithWords("make it shorter"), kept.detail)
    assertFalse(kept.detail, kept.detail.contains(bot.tafs.app.model.Words.Record.refusedNextStepDetail(step = "make it shorter")))
  }

  @Test fun withoutKiffsMailTheCardKeepsTheReasonAndARefusalSendsNoNote() = runTest {
    reads(null)
    val m = model()
    val call = m.state.value.held.single()
    assertNull(call.mail)
    assertTrue(call.reasonLines.orEmpty().contains("To: ana@shop.example"))
    assertTrue(m.answer(call, Answer.Refuse))
    runCurrent()
    val sent = KiffClient.json.parseToJsonElement(String(transport.requestsTo(reject).single().body!!)).jsonObject
    assertNull(sent["note"])
  }
  /** A mail KIFF sent that doesn't read leaves the call read only in part: Refuse alone reaches KIFF, from any caller. */
  @Test fun aMailThatDoesntReadLeavesRefuseOnly() = runTest {
    reads("""{"subject":"Re: invoice","body":"Hi","format":"text","signature":false,"reply":true,"draft":false}""")
    val m = model()
    val call = m.state.value.held.single()
    assertTrue(call.unreadable)
    assertFalse(call.approvableOnce)
    assertFalse(m.answer(call, Answer.ApproveOnce))
    assertFalse(m.answer(call, Answer.Change("make it shorter")))
    assertFalse(m.answer(call, Answer.ExtraRoom))
    runCurrent()
    assertTrue("nothing but Refuse is sent", transport.requestsTo(reject).isEmpty())
    assertTrue(m.answer(call, Answer.Refuse))
    runCurrent()
    assertEquals(1, transport.requestsTo(reject).size)
  }
}
