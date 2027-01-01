package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskAct
import bot.tafs.app.kiff.AskFrame
import bot.tafs.app.kiff.Asks
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.VendorSignIn
import bot.tafs.app.model.Words
import java.security.MessageDigest
import java.time.Instant
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A computer asks this phone to approve a connection at planque (`POST /v1/accounts/{tenant}/grants/{id}/approve`), as the iPhone
 * does it: drawn from this phone's own read of planque, in planque's words, only when its own approve body is the ask's byte for
 * byte; approved through the connection's own approval, the approval key signing that one request behind its fingerprint, naming
 * the ask, and never inside an approval window.
 */
class PlanqueAskTest {
  private class FakeSignIn(val back: String) : VendorSignIn {
    override suspend fun signIn(url: String): String = back
  }
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val kiff = KiffClient(transport)
  private val t0 = Instant.parse("2026-12-18T14:00:00Z")
  private val grants = "GET /v1/accounts/t_01/grants"
  private val approve = "POST /v1/accounts/t_01/grants/g1/approve"
  private val confirm = "POST /v1/accounts/t_01/grants/g1/confirm"
  private val request = """{"server":"https://gmail.mcp.example","agent":"mail-1","tools":[{"tool":"read_message","read_only":true}]}"""

  private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
  private fun digestOf(json: String) = hex(MessageDigest.getInstance("SHA-256").digest(Jcs.canonical(json).toByteArray()))
  private fun grant(status: String) =
    """{"id":"g1","status":"$status","vendor":"Gmail","text":"Connect Gmail, to read your messages.","digest":"${digestOf(request)}","request":$request}"""

  private fun ask(body: String, url: String = "https://planque.kiff.dev/v1/accounts/t_01/grants/g1/approve") =
    Ask(id = "ask_1", status = "open", computer = "dev_mac", computerName = "Work Mac", method = "POST", url = url, body = body,
      bodySha256 = hex(MessageDigest.getInstance("SHA-256").digest(body.toByteArray())))

  private fun asksJson(a: Ask) =
    """{"asks":[{"id":"${a.id}","status":"open","computer":"dev_mac","computer_name":"Work Mac","method":"POST","url":"${a.url}",""" +
      """"body":"${a.body.replace("\"", "\\\"")}","body_sha256":"${a.bodySha256}"}]}"""

  private val ownBody = """{"digest":"${digestOf(request)}"}"""

  /** The model after a start; [refreshed] adds a refresh of its own after the one the restore runs (a start is the restore alone). */
  private suspend fun model(status: String = "pending", refreshed: Boolean = true): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer(grants, 200, """{"grants":[${grant(status)}]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return AppModel(
      null, signer, kiff, TafsCloud(transport), secrets, clock = { t0 }, sampleReplyDelayMs = 0,
      planque = PlanqueClient(transport), vendorSignIn = FakeSignIn("tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"),
      openedFiles = java.nio.file.Files.createTempDirectory("opened").toFile(),
    ).also {
      it.restore()
      if (refreshed) it.refresh()
    }
  }

  @Test fun aConnectionAskIsDrawnFromThisPhonesOwnReadAndSignedByTheApprovalKeyNamingTheAsk() = runTest {
    val asked = ask(ownBody)
    transport.answer("GET /v1/me/asks", 200, asksJson(asked))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("connected"))
    val m = model()
    m.loadAsks()
    assertEquals(AskAct.PlanqueGrant("t_01", "g1"), m.askAct(m.asks.value.single()))
    val frame = m.askFrames.value["ask_1"] as AskFrame.Grant
    assertEquals("planque's own words, from this phone's read", "Connect Gmail, to read your messages.", frame.grant.text)
    transport.answer("GET /v1/me/asks", 200, """{"asks":[]}""")
    // The grant is still pending when Approve reads it again: that read is what's approved.
    val approved = m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle)
    assertTrue("askError: ${m.askError.value}", approved)
    val sent = transport.requestsTo(approve).single()
    assertArrayEquals("the ask's own bytes", ownBody.toByteArray(), sent.body)
    assertEquals("ask_1", sent.headers[Asks.HEADER])
    val signature = sent.headers["Planque-Device-Signature"]!!
    assertTrue("signed by the approval key, never a window's tap: $signature", signature.contains(",v1=") && !signature.contains(",w="))
    assertTrue("no window is opened for an asked approve", transport.requestsTo("POST /v1/me/window").isEmpty())
    assertEquals("one fingerprint", 1, auth.fingerprints.size)
    assertNull(m.askError.value)
  }

  private val freshUrl = "https://planque.kiff.dev/v1/accounts/t_01/grants/g1/connect-fresh"
  private val connectFresh = "POST /v1/accounts/t_01/grants/g1/connect-fresh"
  private val alone = "GET /v1/accounts/t_01/grants/g1"
  private val moves = listOf(bot.tafs.app.kiff.FreshMove("g1", "Mail"), bot.tafs.app.kiff.FreshMove("g2", ""))
  private val movesJson = """[{"id":"g1","taf":"Mail"},{"id":"g2","taf":""}]"""
  private fun freshBody(sha: String) = """{"digest":"${digestOf(request)}","with_sha256":"$sha"}"""

  /**
   * A computer's ask for a new sign-in (`connect-fresh`): this phone reads the grant alone for the list it brings back, draws the
   * ask only where its own hash of that list is the ask's, and signs planque's connect-fresh with that hash, naming the ask. Fails
   * when the phone signs the ask's hash in place of its own, or draws a list it didn't hash (plants in the PR).
   */
  @Test fun aNewSignInsAskIsDrawnWithTheListItBringsBackAndSignedOverThisPhonesOwnHash() = runTest {
    val sha = bot.tafs.app.kiff.FreshMoves.sha256(moves)
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(freshBody(sha), freshUrl)))
    transport.answer(alone, 200, grant("needs_reconnect").dropLast(1) + ""","fresh_moves":$movesJson}""")
    transport.answer(connectFresh, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("connected"))
    val m = model(status = "needs_reconnect")
    m.loadAsks()
    assertEquals(AskAct.PlanqueGrant("t_01", "g1", fresh = true), m.askAct(m.asks.value.single()))
    val frame = m.askFrames.value["ask_1"] as AskFrame.Grant
    assertEquals("the list as this phone read it, in planque's order", moves, frame.freshMoves)
    transport.answer("GET /v1/me/asks", 200, """{"asks":[]}""")
    assertTrue("askError: ${m.askError.value}", m.approveAsk(m.asks.value.single(), Words.Connect.signInAgain))
    val sent = transport.requestsTo(connectFresh).single()
    assertArrayEquals("the ask's own bytes, this phone's hash in them", freshBody(sha).toByteArray(), sent.body)
    assertEquals("ask_1", sent.headers[Asks.HEADER])
    assertTrue("never an approve", transport.requestsTo(approve).isEmpty())
    assertEquals(1, transport.requestsTo(confirm).size)
  }

  /** The list planque gives this phone isn't the one the computer hashed: the ask isn't drawn, and its tap sends nothing. */
  @Test fun aNewSignInsAskOverAnotherListIsNotDrawn() = runTest {
    val other = bot.tafs.app.kiff.FreshMoves.sha256(listOf(bot.tafs.app.kiff.FreshMove("g1", "Mail")))
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(freshBody(other), freshUrl)))
    transport.answer(alone, 200, grant("needs_reconnect").dropLast(1) + ""","fresh_moves":$movesJson}""")
    val m = model(status = "needs_reconnect")
    m.loadAsks()
    assertFalse(m.askFrames.value["ask_1"] is AskFrame.Grant)
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.signInAgain))
    assertTrue(transport.requestsTo(connectFresh).isEmpty())
  }

  /**
   * The list can't be read here: the ask isn't drawn, never drawn over a list nobody saw. The ask carries the hash of an empty
   * list, so a list that couldn't be read, taken as empty, would match it: only the read's own failure keeps it from drawing.
   */
  @Test fun aNewSignInsAskWhoseListCantBeReadIsNotDrawn() = runTest {
    val sha = bot.tafs.app.kiff.FreshMoves.sha256(emptyList())
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(freshBody(sha), freshUrl)))
    transport.answer(alone, 503, """{"error":"unavailable"}""")
    val m = model(status = "needs_reconnect")
    m.loadAsks()
    assertFalse(m.askFrames.value["ask_1"] is AskFrame.Grant)
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.signInAgain))
    assertTrue(transport.requestsTo(connectFresh).isEmpty())
  }

  private val landedUrl = "https://planque.kiff.dev/v1/accounts/t_01/grants/g1/connect-landed"
  private val connectLanded = "POST /v1/accounts/t_01/grants/g1/connect-landed"
  private val landedMoves = listOf(bot.tafs.app.kiff.FreshMove("g1", "Mail"))
  private val landedSha = bot.tafs.app.kiff.LandedAccount.sha256("acct_1Synthetic0A", "test", landedMoves)
  private fun landedBody(sha: String) = """{"digest":"${digestOf(request)}","landed_sha256":"$sha"}"""
  private fun landedGrant(sha: String = landedSha, until: String = "2026-12-18T15:00:00Z") = grant("signed_in").dropLast(1) +
    ""","fresh_landed":{"account_name":"Demo Shop","vendor_account":"acct_1Synthetic0A","mode":"test",""" +
    """"list":[{"id":"g1","taf":"Mail"}],"landed_sha256":"$sha","until":"$until"}}"""

  /**
   * A computer's ask for the yes over the account a new sign-in landed on (`connect-landed`): this phone reads the grant alone, draws
   * the account from that read (the ask carries hashes only, and the account's name is in planque's answer alone), and signs
   * planque's connect-landed with its own hash of what it drew, naming the ask, behind the approval key and never a window. Fails
   * when the route is dropped, or the phone signs the ask's hash in place of its own (plants in the PR).
   */
  @Test fun aLandedAccountsAskIsDrawnFromThisPhonesOwnReadAndSignedOverItsOwnHash() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(landedBody(landedSha), landedUrl)))
    transport.answer(alone, 200, landedGrant())
    transport.answer(connectLanded, 200, """{"status":"connected"}""")
    val m = model(status = "signed_in")
    m.loadAsks()
    assertEquals(AskAct.PlanqueGrant("t_01", "g1", landed = true), m.askAct(m.asks.value.single()))
    val frame = m.askFrames.value["ask_1"] as AskFrame.Grant
    assertEquals("the account from this phone's own read", "Demo Shop", frame.landed?.accountName)
    assertEquals(landedMoves, frame.landed?.list)
    assertNull(m.askWhy.value["ask_1"])
    transport.answer("GET /v1/me/asks", 200, """{"asks":[]}""")
    assertTrue("askError: ${m.askError.value}", m.approveAsk(m.asks.value.single(), Words.Connect.landedYes))
    val sent = transport.requestsTo(connectLanded).single()
    assertArrayEquals("the ask's own bytes, this phone's hash in them", landedBody(landedSha).toByteArray(), sent.body)
    assertEquals("ask_1", sent.headers[Asks.HEADER])
    val signature = sent.headers["Planque-Device-Signature"]!!
    assertTrue("signed by the approval key, never a window's tap: $signature", signature.contains(",v1=") && !signature.contains(",w="))
    assertTrue("never an approve or a new sign-in", transport.requestsTo(approve).isEmpty() && transport.requestsTo(connectFresh).isEmpty())
    assertEquals("one fingerprint", 1, auth.fingerprints.size)
  }

  /**
   * What the computer hashed isn't what this phone reads: no frame, so no Approve, the card says it changed in the shared words,
   * and a tap sends nothing. Fails when the body check is dropped (plant: the ask drawn whatever its bytes).
   */
  @Test fun aLandedAsksHashThatIsntThisPhonesIsNotDrawnAndSaysItChanged() = runTest {
    val other = bot.tafs.app.kiff.LandedAccount.sha256("acct_2Other0B", "test", landedMoves)
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(landedBody(other), landedUrl)))
    transport.answer(alone, 200, landedGrant())
    val m = model(status = "signed_in")
    m.loadAsks()
    assertFalse(m.askFrames.value["ask_1"] is AskFrame.Grant)
    assertEquals(Words.Connect.landedChanged, m.askWhy.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.landedYes))
    assertTrue(transport.requestsTo(connectLanded).isEmpty())
  }

  /** planque's own hash isn't the one this phone works out of what it would draw: no frame, said to have changed, nothing sent. */
  @Test fun aLandedAskWhosePlanqueHashIsntThisPhonesIsNotDrawn() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(landedBody(landedSha), landedUrl)))
    transport.answer(alone, 200, landedGrant(sha = "0".repeat(64)))
    val m = model(status = "signed_in")
    m.loadAsks()
    assertFalse(m.askFrames.value["ask_1"] is AskFrame.Grant)
    assertEquals(Words.Connect.landedChanged, m.askWhy.value["ask_1"])
    assertTrue(transport.requestsTo(connectLanded).isEmpty())
  }

  /** The sign-in can't be read here: no frame, and the card says it couldn't be checked, never that there's nothing to approve. */
  @Test fun aLandedAskWhoseAccountCantBeReadSaysSo() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(landedBody(landedSha), landedUrl)))
    transport.answer(alone, 503, """{"error":"unavailable"}""")
    val m = model(status = "signed_in")
    m.loadAsks()
    assertFalse(m.askFrames.value["ask_1"] is AskFrame.Grant)
    assertEquals(Words.Approval.digestUnchecked, m.askWhy.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.landedYes))
    assertTrue(transport.requestsTo(connectLanded).isEmpty())
  }

  /** It waited past planque's end for it: no frame, and the card says it waited too long. */
  @Test fun aLandedAskPastItsTimeSaysSo() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(landedBody(landedSha), landedUrl)))
    transport.answer(alone, 200, landedGrant(until = "2026-12-18T13:59:00Z"))
    val m = model(status = "signed_in")
    m.loadAsks()
    assertFalse(m.askFrames.value["ask_1"] is AskFrame.Grant)
    assertEquals(Words.Connect.landedExpired, m.askWhy.value["ask_1"])
    assertTrue(transport.requestsTo(connectLanded).isEmpty())
  }

  /** One grant, one yes: the same body asked on another grant's route isn't drawn, and nothing is sent to either. */
  @Test fun aLandedAskForOneGrantIsNeverDrawnOnAnother() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(landedBody(landedSha), "https://planque.kiff.dev/v1/accounts/t_01/grants/g2/connect-landed")))
    transport.answer(alone, 200, landedGrant())
    val m = model(status = "signed_in")
    m.loadAsks()
    assertFalse(m.askFrames.value["ask_1"] is AskFrame.Grant)
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.landedYes))
    assertTrue(transport.requestsTo(connectLanded).isEmpty())
    assertTrue(transport.requestsTo("POST /v1/accounts/t_01/grants/g2/connect-landed").isEmpty())
  }

  /**
   * The body a profile grant's ask carries: its digest and its profile's own hash alone, never KIFF's words (a computer can't know
   * them in the phone's language). A grant in the owner's own Chrome gives none: its approve carries this phone's sites signature.
   * Fails when a profile is left out of asks again, or words go into one (plant: `askedApproveBody` with `words_sha256`).
   */
  @Test fun aProfileGrantsAskCarriesItsHashAloneAndAnOwnChromeGrantNone() {
    val profiled = """{"server":"https://shop.mcp.example","agent":"shop-1","tools":[],"profile":{"kind":"shop","pay":{"max":5000}}}"""
    val g = KiffClient.json.decodeFromString(bot.tafs.app.kiff.Grant.serializer(),
      """{"id":"g2","status":"pending","vendor":"Shop","text":"Connect Shop.","digest":"${digestOf(profiled)}","request":$profiled}""")
    val profileHash = bot.tafs.app.kiff.ProfileWords.digest(KiffClient.json.parseToJsonElement("""{"kind":"shop","pay":{"max":5000}}"""))
    assertEquals("""{"digest":"${digestOf(profiled)}","kiff_profile":{"profile_sha256":"$profileHash"}}""", String(PlanqueClient.askedApproveBody(g)!!))
    assertTrue(Asks.grantApproveAskable(String(PlanqueClient.askedApproveBody(g)!!)))
    val chrome = """{"server":"https://gmail.mcp.example","agent":"mail-1","tools":[],"browser":{"driver":"extension","chrome":"chr_1","sites":["shop.example"]}}"""
    val c = KiffClient.json.decodeFromString(bot.tafs.app.kiff.Grant.serializer(),
      """{"id":"g3","status":"pending","vendor":"Mail","text":"Connect Mail.","digest":"${digestOf(chrome)}","request":$chrome}""")
    assertNull(PlanqueClient.askedApproveBody(c))
  }

  /**
   * What's approved is planque's grant as Approve reads it again, not as it was drawn: drawn while pending, answered elsewhere
   * before the tap (approved), the tap sends nothing and asks for no fingerprint, and says it can't be approved here. Fails when the
   * tap signs what was drawn (plant: drop the re-read's `askedOut`).
   */
  @Test fun anAskWhoseGrantMovedBeforeTheTapSendsNothing() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(ownBody)))
    val m = model()
    m.loadAsks()
    assertTrue(m.askFrames.value["ask_1"] is AskFrame.Grant)
    // Answered on another device meanwhile: planque now says approved.
    transport.answer(grants, 200, """{"grants":[${grant("approved")}]}""")
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue("no fingerprint", auth.fingerprints.isEmpty())
    assertEquals("it can't be approved here, never \"read it again\"", Words.Approval.askCantApproveHere, m.askError.value)
  }

  /**
   * The case the pending check is for: drawn pending, connected by the tap, with Setup's reads asked of it again. Approve takes
   * no other step: nothing goes to approve or confirm, no fingerprint is asked, and it says it can't be approved here. Fails when
   * the tap goes on into the connected path (plant: drop the check that the grant read at the tap is still pending).
   */
  @Test fun anAskWhoseGrantConnectedBeforeTheTapTakesNoOtherStep() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(ownBody)))
    val m = model()
    m.loadAsks()
    assertTrue(m.askFrames.value["ask_1"] is AskFrame.Grant)
    // Connected meanwhile, with Setup's reads asked of it again.
    val connected = grant("connected").dropLast(1) + ""","setup_reads_ask":{"tools":["list_charges"],"digest":"${"a".repeat(64)}"}}"""
    transport.answer(grants, 200, """{"grants":[$connected]}""")
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(transport.requestsTo(confirm).isEmpty())
    assertTrue("no fingerprint", auth.fingerprints.isEmpty())
    assertEquals(Words.Approval.askCantApproveHere, m.askError.value)
  }

  private fun resource(name: String) = javaClass.classLoader!!.getResource("profile/$name.json")!!.readText()
  private val stripeProfile by lazy { resource("stripe-refunds") }
  private val profiledRequest by lazy { request.dropLast(1) + ""","profile":""" + stripeProfile + "}" }
  private fun profiledGrant() =
    """{"id":"g1","status":"pending","vendor":"Stripe","text":"Connect Stripe: refund a payment.","digest":"${digestOf(profiledRequest)}","request":$profiledRequest}"""
  private fun profiledAskBody() =
    """{"digest":"${digestOf(profiledRequest)}","kiff_profile":{"profile_sha256":"${bot.tafs.app.kiff.ProfileWords.digest(KiffClient.json.parseToJsonElement(stripeProfile))}"}}"""

  /**
   * A profile grant end to end: the ask names the profile's hash alone; the phone draws KIFF's words for it from its own read, and
   * signs its own full approve, the digest and `kiff_profile` with KIFF's hashes for those words, naming the ask. Fails when the
   * signed body leaves the words out or takes the ask's (plant: `approveAsked` with `askedApproveBody`'s bytes).
   */
  @Test fun aProfileGrantsAskIsDrawnWithKiffsWordsAndSignedWithThem() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(profiledAskBody())))
    transport.answer("POST /v1/profiles/words", 200, resource("stripe-refunds.expected"))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, profiledGrant().replace("\"pending\"", "\"connected\""))
    val m = model()
    transport.answer(grants, 200, """{"grants":[${profiledGrant()}]}""")
    m.refreshConnections()
    m.loadAsks()
    val frame = m.askFrames.value["ask_1"] as AskFrame.Grant
    assertTrue("KIFF's words drawn in the frame", frame.words?.lines?.isNotEmpty() == true)
    transport.answer("GET /v1/me/asks", 200, """{"asks":[]}""")
    assertTrue("askError: ${m.askError.value}", m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    val sent = transport.requestsTo(approve).single()
    val body = KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject
    assertEquals(digestOf(profiledRequest), body.getValue("digest").jsonPrimitive.content)
    assertEquals(frame.words!!.approval(), body.getValue("kiff_profile"))
    assertEquals("its own JCS bytes", Jcs.canonical(String(sent.body!!)), String(sent.body!!))
    assertEquals("ask_1", sent.headers[Asks.HEADER])
  }

  /** KIFF's words for the profile unread (KIFF answers 500): no frame, Decline only, nothing sent and no fingerprint. */
  @Test fun aProfileGrantsAskWithKiffsWordsUnreadGetsNoFrameAndSendsNothing() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(profiledAskBody())))
    transport.answer("POST /v1/profiles/words", 500, """{"error":"internal"}""")
    val m = model()
    transport.answer(grants, 200, """{"grants":[${profiledGrant()}]}""")
    m.refreshConnections()
    m.loadAsks()
    assertNull(m.askFrames.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(auth.fingerprints.isEmpty())
  }

  /** The ask's body isn't this phone's own approve body (another digest): no frame, Decline only, and nothing is ever sent. */
  @Test fun anAskWhoseBodyIsntThisPhonesOwnGetsNoFrameAndSendsNothing() = runTest {
    val other = ask("""{"digest":"${"0".repeat(64)}"}""")
    transport.answer("GET /v1/me/asks", 200, asksJson(other))
    val m = model()
    m.loadAsks()
    assertEquals(AskAct.PlanqueGrant("t_01", "g1"), m.askAct(m.asks.value.single()))
    assertNull(m.askFrames.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(auth.fingerprints.isEmpty())
  }

  /** A connection someone already answered (connected here) isn't drawn from a computer's ask. */
  @Test fun aConnectionNoLongerPendingGetsNoFrame() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(ownBody)))
    val m = model(status = "connected")
    m.loadAsks()
    assertNull(m.askFrames.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertTrue(transport.requestsTo(approve).isEmpty())
  }

  /**
   * Where a person starts: the app opens with the ask already there, and the restore's one refresh is all that runs. Its read of
   * the asks starts before planque has been read, so a connection asked for is drawn only because planque is read first, then
   * asked whether it's ready. Fails when the frame asks about planque before reading it (plant: the `planqueReady` check above
   * `refreshConnections()`), and when a second refresh is let in (`refreshed`), which hid that.
   */
  @Test fun aConnectionAskThereAtTheAppsStartIsDrawnByItsFirstRead() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(ownBody)))
    val m = model(refreshed = false)
    assertEquals("drawn by the start's own read, with nothing read again", "Connect Gmail, to read your messages.",
      (m.askFrames.value["ask_1"] as AskFrame.Grant).grant.text)
  }

  /** A grant whose digest covers its words in [lang] (`digest_v` 2), as planque writes it for a reader of that language. */
  private fun grantIn(lang: String, text: String, status: String = "pending"): Pair<String, String> {
    val covered = """{"lang":"$lang","request":$request,"text":"$text"}"""
    val digest = digestOf(covered)
    return digest to """{"id":"g1","status":"$status","vendor":"Gmail","text":"$text","lang":"$lang","digest_v":2,"digest":"$digest","request":$request}"""
  }

  /**
   * A computer that read planque in French asks this phone, in German, to approve: the list this phone reads is in German, with
   * another digest. The ask is drawn from planque's words for its own digest, in French, said to be in French, and the yes reads
   * that same grant again and signs the ask's own bytes. Fails when the frame is drawn from the list (plant: `planqueGrantAsked`
   * back to `_state.value.grants`), and when the yes reads the list (plant: `connect`'s `ask != null` branch taken out): drawn,
   * then refused at the yes, which is what happened between Linux in French and Android in German.
   */
  @Test fun anAskInAnotherLanguageIsDrawnAndSignedInTheWordsOfItsDigest() = runTest {
    val (_, german) = grantIn("de", "Gmail verbinden, um deine Nachrichten zu lesen.")
    val (fr, french) = grantIn("fr", "Connecter Gmail, pour lire vos messages.")
    val asked = ask("""{"digest":"$fr"}""")
    transport.answer("GET /v1/me/asks", 200, asksJson(asked))
    transport.answer("$grants?grant=g1&digest=$fr", 200, """{"grants":[$french]}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("connected"))
    val m = model()
    transport.answer(grants, 200, """{"grants":[$german]}""")
    m.loadAsks()
    val frame = m.askFrames.value["ask_1"] as AskFrame.Grant
    assertEquals("the words of the ask's digest, never the list's", "Connecter Gmail, pour lire vos messages.", frame.grant.text)
    assertEquals("fr", frame.grant.wordsLang)
    assertTrue(m.askUnchecked.value.isEmpty())
    transport.answer("GET /v1/me/asks", 200, """{"asks":[]}""")
    val approved = m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle)
    assertTrue("askError: ${m.askError.value}", approved)
    assertArrayEquals("the ask's own bytes", asked.body.toByteArray(), transport.requestsTo(approve).single().body)
    val byDigest = transport.requestsTo(grants).filter { java.net.URI.create(it.url).rawQuery == "grant=g1&digest=$fr" }
    assertTrue("drawn and approved by the ask's digest: ${byDigest.size}", byDigest.size >= 2)
  }

  /** A digest planque refuses (404 `digest_not_this`): no frame, the card says it couldn't be checked, and nothing is sent. */
  @Test fun aDigestPlanqueRefusesGetsNoFrameAndSaysItCouldntBeChecked() = runTest {
    val other = "1".repeat(64)
    transport.answer("GET /v1/me/asks", 200, asksJson(ask("""{"digest":"$other"}""")))
    transport.answer("$grants?grant=g1&digest=$other", 404, """{"error":"no such digest","code":"digest_not_this"}""")
    val m = model()
    m.loadAsks()
    assertNull(m.askFrames.value["ask_1"])
    assertEquals(setOf("ask_1"), m.askUnchecked.value)
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(auth.fingerprints.isEmpty())
  }

  /** planque's words for the digest don't hash to it here: never drawn, said to be unchecked, nothing sent. */
  @Test fun wordsThatDontHashToTheAsksDigestAreNeverDrawn() = runTest {
    val (fr, french) = grantIn("fr", "Connecter Gmail, pour lire vos messages.")
    transport.answer("GET /v1/me/asks", 200, asksJson(ask("""{"digest":"$fr"}""")))
    transport.answer("$grants?grant=g1&digest=$fr", 200, """{"grants":[${french.replace("pour lire vos messages", "pour tout faire")}]}""")
    val m = model()
    m.loadAsks()
    assertNull(m.askFrames.value["ask_1"])
    assertEquals(setOf("ask_1"), m.askUnchecked.value)
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertTrue(transport.requestsTo(approve).isEmpty())
  }

  /** Another account's grant, named in the ask's path, is never drawn on this one. */
  @Test fun anotherAccountsGrantGetsNoFrame() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(ownBody, "https://planque.kiff.dev/v1/accounts/t_02/grants/g1/approve")))
    val m = model()
    m.loadAsks()
    assertNull(m.askFrames.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertTrue(transport.requestsTo("POST /v1/accounts/t_02/grants/g1/approve").isEmpty())
  }

  /**
   * planque's shared asks (`vectors/fresh-moves.json`, `asks`), read byte for byte: whether this phone takes each body as a
   * computer's ask, and whether it draws it, where its own hash of the list it reads (`lists`, a case by its name) is the body's.
   * Fails when a body planque never asks is taken (no list's hash, an approve with one, keys out of order, a hash in upper case),
   * or when the phone's hash of a shared list moves from planque's.
   */
  @Test fun eachSharedAskIsTakenAndDrawnAsPlanquesFileSays() {
    val file = KiffClient.json.parseToJsonElement(java.io.File("../../vectors/fresh-moves.json").readText()).jsonObject
    val cases = file.getValue("cases").jsonArray.associate { c ->
      c.jsonObject.getValue("name").jsonPrimitive.content to c.jsonObject.getValue("moves").jsonArray.map { m ->
        bot.tafs.app.kiff.FreshMove(m.jsonObject.getValue("id").jsonPrimitive.content, m.jsonObject.getValue("taf").jsonPrimitive.content)
      }
    }
    val asks = file.getValue("asks").jsonArray
    assertTrue("the file has its asks", asks.size >= 7)
    for (a in asks.map { it.jsonObject }) {
      val name = a.getValue("name").jsonPrimitive.content
      val body = a.getValue("body").jsonPrimitive.content
      val url = "https://planque.kiff.dev" + a.getValue("path").jsonPrimitive.content
      val act = Asks.act(ask(body, url), "https://api.kiff.dev", "https://tafs.example", planque = "https://planque.kiff.dev")
      val askable = a.getValue("askable").jsonPrimitive.content.toBoolean()
      assertEquals("$name: taken as an ask", askable, act is AskAct.PlanqueGrant)
      val listed = a["lists"]?.jsonPrimitive?.contentOrNull?.let { cases.getValue(it) }
      val theirs = KiffClient.json.parseToJsonElement(body).jsonObject["with_sha256"]?.jsonPrimitive?.content
      val drawn = askable && listed != null && bot.tafs.app.kiff.FreshMoves.sha256(listed) == theirs
      assertEquals("$name: drawn", a.getValue("drawn").jsonPrimitive.content.toBoolean(), drawn)
    }
  }

  /** A computer's plain approve that this phone signs in for, and that planque holds landed on an account: the state up to the sheet. */
  private fun landsOnAsk() {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(ownBody)))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, landedGrant())
    transport.answer(alone, 200, landedGrant())
  }

  private suspend fun landedSheetOf(m: AppModel): AppModel.LandedAsk {
    repeat(300) { m.landedAsk.value?.let { return it }; delay(10) }
    throw AssertionError("no landed account sheet")
  }

  /**
   * A computer hands this phone a plain approve, the phone runs the vendor's page and confirms the sign-in itself, and planque
   * holds it landed on an account: the phone's own sheet names that account, nothing is sent before its yes, and the yes signs
   * this phone's own hash of what it drew, naming no ask (KIFF closed the computer's at the approve). Fails when the landing is
   * dropped, as it was: no sheet, no yes, and the hold stood until it ran out (plant in the PR).
   */
  @Test fun aComputersAskThatLandsDrawsThisPhonesOwnSheetAndItsYesSignsItsOwnHash() = runTest {
    landsOnAsk()
    transport.answer(connectLanded, 200, """{"status":"connected"}""")
    val m = model()
    m.loadAsks()
    assertEquals(AskAct.PlanqueGrant("t_01", "g1"), m.askAct(m.asks.value.single()))
    transport.answer("GET /v1/me/asks", 200, """{"asks":[]}""")
    val going = async { m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle) }
    val sheet = landedSheetOf(m)
    assertEquals("the account from this phone's own read of planque", "Demo Shop", sheet.view.accountName)
    assertEquals(landedMoves, sheet.view.list)
    assertTrue("nothing sent before the yes", transport.requestsTo(connectLanded).isEmpty())
    m.answerLandedAsk(true)
    assertTrue("askError: ${m.askError.value}", going.await())
    val sent = transport.requestsTo(connectLanded).single()
    assertArrayEquals("this phone's own hash of what it drew", landedBody(landedSha).toByteArray(), sent.body)
    assertNull("the phone's own yes names no ask", sent.headers[Asks.HEADER])
    val signature = sent.headers["Planque-Device-Signature"]!!
    assertTrue("signed by the approval key, never a window's tap: $signature", signature.contains(",v1=") && !signature.contains(",w="))
    assertEquals("the approve's fingerprint, then the yes's", 2, auth.fingerprints.size)
    assertNull(m.landedAsk.value)
    assertNull(m.askError.value)
  }

  /** "Not this account" on a computer's ask that landed: nothing sent after the approve, no error, and the sheet gone. */
  @Test fun notThisAccountOnAComputersAskThatLandedSendsNothing() = runTest {
    landsOnAsk()
    val m = model()
    m.loadAsks()
    val going = async { m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle) }
    landedSheetOf(m)
    m.answerLandedAsk(false)
    assertFalse(going.await())
    assertTrue(transport.requestsTo(connectLanded).isEmpty())
    assertNull(m.askError.value)
    assertNull(m.landedAsk.value)
  }

  /** The hold ran out before the yes: planque refuses it, the ask says so in the shared words, and nothing is connected. */
  @Test fun aComputersAskWhoseLandingRanOutSaysSo() = runTest {
    landsOnAsk()
    transport.answer(connectLanded, 409, """{"error":"expired","code":"fresh_landed_expired"}""")
    val m = model()
    m.loadAsks()
    val going = async { m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle) }
    landedSheetOf(m)
    m.answerLandedAsk(true)
    assertFalse(going.await())
    assertEquals(Words.Connect.landedExpired, m.askError.value)
  }

  /** planque's hash over the landing isn't this phone's: no sheet, no yes, and the ask says it changed. */
  @Test fun aComputersAskThatLandedOnAHashThatIsntOursShowsNoSheet() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(ownBody)))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    val other = bot.tafs.app.kiff.LandedAccount.sha256("acct_1Synthetic0B", "test", landedMoves)
    transport.answer(confirm, 200, landedGrant(sha = other))
    transport.answer(alone, 200, landedGrant(sha = other))
    val m = model()
    m.loadAsks()
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertNull(m.landedAsk.value)
    assertTrue(transport.requestsTo(connectLanded).isEmpty())
    assertEquals(Words.Connect.landedChanged, m.askError.value)
  }

  /**
   * The two landed yeses aren't mixed up: a computer's own landed ask is answered from its frame, naming the ask, and never opens
   * this phone's sheet, runs a sign-in or sends an approve.
   */
  @Test fun aComputersOwnLandedAskNeverOpensThePhonesSheet() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(landedBody(landedSha), landedUrl)))
    transport.answer(alone, 200, landedGrant())
    transport.answer(connectLanded, 200, """{"status":"connected"}""")
    val m = model(status = "signed_in")
    m.loadAsks()
    transport.answer("GET /v1/me/asks", 200, """{"asks":[]}""")
    assertTrue("askError: ${m.askError.value}", m.approveAsk(m.asks.value.single(), Words.Connect.landedYes))
    assertNull("never this phone's own sheet", m.landedAsk.value)
    assertEquals("ask_1", transport.requestsTo(connectLanded).single().headers[Asks.HEADER])
    assertTrue(transport.requestsTo(approve).isEmpty() && transport.requestsTo(confirm).isEmpty())
  }
}
