package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.MemoryNote
import bot.tafs.app.model.TafState
import java.time.Instant
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf's page signed in: its runs (Run now, Pause and Resume), its last run's report, what it remembers, Revoke and
 * Remove for good. A fake KIFF and tafs cloud stand in: no real taf is run, paused, revoked or removed.
 */
class TafPageTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val t0 = Instant.parse("2026-10-28T09:00:00Z")

  private fun taf(status: String = "active", nextRun: String? = "2026-10-28T12:00:00Z", unscheduled: Boolean = false) =
    """{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"working","status":"$status"""" +
      (nextRun?.let { ""","next_run":"$it"""" } ?: "") + (if (unscheduled) ""","unscheduled":true""" else "") +
      ""","card":{"ids":["c1","c2"],"active":true}}"""

  private fun reads(home: String = """{"tafs":[${taf()}],"others":[],"removing":[]}""") {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage","holds.answer"]}""")
    transport.answer("GET /v1/home", 200, home)
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
  }

  private suspend fun model(signer: bot.tafs.app.signing.ApprovalSigning = softwareSigner(auth)): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, clock = { t0 }, signer = signer, start = false).also { it.restore() }
  }

  // MARK: Its work (docs/reliability.md, "The taf's view")

  private val work =
    """{"taf":"taf_1","time_zone":"Europe/Paris","summary":{"status":"needs_you","line":"1 needs you","needs_you":1},"next_run":"2026-10-28T12:00:00Z",
        "counts":{"done":1,"needs_you":1},
        "requests":[
          {"id":"run_2","at":"2026-10-28T08:40:00Z","state":"done","line":"Answered Mara: refund of €15 done.","deliveries":[{"place":"door_reply","state":"not_sent","line":"The reply to Mara didn't go after 3 tries.","send_again":true}]},
          {"id":"run_1","at":"2026-10-28T07:00:00Z","state":"needs_you","line":"Waits for your answer on a €900 refund.","deliveries":[]}],
        "skipped":[{"due":"2026-10-28T08:00:00Z","why":"busy","words":"Skipped the 9:00 run: the last one was still working"}]}"""

  @Test fun itsWorkReadsAsTafsCloudSaysWithSkippedFiringsInTheirPlaceByTime() = runTest {
    reads()
    transport.answer("GET /v1/tafs/taf_1/work", 200, work)
    val m = model()
    m.refresh()
    m.loadWork("refunds-1")
    val read = m.state.value.works["refunds-1"]!!
    assertEquals("1 needs you", read.summary?.line)
    // Newest first, the skipped firing between the two requests by its time.
    val rows = bot.tafs.app.model.Chat.workRows(read)
    assertEquals(listOf("run_2", "skipped", "run_1"), rows.map { (it as? bot.tafs.app.model.Chat.WorkRow.Request)?.request?.id ?: "skipped" })
    assertEquals("Skipped the 9:00 run: the last one was still working", (rows[1] as bot.tafs.app.model.Chat.WorkRow.Skipped).firing.words)
    assertTrue(read.requests.first().deliveries.single().sendAgain)
  }

  @Test fun sendAgainSendsThatRunsReplyOnceAndReadsTheWorkAgain() = runTest {
    reads()
    transport.answer("GET /v1/tafs/taf_1/work", 200, work)
    transport.answer("POST /v1/tafs/taf_1/requests/run_2/deliveries/door_reply/send", 200, """{"state":"sent"}""")
    val m = model()
    m.refresh()
    m.loadWork("refunds-1")
    m.sendAgain("refunds-1", "run_2")
    assertEquals(1, transport.requestsTo("POST /v1/tafs/taf_1/requests/run_2/deliveries/door_reply/send").size)
    assertEquals(2, transport.requestsTo("GET /v1/tafs/taf_1/work").size)
    assertFalse(m.state.value.sendingAgain.contains("run_2"))
  }

  @Test fun aPlaceOfTheTafsOwnIsSentAgainByItsKeyAndCoachIsAskedInTafsCloudsWords() = runTest {
    reads()
    val placeWork = """{"taf":"taf_1","summary":{"status":"idle","line":"Last done at 22:43","needs_you":0},"counts":{},"skipped":[],
      "requests":[{"id":"run_5","at":"2026-11-02T22:41:00Z","state":"done","line":"Invoice reminder · ACME",
        "deliveries":[{"place":"action","key":"grant_sheets:append_row","name":"Invoices sheet","state":"not_sent","line":"Not added to the Invoices sheet",
          "send_again":true,"open_coach":true,"coach_words":"The Invoices sheet didn't take the row for ACME. Why, and can you fix it?"}]}]}"""
    transport.answer("GET /v1/tafs/taf_1/work", 200, placeWork)
    transport.answer("GET /v1/tafs/taf_1/work", 200, placeWork)
    transport.answer("POST /v1/tafs/taf_1/requests/run_5/deliveries/grant_sheets:append_row/send", 200, """{"state":"retrying"}""")
    val m = model()
    m.refresh()
    m.loadWork("refunds-1")
    val d = m.state.value.works.getValue("refunds-1").requests.single().deliveries.single()
    assertEquals("grant_sheets:append_row", d.sendPlace)
    m.sendAgain("refunds-1", "run_5", d.sendPlace)
    // By its key, never as a door reply, which has nothing waiting for this run.
    val sent = transport.requestsTo("POST /v1/tafs/taf_1/requests/run_5/deliveries/grant_sheets:append_row/send").single()
    // The key goes URL-encoded, as tafs cloud reads it.
    assertTrue(sent.url, sent.url.endsWith("/deliveries/grant_sheets%3Aappend_row/send"))
    assertTrue(transport.requestsTo("POST /v1/tafs/taf_1/requests/run_5/deliveries/door_reply/send").isEmpty())
    // Ask Coach: a conversation about the taf, tafs cloud's words in the message box, nothing sent.
    m.askCoachAbout("refunds-1", d.coachWords!!)
    assertEquals(d.coachWords, m.state.value.drafts[bot.tafs.app.app.COACH_CHAT])
    assertTrue(transport.requestsTo("POST /v1/tafs/setup_1/messages").isEmpty())
  }

  @Test fun aSendAgainTafsCloudRefusesSaysSoInTheAppsWords() = runTest {
    reads()
    transport.answer("GET /v1/tafs/taf_1/work", 200, work)
    transport.answer("POST /v1/tafs/taf_1/requests/run_2/deliveries/door_reply/send", 409, """{"error":"it's being sent"}""")
    val m = model()
    m.refresh()
    m.sendAgain("refunds-1", "run_2")
    assertEquals("It wasn't sent again. " + bot.tafs.app.model.ErrorWords.CHANGED, m.state.value.workErrors["refunds-1"])
  }

  @Test fun aTafPushReadsItsWorkAgainWhereItsBeenRead() = runTest {
    reads()
    transport.answer("GET /v1/tafs/taf_1/work", 200, work)
    val m = model()
    m.refresh()
    m.loadWork("refunds-1")
    m.readChange("taf", "taf_1")
    assertEquals(2, transport.requestsTo("GET /v1/tafs/taf_1/work").size)
  }

  // MARK: Its schedule, from the list

  @Test fun theListSaysWhetherItsPausedWhenItRunsNextAndWhetherItWorksFromItsChat() = runTest {
    reads(home = """{"tafs":[${taf(status = "paused", nextRun = null)}],"others":[],"removing":[]}""")
    val paused = model().state.value.taf("refunds-1")!!
    assertTrue(paused.paused)
    assertNull(paused.nextRun)
    assertFalse(paused.worksFromChat)
  }

  @Test fun aTafThatWorksFromItsChatHasNoScheduleToRunOrPause() = runTest {
    reads(home = """{"tafs":[${taf(nextRun = null, unscheduled = true)}],"others":[],"removing":[]}""")
    val taf = model().state.value.taf("refunds-1")!!
    assertTrue(taf.worksFromChat)
    assertNull(taf.nextRun)
  }

  // MARK: Runs

  @Test fun runNowStartsARunThenReadsItsReport() = runTest {
    reads()
    transport.answer("POST /v1/tafs/taf_1/run", 200, """{"session":"s9"}""")
    transport.answer("GET /v1/tafs/taf_1/runs", 200, """{"runs":[{"session":"s9","at":"2026-10-28T09:00:00Z"}]}""")
    transport.answer("GET /v1/tafs/taf_1/runs/s9", 200, """{"report":{"status":"running","text":""}}""")
    val m = model()
    assertEquals("s9", m.runNow("refunds-1"))
    val report = m.state.value.reports["refunds-1"]!!
    assertEquals("s9", report.session)
    assertFalse(report.finished)
    assertTrue(m.state.value.runsInFlight.isEmpty())
  }

  @Test fun aRunNowThatFindsNothingNewIsNoFailure() = runTest {
    reads()
    // A taf that checks first and finds nothing new starts no run (docs/api.md, POST /v1/tafs/{id}/run).
    transport.answer("POST /v1/tafs/taf_1/run", 200, """{"session":null,"outcome":"quiet","words":"Nothing new: list_tickets listed nothing since the last run."}""")
    val m = model()
    assertNull(m.runNow("refunds-1"))
    assertNull("nothing failed, so nothing is said wrong", m.state.value.lastError)
    assertTrue(m.state.value.runsInFlight.isEmpty())
    // tafs cloud's words, as they are, under Run now; the app makes up none of its own.
    assertEquals("Nothing new: list_tickets listed nothing since the last run.", m.state.value.runNowQuiet["refunds-1"])
    // The next Run now clears them, and an older tafs cloud's bare null shows nothing.
    transport.answer("POST /v1/tafs/taf_1/run", 200, """{"session":null}""")
    assertNull(m.runNow("refunds-1"))
    assertNull(m.state.value.runNowQuiet["refunds-1"])
    assertNull(m.state.value.lastError)
  }

  @Test fun aStartedRunsWordsAreIgnored() = runTest {
    reads()
    // Words only mean "nothing new" when no run started; a started run speaks through its report.
    transport.answer("POST /v1/tafs/taf_1/run", 200, """{"session":"s9","words":"Nothing new: list_tickets listed nothing since the last run."}""")
    transport.answer("GET /v1/tafs/taf_1/runs", 200, """{"runs":[{"session":"s9","at":"2026-10-28T09:00:00Z"}]}""")
    transport.answer("GET /v1/tafs/taf_1/runs/s9", 200, """{"report":{"status":"running","text":""}}""")
    val m = model()
    assertEquals("s9", m.runNow("refunds-1"))
    assertNull(m.state.value.runNowQuiet["refunds-1"])
    assertNull(m.state.value.lastError)
  }

  @Test fun aRunNowKiffAgentsRefusedSaysWhyInTafsCloudsWords() = runTest {
    reads()
    transport.answer("POST /v1/tafs/taf_1/run", 409, """{"error":"refused","code":"ai_fair_use","words":"Your tafs have used this period's AI. It starts again on 1 Nov."}""")
    val m = model()
    assertNull(m.runNow("refunds-1"))
    assertEquals("The run didn't start. Your tafs have used this period's AI. It starts again on 1 Nov.", m.state.value.lastError)
  }

  @Test fun aSecondRunNowWhileTheFirstIsOnItsWayStartsNothing() = runTest {
    reads()
    transport.answer("POST /v1/tafs/taf_1/run", 200, """{"session":"s9"}""")
    transport.hold("POST /v1/tafs/taf_1/run")
    val m = model()
    val first = launch { m.runNow("refunds-1") }
    testScheduler.runCurrent()
    assertTrue("refunds-1" in m.state.value.runsInFlight)
    assertNull(m.runNow("refunds-1"))
    transport.release("POST /v1/tafs/taf_1/run")
    first.join()
    assertEquals(1, transport.requestsTo("POST /v1/tafs/taf_1/run").size)
  }

  @Test fun aRunThatDidntStartSaysWhy() = runTest {
    reads()
    transport.answer("POST /v1/tafs/taf_1/run", 409, """{"error":"it's halted"}""")
    val m = model()
    assertNull(m.runNow("refunds-1"))
    assertEquals("The run didn't start. It changed in the meantime. What's shown now is how it is.", m.state.value.lastError)
  }

  @Test fun theLastRunsReportIsWhatItWroteOnceItStopped() = runTest {
    reads()
    transport.answer("GET /v1/tafs/taf_1/runs", 200, """{"runs":[{"at":"2026-10-28T08:59:00Z","error":"budget"},{"session":"s8","at":"2026-10-28T08:00:00Z"}]}""")
    transport.answer("GET /v1/tafs/taf_1/runs/s8", 200, """{"report":{"status":"idle","text":"Refunded **2** payments."}}""")
    val m = model()
    m.loadReport("refunds-1")
    val report = m.state.value.reports["refunds-1"]!!
    assertTrue(report.finished)
    assertEquals("Refunded **2** payments.", report.text)
    assertEquals(Instant.parse("2026-10-28T08:00:00Z"), report.at)
  }

  /** A run that started, then stopped on an error, says why on its row: tafs cloud's stopped run and its terminated report. */
  @Test fun aRunThatStartedAndStoppedOnAnErrorSaysWhy() = runTest {
    reads()
    fun contract(name: String) = KiffClient.json.parseToJsonElement(java.io.File("../../contracts/$name").readText()).jsonObject["answer"]!!.jsonObject
    val stopped = contract("taf-runs.json")["runs"]!!.jsonArray.map { it.jsonObject }.single { it["session"]!!.jsonPrimitive.content == "sess1" }
    val why = stopped["error"]!!.jsonPrimitive.content
    transport.answer("GET /v1/tafs/taf_1/runs", 200, """{"runs":[$stopped]}""")
    transport.answer("GET /v1/tafs/taf_1/runs/sess1", 200, contract("taf-run-report-terminated.json").toString())
    val m = model()
    m.loadReport("refunds-1")
    val report = m.state.value.reports["refunds-1"]!!
    assertEquals("sess1", report.session)
    assertEquals(why, report.error)
    assertEquals(why, bot.tafs.app.model.OverviewWords.lastResult(report))
    // A run with an answer still shows its answer.
    assertEquals("Refunded 2 payments.", bot.tafs.app.model.OverviewWords.lastResult(report.copy(text = "Refunded **2** payments.")))
  }

  @Test fun aTafWithNoRunYetSaysSo() = runTest {
    reads()
    transport.answer("GET /v1/tafs/taf_1/runs", 200, """{"runs":[]}""")
    val m = model()
    m.loadReport("refunds-1")
    val report = m.state.value.reports["refunds-1"]!!
    assertNull(report.session)
    assertNull(report.error)
  }

  @Test fun pausingStopsItsScheduleAndResumingShowsTheNextRun() = runTest {
    reads()
    transport.answer("POST /v1/tafs/taf_1/pause", 200, """{"taf":{"id":"taf_1","status":"paused","next_run":null}}""")
    transport.answer("POST /v1/tafs/taf_1/resume", 200, """{"taf":{"id":"taf_1","status":"active","next_run":"2026-10-28T12:00:00Z"}}""")
    val m = model()
    m.setPaused("refunds-1", true)
    var taf = m.state.value.taf("refunds-1")!!
    assertTrue(taf.paused)
    assertEquals(TafState.paused, taf.state)
    assertEquals("Paused by you", taf.now)
    m.setPaused("refunds-1", false)
    taf = m.state.value.taf("refunds-1")!!
    assertFalse(taf.paused)
    assertEquals(TafState.working, taf.state)
  }

  @Test fun aPauseThatReachedOnlySomeStartsSaysSo() = runTest {
    reads()
    transport.answer("POST /v1/tafs/taf_1/pause", 502, """{"error":"pause failed for 1 schedule"}""")
    val m = model()
    m.setPaused("refunds-1", true)
    assertEquals(bot.tafs.app.model.SetupWords.NOT_EVERY_PAUSED, m.state.value.lastError)
  }

  @Test fun whereResultsGoIsSetThroughItsRouteThenTheDialIsReadAgain() = runTest {
    reads()
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer("PUT /v1/tafs/taf_1/results", 200, """{"taf":{"id":"taf_1"}}""")
    transport.answer("GET /v1/tafs/taf_1/knob", 200, """{"version":3,"results":[{"id":"r1","place":"door_reply","label":"Sender","on":true},{"id":"r2","place":"app","label":"You","on":true}],"rim":{}}""")
    val m = model()
    m.refresh()
    m.setResults("refunds-1", listOf("door_reply", "app"))
    val sent = transport.requestsTo("PUT /v1/tafs/taf_1/results").single()
    assertEquals(bot.tafs.app.kiff.KiffClient.json.parseToJsonElement("""{"places":["door_reply","app"]}"""), bot.tafs.app.kiff.KiffClient.json.parseToJsonElement(String(sent.body!!)))
    assertEquals("the dial says which are on", listOf("door_reply", "app"), m.state.value.knobs.getValue("refunds-1").results.filter { it.on }.map { it.place })
  }

  @Test fun theHomeListSaysWhereEachTafsResultsGo() = runTest {
    reads("""{"tafs":[${taf().dropLast(1)},"results":["door_reply","app"]}],"others":[],"removing":[]}""")
    val m = model()
    m.refresh()
    val taf = m.state.value.taf("refunds-1")!!
    assertEquals(listOf("door_reply", "app"), taf.results)
  }

  @Test fun aPauseTafsCloudRefusesIsSaidInItsWords() = runTest {
    reads()
    transport.answer("POST /v1/tafs/taf_1/pause", 409, """{"error":"Refunds works from its chat: it has no schedule to pause. Tell it what to do there"}""")
    val m = model()
    m.setPaused("refunds-1", true)
    assertEquals("Refunds works from its chat: it has no schedule to pause. Tell it what to do there", m.state.value.lastError)
    assertFalse(m.state.value.taf("refunds-1")!!.paused)
  }

  // MARK: Revoke

  @Test fun revokingSignedInRevokesEachOfItsCardsInKiffBeforeItShowsStopped() = runTest {
    reads()
    transport.answer("POST /v1/me/mandates/c1/revoke", 200)
    transport.answer("POST /v1/me/mandates/c2/revoke", 200)
    val m = model()
    assertTrue(m.revokeCards("refunds-1"))
    assertEquals(1, transport.requestsTo("POST /v1/me/mandates/c1/revoke").size)
    assertEquals(1, transport.requestsTo("POST /v1/me/mandates/c2/revoke").size)
    assertEquals(TafState.revoked, m.state.value.taf("refunds-1")!!.state)
    assertTrue("taking authority away needs no prompt", auth.asked.isEmpty())
  }

  @Test fun aRevokeKiffRefusedShowsNothingStopped() = runTest {
    reads()
    transport.answer("POST /v1/me/mandates/c1/revoke", 403, """{"error":"not yours"}""")
    val m = model()
    assertFalse(m.revokeCards("refunds-1"))
    assertEquals(TafState.working, m.state.value.taf("refunds-1")!!.state)
    assertEquals("KIFF didn't revoke the Card. Your role on this account doesn't allow this.", m.state.value.lastError)
  }

  // MARK: Remove for good

  @Test fun removingIsConfirmedRevokesItsCardsThenTafsCloudRemovesTheRest() = runTest {
    reads()
    transport.answer("POST /v1/me/mandates/c1/revoke", 200)
    transport.answer("POST /v1/me/mandates/c2/revoke", 200)
    transport.answer("DELETE /v1/tafs/taf_1", 200, """{"done":true,"removed":["schedule","history","memory","key","name"],"failed":[]}""")
    val m = model()
    val words = m.removeTaf("refunds-1")
    assertEquals(listOf("Remove Refunds for good"), auth.asked)
    val order = transport.requests.map { "${it.method} ${java.net.URI.create(it.url).path}" }
    assertTrue(order.indexOf("POST /v1/me/mandates/c2/revoke") < order.indexOf("DELETE /v1/tafs/taf_1"))
    assertEquals(
      "Its Cards are revoked in KIFF. Its schedule, chats, run reports, memory and key are deleted, and the name Refunds is free. KIFF's receipts stay.",
      words,
    )
  }

  @Test fun theDeleteCarriesTheApprovalKeysSignatureOverItselfAskedWithAFingerprint() = runTest {
    reads()
    transport.answer("POST /v1/me/mandates/c1/revoke", 200)
    transport.answer("POST /v1/me/mandates/c2/revoke", 200)
    transport.answer("DELETE /v1/tafs/taf_1", 200, """{"done":true,"removed":["schedule"],"failed":[]}""")
    val keys = bot.tafs.app.signing.SoftwareKeys()
    val m = model(bot.tafs.app.signing.DeviceSigner(keys, auth))
    m.removeTaf("refunds-1")
    // The fingerprint, for this removal: the approval key unlocks for this one signature.
    assertEquals(listOf("Remove Refunds for good"), auth.fingerprints)
    val header = transport.requestsTo("DELETE /v1/tafs/taf_1").single().headers.getValue("KIFF-Device-Signature")
    val signedAt = header.removePrefix("t=").substringBefore(",v1=")
    val message = bot.tafs.app.kiff.KiffClient.requestMessage("t_01", "DELETE", "/v1/tafs/taf_1", ByteArray(0), signedAt)
    val verified = java.security.Signature.getInstance("SHA256withECDSA").run {
      initVerify(java.security.KeyFactory.getInstance("EC").generatePublic(java.security.spec.X509EncodedKeySpec(keys.approvalPublicKeyDER)))
      update(message)
      verify(java.util.Base64.getDecoder().decode(header.substringAfter(",v1=")))
    }
    assertTrue("signed by the approval key, over the DELETE itself", verified)
  }

  @Test fun noFingerprintMeansNoRemovalEvenOnADebugPhoneWithNoScreenLock() = runTest {
    reads()
    // A debug build on a phone with no screen lock: the demo lets an approval through, never a removal.
    val noLock = FakeAuthenticator(available = false)
    val keys = object : bot.tafs.app.signing.SigningKeys by bot.tafs.app.signing.SoftwareKeys() {
      override val approvalPublicKeyDER: ByteArray = ByteArray(0)
    }
    val m = model(bot.tafs.app.signing.DeviceSigner(keys, noLock, demoWithoutLock = true))
    assertEquals(bot.tafs.app.signing.DeviceSigner.NO_FINGERPRINT, m.removeTaf("refunds-1"))
    assertTrue(noLock.asked.isEmpty())
    assertTrue(transport.requests.none { it.method == "DELETE" || it.url.contains("/mandates/") })
  }

  // The owner's phone, 16 Nov: a closed prompt dimmed the button, which came back with no word. It still removes nothing, and
  // now says so.
  @Test fun aRemovalNobodyConfirmedDoesNothingAndSaysSo() = runTest {
    reads()
    auth.fails = bot.tafs.app.signing.PromptClosed()
    val m = model()
    assertEquals("Not removed. Nothing changed.", m.removeTaf("refunds-1"))
    assertTrue(transport.requests.none { it.method == "DELETE" || it.url.contains("/mandates/") })
  }

  @Test fun aRemovalWhoseFingerWasntRecognizedDoesNothingAndSaysTryAgain() = runTest {
    reads()
    auth.confirms = false
    val m = model()
    assertEquals(bot.tafs.app.model.Words.Approval.notRecognized, m.removeTaf("refunds-1"))
    assertTrue(transport.requests.none { it.method == "DELETE" || it.url.contains("/mandates/") })
  }

  @Test fun aRemovalLeftHalfWaySaysWhatsLeftAndIsFinishedOnTheNextRefresh() = runTest {
    reads()
    transport.answer("POST /v1/me/mandates/c1/revoke", 200)
    transport.answer("POST /v1/me/mandates/c2/revoke", 200)
    transport.answer("DELETE /v1/tafs/taf_1", 200, """{"done":false,"removed":["schedule"],"failed":["history","memory"]}""")
    val m = model()
    assertEquals(
      "Its Cards are revoked in KIFF. Not finished: its runs and chats, memory couldn't be removed. tafs tries again each time it refreshes.",
      m.removeTaf("refunds-1"),
    )
    // tafs cloud lists it as a removal begun: the next refresh finishes it.
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[{"id":"taf_1","name":"Refunds"}]}""")
    m.refresh()
    val deletes = transport.requestsTo("DELETE /v1/tafs/taf_1")
    assertEquals(2, deletes.size)
    // The removal was signed when it began; finishing it, for a taf tafs cloud lists as removing, goes unsigned.
    assertTrue(deletes[0].headers.containsKey("KIFF-Device-Signature"))
    assertFalse(deletes[1].headers.containsKey("KIFF-Device-Signature"))
  }

  // MARK: The Record

  @Test fun aRefreshNamesWhatEachLineActedOnFromTafsCloudsCallsCheckedAgainstKiffsHash() = runTest {
    val hash = "sha256:" + java.security.MessageDigest.getInstance("SHA-256").digest("pi_3Q".toByteArray()).joinToString("") { "%02x".format(it) }
    reads()
    transport.answer(
      "GET /v1/me/activity", 200,
      """{"calls":[{"proposal_id":"p1","action_name":"create_refund","title":"Refund a payment","actor_id":"refunds-1","outcome":"allowed","created_at":"2026-10-28T08:00:00Z","entity_id":"inv_1","on_hash":"$hash","on_arg":"payment_intent"}]}""",
    )
    transport.answer("GET /v1/tafs/taf_1/calls", 200, """{"calls":[{"invocation":"inv_1","value":"pi_3Q"}]}""")
    val m = model()
    // The first read took reads()' empty activity; this one has the call.
    m.refresh()
    val line = m.state.value.record.single { it.entityId == "inv_1" }
    assertEquals("pi_3Q", line.onValue)
    assertEquals(1, transport.requestsTo("GET /v1/tafs/taf_1/calls").size)
  }

  // MARK: What it remembers

  @Test fun whatItRemembersIsReadFromTafsCloudAndForgettingOneTellsIt() = runTest {
    reads()
    transport.answer("GET /v1/tafs/taf_1/memory", 200, """{"notes":[{"id":"n1","path":"/customers/acme.md","content":"Acme pays late.","updated_at":"2026-10-27T09:00:00Z"}]}""")
    transport.answer("DELETE /v1/tafs/taf_1/memory/n1", 200, """{"forgotten":"n1"}""")
    val m = model()
    m.readMemory("refunds-1")
    val note = m.state.value.memories["refunds-1"]!!.single()
    assertEquals("customers · acme", note.title)
    assertTrue(m.forgetAtCloud(note, "refunds-1"))
    assertEquals(1, transport.requestsTo("DELETE /v1/tafs/taf_1/memory/n1").size)
  }

  @Test fun aNoteTafsCloudWouldntForgetComesBackSayingWhy() = runTest {
    reads()
    transport.answer("GET /v1/tafs/taf_1/memory", 200, """{"notes":[{"id":"n1","path":"/a.md","content":"One","updated_at":"2026-10-27T09:00:00Z"}]}""")
    transport.answer("DELETE /v1/tafs/taf_1/memory/n1", 503, """{"error":"unavailable"}""")
    val m = model()
    m.readMemory("refunds-1")
    val note: MemoryNote = m.state.value.memories["refunds-1"]!!.single()
    assertFalse(m.forgetAtCloud(note, "refunds-1"))
    assertEquals(listOf("n1"), m.state.value.memories["refunds-1"]!!.map { it.id })
    assertEquals("It wasn't forgotten. It isn't working on our side right now. Try again later.", m.state.value.memoryErrors["refunds-1"])
  }

  @Test fun notesThatCantBeReadSaySo() = runTest {
    reads()
    transport.answer("GET /v1/tafs/taf_1/memory", 500, """{"error":"down"}""")
    val m = model()
    m.readMemory("refunds-1")
    assertNull(m.state.value.memories["refunds-1"])
    assertEquals("Its notes couldn't be loaded. It isn't working on our side right now. Try again later.", m.state.value.memoryErrors["refunds-1"])
  }

  // MARK: The account's time zone (#464 item 2)

  @Test fun theCardNamesTheClockTafsCloudSays() = runTest {
    reads("""{"tafs":[${taf().dropLast(1)},"time_zone":"Europe/Paris","time_zone_words":"Times in Europe/Paris","schedule_time_zone":"Europe/Paris"}],"others":[],"removing":[]}""")
    val model = model()
    model.refresh()
    assertEquals("Times in Europe/Paris", model.state.value.taf("refunds-1")?.timeZoneWords)
    assertNull("no words while its schedule runs in the account's zone", model.state.value.taf("refunds-1")?.scheduleTimeZoneWords)
  }

  @Test fun aScheduleStillInAnotherZoneSaysSoInTafsCloudsWords() = runTest {
    val words = "Its schedule still uses Europe/Paris. Apply the account's time zone again to update it."
    reads("""{"tafs":[${taf().dropLast(1)},"time_zone":"Europe/London","time_zone_words":"Times in Europe/London","schedule_time_zone":"Europe/Paris","schedule_time_zone_words":"$words"}],"others":[],"removing":[]}""")
    val model = model()
    model.refresh()
    assertEquals(words, model.state.value.taf("refunds-1")?.scheduleTimeZoneWords)
  }

  @Test fun anotherZoneMovesTheSchedulesThenReadsEveryTimeAgain() = runTest {
    reads()
    transport.answer("POST /v1/account/time-zone", 200, """{"time_zone":"Europe/London","updated":1}""")
    val model = model()
    model.refresh()
    val homes = transport.requestsTo("GET /v1/home").size
    model.applyAccountTimeZone()
    assertEquals(1, transport.requestsTo("POST /v1/account/time-zone").size)
    assertEquals("home is read again, in the new zone", homes + 1, transport.requestsTo("GET /v1/home").size)
    assertTrue(model.state.value.activityPages.isEmpty() && model.state.value.runPages.isEmpty() && model.state.value.tafSetups.isEmpty())
    assertNull(model.state.value.timeZoneError)
  }

  @Test fun aPageReadInTheOldZoneIsDroppedWhenItLandsAfterTheZoneChanged() = runTest {
    reads()
    transport.answer("GET /v1/tafs/taf_1/activity", 200, """{"entries":[],"groups":[],"filters":[],"filter":"all","revision":"old-zone"}""")
    transport.answer("POST /v1/account/time-zone", 200, """{"time_zone":"Europe/London","updated":1}""")
    val model = model()
    model.refresh()
    transport.hold("GET /v1/tafs/taf_1/activity")
    val read = launch { model.loadActivityPage("refunds-1", "all") }
    testScheduler.runCurrent()
    model.applyAccountTimeZone()
    transport.release("GET /v1/tafs/taf_1/activity")
    read.join()
    assertTrue("the page read in the old zone isn't shown", model.state.value.activityPages.isEmpty())
  }

  @Test fun aPartlyMovedScheduleSaysSoInTafsCloudsWords() = runTest {
    reads()
    transport.answer("POST /v1/account/time-zone", 503,
      """{"error":"Your account's time zone changed, but some schedules still need to move. Try again.","words":"Your account's time zone changed, but some schedules still need to move. Try again."}""")
    val model = model()
    model.refresh()
    model.applyAccountTimeZone()
    assertEquals("Your account's time zone changed, but some schedules still need to move. Try again.", model.state.value.timeZoneError)
  }

  @Test fun homeTakesTafsCloudsNeedsYouCount() = runTest {
    reads("""{"tafs":[${taf()}],"others":[],"removing":[],"needs_you":{"count":2,"words":"2 need you."}}""")
    val model = model()
    model.refresh()
    assertEquals(2, model.state.value.needsYouCount)
    assertEquals("2 need you.", model.state.value.needsYouWords)
  }

  // Home's first line is tafs cloud's: the app counted a new taf with no schedule as "0 tafs working".
  @Test fun homesFirstLineIsTafsCloudsElseTheAppsOwnCount() = runTest {
    reads("""{"tafs":[${taf()}],"others":[],"removing":[],"headline":{"words":"1 taf ready."}}""")
    val model = model()
    model.refresh()
    assertEquals("1 taf ready.", model.state.value.headlineWords)
    // A tafs cloud from before it: the app's own count stands in.
    reads("""{"tafs":[${taf()}],"others":[],"removing":[]}""")
    model.refresh()
    assertEquals(bot.tafs.app.model.Words.Home.working(count = model.state.value.workingCount), model.state.value.headlineWords)
  }

  @Test fun theCardsBehindAreEachAShadeDarkerNeverHidden() {
    assertEquals(0f, bot.tafs.app.views.behindShade(0))
    val shades = (1..6).map { bot.tafs.app.views.behindShade(it) }
    assertTrue(shades.zipWithNext().all { (a, b) -> b >= a } && shades.first() > 0f)
    assertTrue(shades.all { it <= 0.32f })
  }

  /**
   * A runs read stopped before tafs cloud answers (its view went away) keeps no entry, so the next look reads it again rather than
   * finding an empty list that isn't being read. A More stopped after a page was read keeps that page, no longer reading.
   */
  @Test fun aRunsReadStoppedBeforeItsAnswerKeepsNothingAndOneAfterAPageKeepsIt() = runTest {
    reads()
    val m = model()
    val runs = "GET /v1/tafs/taf_1/work/runs"
    transport.hold(runs)
    val stopped = launch { m.loadRunPage("refunds-1") }
    testScheduler.runCurrent()
    assertEquals(true, m.state.value.runPages["refunds-1:false"]?.loading)
    stopped.cancel()
    stopped.join()
    assertNull(m.state.value.runPages["refunds-1:false"])
    transport.release(runs)

    transport.answer(runs, 200, """{"requests":[],"next_cursor":"c2"}""")
    m.loadRunPage("refunds-1")
    assertEquals(1, m.state.value.runPages["refunds-1:false"]?.pages?.size)
    transport.hold(runs)
    val more = launch { m.loadRunPage("refunds-1", more = true) }
    testScheduler.runCurrent()
    more.cancel()
    more.join()
    val kept = m.state.value.runPages["refunds-1:false"]
    assertEquals(1, kept?.pages?.size)
    assertEquals(false, kept?.loading)
    transport.release(runs)
  }
}
