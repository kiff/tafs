package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskAct
import bot.tafs.app.kiff.AskFrame
import bot.tafs.app.kiff.Asks
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Words
import bot.tafs.app.views.askTitle
import java.security.MessageDigest
import java.time.Instant
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A computer's asks on the phone (design/add-this-mac.md): read with Needs you and again on a `computer_ask` push, approved by
 * sending the stored request behind the fingerprint, declined signed, and never sent when the phone has no screen for the act.
 */
class AsksModelTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-12-12T21:00:00Z")
  private val asksRead = "GET /v1/me/asks"

  private fun sha(s: String) = MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

  private fun ask(id: String, url: String, body: String) = Ask(id = id, status = "open", computer = "dev_mac", computerName = "Work Mac", method = "POST", url = url, body = body, bodySha256 = sha(body))

  private fun asksJson(vararg asks: Ask) = asks.joinToString(",", """{"asks":[""", "]}") {
    """{"id":"${it.id}","status":"open","computer":"dev_mac","computer_name":"Work Mac","method":"POST","url":"${it.url}","body":${quoted(it.body)},"body_sha256":"${it.bodySha256}"}"""
  }

  private fun quoted(s: String) = "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

  private suspend fun model(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore() }
  }

  @Test fun aComputerAskPushReadsTheAsksAgain() = runTest {
    val m = model()
    val room = ask("ask_1", "https://api.kiff.dev/v1/me/mandates/c_9/extra-room", """{"units":3}""")
    transport.answer(asksRead, 200, asksJson(room))
    m.readChange(bot.tafs.app.push.AlertPayload.COMPUTER_ASK, null)
    assertEquals(listOf("ask_1"), m.asks.value.map { it.id })
    assertEquals(AskAct.ExtraRoom("c_9"), m.askAct(m.asks.value.single()))
  }

  @Test fun approvingSendsTheStoredRequestNamingTheAskThenReadsAgain() = runTest {
    val m = model()
    val body = """{ "agent":"ag_1","grants":[{"action":"gmail_read"}] }"""
    val card = ask("ask_1", "https://api.kiff.dev/v1/me/mandates", body)
    transport.answer(asksRead, 200, asksJson(card))
    transport.answer("POST /v1/me/mandates/preview", 200, """{"id":"m_new","lines":["Reads your Gmail","20 calls a day"]}""")
    transport.answer("POST /v1/me/mandates", 200)
    m.loadAsks()
    // What's signed is drawn first: KIFF's own lines for that exact body, from its preview, which issues nothing.
    assertEquals(AskFrame.Lines(listOf("Reads your Gmail", "20 calls a day")), m.askFrames.value["ask_1"])
    assertArrayEquals(body.toByteArray(), transport.requestsTo("POST /v1/me/mandates/preview").single().body)
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.approveAsk(m.asks.value.single(), Words.Version.newCard))
    val sent = transport.requestsTo("POST /v1/me/mandates").single()
    assertArrayEquals(body.toByteArray(), sent.body)
    assertEquals("ask_1", sent.headers[Asks.HEADER])
    assertTrue(sent.headers["KIFF-Device-Signature"]!!.startsWith("t="))
    assertTrue(m.asks.value.isEmpty())
    assertNull(m.askError.value)
  }

  /** An act the phone has no screen for is never sent, whatever is pressed. */
  @Test fun anAskThePhoneCantDrawIsNeverSent() = runTest {
    val m = model()
    val pair = ask("ask_2", "https://api.kiff.dev/v1/me/pairings", """{"device":"x"}""")
    transport.answer(asksRead, 200, asksJson(pair))
    m.loadAsks()
    assertNull(m.askAct(m.asks.value.single()))
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
    assertTrue(transport.requestsTo("POST /v1/me/pairings").isEmpty())
  }

  /**
   * The phone signs what it shows: an act it has no frame for yet (extra room, go back, a trial) or one whose frame couldn't be
   * read (KIFF's preview refused) is drawn with Decline only, and Approve sends nothing.
   */
  @Test fun anAskWithNoFrameShownIsNeverSigned() = runTest {
    val m = model()
    val room = ask("ask_1", "https://api.kiff.dev/v1/me/mandates/c_9/extra-room", """{"units":3}""")
    val card = ask("ask_2", "https://api.kiff.dev/v1/me/mandates", """{"agent":"ag_1"}""")
    transport.answer(asksRead, 200, asksJson(room, card))
    transport.answer("POST /v1/me/mandates/preview", 503, """{"error":"try again"}""")
    m.loadAsks()
    assertTrue(m.askFrames.value.isEmpty())
    assertFalse(m.approveAsk(m.asks.value[0], "Extra room"))
    assertFalse(m.approveAsk(m.asks.value[1], Words.Version.newCard))
    assertTrue(transport.requestsTo("POST /v1/me/mandates/c_9/extra-room").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/mandates").isEmpty())
  }

  /** An open phone looks for a computer's ask by itself, every half minute, with nothing pressed: no alert, pull or return. */
  @Test fun anOpenPhoneLooksForAsksByItself() = runTest {
    val m = model()
    val before = transport.requestsTo(asksRead).size
    val looking = launch { m.lookForAsksWhileInFront(30_000) }
    advanceTimeBy(29_000)
    runCurrent()
    assertEquals(before, transport.requestsTo(asksRead).size)
    val card = ask("ask_1", "https://api.kiff.dev/v1/me/mandates", """{"agent":"ag_1"}""")
    transport.answer(asksRead, 200, asksJson(card))
    transport.answer("POST /v1/me/mandates/preview", 200, """{"id":"m_new","lines":["Reads your Gmail"]}""")
    advanceTimeBy(1_500)
    runCurrent()
    assertEquals(before + 1, transport.requestsTo(asksRead).size)
    assertEquals(listOf("ask_1"), m.asks.value.map { it.id })
    transport.answer(asksRead, 200, """{"asks":[]}""")
    advanceTimeBy(30_000)
    runCurrent()
    assertEquals(before + 2, transport.requestsTo(asksRead).size)
    looking.cancel()
  }

  /**
   * A look that finds what the last one found changes nothing the screen draws from, so nothing redraws and a list that was
   * scrolled stays where it was: on Android 204 a read put Needs you back at its top, under a finger reaching for Approve.
   */
  @Test fun aLookThatFindsNothingNewChangesNothingOnScreen() = runTest {
    val m = model()
    val card = ask("ask_1", "https://api.kiff.dev/v1/me/mandates", """{"agent":"ag_1"}""")
    repeat(2) {
      transport.answer(asksRead, 200, asksJson(card))
      transport.answer("POST /v1/me/mandates/preview", 200, """{"id":"m_new","lines":["Reads your Gmail"]}""")
    }
    val looking = launch { m.lookForAsksWhileInFront(30_000) }
    advanceTimeBy(30_500)
    runCurrent()
    val asks = m.asks.value
    val frames = m.askFrames.value
    assertEquals(listOf("ask_1"), asks.map { it.id })
    assertEquals(setOf("ask_1"), frames.keys)
    advanceTimeBy(30_000)
    runCurrent()
    assertTrue("the second look read the asks", transport.requestsTo(asksRead).size >= 2)
    org.junit.Assert.assertSame("the same asks, untouched", asks, m.asks.value)
    org.junit.Assert.assertSame("the same frames, untouched", frames, m.askFrames.value)
    looking.cancel()
  }

  /** A drafted Card's confirm shows the draft read by its id, as the version sheet shows it. */
  @Test fun aConfirmShowsTheDraftItConfirms() = runTest {
    val m = model()
    val confirm = ask("ask_1", "https://api.kiff.dev/v1/me/agent-drafts/dr_7/confirm", """{"version":"v3"}""")
    transport.answer(asksRead, 200, asksJson(confirm))
    transport.answer("GET /v1/me/agent-drafts/dr_7", 200, """{"id":"dr_7","status":"draft","version":"v3","label":"Invoices when a job is done","cards":[{"lines":["Sends invoices from Stripe"]}]}""")
    m.loadAsks()
    val frame = m.askFrames.value["ask_1"] as AskFrame.Draft
    assertEquals(listOf(listOf("Sends invoices from Stripe")), frame.draft.cardLines)
  }

  /**
   * A confirm whose draft KIFF heads by no taf's name (no label: "The taf's Card") is Decline alone, and Approve sends nothing,
   * however whole its Cards are. Read from KIFF's label, never from the title's words.
   */
  @Test fun aConfirmWhoseCardNamesNoTafIsDeclineAlone() = runTest {
    val m = model()
    val confirm = ask("ask_1", "https://api.kiff.dev/v1/me/agent-drafts/dr_7/confirm", """{"version":"v3"}""")
    transport.answer(asksRead, 200, asksJson(confirm))
    transport.answer("GET /v1/me/agent-drafts/dr_7", 200, """{"id":"dr_7","status":"draft","version":"v3","card_title":"The taf's Card","cards":[{"lines":["Sends invoices from Stripe"]}]}""")
    m.loadAsks()
    assertNull(m.askFrames.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts/dr_7/confirm").isEmpty())
    // A label of marks alone names nothing either.
    assertFalse(bot.tafs.app.kiff.AgentDraft(id = "dr_7", label = "\u200B\u202E").namesTaf)
    assertTrue(bot.tafs.app.kiff.AgentDraft(id = "dr_7", label = "Friday document requests").namesTaf)
  }

  /**
   * A taf with no app's confirm, through a computer's ask (vectors/approve-offered.json N1 to N3): drawn when KIFF's draft was read
   * holding no Card, unsigned, at the version the ask names, and Approve sends the stored confirm. Its Cards unread (null or
   * absent), a draft already confirmed, or another version is never drawn, so the phone offers Decline alone.
   */
  @Test fun aConfirmOfATafWithNoAppIsDrawnOnlyWhenItsCardsWereReadAndAreNone() = runTest {
    val m = model()
    fun confirm(id: String, draft: String) = ask(id, "https://api.kiff.dev/v1/me/agent-drafts/$draft/confirm", """{"version":"v7"}""")
    transport.answer(asksRead, 200, asksJson(confirm("ask_1", "dr_1"), confirm("ask_2", "dr_2"), confirm("ask_3", "dr_3"), confirm("ask_4", "dr_4"), confirm("ask_5", "dr_5")))
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, """{"id":"dr_1","agent_id":"email-replies","status":"draft","version":"v7","cards":[]}""")
    transport.answer("GET /v1/me/agent-drafts/dr_2", 200, """{"id":"dr_2","agent_id":"email-replies","status":"draft","version":"v7","cards":null}""")
    transport.answer("GET /v1/me/agent-drafts/dr_3", 200, """{"id":"dr_3","agent_id":"email-replies","status":"draft","version":"v7"}""")
    transport.answer("GET /v1/me/agent-drafts/dr_4", 200, """{"id":"dr_4","agent_id":"email-replies","status":"confirmed","version":"v7","cards":[]}""")
    transport.answer("GET /v1/me/agent-drafts/dr_5", 200, """{"id":"dr_5","agent_id":"email-replies","status":"draft","version":"v6","cards":[]}""")
    m.loadAsks()
    assertTrue(m.askFrames.value["ask_1"] is AskFrame.NoApp)
    // N2 (null), N3 (absent): unread is never none. A confirmed draft, or another version, isn't what's asked.
    listOf("ask_2", "ask_3", "ask_4", "ask_5").forEach { assertNull(it, m.askFrames.value[it]) }
    transport.answer("POST /v1/me/agent-drafts/dr_1/confirm", 200)
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.approveAsk(m.asks.value[0], Words.Approval.NoApp.title))
    val sent = transport.requestsTo("POST /v1/me/agent-drafts/dr_1/confirm").single()
    assertArrayEquals("""{"version":"v7"}""".toByteArray(), sent.body)
    assertEquals("ask_1", sent.headers[Asks.HEADER])
  }

  /**
   * A read of the asks that fails is said (asksUnread), never taken for nothing asked: the list stays as it was read last, and the
   * next read that answers clears it. An empty answer that came is empty, and says so.
   */
  @Test fun aReadOfTheAsksThatFailsIsSaidAndNeverTakenForNothingAsked() = runTest {
    val m = model()
    val card = ask("ask_1", "https://api.kiff.dev/v1/me/mandates", """{"agent":"ag_1"}""")
    transport.answer(asksRead, 200, asksJson(card))
    transport.answer("POST /v1/me/mandates/preview", 200, """{"id":"m_new","lines":["Reads your Gmail"]}""")
    m.loadAsks()
    assertFalse(m.asksUnread.value)
    transport.answer(asksRead, 503, """{"error":"try again"}""")
    m.loadAsks()
    assertTrue(m.asksUnread.value)
    assertEquals(listOf("ask_1"), m.asks.value.map { it.id })
    transport.answer(asksRead, 200, """{"asks":[]}""")
    m.loadAsks()
    assertFalse(m.asksUnread.value)
    assertTrue(m.asks.value.isEmpty())
  }

  /** A version's switch shows its note; a draft its yes doesn't sign comes next, for a yes of its own; with none, its Cards stay. */
  @Test fun aVersionAskShowsItsNoteAndItsCardsOrNoneWhenItKeepsThem() = runTest {
    val m = model()
    val keeps = ask("ask_1", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/3/switch", """{}""")
    val brings = ask("ask_2", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/4/live", """{}""")
    val unread = ask("ask_3", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/5/live", """{}""")
    transport.answer(asksRead, 200, asksJson(keeps, brings, unread))
    transport.answer("GET /v1/tafs/tf_1/versions", 200, """{"versions":[
      {"n":3,"note":"Answers in French","created":"2026-12-12T20:00:00Z"},
      {"n":4,"note":"Adds Stripe","created":"2026-12-12T20:10:00Z","draft":"dr_4"},
      {"n":5,"note":"Adds Slack","created":"2026-12-12T20:20:00Z","draft":"dr_5"}]}""")
    transport.answer("GET /v1/me/agent-drafts/dr_4", 200, """{"id":"dr_4","status":"draft","cards":[{"lines":["Reads Stripe"]}]}""")
    // tafs cloud makes each ready for its yes: the draft it signs, or none where the Cards in force stay.
    transport.answer("POST /v1/tafs/tf_1/versions/3/ready", 200, """{"together":false}""")
    transport.answer("POST /v1/tafs/tf_1/versions/4/ready", 200, """{"together":true,"draft":"dr_4"}""")
    transport.answer("POST /v1/tafs/tf_1/versions/5/ready", 200, """{"together":true,"draft":"dr_5"}""")
    m.loadAsks()
    assertEquals(AskFrame.Version("Answers in French", null), m.askFrames.value["ask_1"])
    val four = m.askFrames.value["ask_2"] as AskFrame.Version
    assertEquals("Adds Stripe", four.note)
    // Going live isn't signed with its draft: none of the Card's lines stand above this yes, and the Card comes next.
    assertTrue(four.cardNext)
    assertNull(four.draft)
    // Its draft wouldn't read: its Cards can't be shown, so it offers Decline only.
    assertNull(m.askFrames.value["ask_3"])
  }

  /** A version with no note and no draft has nothing to draw under its title: no frame, Decline only. */
  @Test fun aVersionWithNothingToShowGetsNoFrame() = runTest {
    val m = model()
    val bare = ask("ask_1", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/6/switch", """{}""")
    transport.answer(asksRead, 200, asksJson(bare))
    transport.answer("GET /v1/tafs/tf_1/versions", 200, """{"versions":[{"n":6,"note":"  ","created":"2026-12-12T20:30:00Z"}]}""")
    transport.answer("POST /v1/tafs/tf_1/versions/6/ready", 200, """{"together":false}""")
    m.loadAsks()
    assertNull(m.askFrames.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
    assertTrue(transport.requestsTo("POST /v1/tafs/tf_1/versions/6/switch").isEmpty())
  }

  /**
   * The phone signs the stored body, so it draws a frame only when the body asks for nothing the frame doesn't show: a confirm
   * naming another version of the draft, or adding `as` or `hold`; a switch with `stop_blocking` or `redraft`; going live with
   * `check`. Each offers Decline only.
   */
  @Test fun aBodyThatAsksForMoreThanTheFrameShowsGetsNoFrame() = runTest {
    val m = model()
    val draft = """{"id":"dr_7","status":"draft","version":"v3","label":"Invoices when a job is done","cards":[{"lines":["Sends invoices from Stripe"]}]}"""
    val asks = listOf(
      ask("later", "https://api.kiff.dev/v1/me/agent-drafts/dr_7/confirm", """{"version":"v4"}"""),
      ask("trial", "https://api.kiff.dev/v1/me/agent-drafts/dr_7/confirm", """{"version":"v3","as":"trial"}"""),
      ask("hold", "https://api.kiff.dev/v1/me/agent-drafts/dr_7/confirm", """{"version":"v3","hold":"h_1"}"""),
      ask("stops", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/3/switch", """{"stop_blocking":true}"""),
      ask("redraft", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/3/switch", """{"redraft":true}"""),
      ask("check", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/3/live", """{"check":{"name":"orders"}}"""),
      ask("plain", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/3/switch", """{"stop_blocking":false}"""),
      ask("same", "https://api.kiff.dev/v1/me/agent-drafts/dr_7/confirm", """{"version":"v3"}"""),
    )
    transport.answer(asksRead, 200, asksJson(*asks.toTypedArray()))
    transport.answer("GET /v1/me/agent-drafts/dr_7", 200, draft)
    transport.answer("GET /v1/tafs/tf_1/versions", 200, """{"versions":[{"n":3,"note":"Answers in French","created":"2026-12-12T20:00:00Z"}]}""")
    transport.answer("POST /v1/tafs/tf_1/versions/3/ready", 200, """{"together":false}""")
    m.loadAsks()
    assertEquals(setOf("plain", "same"), m.askFrames.value.keys)
    // A string "false" isn't JSON false: it asks for something the frame doesn't show.
    assertFalse(Asks.asksNothing(kotlinx.serialization.json.JsonPrimitive("false")))
    assertTrue(Asks.asksNothing(kotlinx.serialization.json.JsonPrimitive(false)))
    for (id in listOf("later", "trial", "hold", "stops", "redraft", "check")) {
      assertFalse(id, m.approveAsk(m.asks.value.first { it.id == id }, "x"))
    }
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts/dr_7/confirm").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/tafs/tf_1/versions/3/switch").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/tafs/tf_1/versions/3/live").isEmpty())
  }

  /**
   * An ask first seen on a Needs you refresh, with no push (the app wasn't running when the computer asked), is read with its
   * frame too: a new Card shows its lines and can be approved, never Decline only for want of a push.
   */
  @Test fun anAskReadOnARefreshIsDrawnWithItsFrame() = runTest {
    val m = model()
    val body = """{"agent":"ag_1"}"""
    val card = ask("ask_1", "https://api.kiff.dev/v1/me/mandates", body)
    transport.answer(asksRead, 200, asksJson(card))
    transport.answer("POST /v1/me/mandates/preview", 200, """{"id":"m_new","lines":["Reads your Gmail"]}""")
    m.refresh()
    assertEquals(listOf("ask_1"), m.asks.value.map { it.id })
    assertEquals(AskFrame.Lines(listOf("Reads your Gmail")), m.askFrames.value["ask_1"])
  }

  @Test fun decliningIsSignedAndReadsAgain() = runTest {
    val m = model()
    val room = ask("ask_1", "https://api.kiff.dev/v1/me/mandates/c_9/extra-room", """{"units":3}""")
    transport.answer(asksRead, 200, asksJson(room))
    transport.answer("POST /v1/me/asks/ask_1/decline", 200)
    m.loadAsks()
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.declineAsk(m.asks.value.single(), Words.Coach.Approval.decline))
    assertTrue(transport.requestsTo("POST /v1/me/asks/ask_1/decline").single().headers["KIFF-Device-Signature"]!!.startsWith("t="))
    assertTrue(m.asks.value.isEmpty())
  }

  /** The phone says who asks, so a computer no phone paired may ask it (KIFF's `says=who_asks`). */
  @Test fun theAsksAreReadSayingWhoAsks() = runTest {
    val m = model()
    transport.answer(asksRead, 200, """{"asks":[]}""")
    m.loadAsks()
    assertTrue(transport.requestsTo(asksRead).last().url.endsWith("/v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed"))
  }

  private fun unpairedJson(room: Ask, since: String = "2026-12-28T09:00:00Z") =
    asksJson(room).replace(""""body_sha256":""", """"unpaired":{"since":"$since"},"body_sha256":""")

  /** "This wasn't me": the decline with `not_me`, signed; KIFF's `signed_out` said as such, or that the computer is still in. */
  @Test fun thisWasntMeDeclinesSignedAndSaysTheComputerIsSignedOut() = runTest {
    val m = model()
    val room = ask("ask_1", "https://api.kiff.dev/v1/me/mandates/c_9/extra-room", """{"units":3}""")
    transport.answer(asksRead, 200, unpairedJson(room))
    transport.answer("POST /v1/me/asks/ask_1/decline", 200, """{"status":"declined","signed_out":true}""")
    m.loadAsks()
    val read = m.asks.value.single()
    assertEquals(Instant.parse("2026-12-28T09:00:00Z"), read.unpaired?.sinceAt)
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.declineAsk(read, Words.Approval.Unpaired.notMe, notMe = true))
    val sent = transport.requestsTo("POST /v1/me/asks/ask_1/decline").single()
    assertEquals("not_me", KiffClient.json.parseToJsonElement(String(sent.body!!)).let { (it as kotlinx.serialization.json.JsonObject)["reason"]!!.toString().trim('"') })
    assertTrue(sent.headers["KIFF-Device-Signature"]!!.startsWith("t="))
    // Said apart from a failure: the decline went through, and the computer is out.
    assertEquals(bot.tafs.app.app.AskOutcome(Words.Approval.Unpaired.declined, stillIn = false), m.askOutcome.value)
    assertEquals(null, m.askError.value)
  }

  @Test fun thisWasntMeThatLeftTheComputerInSaysSo() = runTest {
    val m = model()
    val room = ask("ask_1", "https://api.kiff.dev/v1/me/mandates/c_9/extra-room", """{"units":3}""")
    transport.answer(asksRead, 200, unpairedJson(room))
    transport.answer("POST /v1/me/asks/ask_1/decline", 200, """{"status":"declined"}""")
    m.loadAsks()
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.declineAsk(m.asks.value.single(), Words.Approval.Unpaired.notMe, notMe = true))
    assertEquals(bot.tafs.app.app.AskOutcome(Words.Approval.Unpaired.declinedStillSignedIn, stillIn = true), m.askOutcome.value)
    assertEquals(null, m.askError.value)
  }

  /** The outcome goes once another answer to an ask begins: it never stands beside a later one. */
  @Test fun thisWasntMesOutcomeGoesWithTheNextAnswer() = runTest {
    val m = model()
    val room = ask("ask_1", "https://api.kiff.dev/v1/me/mandates/c_9/extra-room", """{"units":3}""")
    transport.answer(asksRead, 200, unpairedJson(room))
    transport.answer("POST /v1/me/asks/ask_1/decline", 200, """{"status":"declined","signed_out":true}""")
    m.loadAsks()
    val read = m.asks.value.single()
    assertTrue(m.declineAsk(read, Words.Approval.Unpaired.notMe, notMe = true))
    assertTrue(m.askOutcome.value != null)
    m.declineAsk(read, Words.Coach.Approval.decline)
    assertEquals(null, m.askOutcome.value)
  }

  /** A computer this phone paired: "This wasn't me" is never sent for it, and nothing is declined. */
  @Test fun thisWasntMeIsNeverSentForAPairedComputer() = runTest {
    val m = model()
    val room = ask("ask_1", "https://api.kiff.dev/v1/me/mandates/c_9/extra-room", """{"units":3}""")
    transport.answer(asksRead, 200, asksJson(room))
    m.loadAsks()
    assertFalse(m.declineAsk(m.asks.value.single(), Words.Approval.Unpaired.notMe, notMe = true))
    assertTrue(transport.requestsTo("POST /v1/me/asks/ask_1/decline").isEmpty())
  }

  /** A plain Decline sends no reason, as before. */
  @Test fun aPlainDeclineSendsNoReason() = runTest {
    val m = model()
    val room = ask("ask_1", "https://api.kiff.dev/v1/me/mandates/c_9/extra-room", """{"units":3}""")
    transport.answer(asksRead, 200, unpairedJson(room))
    transport.answer("POST /v1/me/asks/ask_1/decline", 200, """{"status":"declined"}""")
    m.loadAsks()
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.declineAsk(m.asks.value.single(), Words.Coach.Approval.decline))
    assertEquals("{}", String(transport.requestsTo("POST /v1/me/asks/ask_1/decline").single().body!!))
  }

  @Test fun eachActIsTitledInTheWordsThePhoneAlreadyShows() {
    val names = mapOf("tf_1" to "Inbox")
    assertEquals(Words.Version.newCard, askTitle(AskAct.NewCard, names::get))
    assertEquals(Words.Version.newCard, askTitle(AskAct.ConfirmDraft("d_1"), names::get))
    assertEquals(Words.NeedsYou.extraRoom, askTitle(AskAct.ExtraRoom("c_9"), names::get))
    assertEquals(Words.Version.Prompt.use(n = "3", taf = "Inbox"), askTitle(AskAct.Switch("tf_1", 3), names::get))
    // A taf this phone doesn't know: drawn as one a phone can't approve.
    assertNull(askTitle(AskAct.Live("tf_unknown", 2), names::get))
  }

  /** KIFF's draft read whole: its own title and the connections it makes, and which of those its lines don't word. */
  @Test fun aDraftReadsItsTitleAndConnectionsAndKnowsAnUnwordedOne() {
    val json = kotlinx.serialization.json.Json { ignoreUnknownKeys = true }
    val worded = json.decodeFromString(bot.tafs.app.kiff.AgentDraft.serializer(), """{"id":"dr_1","card_title":"Morning charges total","connections":[{"app":"demo_shop"}],
      "category_lines":[{"group":"goes_ahead","category":"connection","words":"Connects Demo shop"},{"group":"goes_ahead","category":"read","words":"Reads"}]}""")
    assertEquals("Morning charges total", worded.cardTitle)
    assertEquals(1, worded.connections?.size)
    assertEquals(false, worded.connectsUnworded)
    val noLine = json.decodeFromString(bot.tafs.app.kiff.AgentDraft.serializer(), """{"id":"dr_1","connections":[{"app":"demo_shop"}],
      "category_lines":[{"group":"goes_ahead","category":"read","words":"Reads"}]}""")
    assertEquals(true, noLine.connectsUnworded)
    val noLines = json.decodeFromString(bot.tafs.app.kiff.AgentDraft.serializer(), """{"id":"dr_1","connections":[{"app":"demo_shop"}]}""")
    assertEquals(true, noLines.connectsUnworded)
    val none = json.decodeFromString(bot.tafs.app.kiff.AgentDraft.serializer(), """{"id":"dr_1","category_lines":[{"group":"goes_ahead","category":"read","words":"Reads"}]}""")
    assertEquals(false, none.connectsUnworded)
  }

  // A version's sheet, its Install question and Coach's card give no yes over a draft that connects an app no line of KIFF's
  // names. The case it's for: KIFF served its lines, and this build couldn't read them (a group it doesn't know), so the Cards'
  // own lines are drawn instead, and they don't say what the yes connects.
  @Test fun aYesIsGivenOnlyWhereEachConnectionStandsInKiffsLine() {
    val json = kotlinx.serialization.json.Json { ignoreUnknownKeys = true }
    val card = """"cards":[{"grants":[{"action":"open_page","title":"Open a page"}],"lines":["Open a page: opens pages"]}]"""
    fun draft(body: String) = json.decodeFromString(bot.tafs.app.kiff.AgentDraft.serializer(), """{"id":"dr_1","version":"v1",$card,$body}""")
    val worded = draft(""""connections":[{"app":"site"}],"category_lines":[{"group":"goes_ahead","category":"connection","words":"Connects a site"},{"group":"goes_ahead","category":"read","words":"Reads pages"}]""")
    assertTrue("each connection in KIFF's line: a yes", worded.drawable)
    assertTrue(worded.signable)
    val unread = draft(""""connections":[{"app":"site"}],"category_lines":[{"group":"a_later_group","category":"connection","words":"Connects a site"}]""")
    assertNull("lines this build can't read are none", unread.lines)
    assertTrue("the Cards' own lines still draw", unread.cardLines.flatten().isNotEmpty())
    assertFalse("but they don't say what it connects: no yes on a version's sheet", unread.drawable)
    assertFalse("nor on Coach's card", unread.signable)
    val twoForOne = draft(""""connections":[{"app":"site"},{"app":"mail"}],"category_lines":[{"group":"goes_ahead","category":"connection","words":"Connects a site"}]""")
    assertFalse("two connections, one line: no yes", twoForOne.drawable)
    assertFalse(twoForOne.signable)
    val connectsNothing = draft(""""category_lines":[{"group":"a_later_group","category":"read","words":"Reads"}]""")
    assertTrue("connecting nothing, the Cards' lines are enough, as before", connectsNothing.drawable)
    assertTrue(connectsNothing.signable)
  }

  /** A draft's ask title: KIFF's, cleaned as every served line is; the phone's own words only where KIFF sends none to read. */
  @Test fun aDraftsAskTitleIsKiffsOwn() {
    fun d(t: String?) = bot.tafs.app.kiff.AgentDraft(id = "dr_1", cardTitle = t)
    assertEquals("Morning charges total", bot.tafs.app.views.draftAskTitle(d("Morning charges total")))
    assertEquals(Words.Version.newCard, bot.tafs.app.views.draftAskTitle(d(null)))
    assertEquals(Words.Version.newCard, bot.tafs.app.views.draftAskTitle(d("  ")))
    assertEquals(Words.Version.newCard, bot.tafs.app.views.draftAskTitle(d("\u202E")))
  }
}
