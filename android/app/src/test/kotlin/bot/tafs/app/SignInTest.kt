package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.Mode
import bot.tafs.app.app.SampleStore
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffError
import bot.tafs.app.signing.ApprovalSigning
import java.io.File
import java.io.IOException
import java.time.Instant
import java.util.Base64
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class SignInTest {
  private val t0 = Instant.parse("2026-10-28T09:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val signer: ApprovalSigning = softwareSigner()

  private val me = """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}"""
  private val token = """{"access_token":"at_1","expires_in":3600,"tenant":"t_01","subject":"user_1"}"""

  /** A model on virtual time, so a poll that waits seconds takes none. */
  private fun TestScope.model(store: SampleStore? = null, start: Boolean = false): AppModel =
    testModel(store = store, transport = transport, secrets = secrets, signer = signer, clock = { t0.plusMillis(currentTime) }, start = start)

  /**
   * Signed in by pairing with the terms the welcome showed ticked: the one sign-in here that polls KIFF ([AppModel.finishPairSignIn]
   * through the same wait as Approve again), so its waits stand for both. [interval] is the least time between two claims.
   */
  private suspend fun AppModel.pairIn(interval: Int = 5) {
    pairClaimIntervalSeconds = interval
    finishPairSignIn(startPairSignIn(), "2026-11-14")
  }

  private fun fingerprintOfOurApprovalKey() = KiffClient.fingerprint(signer.approvalPublicKeyDER)

  private fun approved() {
    transport.answer("POST /v1/pair/claim", 200, token)
    transport.answer("GET /v1/me", 200, me)
    transport.answer("POST /v1/me/device/approval-key", 200, """{"fingerprint":"${fingerprintOfOurApprovalKey()}"}""")
  }

  // MARK: Starting

  @Test fun theModelStartsWithNothingUntilItIsAskedToRestore() = runTest {
    val m = model()
    assertEquals(Mode.signedOut, m.state.value.mode)
    assertFalse(m.state.value.signedIn)
    assertFalse(m.state.value.ready)
  }

  /**
   * The one sign-in (docs/onboarding.md): this app starts no device-code sign-in, so no session is made without the terms
   * version the person ticked on the welcome. The sample's "Sign in with KIFF" goes back to the welcome, asking KIFF nothing.
   */
  @Test fun theSamplesSignInGoesBackToTheWelcomeAndAsksKiffNothing() = runTest {
    val file = File.createTempFile("sample", ".json").also { it.delete() }
    try {
      val m = model(SampleStore(file), start = true)
      m.startSample()
      assertEquals(Mode.sample, m.state.value.mode)
      m.signInFromSample()
      assertEquals(Mode.signedOut, m.state.value.mode)
      assertTrue("nothing asked of KIFF", transport.requests.isEmpty())
    } finally {
      file.delete()
    }
  }

  /** No code in the app starts a device-code sign-in, KIFF's way in with no terms version: it can't come back unnoticed. */
  @Test fun noWayInStartsADeviceCodeSignIn() {
    // The path whole, or built in parts ("device/" + "start"): either way it's KIFF's device-code start.
    val start = Regex("""device/\s*"?\s*\+?\s*"?\s*start""")
    val app = java.io.File("src/main/kotlin").walk().filter { it.extension == "kt" }.filter { start.containsMatchIn(it.readText()) }.toList()
    assertTrue("a device-code sign-in in $app", app.isEmpty())
  }

  /** A pairing claim carries the terms version the welcome showed ticked, which KIFF records for this device. */
  @Test fun aPairClaimCarriesTheTickedTermsVersion() = runTest {
    approved()
    model().pairIn()
    val claim = transport.requestsTo("POST /v1/pair/claim").single()
    assertEquals("2026-11-14", KiffClient.json.parseToJsonElement(String(claim.body!!)).jsonObject["terms_version"]?.jsonPrimitive?.content)
  }

  /** A device-code sign-in an older version kept goes at the next start: nothing reads it any more. */
  @Test fun aCodeAnOlderVersionKeptIsDeletedAtStart() = runTest {
    secrets.save("""{"start":{"device_code":"dc_1"}}""", AppModel.PENDING_SIGN_IN)
    model().restore()
    assertNull(secrets.load(AppModel.PENDING_SIGN_IN))
  }

  // MARK: Finishing

  @Test fun approvingInTheBrowserSignsThePhoneInAndKeepsTheSessionOnThePhone() = runTest {
    transport.answer("POST /v1/pair/claim", 400, """{"error":"authorization_pending"}""")
    transport.answer("POST /v1/pair/claim", 400, """{"error":"authorization_pending"}""")
    transport.answer("POST /v1/pair/claim", 200, token)
    transport.answer("GET /v1/me", 200, me)
    transport.answer("POST /v1/me/device/approval-key", 200, """{"fingerprint":"${fingerprintOfOurApprovalKey()}"}""")
    val m = model()
    m.pairIn()
    val s = m.state.value
    assertEquals(Mode.kiff, s.mode)
    assertEquals("Acme Pay", s.accountLabel)
    assertEquals("at_1", secrets.load(AppModel.TOKEN))
    assertEquals("t_01", secrets.load(AppModel.TENANT))
    assertEquals("1", secrets.load(AppModel.KEYED))
    assertEquals(3, transport.requestsTo("POST /v1/pair/claim").size)
  }

  @Test fun theSessionIsUsedAsABearerAfterwards() = runTest {
    approved()
    model().pairIn()
    assertEquals("Bearer at_1", transport.requestsTo("GET /v1/me").single().headers["Authorization"])
  }

  @Test fun theApprovalKeyIsRegisteredSignedByTheCurrentKeyAndRemembered() = runTest {
    approved()
    val m = model()
    m.pairIn()
    val register = transport.requestsTo("POST /v1/me/device/approval-key").single()
    assertNotNull(register.headers["KIFF-Device-Signature"])
    assertEquals(fingerprintOfOurApprovalKey(), secrets.load(AppModel.APPROVAL_KEYED))
  }

  @Test fun aKeyKiffHoldsAlreadyThatIsOursCounts() = runTest {
    transport.answer("POST /v1/pair/claim", 200, token)
    transport.answer("GET /v1/me", 200, me)
    transport.answer("POST /v1/me/device/approval-key", 409, """{"error":"approval_key_exists","fingerprint":"${fingerprintOfOurApprovalKey().uppercase()}"}""")
    model().pairIn()
    assertEquals(fingerprintOfOurApprovalKey(), secrets.load(AppModel.APPROVAL_KEYED))
  }

  @Test fun aKeyKiffHoldsThatIsAnotherPhonesDoesNotCount() = runTest {
    transport.answer("POST /v1/pair/claim", 200, token)
    transport.answer("GET /v1/me", 200, me)
    transport.answer("POST /v1/me/device/approval-key", 409, """{"error":"approval_key_exists","fingerprint":"0000 1111 2222 3333"}""")
    model().pairIn()
    assertNull(secrets.load(AppModel.APPROVAL_KEYED))
  }

  @Test fun aKiffWithoutTheRouteYetLeavesTheCurrentKeySigning() = runTest {
    transport.answer("POST /v1/pair/claim", 200, token)
    transport.answer("GET /v1/me", 200, me)
    // No answer queued for the approval key: a 404.
    val m = model()
    m.pairIn()
    assertEquals(Mode.kiff, m.state.value.mode)
    assertNull(secrets.load(AppModel.APPROVAL_KEYED))
  }

  @Test fun signingInClearsTheSampleOffTheScreenButNotOffThePhone() = runTest {
    val file = File.createTempFile("sample", ".json").also { it.delete() }
    try {
      val m = model(SampleStore(file), start = true)
      assertTrue(m.state.value.tafs.isNotEmpty())
      val saved = file.readText()
      approved()
      m.pairIn()
      assertTrue(m.state.value.tafs.isEmpty())
      assertTrue(m.state.value.held.isEmpty())
      // The sample's file is as it was: it only goes when the owner clears it.
      assertEquals(saved, file.readText())
      // And nothing the sample does touches it while signed in.
      m.playNextDemoActions()
      assertEquals(saved, file.readText())
    } finally {
      file.delete()
    }
  }

  /** A phone whose alerts are on and allowed, for what a sign-in registers. */
  private val pushOn = object : bot.tafs.app.push.PushPlatform {
    override val available = true
    override suspend fun allowed() = true
    override suspend fun token(): String? = "fcm_token_1"
  }

  @Test fun theAccountLoadsToTheEndWhenTheSignInScreenGoesAway() = runTest {
    approved()
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("POST /v1/push", 200, """{"answers":true,"alerts":true}""")
    secrets.save("1", AppModel.ALERTS_ON)
    val m = testModel(transport = transport, secrets = secrets, signer = signer, clock = { t0.plusMillis(currentTime) }, start = false, push = pushOn)
    // The account's first read waits, as a slow network does, while the sign-in screen leaves and its coroutine is cancelled.
    val slow = transport.holdNext("GET /v1/me")
    val screen = launch { m.pairIn() }
    advanceTimeBy(6_000)
    runCurrent()
    assertTrue("the token came", transport.requestsTo("POST /v1/pair/claim").isNotEmpty())
    screen.cancel()
    slow.complete(Unit)
    advanceUntilIdle()
    assertEquals(Mode.kiff, m.state.value.mode)
    assertTrue("Home isn't left on Loading your tafs…", m.state.value.listLoaded)
    assertTrue("the list was read", transport.requestsTo("GET /v1/home").isNotEmpty())
    // The rest of the sign-in too: the phone's approval key is registered, and its alerts with tafs cloud.
    assertEquals(1, transport.requestsTo("POST /v1/me/device/approval-key").size)
    assertEquals("1", secrets.load(AppModel.KEYED))
    assertEquals(1, transport.requestsTo("POST /v1/push").size)
  }

  @Test fun anApprovalDeclinedInTheBrowserIsKiffsWords() = runTest {
    transport.answer("POST /v1/pair/claim", 400, """{"error":"access_denied"}""")
    try { model().pairIn(); fail() } catch (e: KiffError.Server) { assertEquals("access_denied", e.message) }
    assertNull(secrets.load(AppModel.TOKEN))
  }

  @Test fun theCodeExpiringEndsIt() = runTest {
    transport.answer("POST /v1/pair/claim", 400, """{"error":"authorization_pending"}""")
    val m = model()
    try { m.pairIn(); fail() } catch (_: KiffError.Expired) {}
    assertNull(secrets.load(AppModel.TOKEN))
    assertEquals(Mode.signedOut, m.state.value.mode)
  }

  @Test fun anExpiredTokenAnswerEndsItToo() = runTest {
    transport.answer("POST /v1/pair/claim", 400, """{"error":"expired_token"}""")
    try { model().pairIn(); fail() } catch (_: KiffError.Expired) {}
  }

  /** Each claim waits its interval: three claims take three waits. The least KIFF's own interval may go is pinned in RelinkTest. */
  @Test fun pollingKeepsToTheInterval() = runTest {
    transport.answer("POST /v1/pair/claim", 400, """{"error":"authorization_pending"}""")
    transport.answer("POST /v1/pair/claim", 400, """{"error":"authorization_pending"}""")
    transport.answer("POST /v1/pair/claim", 200, token)
    transport.answer("GET /v1/me", 200, me)
    model().pairIn(interval = 2)
    assertEquals(3, transport.requestsTo("POST /v1/pair/claim").size)
    assertTrue("three polls take at least three waits of 2 s, took $currentTime ms", currentTime >= 6_000)
  }

  @Test fun slowDownWaitsLonger() = runTest {
    transport.answer("POST /v1/pair/claim", 400, """{"error":"slow_down"}""")
    transport.answer("POST /v1/pair/claim", 200, token)
    transport.answer("GET /v1/me", 200, me)
    model().pairIn(interval = 5)
    // 5 s, then 5 + 5 s.
    assertTrue("took $currentTime ms", currentTime >= 15_000)
  }

  @Test fun aDroppedConnectionWhilePollingIsPolledThrough() = runTest {
    transport.drop("POST /v1/pair/claim")
    transport.answer("POST /v1/pair/claim", 200, token)
    transport.answer("GET /v1/me", 200, me)
    val m = model()
    m.pairIn()
    assertEquals(Mode.kiff, m.state.value.mode)
  }

  @Test fun comingBackFromTheBrowserPollsAtOnce() = runTest {
    transport.answer("POST /v1/pair/claim", 200, token)
    transport.answer("GET /v1/me", 200, me)
    val m = model()
    m.nudgeSignIn()
    m.pairIn(interval = 30)
    assertEquals("nothing waited", 0L, currentTime)
    assertEquals(Mode.kiff, m.state.value.mode)
  }

  /**
   * Back from the browser soon after a poll: KIFF refuses a poll that comes sooner than its interval after the last one
   * (`slow_down`, and it starts its count again), and each `slow_down` adds 5 s to every wait after it. Polling at once
   * there turned a 5 s wait into 10 s or more on a real phone (177: "You're connected." about 20 s after signing in).
   * So the nudge polls as soon as the interval since the last poll allows, never sooner, and the session lands then.
   */
  @Test fun comingBackSoonAfterAPollWaitsOnlyForTheIntervalNotPastIt() = runTest {
    transport.answer("POST /v1/pair/claim", 400, """{"error":"authorization_pending"}""")
    transport.answer("POST /v1/pair/claim", 200, token)
    transport.answer("GET /v1/me", 200, me)
    val m = model()
    backgroundScope.launch { m.pairIn(interval = 5) }
    advanceTimeBy(5_001)
    assertEquals("the first poll, at 5 s", 1, transport.requestsTo("POST /v1/pair/claim").size)
    // The person approves in the browser and comes back 2 s after that poll.
    advanceTimeBy(2_000)
    m.nudgeSignIn()
    // Past the next half-second slice, where the nudge used to poll at once.
    advanceTimeBy(1_000)
    assertEquals("not polled 2-3 s after the last: KIFF would answer slow_down", 1, transport.requestsTo("POST /v1/pair/claim").size)
    // 5 s after the last poll, not 10: the session lands then.
    advanceTimeBy(2_100)
    runCurrent()
    assertEquals(2, transport.requestsTo("POST /v1/pair/claim").size)
    assertEquals(Mode.kiff, m.state.value.mode)
  }

  // MARK: Restoring

  @Test fun aKeptSessionIsShownAtOnceNotAfterTheNetwork() = runTest {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    val seen = mutableListOf<Pair<Boolean, Boolean>>()
    val m = model()
    // Every time the state changes while restoring, what the screens would draw.
    val job = launch(UnconfinedTestDispatcher(testScheduler)) { m.state.collect { seen += it.ready to it.listLoaded } }
    m.restore()
    job.cancel()
    // It was ready before its list was loaded: the list said it was loading in between.
    val firstReady = seen.indexOfFirst { it.first }
    assertTrue(seen.toString(), firstReady >= 0 && !seen[firstReady].second)
  }

  @Test fun withNothingKeptTheOwnerSeesTheFirstScreen() = runTest {
    val m = model()
    m.restore()
    assertTrue(m.state.value.ready)
    assertEquals(Mode.signedOut, m.state.value.mode)
  }

  @Test fun aSavedSampleComesBack() = runTest {
    val file = File.createTempFile("sample", ".json").also { it.delete() }
    try {
      model(SampleStore(file), start = true)
      val again = model(SampleStore(file))
      again.restore()
      assertEquals(Mode.sample, again.state.value.mode)
      assertEquals(5, again.state.value.tafs.size)
    } finally {
      file.delete()
    }
  }

  @Test fun aKeptSessionGoesOnWithoutSigningInAgain() = runTest {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(fingerprintOfOurApprovalKey(), AppModel.APPROVAL_KEYED)
    transport.answer("GET /v1/me", 200, me)
    val m = model()
    m.restore()
    val s = m.state.value
    assertTrue(s.ready)
    assertEquals(Mode.kiff, s.mode)
    assertEquals("Acme Pay", s.accountLabel)
    assertEquals("Bearer at_1", transport.requestsTo("GET /v1/me").single().headers["Authorization"])
    // The approval key KIFF holds is ours: nothing to register.
    assertTrue(transport.requestsTo("POST /v1/me/device/approval-key").isEmpty())
  }

  @Test fun aSessionFromBeforeTheApprovalKeyRegistersItOnce() = runTest {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    transport.answer("GET /v1/me", 200, me)
    transport.answer("POST /v1/me/device/approval-key", 200, """{"fingerprint":"${fingerprintOfOurApprovalKey()}"}""")
    val m = model()
    m.restore()
    assertEquals(1, transport.requestsTo("POST /v1/me/device/approval-key").size)
    assertEquals(fingerprintOfOurApprovalKey(), secrets.load(AppModel.APPROVAL_KEYED))
  }

  @Test fun aKeptSessionBeatsASavedSample() = runTest {
    val file = File.createTempFile("sample", ".json").also { it.delete() }
    try {
      model(SampleStore(file), start = true)
      secrets.save("at_1", AppModel.TOKEN)
      secrets.save("t_01", AppModel.TENANT)
      transport.answer("GET /v1/me", 200, me)
      val m = model(SampleStore(file))
      m.restore()
      assertEquals(Mode.kiff, m.state.value.mode)
    } finally {
      file.delete()
    }
  }

  @Test fun kiffEndingTheSessionSignsTheOwnerOutWithTheWordsToSignInAgain() = runTest {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    // KIFF refuses the session, and tafs cloud, which asks KIFF who it is, does too: KIFF's answer is the one read.
    transport.answer("GET /v1/me", 401, """{"error":"unauthorized"}""")
    transport.answer("GET /v1/me/card-exceptions", 401, """{"error":"unauthorized"}""")
    transport.answer("GET /v1/home", 401, """{"error":"unauthorized"}""")
    val m = model()
    m.restore()
    val s = m.state.value
    assertEquals(Mode.signedOut, s.mode)
    assertEquals("Signed out of KIFF. Sign in again.", s.lastError)
    assertNull(secrets.load(AppModel.TOKEN))
    // KIFF ended it: no logout is sent for a session it has already closed.
    assertTrue(transport.requestsTo("POST /v1/auth/device/logout").isEmpty())
  }

  @Test fun aNetworkThatIsDownLeavesTheSessionAloneForNextTimeAndSaysSo() = runTest {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    for (route in listOf("GET /v1/me", "GET /v1/me/card-exceptions", "GET /v1/home", "GET /v1/me/activity")) transport.drop(route)
    val m = model()
    m.restore()
    assertEquals(Mode.kiff, m.state.value.mode)
    assertEquals("at_1", secrets.load(AppModel.TOKEN))
    assertEquals("Can't reach KIFF", m.state.value.unreachable)
    assertEquals(null, m.state.value.lastError)
    // The list wasn't read: it says so, and is never shown as loaded and empty.
    assertTrue(m.state.value.listUnread)
  }

  // MARK: Signing out

  @Test fun signingOutTellsKiffAndLeavesNothingOnThePhone() = runTest {
    approved()
    transport.answer("POST /v1/auth/device/logout", 200)
    val m = model()
    m.pairIn()
    m.signOut()
    val s = m.state.value
    assertEquals(Mode.signedOut, s.mode)
    assertNull(s.kiffAccount)
    assertEquals(1, transport.requestsTo("POST /v1/auth/device/logout").size)
    for (account in listOf(AppModel.TOKEN, AppModel.TENANT, AppModel.KEYED, AppModel.APPROVAL_KEYED)) assertNull(secrets.load(account))
  }

  @Test fun signingOutStillSignsOutWhenKiffCannotBeReached() = runTest {
    approved()
    transport.drop("POST /v1/auth/device/logout")
    val m = model()
    m.pairIn()
    m.signOut()
    assertEquals(Mode.signedOut, m.state.value.mode)
    assertNull(secrets.load(AppModel.TOKEN))
  }

  @Test fun clearingTheSampleLeavesNothingAndTellsKiffNothing() = runTest {
    val file = File.createTempFile("sample", ".json").also { it.delete() }
    try {
      val m = model(SampleStore(file), start = true)
      assertTrue(file.exists())
      m.signOut()
      assertFalse(file.exists())
      assertEquals(Mode.signedOut, m.state.value.mode)
      assertTrue(transport.requests.isEmpty())
    } finally {
      file.delete()
    }
  }

  @Test fun theNextSessionNeverSeesTheLastOnesAccount() = runTest {
    approved()
    transport.answer("POST /v1/auth/device/logout", 200)
    val m = model()
    m.pairIn()
    assertEquals("Acme Pay", m.state.value.accountLabel)
    m.signOut()
    assertNull(m.state.value.accountLabel)
  }
}

