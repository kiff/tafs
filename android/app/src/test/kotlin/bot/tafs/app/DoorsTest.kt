package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.Door
import bot.tafs.app.kiff.DoorKey
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Knock
import bot.tafs.app.model.ChatMessage
import bot.tafs.app.model.DoorMark
import bot.tafs.app.model.DoorNames
import bot.tafs.app.model.DoorWords
import java.time.Instant
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf's doors: read, opened, closed, paired and removed, and the knocks of strangers answered. A fake KIFF and tafs
 * cloud stand in: no real door is opened or closed and no real knock is answered.
 */
class DoorsTest {
  private val transport = FakeTransport()
  private val signer = softwareSigner()
  private val secrets = InMemorySecretStore()
  private val t0 = Instant.parse("2026-10-28T09:00:00Z")
  private val doors = "GET /v1/tafs/taf_1/doors"
  private val base = "/v1/tafs/taf_1/doors"

  private val me = """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay","email":"you@company.example"}"""

  private fun home(offered: String = """,{"doors_offered":["email"]}""".removePrefix(",")) = ""
  private val homeBody =
    """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],
        "others":[{"name":"Billing bot","kiff_agent":"billing-x","color":2,"state":"idle","card":{"ids":["c9"],"active":true}}],"removing":[],"doors_offered":["email"]}"""

  private val doorJson =
    """{"id":"door_1","app":"email","kind":"email","label":"Email","open":true,"address":"refunds@tafs.example","proof":"proven",
        "how":"It checks the sender's server signed the message",
        "keys":[{"id":"you@company.example","name":"You","auto":true},{"id":"ana@company.example","name":"Ana"}],
        "today":3,"limit":20,"resting":false,"others_today":1,"others_limit":10}"""

  private val knockJson =
    """{"id":"k1","door":"door_1","app":"email","from":"mara@customer.example","name":"Mara","proof":"pass","subject":"Refund request",
        "text":"Hi, I'd like 15 back on order T-3001.","at":"2026-10-28T08:50:00Z","state":"open"}"""

  private val apps =
    """[{"id":"email","label":"Email","kind":"email","proof":"proven","how":"It checks the sender's server signed the message"},
        {"id":"whatsapp","label":"WhatsApp","kind":"whatsapp","proof":"proven","how":"WhatsApp gives the sender's number"}]"""

  private fun doorsBody(doors: String = doorJson, knocks: String = knockJson, apps: String = this.apps) =
    """{"doors":[$doors],"apps":$apps,"knocks":[$knocks]}"""

  private fun reads(manage: Boolean = true, home: String = homeBody) {
    transport.answer("GET /v1/me", 200, me)
    transport.answer("GET /v1/home", 200, home)
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":$manage}}}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore() }
  }

  private fun sent(key: String) = transport.requestsTo(key)

  private fun body(key: String) = KiffClient.json.parseToJsonElement(String(sent(key).single().body!!)).jsonObject

  // MARK: Live updates (docs/approvals.md)

  @Test fun aKnockPushReadsThatTafsDoorsAndOpenThreadAgain() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, """{"messages":[]}""")
    val m = model()
    m.refresh()
    m.loadChat("refunds-1")
    val doorReads = sent(doors).size
    val threadReads = sent("GET /v1/tafs/taf_1/conversation").size
    m.readChange("knock", "taf_1")
    assertEquals(doorReads + 1, sent(doors).size)
    assertEquals(threadReads + 1, sent("GET /v1/tafs/taf_1/conversation").size)
  }

  @Test fun aTafPushReadsTheOpenChatAgainSoADoorsMessageShowsWithoutReopening() = runTest {
    // The owner's own email runs in their live chat, and tafs cloud sends a `taf` push as it starts: the open chat reads it.
    reads()
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, """{"messages":[]}""")
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, """{"messages":[{"role":"user","text":"Email from you\nRefund order 1042","at":"2026-10-28T09:05:00Z","session":"s1"}]}""")
    val m = model()
    m.refresh()
    m.loadChat("refunds-1")
    val threadReads = sent("GET /v1/tafs/taf_1/conversation").size
    m.readChange("taf", "taf_1")
    assertEquals(threadReads + 1, sent("GET /v1/tafs/taf_1/conversation").size)
  }

  // A phone with no push address hears no live update: an open chat looks again by itself while the app is in front, and never
  // a chat that isn't open, nor in the background (docs/approvals.md).
  @Test fun anOpenChatLooksAgainByItselfOnlyInFrontAndOnlyWhenOpen() = runTest {
    reads()
    val thread = "GET /v1/tafs/taf_1/conversation"
    transport.answer(thread, 200, """{"messages":[]}""")
    val m = model()
    m.refresh()
    m.lookAgain("refunds-1")
    assertTrue("a chat that isn't open isn't read", sent(thread).isEmpty())
    m.loadChat("refunds-1")
    val reads = sent(thread).size
    m.lookAgain("refunds-1")
    assertEquals("the open chat is read again", reads + 1, sent(thread).size)
    m.wentToBackground()
    m.lookAgain("refunds-1")
    assertEquals("nor in the background", reads + 1, sent(thread).size)
    m.cameToForeground()
    m.lookAgain("refunds-1")
    assertEquals(reads + 2, sent(thread).size)
    // The chat on screen runs the look, each OPEN_CHAT_LOOK_MS, for as long as it's open.
    val view = java.io.File("src/main/kotlin/bot/tafs/app/views/TafChatView.kt").readText()
    assertTrue(Regex("""while \(true\) \{\s*kotlinx\.coroutines\.delay\(OPEN_CHAT_LOOK_MS\)\s*actions\.lookAgain\(tafId\)""").containsMatchIn(view))
    assertTrue(bot.tafs.app.views.OPEN_CHAT_LOOK_MS in 1_000L..300_000L)
  }

  @Test fun aTafOrHaltPushReadsTheListAgainAndAnUnknownTafReadsNoThread() = runTest {
    reads()
    val m = model()
    m.refresh()
    val homes = sent("GET /v1/home").size
    m.readChange("halted", null)
    assertEquals(homes + 1, sent("GET /v1/home").size)
    m.readChange("taf", "taf_unknown")
    assertEquals(homes + 2, sent("GET /v1/home").size)
    assertTrue(sent("GET /v1/tafs/taf_unknown/conversation").isEmpty())
  }

  /**
   * A door "From another application" (`api`) reads with today's fields and its own (counts, the last request, each key's last
   * four and dates, never the key), and a door this build can't read is left out without hiding the others: email still shows.
   */
  @Test fun anAPIDoorReadsAndOneUnreadableDoorHidesNoOther() {
    val sent = """{"doors":[
      {"id":"door_ord7","app":"api","kind":"api","label":"Order system","open":true,"address":"/v1/doors/api/door_ord7/requests",
       "proof":"proven","how":"Your application's key","today":37,"limit":100,"resting":false,
       "counts":{"today":37,"waiting":2},"last_request":{"status":"done","at":"2026-11-19T09:42:15Z"},
       "keys":[{"key_id":"key_1","name":"ERP production","last4":"iXrW","made_at":"2026-11-19T08:00:00Z","last_used_at":"2026-11-19T09:42:15Z"}]},
      {"id":"door_new","kind":"api","keys":[{"key_id":"k"}]},
      {"id":"email","app":"email","kind":"email","label":"Email","open":true,"address":"refunds@tafs.example",
       "proof":"proven","how":"x","keys":[],"today":0,"limit":20,"resting":false}],
      "apps":[{"id":"email","label":"Email","kind":"email"},{"label":"no id"}],
      "knocks":[{"id":"kn_1","door":"email","app":"email","from":"a@x.example","at":"2026-11-19T09:00:00Z"},{"id":"kn_bad"}]}"""
    val read = KiffClient.json.decodeFromString(bot.tafs.app.kiff.DoorsRead.serializer(), sent)
    assertEquals(listOf("door_ord7", "email"), read.doors.map { it.id })
    val api = read.doors.first()
    assertEquals(bot.tafs.app.kiff.DoorCounts(today = 37, waiting = 2), api.counts)
    assertEquals("done", api.lastRequest?.status)
    val key = api.keys.single()
    assertEquals(listOf("key_1", "ERP production", "iXrW", "2026-11-19T08:00:00Z"), listOf(key.id, key.name, key.last4, key.madeAt))
    assertNull(read.doors.last().counts)
    assertEquals(listOf("email"), read.apps.map { it.id })
    assertEquals(listOf("kn_1"), read.knocks.map { it.id })
  }

  @Test fun aDoorsWordsAreTafsClouds() {
    val withWords = doorJson.dropLast(1) + ""","words":{"state":"Open: messages from you and paired senders to refunds@tafs.example start work.","tap":"Tap to close the email door.","settings":"Paired senders and today's limits are below."}}"""
    val door = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Door>(withWords)
    assertEquals("Tap to close the email door.", door.words?.tap)
    assertEquals("Paired senders and today's limits are below.", door.words?.settings)
    // A tafs cloud that doesn't send them yet: the door still reads.
    assertNull(KiffClient.json.decodeFromString<bot.tafs.app.kiff.Door>(doorJson).words)
  }

  @Test fun aDeploymentThatOffersNoDoorShowsNone() = runTest {
    reads(home = homeBody.replace(""","doors_offered":["email"]""", ""))
    val s = model().state.value
    assertTrue(s.doorsOffered.isEmpty())
  }

  // MARK: Reading

  @Test fun theDoorsTheAppsAndTheKnocksAreRead() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    val m = model()
    m.loadDoors("refunds-1")
    val d = m.state.value.doors["refunds-1"]!!
    assertTrue(d.loaded)
    assertEquals(listOf("door_1"), d.doors.map { it.id })
    assertEquals(listOf("email", "whatsapp"), d.apps.map { it.id })
    assertEquals(listOf("k1"), d.openKnocks.map { it.id })
    assertEquals("Bearer at_1", sent(doors).single().headers["Authorization"])
    assertEquals("https://cloud.tafs.kiff.dev/v1/tafs/taf_1/doors", sent(doors).single().url)
  }

  @Test fun oneDoorOfEachAppPerTafSoTheAddableAreTheOnesWithNone() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    val m = model()
    m.loadDoors("refunds-1")
    assertEquals(listOf("whatsapp"), m.state.value.doors["refunds-1"]!!.addable.map { it.id })
  }

  @Test fun aReadThatFailsIsTriedAgainQuietly() = runTest {
    reads()
    transport.answer(doors, 500, """{"error":"asleep"}""")
    transport.answer(doors, 200, doorsBody())
    val m = model()
    m.loadDoors("refunds-1")
    assertEquals(2, sent(doors).size)
    assertTrue(m.state.value.doors["refunds-1"]!!.loaded)
    assertNull(m.state.value.doors["refunds-1"]!!.error)
  }

  @Test fun aReadThatKeepsFailingSaysSoInPlainWords() = runTest {
    reads()
    transport.answer(doors, 500, """{"error":"down"}""")
    val m = model()
    m.loadDoors("refunds-1")
    assertEquals("one read and two more tries", 3, sent(doors).size)
    val d = m.state.value.doors["refunds-1"]!!
    assertFalse(d.loaded)
    assertEquals("The doors couldn't be read just now. They're tried again when you come back here.", d.error)
  }

  // MARK: Opening, closing, adding, removing

  @Test fun aDoorIsOpenedAndClosedWithAPatchAndTheAnswerReplacesIt() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer("PATCH $base/door_1", 200, """{"door":${doorJson.replace("\"open\":true", "\"open\":false")}}""")
    val m = model()
    m.loadDoors("refunds-1")
    val door = m.state.value.doors["refunds-1"]!!.doors.single()
    m.setDoorOpen("refunds-1", door, false)
    assertEquals("false", body("PATCH $base/door_1").getValue("open").jsonPrimitive.content)
    assertFalse(m.state.value.doors["refunds-1"]!!.doors.single().open)
    assertFalse(m.state.value.doors["refunds-1"]!!.busy)
  }

  @Test fun anEmailDoorIsAddedAtOnceAndAppended() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody(doors = "", knocks = ""))
    transport.answer("POST $base", 200, """{"door":$doorJson}""")
    val m = model()
    m.loadDoors("refunds-1")
    val email = m.state.value.doors["refunds-1"]!!.apps.first { it.id == "email" }
    val added = m.addDoor("refunds-1", email)
    assertEquals("door_1", added!!.id)
    assertEquals("email", body("POST $base").getValue("app").jsonPrimitive.content)
    assertEquals(listOf("door_1"), m.state.value.doors["refunds-1"]!!.doors.map { it.id })
  }

  @Test fun aWhatsAppDoorIsNotAddedFromHereAndNothingIsSent() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody(doors = "", knocks = ""))
    val m = model()
    m.loadDoors("refunds-1")
    val whatsapp = m.state.value.doors["refunds-1"]!!.apps.first { it.id == "whatsapp" }
    assertNull(m.addDoor("refunds-1", whatsapp))
    assertTrue(sent("POST $base").isEmpty())
    assertTrue(m.state.value.doors["refunds-1"]!!.error!!.contains("WhatsApp"))
  }

  // MARK: A door "From another application" (`api`): its keys change only signed

  private val apiDoorJson =
    """{"id":"door_ord7","app":"api","kind":"api","label":"Order system","open":false,"address":"/v1/doors/api/door_ord7/requests",
        "proof":"proven","how":"Your application's key","today":37,"limit":100,"resting":false,
        "counts":{"today":37,"waiting":2},"last_request":{"status":"done","at":"2026-11-19T09:42:15Z","words":"Done"},
        "keys":[{"id":"key_1","name":"ERP production","last4":"iXrW","made_at":"2026-11-19T08:00:00Z"}]}"""

  private fun signedHeader(key: String) = sent(key).single().headers["KIFF-Device-Signature"]

  /**
   * The email door's answer settings (docs/doors.md): turning "answers anyone proven" or "replies go by themselves" on lets the taf
   * write to someone outside with no one reading first, so it's signed over exactly the request sent; turning them off is a tap.
   * The door as tafs cloud answers it replaces the one shown.
   */
  @Test fun anEmailDoorsAnswerSettingsAreSignedOnAndATapOff() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    val on = doorJson.replace("\"open\":true", "\"open\":true,\"proven_senders\":true,\"replies\":\"auto\"")
    transport.answer("PATCH $base/door_1", 200, """{"door":$on}""")
    transport.answer("PATCH $base/door_1", 200, """{"door":$doorJson}""")
    val m = model()
    m.loadDoors("refunds-1")
    val door = m.state.value.doors["refunds-1"]!!.doors.single()
    assertFalse("off unless set", door.provenSenders)
    assertEquals("ask", door.replies)
    m.setDoorAnswers("refunds-1", door, replies = "auto", provenSenders = true, reason = "Let Refunds answer anyone whose address is proven")
    val first = sent("PATCH $base/door_1")
    assertEquals("""{"replies":"auto","proven_senders":true}""", String(first.single().body!!))
    // The approval key signed exactly this request: kiff.request.v1 over its method, path and the body sent.
    val header = signedHeader("PATCH $base/door_1")!!
    val at = header.substringAfter("t=").substringBefore(",")
    val message = bot.tafs.app.kiff.KiffClient.requestMessage("t_01", "PATCH", "$base/door_1", first.single().body!!, at)
    val key = java.security.KeyFactory.getInstance("EC").generatePublic(java.security.spec.X509EncodedKeySpec(signer.approvalPublicKeyDER))
    assertTrue("the approval key signed it", java.security.Signature.getInstance("SHA256withECDSA").run {
      initVerify(key); update(message); verify(java.util.Base64.getDecoder().decode(header.substringAfter("v1=").substringBefore(",")))
    })
    val shown = m.state.value.doors["refunds-1"]!!.doors.single()
    assertTrue(shown.provenSenders)
    assertEquals("auto", shown.replies)
    // Off: a tap, never signed.
    m.setDoorAnswers("refunds-1", shown, replies = "ask", provenSenders = false, reason = "unused")
    val second = sent("PATCH $base/door_1").last()
    assertEquals("""{"replies":"ask","proven_senders":false}""", String(second.body!!))
    assertNull(second.headers["KIFF-Device-Signature"])
    assertFalse(m.state.value.doors["refunds-1"]!!.doors.single().provenSenders)
  }

  /** Only an email door that can prove who writes takes them: an `api` door's PATCH is never sent from here. */
  @Test fun theAnswerSettingsGoOnlyToAProvenEmailDoorAndNeverUnsigned() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody(doors = apiDoorJson, knocks = ""))
    val m = model()
    m.loadDoors("refunds-1")
    val api = m.state.value.doors["refunds-1"]!!.doors.single()
    m.setDoorAnswers("refunds-1", api, provenSenders = true, reason = "x")
    assertTrue(sent("PATCH $base/door_ord7").isEmpty())
  }

  @Test fun anApiDoorsNewKeyIsSignedOverItsBodyAndShownOnce() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody(doors = apiDoorJson, knocks = ""))
    transport.answer("POST $base/door_ord7/keys", 201, """{"id":"key_2","key":"tafs_api_secret","last4":"ab12","made_at":"2026-11-19T21:00:00Z"}""")
    val m = model()
    m.loadDoors("refunds-1")
    val door = m.state.value.doors["refunds-1"]!!.doors.single()
    assertEquals("Done", door.lastRequest?.words)
    val key = m.newApiKey("refunds-1", door, "  ERP staging ", "Make a new key for Order system")
    assertEquals("tafs_api_secret", key?.key)
    assertEquals("""{"name":"ERP staging"}""", String(sent("POST $base/door_ord7/keys").single().body!!))
    val header = signedHeader("POST $base/door_ord7/keys")!!
    assertTrue(header, header.startsWith("t=") && header.contains(",v1="))
    assertEquals("ab12", m.state.value.doors["refunds-1"]!!.issued?.last4)
    m.apiKeyShown("refunds-1")
    assertNull("nothing of the key is kept once its screen closes", m.state.value.doors["refunds-1"]!!.issued)
  }

  @Test fun anApiDoorsRevokeReopenAndRemoveAreSignedAndNeverGoUnsigned() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody(doors = apiDoorJson, knocks = ""))
    transport.answer("DELETE $base/door_ord7/keys/key_1", 200, "{}")
    transport.answer("PATCH $base/door_ord7", 200, """{"door":${apiDoorJson.replace("\"open\":false", "\"open\":true")}}""")
    transport.answer("DELETE $base/door_ord7", 200, """{"removed":"door_ord7"}""")
    val m = model()
    m.loadDoors("refunds-1")
    val door = m.state.value.doors["refunds-1"]!!.doors.single()
    // Opening it again unsigned, or removing it unsigned, sends nothing.
    m.setDoorOpen("refunds-1", door, true)
    m.removeDoor("refunds-1", door)
    assertTrue(sent("PATCH $base/door_ord7").isEmpty())
    assertTrue(sent("DELETE $base/door_ord7").isEmpty())

    m.revokeApiKey("refunds-1", door, door.keys.single(), "Revoke ERP production")
    assertTrue(signedHeader("DELETE $base/door_ord7/keys/key_1")!!.contains(",v1="))
    assertTrue(m.state.value.doors["refunds-1"]!!.doors.single().keys.isEmpty())

    m.reopenApiDoor("refunds-1", door, "Open Order system's door again")
    assertEquals("""{"open":true}""", String(sent("PATCH $base/door_ord7").single().body!!))
    assertTrue(signedHeader("PATCH $base/door_ord7")!!.contains(",v1="))
    assertTrue(m.state.value.doors["refunds-1"]!!.doors.single().open)

    m.removeApiDoor("refunds-1", door, "Remove the Order system door?")
    assertTrue(signedHeader("DELETE $base/door_ord7")!!.contains(",v1="))
    assertTrue(m.state.value.doors["refunds-1"]!!.doors.isEmpty())
  }

  /**
   * Setup's "Starts when" is tafs cloud's dial: a door made or removed changes it, so it's read again then (the doors proof,
   * 21 Nov: the removed door still showed there until the next read). Only where the dial was read already.
   */
  @Test fun removingADoorReadsWhatStartsTheTafAgain() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody(doors = apiDoorJson, knocks = ""))
    transport.answer("DELETE $base/door_ord7", 200, """{"removed":"door_ord7"}""")
    val knob = base.substringBeforeLast("/doors") + "/knob"
    transport.answer("GET $knob", 200, """{"wakes":[{"id":"door_ord7","kind":"door","label":"Order system","words":"Open: an application with one of its keys can hand this taf work."}]}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.loadKnob("refunds-1")
    assertEquals(1, m.state.value.knobs["refunds-1"]!!.wakes.size)
    transport.answer("GET $knob", 200, """{"wakes":[]}""")
    val reads = transport.requestsTo("GET $knob").size
    m.removeApiDoor("refunds-1", m.state.value.doors["refunds-1"]!!.doors.single(), "Remove the Order system door?")
    assertEquals("read again after the removal", reads + 1, transport.requestsTo("GET $knob").size)
    assertTrue(m.state.value.knobs["refunds-1"]!!.wakes.isEmpty())
    assertTrue("and the list, for the taf's line on Home", sent("GET /v1/home").isNotEmpty())
  }

  /** contracts/doors-api-draft.json's answer, with the `draft` copy beside the body changed: what's drawn must be the body's. */
  private val draftAnswer = """{"draft_id":"draft-0123456789abcdef",
    "draft":{"name":"Not what is signed","fields":[],"job":"Something else","outcomes":["x"],"text":true},
    "made_at":"2026-10-24T09:00:00.000Z","expires_at":"2026-10-31T09:00:00.000Z",
    "body":{"kind":"api","draft":{"text":false,"name":"Order system","job":"Check the return and refund it if the Card allows",
      "fields":[{"name":"order","type":"string","max":40},{"name":"reason","type":"enum","values":["damaged","late","wrong_item"]}],
      "outcomes":["refunded","refused","needs_review"]}}}"""

  /**
   * A draft a door was made from answers 410 `draft_used` with tafs cloud's words: the card says them as done, not as a failure.
   * Any other refusal (a lapsed draft's 404 `draft_lapsed`, or another 410) stays a problem line.
   */
  @Test fun aUsedDoorDraftReadsAsDoneNotAsAFailure() {
    val used = bot.tafs.app.kiff.CloudError(410, "a door was made from this draft", words = "Door made from this draft.", code = "draft_used")
    assertTrue(bot.tafs.app.views.doorDraftUsed(used))
    assertEquals("Door made from this draft.", bot.tafs.app.model.ErrorWords.of(used))
    assertFalse(bot.tafs.app.views.doorDraftUsed(bot.tafs.app.kiff.CloudError(404, "lapsed", words = "This draft lapsed: ask Coach again.", code = "draft_lapsed")))
    assertFalse(bot.tafs.app.views.doorDraftUsed(bot.tafs.app.kiff.CloudError(410, "gone", code = "other")))
    assertFalse(bot.tafs.app.views.doorDraftUsed(java.io.IOException("offline")))
  }

  @Test fun coachsDoorDraftIsDrawnFromTheBodyItSignsInCanonicalForm() {
    val d = bot.tafs.app.kiff.DoorDraft.read(draftAnswer)!!
    assertEquals("draft-0123456789abcdef", d.id)
    assertEquals("Order system", d.draft.name)
    assertEquals(listOf("order", "reason"), d.draft.fields.map { it.name })
    assertEquals(listOf("damaged", "late", "wrong_item"), d.draft.fields[1].values)
    assertEquals(listOf("refunded", "refused", "needs_review"), d.draft.outcomes)
    assertEquals(false, d.draft.text)
    // RFC 8785: keys sorted, no spaces; the bytes signed are the bytes sent.
    assertEquals(
      """{"draft":{"fields":[{"max":40,"name":"order","type":"string"},{"name":"reason","type":"enum","values":["damaged","late","wrong_item"]}],"job":"Check the return and refund it if the Card allows","name":"Order system","outcomes":["refunded","refused","needs_review"],"text":false},"kind":"api"}""",
      String(d.body),
    )
    assertNull("a body that isn't an api door's draws nothing", bot.tafs.app.kiff.DoorDraft.read(draftAnswer.replace("\"kind\":\"api\"", "\"kind\":\"email\"")))
    assertNull("nor one with no job", bot.tafs.app.kiff.DoorDraft.read(draftAnswer.replace("\"job\":\"Check the return and refund it if the Card allows\",", "")))
    assertNull(bot.tafs.app.kiff.DoorDraft.read("not json"))
    // tafs cloud's draft_id inside body (so POST …/doors takes only the stored draft) is signed with the rest, never dropped.
    val withId = bot.tafs.app.kiff.DoorDraft.read(draftAnswer.replace("\"body\":{\"kind\":\"api\",", "\"body\":{\"kind\":\"api\",\"draft_id\":\"draft-0123456789abcdef\","))!!
    assertTrue(String(withId.body), String(withId.body).endsWith(""","draft_id":"draft-0123456789abcdef","kind":"api"}"""))
  }

  /** Sets one RFC 6901 pointer's value in a JSON document, creating its last key. */
  private fun setAt(doc: kotlinx.serialization.json.JsonElement, path: List<String>, value: kotlinx.serialization.json.JsonElement): kotlinx.serialization.json.JsonElement {
    if (path.isEmpty()) return value
    val key = path.first()
    if (doc is kotlinx.serialization.json.JsonArray) {
      val i = key.toInt()
      return kotlinx.serialization.json.JsonArray(doc.mapIndexed { n, v -> if (n == i) setAt(v, path.drop(1), value) else v })
    }
    val o = (doc as? kotlinx.serialization.json.JsonObject).orEmpty().toMutableMap()
    o[key] = setAt(o[key] ?: kotlinx.serialization.json.JsonNull, path.drop(1), value)
    return kotlinx.serialization.json.JsonObject(o)
  }

  /**
   * The shared vector (vectors/door-draft-keys.json, which iOS and the desktops read too), over tafs cloud's own draft pinned in
   * contracts/: this app's keys are the vector's, and each case is drawn and signable, or not, as it says. The whole `body` is
   * signed, so a key the card doesn't draw, or a field it can't read, gives no card and no Approve.
   */
  @Test fun aDraftedDoorsBodyIsSignedOnlyWhenEveryKeyOfItIsDrawn() {
    val vector = KiffClient.json.parseToJsonElement(java.io.File("../../vectors/door-draft-keys.json").readText()).jsonObject
    val keys = vector.getValue("keys").jsonObject.mapValues { (_, v) -> (v as kotlinx.serialization.json.JsonArray).map { it.jsonPrimitive.content }.toSet() }
    val D = bot.tafs.app.kiff.DoorDraft
    assertEquals(keys.getValue("body"), D.BODY_KEYS)
    assertEquals(keys.getValue("draft"), D.DRAFT_KEYS)
    assertEquals(keys.getValue("field"), D.FIELD_KEYS)
    assertEquals((vector.getValue("field_types") as kotlinx.serialization.json.JsonArray).map { it.jsonPrimitive.content }.toSet(), D.FIELD_TYPES)
    val contract = KiffClient.json.parseToJsonElement(java.io.File("../../" + vector.getValue("contract").jsonPrimitive.content).readText()).jsonObject
    val cases = (vector.getValue("cases") as kotlinx.serialization.json.JsonArray).map { it.jsonObject }
    assertTrue("the hidden-character, unassigned and blank cases included", cases.size >= 67)
    for (c in cases) {
      var answer: kotlinx.serialization.json.JsonElement = contract.getValue("answer")
      for ((pointer, value) in c.getValue("set").jsonObject) answer = setAt(answer, pointer.split("/").drop(1), value)
      val ok = c.getValue("ok").jsonPrimitive.content.toBooleanStrict()
      assertEquals(c.getValue("name").jsonPrimitive.content, ok, D.read(answer.toString()) != null)
    }
    // An enum with an empty list of values has nothing to choose from: no card.
    assertNull(D.read(setAt(contract.getValue("answer"), listOf("body", "draft", "fields", "1", "values"), kotlinx.serialization.json.JsonArray(emptyList())).toString()))
  }

  @Test fun approvingCoachsDoorDraftSignsExactlyItsBodyAndSendsThoseBytes() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody(doors = apiDoorJson, knocks = ""))
    transport.answer("GET $base/drafts/draft-0123456789abcdef", 200, draftAnswer)
    transport.answer("POST $base", 201, """{"door":$apiDoorJson,"key":{"id":"key_1","name":"Order system","key":"tafs_api_first","last4":"irst","made_at":"2026-11-19T22:00:00Z"}}""")
    val m = model()
    m.loadDoors("refunds-1")
    val draft = m.doorDraft("taf_1", "draft-0123456789abcdef")!!
    val added = m.approveDoorDraft("taf_1", draft, "Order system will be able to hand Refunds work. Confirm it's you.")
    assertEquals("tafs_api_first", added?.key?.key)
    assertEquals(String(draft.body), String(sent("POST $base").single().body!!))
    assertTrue(signedHeader("POST $base")!!.contains(",v1="))
  }

  /** Home's line for the taf is tafs cloud's ("Works from its doors and its chat"): read again once the door is approved (3 Dec). */
  @Test fun approvingCoachsDoorDraftReadsTheListAgain() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody(doors = apiDoorJson, knocks = ""))
    transport.answer("GET $base/drafts/draft-0123456789abcdef", 200, draftAnswer)
    transport.answer("POST $base", 201, """{"door":$apiDoorJson,"key":{"id":"key_1","name":"Order system","key":"tafs_api_first","last4":"irst","made_at":"2026-11-19T22:00:00Z"}}""")
    val m = model()
    m.refresh()
    val homes = sent("GET /v1/home").size
    val draft = m.doorDraft("taf_1", "draft-0123456789abcdef")!!
    assertNotNull(m.approveDoorDraft("taf_1", draft, "Order system will be able to hand Refunds work. Confirm it's you."))
    assertEquals(homes + 1, sent("GET /v1/home").size)
  }

  /** A read of the doors begun before a change answers after it: dropped, so the change's refusal still shows (3 Dec). */
  @Test fun aReadBegunBeforeAChangeNeverWipesWhatTheChangeSaid() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody(doors = apiDoorJson, knocks = ""))
    transport.answer("DELETE $base/door_ord7", 500, """{"error":"no"}""")
    val m = model()
    m.loadDoors("refunds-1")
    val gate = transport.holdNext(doors)
    // The sheet opens: its read is sent and waits.
    val late = async(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { m.loadDoors("refunds-1") }
    // A change tapped meanwhile is refused.
    m.removeApiDoor("refunds-1", m.state.value.doors["refunds-1"]!!.doors.single(), "Remove the Order system door?")
    val refused = m.state.value.doors["refunds-1"]!!.error
    assertNotNull(refused)
    gate.complete(Unit)
    late.await()
    assertEquals("the older read is dropped", refused, m.state.value.doors["refunds-1"]!!.error)
  }

  /** The same read failing, again and again, after the change: its "couldn't read" never replaces the change's refusal. */
  @Test fun aFailedReadOvertakenByAChangeSaysNothing() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody(doors = apiDoorJson, knocks = ""))
    transport.drop(doors)
    transport.answer("DELETE $base/door_ord7", 500, """{"error":"no"}""")
    val m = model()
    m.loadDoors("refunds-1")
    val gate = transport.holdNext(doors)
    val late = async(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { m.loadDoors("refunds-1") }
    m.removeApiDoor("refunds-1", m.state.value.doors["refunds-1"]!!.doors.single(), "Remove the Order system door?")
    val refused = m.state.value.doors["refunds-1"]!!.error
    assertNotNull(refused)
    gate.complete(Unit)
    late.await()
    assertEquals(refused, m.state.value.doors["refunds-1"]!!.error)
  }

  @Test fun aDoorThatCouldntBeRemovedLeavesTheListAsItWas() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody(doors = apiDoorJson, knocks = ""))
    transport.answer("DELETE $base/door_ord7", 500, """{"error":"no"}""")
    val m = model()
    m.refresh()
    m.loadDoors("refunds-1")
    val homes = sent("GET /v1/home").size
    m.removeApiDoor("refunds-1", m.state.value.doors["refunds-1"]!!.doors.single(), "Remove the Order system door?")
    assertEquals("nothing changed, nothing read again", homes, sent("GET /v1/home").size)
  }

  @Test fun onlyTheTafsManagerApprovesCoachsDoorDraft() = runTest {
    reads(manage = false)
    transport.answer("GET $base/drafts/draft-0123456789abcdef", 200, draftAnswer)
    val m = model()
    val draft = m.doorDraft("taf_1", "draft-0123456789abcdef")!!
    assertNull(m.approveDoorDraft("taf_1", draft, "Confirm it's you."))
    assertTrue("nothing goes for someone who doesn't manage the taf", sent("POST $base").isEmpty())
  }

  @Test fun aDoorIsRemovedAndLeavesTheList() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer("DELETE $base/door_1", 200, """{"removed":"door_1"}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.removeDoor("refunds-1", m.state.value.doors["refunds-1"]!!.doors.single())
    assertEquals(1, sent("DELETE $base/door_1").size)
    assertTrue(m.state.value.doors["refunds-1"]!!.doors.isEmpty())
  }

  @Test fun aChangeTafsCloudRefusesSaysWhyAndLeavesTheDoorAsItWas() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer("PATCH $base/door_1", 403, """{"error":"Your role on this account doesn't allow this."}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.setDoorOpen("refunds-1", m.state.value.doors["refunds-1"]!!.doors.single(), false)
    val d = m.state.value.doors["refunds-1"]!!
    assertEquals("Your role on this account doesn't allow this.", d.error)
    assertTrue(d.doors.single().open)
    assertFalse(d.busy)
    m.dismissDoorsError("refunds-1")
    assertNull(m.state.value.doors["refunds-1"]!!.error)
  }

  // MARK: Keys

  @Test fun aSenderIsPairedWithTheirNameAndTheDoorReplacesItself() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    val paired = doorJson.replace("""{"id":"ana@company.example","name":"Ana"}""", """{"id":"ana@company.example","name":"Ana"},{"id":"lee@company.example"}""")
    transport.answer("POST $base/door_1/keys", 200, """{"door":$paired}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.pairDoor("refunds-1", m.state.value.doors["refunds-1"]!!.doors.single(), "  lee@company.example ", "")
    val sent = body("POST $base/door_1/keys")
    assertEquals("lee@company.example", sent.getValue("id").jsonPrimitive.content)
    assertNull("no name: none sent", sent["name"])
    assertEquals(3, m.state.value.doors["refunds-1"]!!.doors.single().keys.size)
  }

  @Test fun aNameGoesWithThePairedSenderAndABlankSenderPairsNobody() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer("POST $base/door_1/keys", 200, """{"door":$doorJson}""")
    val m = model()
    m.loadDoors("refunds-1")
    val door = m.state.value.doors["refunds-1"]!!.doors.single()
    m.pairDoor("refunds-1", door, "   ", "Nobody")
    assertTrue(sent("POST $base/door_1/keys").isEmpty())
    m.pairDoor("refunds-1", door, "lee@company.example", " Lee ")
    assertEquals("Lee", body("POST $base/door_1/keys").getValue("name").jsonPrimitive.content)
  }

  @Test fun aKeyIsUnpairedByItsSender() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer("DELETE $base/door_1/keys/ana@company.example", 200, """{"door":${doorJson.replace("""{"id":"ana@company.example","name":"Ana"}""", "").replace(",]", "]")}}""")
    val m = model()
    m.loadDoors("refunds-1")
    val door = m.state.value.doors["refunds-1"]!!.doors.single()
    m.unpairDoor("refunds-1", door, DoorKey("ana@company.example", "Ana"))
    assertEquals(1, sent("DELETE $base/door_1/keys/ana@company.example").size)
    assertEquals(1, m.state.value.doors["refunds-1"]!!.doors.single().keys.size)
  }

  // MARK: Knocks

  @Test fun doItSendsTheOwnersWordsAndTheKnockLeaves() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer("POST $base/knocks/k1", 200, """{"state":"done"}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.answerKnock("refunds-1", m.state.value.doors["refunds-1"]!!.knocks.single(), "do", "Refund 15, within your Card.")
    val sent = body("POST $base/knocks/k1")
    assertEquals("do", sent.getValue("action").jsonPrimitive.content)
    assertEquals("Refund 15, within your Card.", sent.getValue("say").jsonPrimitive.content)
    assertTrue(m.state.value.doors["refunds-1"]!!.knocks.isEmpty())
    assertFalse(m.state.value.doors["refunds-1"]!!.busy)
  }

  @Test fun ignoreSendsNoWordsAndTheKnockLeaves() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer("POST $base/knocks/k1", 200, """{"state":"ignored"}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.answerKnock("refunds-1", m.state.value.doors["refunds-1"]!!.knocks.single(), "ignore")
    assertEquals("ignore", body("POST $base/knocks/k1").getValue("action").jsonPrimitive.content)
    assertNull(body("POST $base/knocks/k1")["say"])
    assertTrue(m.state.value.doors["refunds-1"]!!.openKnocks.isEmpty())
  }

  @Test fun pairingFromAKnockKeepsTheMessageWaitingAndReadsTheDoorsAgain() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer(doors, 200, doorsBody(knocks = knockJson.replace("\"state\":\"open\"", "\"state\":\"open\",\"paired\":true")))
    transport.answer("POST $base/knocks/k1", 200, """{"state":"open"}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.answerKnock("refunds-1", m.state.value.doors["refunds-1"]!!.knocks.single(), "pair")
    assertEquals(2, sent(doors).size)
    val knock = m.state.value.doors["refunds-1"]!!.openKnocks.single()
    assertTrue("it waits, with Do it and Ignore", knock.paired)
    assertNull("no more Pair for it", DoorWords.pairLabel(knock))
  }

  @Test fun tooManyAnswersInAFewMinutesSaysItInTheAppsWords() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer("POST $base/knocks/k1", 429, """{"error":"rate limited"}""")
    val m = model()
    m.loadDoors("refunds-1")
    m.answerKnock("refunds-1", m.state.value.doors["refunds-1"]!!.knocks.single(), "do", "go")
    assertEquals("That's a lot of messages in a few minutes. Wait a little, then send it again: nothing was sent.", m.state.value.doors["refunds-1"]!!.error)
    assertEquals("the knock still waits", 1, m.state.value.doors["refunds-1"]!!.knocks.size)
  }

  @Test fun aTafTafsCloudDoesNotRunHasNothingToRead() = runTest {
    reads()
    val m = model()
    m.loadDoors("billing-x")
    assertTrue(transport.requests.none { it.url.contains("/doors") })
  }

  // MARK: The chat's door marks

  @Test fun aDoorsMessageAndItsAnswerCarryTheirMarks() = runTest {
    reads()
    transport.answer(
      "GET /v1/tafs/taf_1/conversation", 200,
      """{"messages":[
          {"at":"2026-10-28T08:00:00Z","from":"owner","text":"refund order 4502","session":"s1","door":{"app":"email","from":"you@company.example","subject":"Refund"}},
          {"at":"2026-10-28T08:00:09Z","from":"taf","text":"Done.","session":"s1","door":{"app":"email","reply":"sent"}},
          {"at":"2026-10-28T08:01:00Z","from":"owner","text":"plain","session":"s2"}]}""",
    )
    val m = model()
    m.loadChat("refunds-1")
    val (first, second, third) = m.state.value.chats["refunds-1"]!!
    assertEquals(DoorMark("email", "you@company.example", "Refund"), first.door)
    assertEquals("sent", second.door!!.reply)
    assertNull(third.door)
  }

  @Test fun aMarkTheAppCannotReadLeavesTheMessagePlainAndTheThreadRead() = runTest {
    reads()
    transport.answer(
      "GET /v1/tafs/taf_1/conversation", 200,
      """{"messages":[{"at":"2026-10-28T08:00:00Z","from":"owner","text":"hello","session":"s1","door":{"reply":"sent"}},
                      {"at":"2026-10-28T08:00:05Z","from":"taf","text":"Hi","session":"s1","door":"nonsense"}]}""",
    )
    val m = model()
    m.loadChat("refunds-1")
    val thread = m.state.value.chats["refunds-1"]!!
    assertEquals(listOf("hello", "Hi"), thread.map { it.text })
    assertTrue(thread.all { it.door == null })
  }

  // MARK: Words

  private fun door(app: String = "email", keys: List<DoorKey> = emptyList(), proof: String = "proven", open: Boolean = true, resting: Boolean = false, today: Int = 3) =
    Door("d", app, app, DoorNames.label(app).replaceFirstChar { it.uppercase() }, open, "a@b", proof, "It checks the sender's server signed the message", keys, today, 20, resting, 1, 10)

  private fun knock(proof: String = "pass", name: String? = "Mara", subject: String? = "Refund", rest: String? = null, dropped: Int = 0, attachments: Int = 0, paired: Boolean = false) =
    Knock("k", "d", "email", "mara@customer.example", name, proof, subject, "text", attachments, t0, "open", rest, dropped, paired)

  @Test fun aChatsKnocksSitAtTheirTimeSoItsNewestIsLast() {
    val msg = { at: Long, text: String -> bot.tafs.app.model.ChatItem.Message(bot.tafs.app.model.ChatMessage(t0.plusSeconds(at), bot.tafs.app.model.ChatMessage.From.taf, text, "s1")) }
    val items = listOf(msg(0, "earlier"), msg(120, "the reply, newest"))
    val k = knock().copy(id = "k1", at = t0.plusSeconds(60))
    val rows = bot.tafs.app.model.Chat.withKnocks(items, listOf(k))
    assertEquals(listOf("item", "knock", "item"), rows.map { if (it is bot.tafs.app.model.Chat.Row.Knock) "knock" else "item" })
    // The newest message is last, not the older knock under it.
    assertEquals(1, (rows.last() as bot.tafs.app.model.Chat.Row.Item).index)
    // A knock newer than every message goes last.
    val late = knock().copy(id = "k2", at = t0.plusSeconds(600))
    assertTrue(bot.tafs.app.model.Chat.withKnocks(items, listOf(late)).last() is bot.tafs.app.model.Chat.Row.Knock)
  }

  @Test fun appsAreNamedAndMarked() {
    assertEquals("email", DoorNames.label("email"))
    assertEquals("WhatsApp", DoorNames.label("whatsapp"))
    assertEquals("Signal", DoorNames.label("signal"))
    assertEquals("@", DoorNames.mark("email"))
    assertEquals("W", DoorNames.mark("whatsapp"))
    assertEquals("S", DoorNames.mark("signal"))
  }

  @Test fun aDoorSaysWhereItStandsAndItsDay() {
    assertEquals("Open", DoorWords.status(door()))
    assertEquals("Closed", DoorWords.status(door(open = false)))
    assertEquals("Resting until tomorrow", DoorWords.status(door(resting = true)))
    assertTrue(DoorWords.dayLine(door()).startsWith("3 of 20 from you and paired senders today."))
    assertEquals("20 of 20 from you and paired senders today. More are dropped until tomorrow.", DoorWords.dayLine(door(resting = true)))
    assertEquals("1 of 10 from anyone else today.", DoorWords.othersLine(door()))
    assertNull(DoorWords.othersLine(door().copy(othersToday = null)))
  }

  @Test fun youMarksOnlyThisPersonsOwnPairedKey() {
    val own = DoorKey("you@company.example", "You", auto = true)
    assertEquals("You" to "you@company.example", DoorWords.keyName(own, "YOU@company.example"))
    assertEquals("someone else's own: its address", "you@company.example" to null, DoorWords.keyName(own, "other@company.example"))
    assertEquals("Ana" to "ana@company.example", DoorWords.keyName(DoorKey("ana@company.example", "Ana"), "you@company.example"))
    assertEquals("a name that is only the address shows it once", "ana@company.example" to null, DoorWords.keyName(DoorKey("ana@company.example", "ANA@company.example"), null))
    assertEquals("ana@company.example" to null, DoorWords.keyName(DoorKey("ana@company.example"), null))
  }

  @Test fun aDoorThatCannotProveWhoWroteHoldsNoKeys() {
    assertEquals("Paired · can give work", DoorWords.keysTitle(door()))
    assertEquals("No one is paired here", DoorWords.keysTitle(door(proof = "none")))
    assertTrue(DoorWords.noKeys(door(proof = "none"), "Refunds").endsWith("so no one here can give Refunds work. Everything that comes through knocks."))
    assertEquals("Email address", DoorWords.pairHint(door()))
    assertEquals("Phone number, with its country code", DoorWords.pairHint(door("whatsapp")))
    assertEquals("Who, as Signal names them", DoorWords.pairHint(door("signal")))
  }

  @Test fun aKnockSaysWhoWroteAndWhatItAsksTheOwnerToDecide() {
    assertEquals("● KNOCK · BY EMAIL", DoorWords.knockTitle(knock()))
    assertEquals("● KNOCK · BY EMAIL · DIDN'T CHECK OUT", DoorWords.knockTitle(knock(proof = "fail")))
    // A paired sender's message, kept from its knock, reads as paired, not as a stranger waiting on the owner.
    assertEquals("PAIRED · BY EMAIL", DoorWords.knockTitle(knock(paired = true)))
    assertEquals("Paired · Do it or Ignore this message", DoorWords.PAIRED_LINE)
    assertEquals("Mara (mara@customer.example) wrote about \"Refund\". Nothing was done.", DoorWords.wrote(knock()))
    assertEquals("mara@customer.example wrote. Nothing was done.", DoorWords.wrote(knock(name = null, subject = null)))
    assertEquals("It had 2 attachments, not opened.", DoorWords.attachments(knock(attachments = 2)))
    assertEquals("It had 1 attachment, not opened.", DoorWords.attachments(knock(attachments = 1)))
    assertNull(DoorWords.attachments(knock()))
  }

  @Test fun theOwnerIsOfferedOnlyWhatTheDoorCanBackUp() {
    assertTrue(DoorWords.canDoIt(knock("pass")))
    assertTrue(DoorWords.canDoIt(knock("none")))
    assertFalse("a sender check that failed is a stranger's", DoorWords.canDoIt(knock("fail")))
    assertEquals("Pair Mara", DoorWords.pairLabel(knock("pass")))
    assertEquals("Pair them", DoorWords.pairLabel(knock("pass", name = null)))
    assertNull(DoorWords.pairLabel(knock("none")))
    assertNull(DoorWords.pairLabel(knock("fail")))
    assertNull(DoorWords.pairLabel(knock("pass", paired = true)))
    assertNotNull(DoorWords.proofNote(knock("fail")))
    assertEquals("This door can't prove who wrote it.", DoorWords.proofNote(knock("none")))
    assertNull(DoorWords.proofNote(knock("pass")))
  }

  @Test fun theDayTheDoorHadItsMessagesIsOneLineWithHowManyWereDropped() {
    assertEquals("This door had its messages from you and paired senders for today. 1 more was dropped.", DoorWords.restLine(knock(rest = "keys", dropped = 1)))
    assertEquals("This door had its messages from people who aren't paired for today. 4 more were dropped.", DoorWords.restLine(knock(rest = "others", dropped = 4)))
    assertTrue(knock(rest = "keys").isLine)
    assertFalse(knock().isLine)
  }

  @Test fun theStampSaysWhereAMessageCameFromAndHowItsAnswerWentBack() {
    assertEquals("BY EMAIL · you@company.example", DoorWords.stamp(DoorMark("email", "you@company.example"), fromOwner = true))
    assertEquals("BY WHATSAPP", DoorWords.stamp(DoorMark("whatsapp"), fromOwner = true))
    assertEquals("↩ SENT BACK BY EMAIL · SAME THREAD", DoorWords.stamp(DoorMark("email", reply = "sent"), fromOwner = false))
    assertEquals("NOT SENT BACK · past WhatsApp's 24 hours", DoorWords.stamp(DoorMark("whatsapp", reply = "not_sent", why = "past WhatsApp's 24 hours"), fromOwner = false))
    assertEquals("NOT SENT BACK", DoorWords.stamp(DoorMark("email", reply = "not_sent"), fromOwner = false))
    assertEquals("GOES BACK BY EMAIL WHEN DONE", DoorWords.stamp(DoorMark("email", reply = "pending"), fromOwner = false))
    assertEquals("GOES BACK BY EMAIL WHEN DONE", DoorWords.stamp(DoorMark("email"), fromOwner = false))
  }

  @Test fun theOwnersWordsAreTheInstructionAndTheKnocksIsInformation() {
    assertEquals("Tell Refunds what to do", DoorWords.doItTitle("Refunds"))
    assertEquals("Tell your taf what to do", DoorWords.doItTitle(null))
    val intro = DoorWords.doItIntro(knock(), "Refunds")
    assertTrue(intro, intro.startsWith("Mara (mara@customer.example)'s message goes with your words, as information."))
    assertTrue(intro, intro.endsWith("doesn't write back to them unless you ask."))
  }

  @Test fun theFooterSaysAnyoneCanKnockAndOnlyPairedPeopleGiveWork() {
    assertEquals("Anyone can write to a door. Only people you pair can give Refunds work, and its Card decides the rest.", DoorWords.footer("Refunds"))
    assertEquals("Refunds has no door yet. Someone who manages it can add one.", DoorWords.noDoorYet("Refunds"))
  }

  @Test fun aChatMessageWithADoorMarkKeepsItsId() {
    val plain = ChatMessage(t0, ChatMessage.From.taf, "Done.", "s1")
    assertEquals(plain.id, plain.copy(door = DoorMark("email", reply = "sent")).id)
  }

  // MARK: The mail threads beside the doors (docs/doors.md#cases)

  @Test fun aCasesReadAnswered404IsNoCasesAndSaysNothing() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer("GET /v1/tafs/taf_1/cases", 404, """{"error":"not_found"}""")
    val m = model()
    m.loadDoors("refunds-1")
    val d = m.state.value.doors["refunds-1"]!!
    assertTrue(d.loaded)
    assertTrue(d.cases.isEmpty())
    assertNull(d.casesError)
  }

  @Test fun aCasesReadThatFailsKeepsTheLastListAndSaysSo() = runTest {
    reads()
    transport.answer(doors, 200, doorsBody())
    transport.answer("GET /v1/tafs/taf_1/cases", 200, """{"cases":[{"id":"c-1","door":"d-1","from":"ana@example.com","status":"waiting_on_you","at":"2026-12-06T00:10:00Z"}]}""")
    transport.answer("GET /v1/tafs/taf_1/cases", 503, """{"error":"asleep"}""")
    val m = model()
    m.loadDoors("refunds-1")
    assertNull(m.state.value.doors["refunds-1"]!!.casesError)
    m.loadDoors("refunds-1")
    val d = m.state.value.doors["refunds-1"]!!
    assertEquals(listOf("c-1"), d.cases.map { it.id })
    assertNotNull(d.casesError)
  }
}
