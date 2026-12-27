package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskFrame
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.views.versionAskDrawable
import java.security.MessageDigest
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A computer's ask for a version, on Needs you. Before it's drawn the phone asks tafs cloud, as its own person, to make the version
 * ready for its yes (`POST /v1/tafs/{id}/versions/{n}/ready`), and draws what that says the yes signs: the version's draft, drawn
 * whole; with no draft, the taf's Cards in force as KIFF words them, which the yes leaves as they are; or tafs cloud's words for why
 * it can't be, with Decline alone. Anything it can't draw so is Decline alone and never sent. A yes a server refused takes the
 * Approve away until the request itself is gone; one that never reached a server keeps it.
 */
class VersionAskOnNeedsYouTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-12-27T07:25:00Z")
  private val asksRead = "GET /v1/me/asks"
  private val versionsRead = "GET /v1/tafs/tf_1/versions"
  private val cardsRead = "GET /v1/me/mandates"

  private fun sha(s: String) = MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

  private fun ask(id: String, url: String, body: String = "{}") = Ask(id = id, status = "open", computer = "dev_pc", computerName = "Work PC", method = "POST", url = url, body = body, bodySha256 = sha(body))

  private fun asksJson(vararg asks: Ask) = asks.joinToString(",", """{"asks":[""", "]}") {
    """{"id":"${it.id}","status":"open","computer":"dev_pc","computer_name":"Work PC","method":"POST","url":"${it.url}","body":"${it.body.replace("\"", "\\\"")}","body_sha256":"${it.bodySha256}"}"""
  }

  private suspend fun model(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"tf_1","name":"Weekly report","kiff_agent":"report-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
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

  private val switch1 = "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/1/switch"
  private val live4 = "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/4/live"
  private val versions = """{"versions":[
      {"n":1,"note":"As it was set up","created":"2026-12-26T09:00:00Z"},
      {"n":2,"note":"Its instructions change","created":"2026-12-26T10:00:00Z"},
      {"n":4,"note":"Adds Stripe","created":"2026-12-27T07:00:00Z","draft":"dr_4"}]}"""
  private val drawn = """{"id":"dr_4","status":"draft","cards":[{"lines":["Reads Stripe"]}],"category_lines":[{"group":"goes_ahead","category":"plain","words":"Reads Stripe"}]}"""
  private val inForce = """{"mandates":[{"id":"c1","active":true,"subject":"report-1","lines":["Read in Outlook: goes ahead","It can't send, change or share anything."]},{"id":"c9","active":true,"subject":"other","lines":["Not this taf's"]}]}"""

  /** Reads the asks again, with tafs cloud's `ready` for version [n] answered [status] [ready], and KIFF's draft and Cards as given. */
  private suspend fun loadWith(m: AppModel, n: Int, status: Int, ready: String, vararg asks: Ask, draft: String? = null, cards: String? = null) {
    transport.answer(asksRead, 200, asksJson(*asks))
    transport.answer(versionsRead, 200, versions)
    transport.answer("POST /v1/tafs/tf_1/versions/$n/ready", status, ready)
    if (draft != null) transport.answer("GET /v1/me/agent-drafts/dr_4", 200, draft)
    if (cards != null) transport.answer(cardsRead, 200, cards)
    m.loadAsks()
  }

  /** The 27 December request: going back to version 1, whose Card had ended. tafs cloud says why, and it's Decline alone. */
  @Test fun aVersionThatCantBeMadeReadyIsDeclineAloneWithItsWords() = runTest {
    val m = model()
    loadWith(m, 1, 409, """{"error":"that version's Card has ended","words":"Version 1 can't come back as it was."}""", ask("ask_1", switch1))
    val frame = m.askFrames.value["ask_1"] as AskFrame.Version
    assertEquals("Version 1 can't come back as it was.", frame.refused)
    assertFalse(versionAskDrawable(frame))
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
    assertTrue(transport.requestsTo("POST /v1/tafs/tf_1/versions/1/switch").isEmpty())
  }

  /** A version whose words alone change: no draft, so the Cards in force stay, drawn from KIFF as this taf's, and its yes is sent. */
  @Test fun aWordsOnlyVersionDrawsItsCardsInForceAndIsApproved() = runTest {
    val m = model()
    val words = ask("ask_2", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/2/switch")
    loadWith(m, 2, 200, """{"together":false}""", words, cards = inForce)
    val frame = m.askFrames.value["ask_2"] as AskFrame.Version
    assertNull(frame.draft)
    // This taf's Card alone, in KIFF's words: another holder's isn't among them.
    assertEquals(listOf(listOf("Read in Outlook: goes ahead", "It can't send, change or share anything.")), frame.kept)
    assertTrue(versionAskDrawable(frame))
    transport.answer("POST /v1/tafs/tf_1/versions/2/switch", 200)
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.approveAsk(m.asks.value.single(), "Its instructions change"))
    assertEquals(1, transport.requestsTo("POST /v1/tafs/tf_1/versions/2/switch").size)
  }

  /** A note drawn above a yes reads as KIFF's lines do: a mark that turns text is out, and a note of marks alone is no note. */
  @Test fun aVersionsNoteIsDrawnWithoutMarksThatTurnOrHideText() = runTest {
    val m = model()
    val words = ask("ask_9", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/2/switch")
    transport.answer(asksRead, 200, asksJson(words))
    transport.answer(versionsRead, 200, """{"versions":[{"n":2,"note":"Pays \u202Eyna ot\u202C nothing","created":"2026-12-26T10:00:00Z"}]}""")
    transport.answer("POST /v1/tafs/tf_1/versions/2/ready", 200, """{"together":false}""")
    transport.answer(cardsRead, 200, inForce)
    m.loadAsks()
    assertEquals("Pays yna ot nothing", (m.askFrames.value["ask_9"] as AskFrame.Version).note)
    // Marks alone, and no Card read: nothing to draw, so no frame and Decline alone.
    transport.answer(asksRead, 200, asksJson(words))
    transport.answer(versionsRead, 200, """{"versions":[{"n":2,"note":"\u200B\u2066","created":"2026-12-26T10:00:00Z"}]}""")
    transport.answer("POST /v1/tafs/tf_1/versions/2/ready", 200, """{"together":false}""")
    transport.answer(cardsRead, 503, """{"error":"try again"}""")
    m.loadAsks()
    assertNull(m.askFrames.value["ask_9"])
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
  }

  /** With no draft, Cards in force that KIFF doesn't answer for, or can't be read, draw nothing: Decline alone. */
  @Test fun aWordsOnlyVersionWhoseCardsArentReadIsDeclineAlone() = runTest {
    val m = model()
    val words = ask("ask_3", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/2/switch")
    loadWith(m, 2, 200, """{"together":false}""", words, cards = """{"mandates":[{"id":"c9","active":true,"subject":"other","lines":["Not this taf's"]}]}""")
    assertFalse(versionAskDrawable(m.askFrames.value["ask_3"] as AskFrame.Version))
    transport.answer(asksRead, 200, asksJson(words))
    transport.answer(versionsRead, 200, versions)
    transport.answer("POST /v1/tafs/tf_1/versions/2/ready", 200, """{"together":false}""")
    transport.answer(cardsRead, 503, """{"error":"try again"}""")
    m.loadAsks()
    val unread = m.askFrames.value["ask_3"] as AskFrame.Version
    assertNull(unread.kept)
    assertFalse(versionAskDrawable(unread))
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
    assertTrue(transport.requestsTo("POST /v1/tafs/tf_1/versions/2/switch").isEmpty())
  }

  /** A version whose Card retires another, with none of KIFF's lines to say what goes: nothing drawn says it, so no yes. */
  @Test fun aVersionThatTakesAwayUnsaidIsDeclineAlone() = runTest {
    val m = model()
    val unsaid = """{"id":"dr_4","status":"draft","cards":[{"lines":["Reads Stripe"]}],"retires":[{"id":"c_1"}]}"""
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4"}""", ask("ask_4", live4), draft = unsaid)
    // Refused as it's read (its draft isn't worded), so it has no frame at all: Decline alone.
    assertNull(m.askFrames.value["ask_4"])
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
    // And a frame holding such a draft, however it came, is no yes either.
    val draft = KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(unsaid)
    assertTrue(draft.takesAwayUnsaid)
    assertFalse(versionAskDrawable(AskFrame.Version("Adds Stripe", draft)))
  }

  /** Going live with a draft that isn't signed with it: the version's yes alone, its Card next, approved and sent once. */
  @Test fun aVersionWithItsCardDrawnIsApprovedAndSent() = runTest {
    val m = model()
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4"}""", ask("ask_5", live4), draft = drawn)
    val frame = m.askFrames.value["ask_5"] as AskFrame.Version
    assertTrue(frame.cardNext)
    assertTrue(versionAskDrawable(frame))
    transport.answer("POST /v1/tafs/tf_1/versions/4/live", 200)
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.approveAsk(m.asks.value.single(), "Adds Stripe"))
    assertEquals(1, transport.requestsTo("POST /v1/tafs/tf_1/versions/4/live").size)
  }

  private val switch4 = "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/4/switch"
  private val pair = """{"id":"dr_4","status":"draft","version":"v4","cards":[{"lines":["Reads Stripe"]}],"category_lines":[{"group":"goes_ahead","category":"plain","words":"Reads Stripe"}]}"""
  private fun parts(header: String) = header.split(",").associate { it.substringBefore("=") to it.substringAfter("=") }

  /**
   * Where tafs cloud says one signature takes both, the switch and its draft at that version go under one fingerprint: each half
   * names the other's hash, KIFF's beside the switch, and the confirm hashed is the one tafs cloud writes.
   */
  @Test fun aVersionAndItsCardTogetherTakeOneFingerprint() = runTest {
    val m = model()
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4","version":"v4"}""", ask("ask_14", switch4), draft = pair)
    val frame = m.askFrames.value["ask_14"] as AskFrame.Version
    assertEquals("dr_4", frame.draft?.id)
    assertNotNull(frame.together)
    assertTrue(versionAskDrawable(frame))
    transport.answer("POST /v1/tafs/tf_1/versions/4/switch", 200)
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.approveAsk(m.asks.value.single(), "Adds Stripe"))
    val sent = transport.requestsTo("POST /v1/tafs/tf_1/versions/4/switch").single()
    val own = parts(sent.headers.getValue("KIFF-Device-Signature"))
    val theirs = parts(sent.headers.getValue("KIFF-Confirm-Signature"))
    val at = own.getValue("t")
    assertEquals(at, theirs["t"])
    assertEquals(own.getValue("v3"), theirs["v3"])
    val card = KiffClient.messageHash(KiffClient.requestMessage("t_01", "POST", "/v1/me/agent-drafts/dr_4/confirm", """{"version":"v4","after_with":true}""".toByteArray(), at))
    val act = KiffClient.messageHash(KiffClient.requestMessage("t_01", "POST", "/v1/tafs/tf_1/versions/4/switch", "{}".toByteArray(), at))
    assertEquals("sha256:$card", own["with"])
    assertEquals("sha256:$act", theirs["with"])
    assertEquals("ask_14", sent.headers[bot.tafs.app.kiff.Asks.HEADER])
    // KIFF's confirm goes through tafs cloud alone: nothing is sent to KIFF from the phone.
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts/dr_4/confirm").isEmpty())
  }

  /**
   * Not one signature, or not the draft tafs cloud named at its version: this yes signs the version alone, none of the Card's
   * lines stand above it, and its Card comes next for a yes of its own.
   */
  @Test fun aCardThatIsntSignedWithItsVersionComesNext() = runTest {
    val m = model()
    loadWith(m, 4, 200, """{"together":false,"draft":"dr_4","version":"v4"}""", ask("ask_15", switch4), draft = pair)
    val alone = m.askFrames.value["ask_15"] as AskFrame.Version
    assertTrue(alone.cardNext)
    assertNull(alone.draft)
    assertNull(alone.together)
    assertEquals("Adds Stripe", alone.note)
    assertTrue(versionAskDrawable(alone))
    // Named together, and KIFF serves the draft at another version: not the pair, so the same.
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4","version":"v3"}""", ask("ask_15", switch4), draft = pair)
    val moved = m.askFrames.value["ask_15"] as AskFrame.Version
    assertTrue(moved.cardNext)
    assertNull(moved.together)
    // With nothing to read above it, the version alone is Decline alone.
    assertFalse(versionAskDrawable(AskFrame.Version(null, null, cardNext = true)))
    transport.answer("POST /v1/tafs/tf_1/versions/4/switch", 200)
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.approveAsk(m.asks.value.single(), "Adds Stripe"))
    val sent = transport.requestsTo("POST /v1/tafs/tf_1/versions/4/switch").single()
    assertTrue(sent.headers.getValue("KIFF-Device-Signature").contains(",v1="))
    assertNull(sent.headers["KIFF-Confirm-Signature"])
  }

  /** `ready` that never answered: nothing is known of what the yes signs, so no frame, Decline only. */
  @Test fun aReadyThatWasntReadIsNoFrame() = runTest {
    val m = model()
    transport.answer(asksRead, 200, asksJson(ask("ask_6", live4)))
    transport.answer(versionsRead, 200, versions)
    transport.drop("POST /v1/tafs/tf_1/versions/4/ready")
    m.loadAsks()
    assertNull(m.askFrames.value["ask_6"])
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
  }

  /** A yes the server refused takes the Approve away, and the next read of the same open request doesn't bring it back. */
  @Test fun aYesTheServerRefusedTakesItsApproveAway() = runTest {
    val m = model()
    val asked = ask("ask_7", live4)
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4"}""", asked, draft = drawn)
    transport.answer("POST /v1/tafs/tf_1/versions/4/live", 409, """{"error":"KIFF couldn't prepare a Card for version 4"}""")
    assertFalse(m.approveAsk(m.asks.value.single(), "Adds Stripe"))
    assertNotNull(m.askError.value)
    assertNull(m.askFrames.value["ask_7"])
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4"}""", asked, draft = drawn)
    assertEquals(listOf("ask_7"), m.asks.value.map { it.id })
    assertNull(m.askFrames.value["ask_7"])
    assertFalse(m.approveAsk(m.asks.value.single(), "Adds Stripe"))
    assertEquals(1, transport.requestsTo("POST /v1/tafs/tf_1/versions/4/live").size)
    // Once the request is gone, it's forgotten: a new one with its Card drawn has its yes.
    transport.answer(asksRead, 200, """{"asks":[]}""")
    m.loadAsks()
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4"}""", ask("ask_8", live4), draft = drawn)
    assertTrue(versionAskDrawable(m.askFrames.value["ask_8"] as AskFrame.Version))
  }

  /** A yes that never reached a server (the network dropped) didn't happen: the Approve stays. */
  @Test fun aYesThatNeverReachedAServerKeepsItsApprove() = runTest {
    val m = model()
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4"}""", ask("ask_9", live4), draft = drawn)
    transport.drop("POST /v1/tafs/tf_1/versions/4/live")
    assertFalse(m.approveAsk(m.asks.value.single(), "Adds Stripe"))
    assertNotNull(m.askFrames.value["ask_9"])
  }

  /**
   * An answer a server took takes its request off Needs you at once, before anything is read again: the read after it may fail, or
   * still list it, and neither brings its card back with an Approve under it. Once a read leaves it out, it's forgotten.
   */
  @Test fun anAnsweredRequestLeavesAtOnceEvenWhenTheNextReadFails() = runTest {
    val m = model()
    val asked = ask("ask_10", live4)
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4"}""", asked, draft = drawn)
    transport.answer("POST /v1/tafs/tf_1/versions/4/live", 200)
    transport.answer(asksRead, 500, """{"error":"down"}""")
    assertTrue(m.approveAsk(m.asks.value.single(), "Adds Stripe"))
    assertTrue("gone at once, though the read after it failed", m.asks.value.isEmpty())
    assertNull(m.askFrames.value["ask_10"])
    // KIFF still lists it a moment longer: it stays off, and nothing is sent again.
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4"}""", asked, draft = drawn)
    assertTrue(m.asks.value.isEmpty())
    assertEquals(1, transport.requestsTo("POST /v1/tafs/tf_1/versions/4/live").size)
    // A read that leaves it out forgets it.
    transport.answer(asksRead, 200, """{"asks":[]}""")
    m.loadAsks()
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4"}""", asked, draft = drawn)
    assertEquals(listOf("ask_10"), m.asks.value.map { it.id })
  }

  /** A Decline a server took leaves the same way. One that didn't go through leaves the request where it was. */
  @Test fun aDeclineLeavesAtOnceAndOneThatFailedStays() = runTest {
    val m = model()
    val asked = ask("ask_11", live4)
    loadWith(m, 4, 200, """{"together":true,"draft":"dr_4"}""", asked, draft = drawn)
    transport.answer("POST /v1/me/asks/ask_11/decline", 500, """{"error":"down"}""")
    assertFalse(m.declineAsk(m.asks.value.single(), "Decline"))
    assertEquals(listOf("ask_11"), m.asks.value.map { it.id })
    transport.answer("POST /v1/me/asks/ask_11/decline", 200)
    transport.answer(asksRead, 500, """{"error":"down"}""")
    assertTrue(m.declineAsk(m.asks.value.single(), "Decline"))
    assertTrue(m.asks.value.isEmpty())
    assertNull(m.askFrames.value["ask_11"])
  }

  /**
   * The Cards a yes leaves in force are every one KIFF holds for the taf's agent, from KIFF's own list, and not only those the
   * phone's list of the taf names; one of them with no lines in KIFF draws nothing, so there's no yes.
   */
  @Test fun theCardsInForceAreAllKiffHoldsForTheAgent() = runTest {
    val m = model()
    val words = ask("ask_12", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/2/switch")
    val two = """{"mandates":[{"id":"c1","active":true,"subject":"report-1","lines":["Read in Outlook: goes ahead"]},""" +
      """{"id":"c7","active":true,"subjects":["report-1","other"],"lines":["Send one reply a day: asks you first"]},{"id":"c9","active":true,"subject":"other","lines":["Not this taf's"]}]}"""
    loadWith(m, 2, 200, """{"together":false}""", words, cards = two)
    assertEquals(listOf(listOf("Read in Outlook: goes ahead"), listOf("Send one reply a day: asks you first")), (m.askFrames.value["ask_12"] as AskFrame.Version).kept)
    val bare = """{"mandates":[{"id":"c1","active":true,"subject":"report-1","lines":["Read in Outlook: goes ahead"]},{"id":"c7","active":true,"subject":"report-1","lines":[]}]}"""
    loadWith(m, 2, 200, """{"together":false}""", words, cards = bare)
    assertFalse(versionAskDrawable(m.askFrames.value["ask_12"] as AskFrame.Version))
  }

  /**
   * What stays is what KIFF says is in force: a Card of the taf's that ended by its date, never revoked, isn't drawn as what stays,
   * and neither is one KIFF says nothing of.
   */
  @Test fun aCardThatEndedIsntDrawnAsWhatStays() = runTest {
    val m = model()
    val words = ask("ask_14", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/2/switch")
    val ended = """{"mandates":[{"id":"c1","active":true,"subject":"report-1","lines":["Read in Outlook: goes ahead"]},""" +
      """{"id":"c4","active":false,"subject":"report-1","lines":["Buys by itself up to 100 euros a week"]},""" +
      """{"id":"c5","subject":"report-1","lines":["Sends one reply a day by itself"]}]}"""
    loadWith(m, 2, 200, """{"together":false}""", words, cards = ended)
    assertEquals(listOf(listOf("Read in Outlook: goes ahead")), (m.askFrames.value["ask_14"] as AskFrame.Version).kept)
  }

  /** Only a 409 with tafs cloud's words is its "can't be made ready"; any other failure is no frame, Decline alone, asked again later. */
  @Test fun aReadyThatFailedOtherwiseDrawsNoWords() = runTest {
    val m = model()
    loadWith(m, 1, 500, """{"error":"down","words":"Something went wrong."}""", ask("ask_13", switch1))
    assertNull(m.askFrames.value["ask_13"])
    loadWith(m, 1, 409, """{"error":"that version is live already"}""", ask("ask_13", switch1))
    assertNull(m.askFrames.value["ask_13"])
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
  }
}
