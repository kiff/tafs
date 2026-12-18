package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.COACH_CHAT
import bot.tafs.app.kiff.CoachStart
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import java.time.Instant
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Coach's first start under one fingerprint (docs/coach.md): tafs cloud's `start` carries the tools batch for KIFF's gateway and
 * Coach's draft with its Cards; the phone shows them as Coach's tools step, then signs both once together (`kiff.requests.v1`)
 * and sends them as they came: the batch, the draft, then the claim. Fakes stand in for KIFF, planque and tafs cloud.
 */
class CoachStartTogetherTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-11-13T09:00:00Z")

  private val batchBody = """{"connections":[{"name":"tafs_state","url":"https://cloud.tafs.kiff.dev/v1/mcp","tool":"tafs_state","read_only":true}]}"""
  private val draftBody = """{"agent_id":"setup","label":"Coach","contract_digest":"sha256:abc","cards":[{"id":"coach-reads","subject":"setup","grants":[{"action":"tafs_state"}]}]}"""
  private val step = """{"title":"Coach's tools","intro":"What Coach may do","groups":[],"details":"","ask":"Give Coach these tools?","give":"Start Coach","not_now":"Not now","row":"Coach's tools"}"""
  private val coach = """{"id":"setup_1","name":"Coach","kiff_agent":"setup-acme"}"""

  private fun start(pair: Boolean = true, draftPath: String = "/v1/me/agent-drafts", draft: String = draftBody): String {
    val connect = """{"id":"connect","method":"POST","path":"/v1/connections/batch","gateway":true,"body":$batchBody,"lines":["See your tafs"]}"""
    val draft = """{"id":"draft","method":"POST","path":"$draftPath","body":$draft,"card_title":"Coach's Cards","cards":[{"title":"Reads","lines":["See your tafs, up to 500 a day"]}]}"""
    val scheme = if (pair) "kiff.requests.v1" else "kiff.request.v1"
    return """{"state":"to_give","scheme":"$scheme","agent_id":"setup","requests":[${if (pair) "$connect," else ""}$draft],"coach_tools_step":$step}"""
  }

  /** The account's reads; [setups] are `GET /v1/setup`'s answers in turn, then Coach with its tools given. */
  private fun reads(vararg setups: String, afterStart: Int = 200) {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["members.manage","cards.manage"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    setups.forEach { transport.answer("GET /v1/setup", 200, it) }
    if (afterStart == 200) transport.answer("GET /v1/setup", 200, """{"setup":$coach,"tools":{"state":"given"}}""")
    else transport.answer("GET /v1/setup", afterStart, """{"error":"internal"}""")
    transport.answer("GET /v1/accounts/t_01/grants", 403, """{"error":"this device is not enrolled"}""")
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[]}""")
    // KIFF's own preview of the draft's exact bytes, asked by the phone (SignCheck): the same Card, worded, with its digest.
    transport.answer("POST /v1/connections/batch/preview", 200, preview)
    transport.answer("POST /v1/me/agent-drafts/preview", 200, preview)
  }

  private val preview = """{"agent_id":"setup","label":"Coach","card_title":"Coach's Cards","cards":[{"id":"coach-reads","lines":["See your tafs, up to 500 a day"]}],"contract_digest":"sha256:abc"}"""

  private fun startAnswers() {
    transport.answer("POST /v1/connections/batch", 200, "{}")
    transport.answer("POST /v1/me/agent-drafts", 201, """{"id":"drf_s","agent_id":"setup","status":"confirmed","version":"v1","claim_secret":"kiff_claim_x"}""")
    transport.answer("POST /v1/keys", 200, """{"plaintext":"kk_connector"}""")
    transport.answer("POST /v1/accounts/t_01/enrolment", 409, """{"error":"no connector key stands for this account","code":"needs_key"}""")
    transport.answer("POST /v1/accounts/t_01/enrolment", 200, """{"tenant":"t_01","device":"ab12"}""")
    transport.answer("POST /v1/setup", 200, """{"setup":$coach}""")
  }

  /** A signed-in model; [keyRegistered] false is a phone that signed in before KIFF held its approval key. */
  private suspend fun model(keyRegistered: Boolean = true): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    if (keyRegistered) secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore() }
  }

  private fun json(s: String): JsonObject = KiffClient.json.parseToJsonElement(s).jsonObject
  private fun sentBody(key: String): JsonObject = json(String(transport.requestsTo(key).single().body!!))
  private fun header(key: String): Map<String, String> =
    transport.requestsTo(key).single().headers.getValue("KIFF-Device-Signature").split(",").associate { it.substringBefore("=") to it.substringAfter("=") }

  @Test fun theStartReadsAsTafsCloudSendsItAndOnlyKnownRoutesAreSigned() {
    val pair = CoachStart.read(json(start()))!!
    assertTrue(pair.startable)
    assertTrue(pair.together)
    assertEquals(listOf("See your tafs"), pair.tools.connect?.lines)
    assertEquals("Coach's Cards", pair.tools.card?.cardTitle)
    assertEquals(listOf("Reads" to listOf("See your tafs, up to 500 a day")), pair.tools.card?.words)
    assertEquals("Start Coach", pair.tools.step?.give)
    assertTrue(pair.tools.toGive)
    val alone = CoachStart.read(json(start(pair = false)))!!
    assertTrue(alone.startable)
    assertFalse(alone.together)
    assertFalse("a request to another route is never signed", CoachStart.read(json(start(draftPath = "/v1/me/agents")))!!.startable)
    assertFalse("a scheme it doesn't know", CoachStart.read(json(start().replace("kiff.requests.v1", "kiff.requests.v9")))!!.startable)
    assertFalse("never Cards without KIFF's words", CoachStart.read(json(start().replace(""""cards":[{"title":"Reads","lines":["See your tafs, up to 500 a day"]}]""", """"cards":[]""")))!!.startable)
    // A Card that opens a category or is scoped is read only in KIFF's lines: drawn as a title alone, it's never started.
    val opens = start().replace("""[{"action":"tafs_state"}]""", """[{"action":"tafs_state","opens":[{"class":"irreversible"}]}]""")
    assertTrue("worded", CoachStart.read(json(opens))!!.startable)
    assertFalse("opens, a title alone", CoachStart.read(json(opens.replace(""""lines":["See your tafs, up to 500 a day"]""", """"lines":[]""")))!!.startable)
    val scoped = start().replace("""[{"action":"tafs_state"}]""", """[{"action":"tafs_state","resources":{"parameter":"taf","values":["t1"]}}]""")
    assertFalse("scoped, a title alone", CoachStart.read(json(scoped.replace(""""lines":["See your tafs, up to 500 a day"]""", """"lines":[]""")))!!.startable)
    // A Card the preview leaves out is never signed either.
    val two = start().replace("""{"id":"coach-reads","subject":"setup","grants":[{"action":"tafs_state"}]}""", """{"id":"coach-reads","subject":"setup","grants":[{"action":"tafs_state"}]},{"id":"coach-more","subject":"setup","grants":[{"action":"taf_results"}]}""")
    assertFalse("two Cards, one drawn", CoachStart.read(json(two))!!.startable)
    // Two drawn, but one as a title alone: fewer Cards with KIFF's lines than the body carries, whatever they grant.
    val twoTitled = two.replace(""""cards":[{"title":"Reads","lines":["See your tafs, up to 500 a day"]}]""", """"cards":[{"title":"Reads","lines":["See your tafs, up to 500 a day"]},{"title":"Results"}]""")
    assertFalse("two drawn, one without lines", CoachStart.read(json(twoTitled))!!.startable)
    assertTrue("both worded", CoachStart.read(json(twoTitled.replace("""{"title":"Results"}""", """{"title":"Results","lines":["Read a taf's results"]}""")))!!.startable)
    // An opening that isn't a list isn't a Card KIFF drafted.
    assertFalse("opens not a list", CoachStart.read(json(start().replace("""[{"action":"tafs_state"}]""", """[{"action":"tafs_state","opens":"irreversible"}]""")))!!.startable)
    // Nor grants that aren't a list of objects: never read as no grants, so never a Card that needs no words.
    assertFalse("grants not a list", CoachStart.read(json(start().replace("""[{"action":"tafs_state"}]""", """{"action":"tafs_state"}""")))!!.startable)
    assertFalse("a grant not an object", CoachStart.read(json(start().replace("""[{"action":"tafs_state"}]""", """["tafs_state"]""")))!!.startable)
    assertNull("one the app can't read is none", CoachStart.read(KiffClient.json.parseToJsonElement("[1]")))
  }

  /**
   * The Card step's tools batch must connect Coach's own control server at this app's tafs cloud: tafs cloud's own answer
   * (contracts/setup-start.json) names `https://tafs.test`, so a phone on another tafs cloud signs nothing; on that one, it asks.
   */
  @Test fun theCardStepSignsNothingWhenItsBatchNamesAnotherTafsCloud() = runTest {
    val answer = java.io.File("../../contracts/setup-start.json").readText().let { json(it)["answer"]!!.jsonObject.toString() }
    reads(answer)
    val m = model()
    m.loadCoach()
    val start = m.state.value.coachStart!!
    assertTrue("the list is what the draft signs", start.cardStepSigns)
    assertFalse(m.startCoach())
    assertTrue("no fingerprint asked", auth.asked.isEmpty())
    assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertEquals(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, m.state.value.coachToolsError)
    assertTrue("at this app's tafs cloud, the same batch signs", start.batchSigns("https://tafs.test/v1/mcp"))
  }

  /** The batch as a computer asks for it: the control server's tools, each `control: true` (KIFF's `BatchAskable`). */
  private val askedBatch = """{"connections":[{"name":"tafs_state","url":"https://cloud.tafs.kiff.dev/v1/mcp","tool":"tafs_state","read_only":true,"control":true}]}"""
  private fun startAsked(): String = start().replace(batchBody, askedBatch)
  private fun askFor(body: String) =
    """{"asks":[{"id":"ask_1","status":"open","computer_name":"Mac","method":"POST","url":"https://mcp.kiff.dev/v1/connections/batch","body":${kotlinx.serialization.json.JsonPrimitive(body)},""" +
      """"body_sha256":"${java.security.MessageDigest.getInstance("SHA-256").digest(body.toByteArray()).joinToString("") { "%02x".format(it) }}"}]}"""

  /**
   * A computer's ask for Coach's tools step (3.1): drawn with KIFF's own lines for this phone's start, and approved through that
   * same start under one fingerprint: the asked batch's own bytes, with `Kiff-Ask`, then the draft. Fails when the ask's batch
   * isn't held to this phone's own (plant: the equality in `coachToolsAsked` dropped), or the ask isn't named (plant: no `ask`).
   */
  @Test fun aComputersAskForCoachsToolsIsDrawnFromThisPhonesStartAndAnsweredThroughIt() = runTest {
    reads("""{"setup":null,"tools":null,"start":${startAsked()}}""")
    // The computer wrote the same batch with its keys in another order: the same JSON, its own bytes.
    val asked = """{"connections":[{"control":true,"read_only":true,"tool":"tafs_state","url":"https://cloud.tafs.kiff.dev/v1/mcp","name":"tafs_state"}]}"""
    transport.answer("GET /v1/me/asks", 200, askFor(asked))
    val m = model()
    m.loadCoach()
    m.loadAsks()
    val ask = m.asks.value.single()
    assertEquals(bot.tafs.app.kiff.AskAct.CoachTools, m.askAct(ask))
    assertEquals(bot.tafs.app.kiff.AskFrame.Lines(listOf("See your tafs, up to 500 a day")), m.askFrames.value[ask.id])
    startAnswers()
    transport.answer("GET /v1/me/asks", 200, """{"asks":[]}""")
    assertTrue(m.approveAsk(ask, "Start Coach"))
    assertEquals(listOf("Start Coach"), auth.fingerprints)
    val sent = transport.requestsTo("POST /v1/connections/batch").single()
    assertEquals("the asked bytes, so KIFF closes the ask", asked, String(sent.body!!))
    assertEquals("ask_1", sent.headers[bot.tafs.app.kiff.Asks.HEADER])
    assertNull("the draft carries no ask", transport.requestsTo("POST /v1/me/agent-drafts").single().headers[bot.tafs.app.kiff.Asks.HEADER])
    assertEquals("setup_1", m.state.value.coachCloudId)
  }

  /** An asked batch that isn't this phone's own start's is never drawn or sent: Decline only. */
  @Test fun aComputersAskForAnotherBatchIsNeverDrawnOrSent() = runTest {
    reads("""{"setup":null,"tools":null,"start":${startAsked()}}""")
    val other = """{"connections":[{"name":"tafs_state","url":"https://cloud.tafs.kiff.dev/v1/mcp","tool":"tafs_state","control":true}]}"""
    transport.answer("GET /v1/me/asks", 200, askFor(other))
    val m = model()
    m.loadCoach()
    m.loadAsks()
    val ask = m.asks.value.single()
    assertEquals(bot.tafs.app.kiff.AskAct.CoachTools, m.askAct(ask))
    assertNull(m.askFrames.value[ask.id])
    assertFalse(m.approveAsk(ask, "Start Coach"))
    assertTrue(auth.fingerprints.isEmpty())
    assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
  }

  @Test fun theFirstSendStartsCoachUnderOneFingerprintFromStartsScreen() = runTest {
    reads("""{"setup":null,"tools":null,"start":${start()}}""")
    val m = model()
    m.loadCoach()
    assertEquals(true, m.state.value.coachStart?.startable)
    assertEquals(true, m.state.value.coachTools?.toGive)
    startAnswers()
    // Start's screen already shows the Cards in KIFF's words: the first Send starts Coach, with no second screen.
    assertTrue(m.startCoach())
    assertFalse(m.state.value.coachToolsAsked)
    // One fingerprint for the batch and the draft with its Cards; the enrolment and the claim go under it.
    assertEquals(listOf("Start Coach"), auth.fingerprints)
    assertEquals(listOf("Start Coach"), auth.asked)
    assertEquals("setup_1", m.state.value.coachCloudId)
    assertNull(m.state.value.coachStart)
    assertFalse(m.state.value.coachToolsAsked)
    assertEquals("given", m.state.value.coachTools?.state)

    // This phone enrolled first, before anything went to KIFF for Coach; then the batch, the draft and the claim. Never an empty draft.
    val order = transport.requests.filter { it.method == "POST" }.map { java.net.URI.create(it.url).path }
      .filter { it in listOf("/v1/accounts/t_01/enrolment", "/v1/connections/batch", "/v1/me/agent-drafts", "/v1/setup") }
    assertEquals(listOf("/v1/accounts/t_01/enrolment", "/v1/accounts/t_01/enrolment", "/v1/connections/batch", "/v1/me/agent-drafts", "/v1/setup"), order)
    assertTrue(transport.requestsTo("POST /v1/connections/batch").single().url.startsWith("https://mcp."))
    // Each body as tafs cloud wrote it, its contract digest with it.
    assertEquals(json(batchBody), sentBody("POST /v1/connections/batch"))
    assertEquals(json(draftBody), sentBody("POST /v1/me/agent-drafts"))
    assertEquals(mapOf("draft_id" to "drf_s", "claim_secret" to "kiff_claim_x"), sentBody("POST /v1/setup").mapValues { it.value.toString().trim('"') })

    // One signed_at and one signature; each request names the other's hash, and that hash is its message's.
    val batch = header("POST /v1/connections/batch")
    val draft = header("POST /v1/me/agent-drafts")
    assertEquals(batch.getValue("t"), draft.getValue("t"))
    assertEquals(batch.getValue("v3"), draft.getValue("v3"))
    assertNotEquals(batch.getValue("with"), draft.getValue("with"))
    val t = batch.getValue("t")
    val batchHash = KiffClient.messageHash(KiffClient.requestMessage("t_01", "POST", "/v1/connections/batch", transport.requestsTo("POST /v1/connections/batch").single().body!!, t))
    val draftHash = KiffClient.messageHash(KiffClient.requestMessage("t_01", "POST", "/v1/me/agent-drafts", transport.requestsTo("POST /v1/me/agent-drafts").single().body!!, t))
    assertEquals("sha256:$draftHash", batch.getValue("with"))
    assertEquals("sha256:$batchHash", draft.getValue("with"))
    // The enrolment is signed under the same confirmation: no second prompt.
    assertNotNull(transport.requestsTo("POST /v1/keys").single().headers["KIFF-Device-Signature"])
  }

  /**
   * After the one-fingerprint start, the tools row comes only from a read made after it (7 Dec: "Coach's tools are waiting for
   * you · Give them" stayed for 2 minutes after a start that gave them). A read that fails leaves no row, never the start's own
   * `to_give`. Fails when the start's tools stand (plant: `coachTools = null` dropped from the start's update).
   */
  @Test fun afterTheStartTheStartsOwnToolsNeverDrawTheToolsRow() = runTest {
    reads("""{"setup":null,"tools":null,"start":${start()}}""", afterStart = 500)
    val m = model()
    m.loadCoach()
    assertEquals(true, m.state.value.coachTools?.toGive)
    startAnswers()
    assertTrue(m.startCoach())
    assertEquals("setup_1", m.state.value.coachCloudId)
    // The read after the start failed: nothing stands for Coach's tools, so no row says to give them again.
    assertNull(m.state.value.coachTools)
  }

  /**
   * After the one-fingerprint start, a read of Coach's tools that failed is made once more on the next read of Coach's thread, so
   * the row draws from what KIFF says once caught up, never from nothing for good. Fails when the re-read is dropped.
   */
  @Test fun aFailedToolsReadAfterTheStartIsMadeOnceMoreOnTheNextThreadRead() = runTest {
    reads("""{"setup":null,"tools":null,"start":${start()}}""", afterStart = 500)
    val m = model()
    m.loadCoach()
    startAnswers()
    assertTrue(m.startCoach())
    assertNull(m.state.value.coachTools)
    transport.answer("GET /v1/setup", 200, """{"setup":$coach,"tools":{"state":"given"}}""")
    m.loadChat(COACH_CHAT)
    assertEquals("given", m.state.value.coachTools?.state)
    assertFalse(m.state.value.coachTools?.toGive == true)
  }

  @Test fun anEnrolmentPlanqueRefusesSendsNothingToKiff() = runTest {
    reads("""{"setup":null,"tools":null,"start":${start()}}""")
    val m = model()
    m.loadCoach()
    transport.answer("POST /v1/keys", 200, """{"plaintext":"kk_connector"}""")
    transport.answer("POST /v1/accounts/t_01/enrolment", 409, """{"error":"another device is enrolled for this account"}""")
    assertFalse(m.giveCoachTools())
    // No tools in KIFF and no confirmed draft nobody claims: the next Start begins clean.
    assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/setup").isEmpty())
    assertEquals(bot.tafs.app.model.Words.Coach.connectOtherDevice, m.state.value.coachToolsError)
    assertEquals(listOf("Start Coach"), auth.fingerprints)
  }

  @Test fun aPhoneThatSignedInBeforeItCouldApproveRegistersItsKeyAtStartBeforeAnythingIsSigned() = runTest {
    reads("""{"setup":null,"tools":null,"start":${start()}}""")
    // At launch KIFF couldn't take the key (not found); at Start it does.
    transport.answer("POST /v1/me/device/approval-key", 404, """{"error":"not_found"}""")
    transport.answer("POST /v1/me/device/approval-key", 200, """{"fingerprint":"${KiffClient.fingerprint(signer.approvalPublicKeyDER)}"}""")
    val m = model(keyRegistered = false)
    m.loadCoach()
    startAnswers()
    assertTrue(m.startCoach())
    val order = transport.requests.filter { it.method == "POST" }.map { java.net.URI.create(it.url).path }
      .filter { it in listOf("/v1/me/device/approval-key", "/v1/connections/batch") }
    assertEquals(listOf("/v1/me/device/approval-key", "/v1/me/device/approval-key", "/v1/connections/batch"), order)
    assertEquals("setup_1", m.state.value.coachCloudId)
  }

  /**
   * A draft whose bytes JCS can't write (an integer past 2^53 - 1) is refused at Send, as an out-of-date Card: nothing is asked
   * or sent, and nothing throws. Fails when the start writes the draft's bytes before it reads them as writable (plant:
   * `Jcs.canonical(draftRequest.body)` in place of `SignCheck.keyOf` in `startCoachTogether`).
   */
  @Test fun aDraftJcsCantWriteIsRefusedAtSendAndNothingThrows() = runTest {
    val unwritable = draftBody.replace("""{"action":"tafs_state"}""", """{"action":"tafs_state","limit":9007199254740993}""")
    assertNotEquals(draftBody, unwritable)
    reads("""{"setup":null,"tools":null,"start":${start(draft = unwritable)}}""")
    val m = model()
    m.loadCoach()
    startAnswers()
    assertFalse(m.startCoach())
    assertTrue("no fingerprint asked", auth.fingerprints.isEmpty())
    assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/setup").isEmpty())
    assertEquals(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, m.state.value.coachToolsError)
  }

  /**
   * Shown = signed, the backstop: a passed check counts only for the exact bytes it was made over, the draft's and the batch's. A
   * changed start clears its check before it's drawn, so no flow reaches this; here the drawn start's check is swapped for one made
   * over other bytes, as a check that outlived its start would be, and nothing is signed or sent. Fails when the send skips the byte
   * comparison (plant: `checked.bytes != draftBytes`, or `checked.connections != connectBytes`, read as `false`).
   */
  @Test fun aPassedCheckMadeOverAnotherDraftSignsNothing() = runTest {
    sendsNothingUnder { it.copy(bytes = it.bytes.replace("tafs_state", "tafs_other")) }
  }

  @Test fun aPassedCheckMadeOverAnotherBatchSignsNothing() = runTest {
    sendsNothingUnder { it.copy(connections = it.connections!!.replace("\"connections\"", "\"connections\" ")) }
  }

  /** Draws the start, swaps its passed check for [stale]'s, and checks the start sends nothing and signs nothing. */
  private suspend fun sendsNothingUnder(stale: (AppModel.CoachDraftCheck) -> AppModel.CoachDraftCheck) {
    reads("""{"setup":null,"tools":null,"start":${start()}}""")
    val m = model()
    m.loadCoach()
    val drawn = m.coachDraftCheck.value
    assertTrue("the drawn start passed its check", drawn?.out is bot.tafs.app.kiff.SignCheck.Out.Sign)
    val swapped = stale(drawn!!)
    assertNotEquals(drawn, swapped)
    val flow = AppModel::class.java.getDeclaredField("_coachDraftCheck").apply { isAccessible = true }.get(m)
    @Suppress("UNCHECKED_CAST")
    (flow as kotlinx.coroutines.flow.MutableStateFlow<AppModel.CoachDraftCheck?>).value = swapped
    startAnswers()
    assertFalse(m.startCoach())
    assertTrue("no fingerprint asked", auth.fingerprints.isEmpty())
    assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertEquals(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, m.state.value.coachToolsError)
  }

  @Test fun noSignatureWhileKiffHoldsNoApprovalKeyForThisPhone() = runTest {
    reads("""{"setup":null,"tools":null,"start":${start()}}""")
    transport.answer("POST /v1/me/device/approval-key", 404, """{"error":"not_found"}""")
    val m = model(keyRegistered = false)
    m.loadCoach()
    assertFalse(m.startCoach())
    assertTrue("no fingerprint asked", auth.fingerprints.isEmpty())
    assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    // The phone can approve: it's KIFF that didn't take the key, in the line both apps say.
    assertEquals(bot.tafs.app.model.Words.Approval.keyNotAccepted, m.state.value.coachToolsError)
    // The second refusal in a row says where to write too, under it.
    transport.answer("POST /v1/me/device/approval-key", 404, """{"error":"not_found"}""")
    assertFalse(m.startCoach())
    assertEquals(
      bot.tafs.app.model.Words.Approval.keyNotAccepted + "\n" + bot.tafs.app.model.Words.Approval.keyNotAcceptedSupport,
      m.state.value.coachToolsError,
    )
    assertTrue("still nothing signed", auth.fingerprints.isEmpty())
  }

  @Test fun theDraftAloneGoesUnderItsOwnSingleFingerprint() = runTest {
    reads("""{"setup":null,"tools":null,"start":${start(pair = false)}}""")
    val m = model()
    m.loadCoach()
    startAnswers()
    assertTrue(m.giveCoachTools())
    assertEquals(listOf("Start Coach"), auth.fingerprints)
    assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
    assertEquals(json(draftBody), sentBody("POST /v1/me/agent-drafts"))
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").single().headers.getValue("KIFF-Device-Signature").contains(",v1="))
    // The fingerprint first, then the enrolment, then the draft.
    val order = transport.requests.filter { it.method == "POST" }.map { java.net.URI.create(it.url).path }
      .filter { it in listOf("/v1/accounts/t_01/enrolment", "/v1/me/agent-drafts") }
    assertEquals(listOf("/v1/accounts/t_01/enrolment", "/v1/accounts/t_01/enrolment", "/v1/me/agent-drafts"), order)
    assertEquals("setup_1", m.state.value.coachCloudId)
  }

  @Test fun aDraftRefusedAfterTheBatchWentInIsSaidAndTheNextReadCarriesTheDraftAlone() = runTest {
    reads("""{"setup":null,"tools":null,"start":${start()}}""", """{"setup":null,"tools":null,"start":${start(pair = false)}}""")
    val m = model()
    m.loadCoach()
    transport.answer("POST /v1/keys", 200, """{"plaintext":"kk_connector"}""")
    transport.answer("POST /v1/accounts/t_01/enrolment", 409, """{"error":"no connector key stands for this account","code":"needs_key"}""")
    transport.answer("POST /v1/accounts/t_01/enrolment", 200, """{"tenant":"t_01","device":"ab12"}""")
    transport.answer("POST /v1/connections/batch", 200, "{}")
    transport.answer("POST /v1/me/agent-drafts", 409, """{"error":"the tools changed since these Cards were worded; read them again","code":"contract_changed"}""")
    assertFalse(m.giveCoachTools())
    assertNull(m.state.value.coachCloudId)
    // Said in the app's words for a change, in the person's language, as any KIFF 409.
    assertEquals(bot.tafs.app.model.Words.Coach.couldntStart(why = bot.tafs.app.model.ErrorWords.of(409)), m.state.value.coachToolsError)
    assertTrue(transport.requestsTo("POST /v1/setup").isEmpty())
    // Read again: the batch is in, so the start is the draft alone.
    assertEquals(false, m.state.value.coachStart?.together)
    assertEquals(true, m.state.value.coachStart?.startable)
  }

  @Test fun withNoStartCoachStartsAsBefore() = runTest {
    reads("""{"setup":null}""")
    val m = model()
    m.loadCoach()
    assertNull(m.state.value.coachStart)
    assertFalse(m.giveCoachTools())
    assertFalse(m.state.value.coachToolsAsked)
  }
}
