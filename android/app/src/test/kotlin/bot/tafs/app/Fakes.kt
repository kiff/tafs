package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.SampleStore
import bot.tafs.app.kiff.HttpRequest
import bot.tafs.app.kiff.HttpResponse
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SecretStore
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.Transport
import bot.tafs.app.signing.ApprovalSigning
import bot.tafs.app.signing.Authenticator
import bot.tafs.app.signing.DeviceSigner
import bot.tafs.app.signing.SoftwareKeys
import java.io.IOException
import java.net.URI
import java.time.Instant

/** The person at the prompt: confirms or doesn't, and remembers what they were asked. */
class FakeAuthenticator(var confirms: Boolean = true, var available: Boolean = true) : Authenticator {
  val asked = mutableListOf<String>()

  /** What a fingerprint was asked for, to unlock the approval key for one signature. */
  val fingerprints = mutableListOf<String>()

  /** What happens while the prompt is up: time passing, say. */
  var whilePrompted: () -> Unit = {}

  /** What the ask throws instead of answering. */
  var fails: Exception? = null

  /** How long the answer takes: a prompt that never opened answers late, if ever. */
  var waitMs: Long = 0

  override val canAuthenticate: Boolean get() = available

  override suspend fun authenticate(reason: String): Boolean {
    asked += reason
    whilePrompted()
    if (waitMs > 0) kotlinx.coroutines.delay(waitMs)
    fails?.let { throw it }
    return confirms
  }

  override suspend fun authenticate(reason: String, signature: java.security.Signature): Boolean {
    asked += reason
    whilePrompted()
    fingerprints += reason
    if (waitMs > 0) kotlinx.coroutines.delay(waitMs)
    fails?.let { throw it }
    return confirms
  }
}

/**
 * KIFF as the tests need it: each "METHOD /path" is answered in turn by what was queued for it, the
 * last answer again once the queue is spent; a request nothing was queued for is a 404. Every request
 * made is kept.
 */
class FakeTransport : Transport {
  /** A stream a test keeps open its own way (one that goes quiet): given for the requests it answers, else the answer, whole. */
  var openStream: (suspend (HttpRequest) -> bot.tafs.app.kiff.StreamedResponse?)? = null

  override suspend fun stream(request: HttpRequest): bot.tafs.app.kiff.StreamedResponse =
    openStream?.invoke(request) ?: super.stream(request)

  /** Kept from any thread: a model's own background work may be sending while a test reads. */
  private val log: MutableList<HttpRequest> = mutableListOf()

  /**
   * Every request so far, as a copy taken under the lock: a test reads it while the model's background work may still be
   * sending, and iterating the live list then throws (ConcurrentModificationException).
   */
  val requests: List<HttpRequest> get() = synchronized(log) { log.toList() }
  private val queued = mutableMapOf<String, MutableList<Any>>()
  private val used = mutableMapOf<String, Int>()

  fun answer(key: String, status: Int, body: String = "{}", headers: Map<String, String> = emptyMap()) = queue(key, HttpResponse(status, body.toByteArray(), headers))

  /** An answer of raw bytes (an image), for a body that isn't text. */
  fun answerBytes(key: String, status: Int, body: ByteArray) = queue(key, HttpResponse(status, body, emptyMap()))

  /** Forgets every answer and request: a test that tries several answers in turn starts each from nothing. */
  fun reset() = synchronized(this) {
    queued.clear()
    used.clear()
    synchronized(log) { log.clear() }
  }

  /** The network failing: no answer at all. */
  fun drop(key: String) = queue(key, IOException("The network dropped"))
  /** The next request to [key] fails with [e], such as a connection that was never made. */
  fun fail(key: String, e: IOException) = queue(key, e)

  private fun queue(key: String, what: Any) = synchronized(this) {
    queued.getOrPut(key) { mutableListOf() } += what
  }

  fun requestsTo(key: String): List<HttpRequest> = synchronized(log) { log.filter { key(it) == key } }

  private val held = mutableMapOf<String, kotlinx.coroutines.CompletableDeferred<Unit>>()

  /** Requests to [key] wait, unanswered, until [release]: as a slow upload. */
  fun hold(key: String) = synchronized(this) { held[key] = kotlinx.coroutines.CompletableDeferred() }

  /** Requests to [key] block their thread for [ms] before answering, as a slow network's blocking read does: no cancelling it. */
  fun blockFor(key: String, ms: Long) = synchronized(this) { blocked[key] = ms }
  private val blocked = mutableMapOf<String, Long>()

  fun release(key: String) = synchronized(this) { held.remove(key) }?.complete(Unit)

  private val heldOnce = mutableMapOf<String, kotlinx.coroutines.CompletableDeferred<Unit>>()

  /** Only the next request to [key] waits until the answer's deferred completes: a slow answer that comes back late. */
  fun holdNext(key: String): kotlinx.coroutines.CompletableDeferred<Unit> =
    kotlinx.coroutines.CompletableDeferred<Unit>().also { synchronized(this) { heldOnce[key] = it } }

  private fun key(r: HttpRequest) = "${r.method} ${URI.create(r.url).path}"

  /** How many requests are waiting on a hold right now: a test waits for one to be held before it moves on. */
  val holding = java.util.concurrent.atomic.AtomicInteger()

  override suspend fun send(request: HttpRequest): HttpResponse {
    synchronized(this) { heldOnce.remove(key(request)) ?: held[key(request)] }?.let { gate ->
      holding.incrementAndGet()
      try { gate.await() } finally { holding.decrementAndGet() }
    }
    synchronized(this) { blocked[key(request)] }?.let { Thread.sleep(it) }
    val next = synchronized(this) {
      synchronized(log) { log += request }
      // An answer for this exact query, where a test gave one ("GET /path?a=1"); else the path's, as every other request.
      val key = URI.create(request.url).rawQuery?.let { key(request) + "?" + it }?.takeIf { queued.containsKey(it) } ?: key(request)
      val list = queued[key] ?: return HttpResponse(404, """{"error":"not_found"}""".toByteArray())
      val i = used.getOrDefault(key, 0)
      used[key] = i + 1
      list[minOf(i, list.size - 1)]
    }
    return when (next) {
      is IOException -> throw next
      else -> next as HttpResponse
    }
  }
}

fun softwareSigner(
  auth: FakeAuthenticator = FakeAuthenticator(),
  clock: () -> Instant = { Instant.parse("2026-10-28T09:00:00Z") },
): ApprovalSigning = DeviceSigner(SoftwareKeys(), auth)

/** A model whose owner confirms (or not, as [auth] says) with software keys, on the sample unless [start] is false. */
fun testModel(
  auth: FakeAuthenticator = FakeAuthenticator(),
  store: SampleStore? = null,
  clock: () -> Instant = { Instant.parse("2026-10-28T09:00:00Z") },
  sampleReplyDelayMs: Long = 0,
  transport: FakeTransport = FakeTransport(),
  secrets: SecretStore = InMemorySecretStore(),
  signer: ApprovalSigning = softwareSigner(auth, clock),
  start: Boolean = true,
  /** Where a chat is followed while a run is at work: a test's own background scope, on virtual time. */
  scope: kotlinx.coroutines.CoroutineScope? = null,
  push: bot.tafs.app.push.PushPlatform = bot.tafs.app.push.NoPush,
  vendorSignIn: bot.tafs.app.kiff.VendorSignIn = bot.tafs.app.kiff.NoVendorSignIn,
  appSignInTab: bot.tafs.app.kiff.VendorSignIn = bot.tafs.app.kiff.NoVendorSignIn,
  /** Where files opened full size go: a test's own folder. */
  openedFiles: java.io.File = java.nio.file.Files.createTempDirectory("opened").toFile(),
  chromePins: bot.tafs.app.kiff.ChromePins = bot.tafs.app.kiff.ChromePins.InMemory(),
) = AppModel(
  store, signer, KiffClient(transport), TafsCloud(transport), secrets,
  clock = clock, sampleReplyDelayMs = sampleReplyDelayMs, followScope = scope, push = push,
  planque = bot.tafs.app.kiff.PlanqueClient(transport), vendorSignIn = vendorSignIn, appSignInTab = appSignInTab, openedFiles = openedFiles,
  chromePins = chromePins,
).also { if (start) it.startSample() }
