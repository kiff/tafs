package bot.tafs.app.kiff

import bot.tafs.app.model.Words
import java.security.MessageDigest
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** planque's refusal, or the reason nothing was sent. */
sealed class PlanqueError(message: String?) : Exception(message) {
  /** No signer is set: this step needs the owner's confirmation first. */
  data object NotSigning : PlanqueError(null) { override val message: String get() = Words.Error.needsConfirmationFirst }

  /** This device's id in KIFF couldn't be read: planque takes no signature without it, so nothing is sent. */
  data object NoDevice : PlanqueError(null) { override val message: String get() = Words.Error.noDeviceName }

  /** The grant's digest isn't the hash of the request shown: nothing is approved. */
  data object DigestMismatch : PlanqueError(null) { override val message: String get() = Words.Error.requestMismatch }

  /** planque's refusal: its status, its words ([message]) and its [code], when it sends one (`vendor_refused_client`…). */
  /** planque refused: its status, its reason ([message], for the code), its [code], and [words], its line for the person, when sent. */
  class Server(val status: Int, message: String, val code: String? = null, val words: String? = null) : PlanqueError(message)

  /** Signed in an approval window that has ended (kiff/tafs#494): nothing was done; a new window, then the same call again. */
  class WindowRequired(message: String) : PlanqueError(message)
}

/** One tool of a grant's request. */
@Serializable
data class GrantTool(
  val tool: String,
  val name: String? = null,
  /** What it does, in the owner's words, as Setup asked for it. */
  val title: String? = null,
  @SerialName("read_only") val readOnly: Boolean? = null,
  /** Setup's own read, on Setup's reader Card, never the taf's. */
  @SerialName("setup_reads") val setupReads: Boolean? = null,
) {
  /** One of the taf's own tools, not Setup's read. */
  val tafs: Boolean get() = setupReads != true

  /** Its name in KIFF and at the relay: the Card's action. */
  val action: String get() = name ?: tool

  /** What the owner reads for it: its title, else its action in words. */
  val words: String get() = KiffMapping.name(action, title)
}

@Serializable
data class GrantRequest(
  val server: String = "",
  val agent: String = "",
  val tools: List<GrantTool> = emptyList(),
  /** `api_key` for a vendor reached with a key the owner gives; none for one signed in to. */
  val kind: String? = null,
  /**
   * The connection's `kiff.profile.v1` (KIFF's profile contract), when planque sends one: inside the request, so the grant's digest the phone
   * checks covers it. The phone asks KIFF for its words and signs both digests on approval.
   */
  val profile: kotlinx.serialization.json.JsonObject? = null,
  /** A managed provider's connection: which provider and toolkit it is (`{provider, toolkit}`). */
  val connector: GrantConnector? = null,
  /** A browser grant's limits as planque holds them. The grant's digest covers them, so what the owner was shown is what is read here. */
  val browser: GrantBrowser? = null,
) {
  /** A grant that uses the owner's own paired Chrome: approved only with this phone's signature over its sites (`chrome_sites_sig`). */
  val usesOwnChrome: Boolean get() = browser?.driver == GrantBrowser.EXTENSION
}

/** A browser grant's limits: which browser drives it, the paired Chrome an extension grant uses, and every site it may reach. */
@Serializable
data class GrantBrowser(
  val driver: String? = null,
  val chrome: String? = null,
  val sites: List<String>? = null,
  /** The name of the owner's Chrome it runs in, as planque sets it from the pairing ("Your Chrome" 2). */
  @SerialName("chrome_name") val chromeName: String? = null,
) {
  companion object {
    /** The driver of a grant that uses the owner's own Chrome; none for planque's hosted browser. */
    const val EXTENSION = "extension"
  }
}

/** The catalog entry of a managed Slack bot connection. */
const val SLACK_BOT_ENTRY = "connector:composio:slackbot"

/** A managed provider's connection, as planque names it: `composio`, and its toolkit, such as `slackbot`. */
@Serializable
data class GrantConnector(val provider: String? = null, val toolkit: String? = null)

/** A Slack channel the taf's Slack bot can see, for a Slack door: its ID, its name, and whether it's private. */
@Serializable
data class SlackChannel(val id: String, val name: String = "", val private: Boolean = false)

/** planque's live sign-in view for a browser connection: its one-time URL, when it lapses, and its words. */
@Serializable
data class SiteSignInView(val view: String, val expires: String? = null, val words: String? = null)

/** The bot a bot connection's token is, as planque shows it. */
@Serializable
data class BotView(val id: Long = 0, val username: String = "")

@Serializable
private data class SlackChannels(val channels: List<SlackChannel> = emptyList())

/** A trigger planque subscribed for a grant: its id, to remove it again. */
@Serializable
data class GrantTrigger(val id: String? = null, val trigger: String? = null) {
  val key: String? get() = id ?: trigger
}

@Serializable
data class GrantEvent(
  /** RFC 3339, as planque writes it (Go's nanoseconds included). */
  val at: String = "",
  /** In the owner's words, as planque writes it: the device's name, never an id. */
  val what: String = "",
)

/** A connection's health, planque's: [state] working, paused, signed_out, unfinished, waiting or ended; [ok] only while it works. */
@Serializable
data class GrantHealth(val state: String = "", val ok: Boolean = false, val words: String = "", val at: String? = null)

/**
 * One thing the person can do with a connection, as planque offers it: [words] on the button, [how] the call it is (`approve`, a
 * sign-in again on itself; `key`, a new key; `delete`, the signed removal), and for a removal, [stops], what stops, asked once more.
 */
@Serializable
data class GrantAction(val id: String = "", val words: String = "", val how: String = "", val stops: String? = null) {
  companion object { val KNOWN = setOf("approve", "key", "delete") }
}

/**
 * planque's re-ask of Setup's reads on a connection already signed in: every Setup read on it, in KIFF's names, sorted, and the
 * digest that binds the account, the connection, those tools and the re-ask's id. The owner's approve signs [digest].
 */
@Serializable
data class SetupReadsAsk(val tools: List<String> = emptyList(), val digest: String = "")

/** A connection planque keeps for the account, or one waiting for the owner. */
@Serializable
data class Grant(
  val id: String,
  /**
   * pending, approved, signed_in, listed, connected, failed, disconnected, or needs_reconnect: connected once, then signed out
   * by its vendor, so it waits for a real sign-in again.
   */
  val status: String = "",
  /** planque's words for the status, shown as they are: "Signed out by Stripe · sign in again". */
  @SerialName("status_words") val statusWords: String? = null,
  /** What the owner reads before approving: each tool in words. */
  val text: String = "",
  /** Each tool's exact terms, one line each, shown under Details; the phone signs the request they're built from. */
  val terms: List<String>? = null,
  val digest: String = "",
  val request: GrantRequest = GrantRequest(),
  val account: String? = null,
  val tools: List<String>? = null,
  val reason: String? = null,
  val events: List<GrantEvent> = emptyList(),
  /** planque holds a confirmed sign-in for it: approving the tools connects them with no second sign-in. */
  @SerialName("signed_in") val signedIn: Boolean? = null,
  /**
   * For a connection on the owner's own Chrome: this phone's signature over its sites for that Chrome (`tafs-chrome/sites/v1`
   * over `{chrome_id, grant, sites}`, raw r‖s), as given at approval. A re-pairing carries the connection only when it holds
   * under this phone's own key ([ChromePairing.carriedFrom]): never planque's word for it.
   */
  @SerialName("chrome_sites_sig") val chromeSitesSig: String? = null,
  /** The Chrome a re-pairing carried this connection to, when it has no signature of its own (its sites are in that pairing). */
  @SerialName("chrome_sites_carried") val chromeSitesCarried: String? = null,
  @SerialName("held_until") val heldUntil: String? = null,
  /** The vendor's name, as planque gives it: what its server calls itself. */
  @SerialName("vendor") val vendorName: String? = null,
  /** The catalog entry it was connected from, such as `connector:composio:slackbot`. */
  val entry: String? = null,
  /** The name of the taf it was made for, as planque keeps it: what a removed taf's connection is still called. */
  @SerialName("agent_name") val agentName: String? = null,
  /** The connection's provider, as planque names it; a bot door lists the connections whose provider it names. */
  val provider: String? = null,
  /**
   * How planque signs it in again once signed out: `fresh`, a new sign-in that can't be compared with the old account and
   * brings back every connection signed out on it (`connect-fresh`); else, or absent, on the same account.
   */
  val reconnect: String? = null,
  /**
   * On a `fresh` connection read alone by its person's own session ([PlanqueClient.grantAlone]): the connections its new sign-in
   * brings back, in planque's order (`fresh_moves`), and that list's hash as planque works it out (`fresh_moves_sha256`). The
   * phone draws the list before the person's yes and signs its own hash of what it drew ([FreshMoves.sha256]), never planque's.
   */
  @SerialName("fresh_moves") val freshMoves: List<FreshMove>? = null,
  @SerialName("fresh_moves_sha256") val freshMovesSha256: String? = null,
  /**
   * A fresh sign-in held after the vendor's page for its person's yes over the account it landed on, as planque serves it on the
   * grant read alone by that person's own session ([PlanqueClient.grantAlone]): the account, its mode, what the yes brings back,
   * and planque's hash over them. The phone draws it, and signs its own hash of what it drew ([LandedAccount.yesSha256]).
   */
  @SerialName("fresh_landed") val freshLanded: LandedView? = null,
  /** The bot a bot connection's token is, once given, as planque shows it: its @username names it. */
  val telegram: BotView? = null,
  /** Whether [digest] is the hash of the request as received: the app shows Approve only then. Set by the client, never read from planque. */
  @Transient val digestMatches: Boolean = false,
  /**
   * The language of planque's words for the request (`lang`), as its entry carried them: this phone's own, or, read by a computer's
   * ask's digest ([PlanqueClient.grant]), the one that computer read them in. Never decoded.
   */
  @Transient val wordsLang: String? = null,
  /** planque answered connected to this phone's approval, before its list says so. Never read, only set. */
  @Transient val connectedNow: Boolean = false,
  /** planque's name for the connection ("Gmail · name@example.com"): never an id. None from a planque before it. */
  val title: String? = null,
  /** The tafs on it, by their names, as planque reads them from the request; empty for an unfinished one. */
  @SerialName("used_by") val usedBy: List<String>? = null,
  @SerialName("health") val healthRead: JsonElement? = null,
  @SerialName("actions") val actionsRead: JsonElement? = null,
  /**
   * A re-ask of Setup's reads on this connection, already signed in: the tools Setup reads on it, in KIFF's names, and the
   * digest the owner's approve signs. None when nothing waits.
   */
  @SerialName("setup_reads_ask") val setupReadsAsk: SetupReadsAsk? = null,
  /** The files an app that reaches only picked files may act on (`picked`), read leniently: see [picked]. */
  @SerialName("picked") val pickedRead: JsonElement? = null,
  /** A pick on planque's picker page waiting for this phone to sign it (`picking`), read leniently: see [picking]. */
  @SerialName("picking") val pickingRead: JsonElement? = null,
) {
  /** How it is, in planque's words ("Working · last used 00:32"); read leniently, so a shape this build doesn't know is none. */
  val health: GrantHealth? get() = healthRead?.let { runCatching { KiffClient.json.decodeFromJsonElement(GrantHealth.serializer(), it) }.getOrNull() }

  /**
   * What the person can do with it, as planque offers it, in its order: only these are drawn. Null from a planque before it, and
   * then the app's own row stands in. An action whose `how` this build doesn't know is left out.
   */
  val actions: List<GrantAction>? get() = actionsRead?.let { e ->
    runCatching { (e as kotlinx.serialization.json.JsonArray).mapNotNull { a -> runCatching { KiffClient.json.decodeFromJsonElement(GrantAction.serializer(), a) }.getOrNull() } }.getOrNull()
      ?.filter { it.words.isNotBlank() && it.how in GrantAction.KNOWN }
  }

  /** The vendor, as the owner knows it: its name, else its server's host. */
  val vendor: String get() = vendorName ?: request.server

  /** The host a key is used with: the vendor's server, without its scheme or path (as iOS's `host(of:)`). */
  val keyHost: String get() = runCatching { java.net.URI(request.server).host }.getOrNull() ?: request.server

  /** A Slack bot connection, which a Slack door listens through: by planque's entry, else its connector's toolkit, never a vendor name. */
  val isSlackBot: Boolean get() = entry == SLACK_BOT_ENTRY || request.connector?.toolkit == "slackbot"

  /** Whether planque names [p] as its provider, at the top or on its connector: a bot door's connections, by the provider tafs cloud names, never a vendor name. */
  fun isFrom(p: String): Boolean = provider == p || request.connector?.provider == p

  /** A bot connection's @username, when planque gives it. */
  val botName: String? get() = telegram?.username?.takeIf { it.isNotBlank() }?.let { "@" + it.removePrefix("@") }

  val connected: Boolean get() = status == "connected" || connectedNow

  /** Its vendor signed it out: the owner signs in again, and it's connected only once planque says so. */
  val needsReconnect: Boolean get() = status == "needs_reconnect"

  /**
   * Approved, and waiting on a sign-in at the vendor that hasn't come back: the owner may cancel it, which ends the grant, and
   * connect again (planque's disconnect takes a grant in any state).
   */
  val waitingSignIn: Boolean get() = status == "approved" && signedIn != true && !connectedNow

  /**
   * A request not answered yet: it's cancelled, not disconnected, since nothing was connected. Not one that holds a sign-in
   * already, nor one this phone connected since (as iOS reads it).
   */
  val pendingRequest: Boolean get() = status == "pending" && !holdsSignIn && !connectedNow

  /** Ended with Cancel rather than Remove access: a sign-in that never came back, or a request not answered yet. */
  val cancellable: Boolean get() = waitingSignIn || pendingRequest

  /**
   * planque draws this connection's row (its health and its actions): the list shows it as sent, and a tap opens its detail,
   * where its actions are. Without health words, the row is the app's own, with Cancel or Disconnect (as iOS reads it), so a
   * request nobody answered is never a row with nothing to end it.
   */
  val rowFromPlanque: Boolean get() = !health?.words.isNullOrEmpty() && actions != null

  /**
   * A managed provider's connection, connected: planque can't sign it in again in place (it can't tell which account a new
   * sign-in at the provider is), so it's disconnected and connected again instead.
   */
  val signsInThroughProvider: Boolean get() = request.connector != null && connected && !takesKey

  /** Sign in again is a new sign-in (`connect-fresh`), never a reconnect planque would refuse. */
  val reconnectsFresh: Boolean get() = reconnect == "fresh"

  /** Reached with a key the owner gives (planque's `api_key`), not a sign-in: it's fixed by a new key. */
  val takesKey: Boolean get() = request.kind == "api_key"

  /** Signed in and planque listed the vendor's tools for Setup to choose from; nothing is in KIFF yet. */
  val listed: Boolean get() = status == "listed"

  /** A sign-in planque holds that no taf uses yet: the owner can see and end it. */
  val holdsSignIn: Boolean get() = listed || (status == "pending" && signedIn == true)

  /** This grant as planque's answer to an approval left it. */
  fun marked(connected: Boolean): Grant = copy(connectedNow = connected)

  /**
   * The files it reaches, for an app that reaches only the files the owner picks (Google Sheets with `drive.file`), in the order
   * planque keeps them. Read leniently: anything but a list is none, and an entry with no id is no file.
   */
  val picked: List<PickedFile> get() = PickedFile.list(pickedRead)

  /** A pick made on planque's picker page and not signed yet; none when nothing waits or it isn't one this build reads. */
  val picking: Picking? get() = (pickingRead as? JsonObject)?.let { o ->
    Picking(PickedFile.list(o["files"]), runCatching { (o["change"] as? JsonPrimitive)?.takeIf { !it.isString }?.content == "true" }.getOrDefault(false))
  }

  /** It reaches only the files the owner picked, and has some: its row lists them and offers to change them. */
  val picksFiles: Boolean get() = picked.isNotEmpty()

  /** The files picked for this sign-in, signed with its confirm (exactly these); none for any other sign-in. */
  val pickedForSignIn: List<PickedFile>? get() = picking?.takeIf { !it.change && it.files.isNotEmpty() }?.files

  /** The files a change of a connected grant's files picked, signed on their own; until then its old files stay. */
  val pickedForChange: List<PickedFile>? get() = picking?.takeIf { it.change && it.files.isNotEmpty() }?.files

  companion object {
    /** Files as one line, by their titles, in planque's order: what a fingerprint's prompt and the row name. */
    fun shownTitles(files: List<PickedFile>): String = files.joinToString(", ") { it.shownTitle }
  }
}

/** A pick waiting for this phone to sign exactly its [files]: a new sign-in's, or a change of a connected grant's ([change]). */
data class Picking(val files: List<PickedFile>, val change: Boolean)

/** One file an app reaches: its id at the vendor, which a call names, and the title planque read with the connection's token. */
data class PickedFile(val id: String, val title: String = "") {
  /** The title as drawn, with no direction or control character; the id when no title is left. */
  val shownTitle: String get() = KiffMapping.visible(title).trim().ifEmpty { id }

  companion object {
    /** planque's list of files, read leniently: anything but a list is none, an entry with no id (or not an object) is no file. */
    fun list(e: JsonElement?): List<PickedFile> = (e as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull { item ->
      val o = item as? JsonObject ?: return@mapNotNull null
      val id = (o["id"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
      PickedFile(id, (o["title"] as? JsonPrimitive)?.takeIf { it.isString }?.content.orEmpty())
    }
  }
}

/** planque's answer to an approval. */
@Serializable
data class Approved(
  val status: String = "",
  /** The vendor's own sign-in page, to open in a browser. None when planque already holds the sign-in. */
  @SerialName("sign_in_url") val signInUrl: String? = null,
  @SerialName("expires_at") val expiresAt: String? = null,
  /**
   * With `signed_in`: the sign-in is already held at the provider, and this is the one-use code the approving device confirms
   * with (`/confirm`), as with the browser's. No second sign-in.
   */
  val confirm: String? = null,
)

/** planque's answer to an enrolment: the account, and the phone key's fingerprint as planque shows it in its record. */
@Serializable
/** planque's enrolment. [kept]: asked with no connector key, the account's enrolled one still stands, so nothing was written. */
data class Enrolment(val tenant: String = "", val device: String = "", val kept: Boolean = false)

/** What a finished vendor sign-in hands back: `tafs://planque/signed-in?tenant&grant&confirm`. */
data class SignedIn(val tenant: String, val grant: String, val code: String)

/**
 * One routine call's own signing (`AppModel.routineInWindow`), carried with that call and never set on [PlanqueClient]: the
 * window it goes in, or the approval key that signs it behind its own fingerprint, and the device key that signs in the window.
 * A planque call made beside it signs as it would have: it never rides this call's window or its approval key.
 */
class PlanqueCall(
  val window: String? = null,
  val approval: (suspend (built: () -> ByteArray) -> String)? = null,
  val signer: ((ByteArray) -> String)? = null,
) : kotlin.coroutines.AbstractCoroutineContextElement(Key) {
  companion object Key : kotlin.coroutines.CoroutineContext.Key<PlanqueCall>
}

/**
 * planque (kiff/planque), which keeps a taf's vendor sign-ins so they never reach the phone, tafs cloud, the agent or KIFF. The
 * phone approves each grant, confirms each vendor sign-in and disconnects. Every call carries the phone key's signature
 * (`Planque-Device-Signature`), so planque acts only on what this device's owner signed: it asks KIFF whether the device signed.
 */
class PlanqueClient(
  private val transport: Transport,
  val baseUrl: String = DEFAULT_URL,
  private val signingTime: SigningTime = SigningTime(),
) {
  /** The account the phone signed in to KIFF with. */
  var tenant: String? = null

  /** Signs one request: set while a step the owner confirmed runs, and for reads, which ask for nothing. */
  var signer: ((ByteArray) -> String)? = null

  /** This device's id in KIFF, sent with each signature (`d=`) so planque asks KIFF whether the device signed. */
  var deviceId: String? = null

  /**
   * The approval window [signer] signs in (kiff/tafs#494): set only while a step that takes one runs, so its calls go as a tap
   * (`v2`, with the window's id); planque asks KIFF whether it is open. Null signs as before.
   */
  @Volatile var window: String? = null

  /** Reads [deviceId] from KIFF when it isn't known yet, right before a signature. */
  var deviceLoader: (suspend () -> String?)? = null

  /**
   * Hands planque the KIFF connector key it keeps to register tools. Signed with [deviceId], any of the owner's devices may. The
   * device's key goes too, for a planque from before that, which enrols one phone by its key. With no [connectorKey], it only
   * asks whether the enrolled key still stands: planque answers [Enrolment.kept], or refuses (`needs_key`) and writes nothing.
   */
  suspend fun enrol(deviceKey: ByteArray, connectorKey: String? = null): Enrolment {
    val key = "device_key" to java.util.Base64.getEncoder().encodeToString(deviceKey)
    return decode(raw("POST", "enrolment", if (connectorKey == null) body(key) else body(key, "connector_key" to connectorKey)))
  }

  /**
   * What a grant's digest covers, as its `digest_v` says (docs/android-app.md › Connect apps). Without one, the request alone (v1).
   * With `digest_v: 2`, the request with the words the person reads and their language, `{"lang", "request", "text"}`, so the phone
   * proves the words it shows, in that language, are the ones signed. Null for a version this app doesn't know, or a v2 grant
   * without its words or language: nothing is covered, so nothing matches and nothing is signed. A request that isn't an object
   * (null, which the grant's decode would read as an empty request, or a string, an array, a number) covers nothing either.
   */
  internal fun digestCovers(raw: JsonObject): JsonElement? {
    val request = raw["request"] as? JsonObject ?: return null
    return when (val v = raw["digest_v"]) {
      null -> request
      else -> {
        // The number 2 only, as vectors/grant-digest.json has it: a "2" in quotes, or null, covers nothing.
        if (v !is JsonPrimitive || v.isString || v.content != "2") return null
        val lang = (raw["lang"] as? JsonPrimitive)?.takeIf { it.isString && it.content.isNotEmpty() } ?: return null
        val text = (raw["text"] as? JsonPrimitive)?.takeIf { it.isString } ?: return null
        JsonObject(mapOf("lang" to lang, "request" to request, "text" to text))
      }
    }
  }

  /**
   * Every grant for the account, each with its digest checked against its request. [signedBy] signs this read alone, leaving
   * [signer] as it is: a refresh that runs while a confirmed step waits on the vendor's page must not end that step's signer.
   */
  suspend fun grants(signedBy: ((ByteArray) -> String)? = null): List<Grant> = readGrants(raw("GET", "grants", null, signedBy))

  /**
   * One grant read alone (`GET …/grants/{id}`), with this device's session: what the list doesn't carry, such as a fresh
   * connection's `fresh_moves`, which planque serves only on such a read by its person's own session. Read and checked as one
   * entry of the list is, its digest over the entry as sent. Null when the answer isn't that grant.
   */
  suspend fun grantAlone(id: String): Grant? {
    val one = String(raw("GET", "grants/${escaped(id)}", null))
    return readGrants("{\"grants\":[$one]}".toByteArray()).singleOrNull()?.takeIf { it.id == id }
  }

  /**
   * The one grant a computer's ask names, in the words of the ask's own digest (`?grant=&digest=`, kiff/planque#1010): planque's
   * own text for one of the grant's languages, never anything the asker sent. Its digest is checked here over what came, as
   * every grant's is, and its words' language is kept ([Grant.wordsLang]). planque refuses any other digest (404
   * `digest_not_this`, a [PlanqueError.Server]). Null when the answer isn't that one grant.
   */
  suspend fun grant(id: String, digest: String, signedBy: ((ByteArray) -> String)? = null): Grant? {
    val read = readGrants(raw("GET", "grants?grant=${escaped(id)}&digest=${escaped(digest)}", null, signedBy))
    return read.singleOrNull()?.takeIf { it.id == id }
  }

  /** planque's list read whole: each grant with its own entry's digest checked, and its words' language. */
  private fun readGrants(data: ByteArray): List<Grant> {
    // The grants as planque sent them, numbers as written, so each digest is planque's.
    val raws = grantEntries(String(data))
    // Each read on its own: one planque wrote in a shape this app can't read is left out alone, never every card with it.
    val decoded = raws.map { runCatching { grantJson.decodeFromJsonElement(Grant.serializer(), it) }.getOrNull() }
    decoded.count { it == null }.takeIf { it > 0 }?.let(::logUnreadable)
    // Each entry's id by its place, unread ones included, so a grant is still checked against its own entry alone.
    val ids = raws.mapIndexed { i, entry -> decoded[i]?.id ?: (((entry as? JsonObject)?.get("id") as? JsonPrimitive)?.takeIf { it.isString }?.content ?: "") }
    val paired = pairedRaws(ids, raws)
    return decoded.mapIndexedNotNull { i, grant ->
      if (grant == null) return@mapIndexedNotNull null
      val raw = paired[i]
      val covered = raw?.let(::digestCovers)
      val matches = covered != null && runCatching { sha256Hex(Jcs.canonical(covered).toByteArray()) == grant.digest }.getOrDefault(false)
      if (!matches) logMismatch(grant.digest, grant.status, raw?.get("digest_v"), if (raw == null) unpairedCause(ids, raws, i) else mismatchCause(raw, covered))
      grant.copy(digestMatches = matches, wordsLang = (raw?.get("lang") as? JsonPrimitive)?.takeIf { it.isString }?.content)
    }
  }

  /** One logcat line for grants left out because they couldn't be read: their count only, no id or words. */
  private fun logUnreadable(count: Int) {
    runCatching { android.util.Log.w(LOG_TAG, unreadableLine(count)) }
  }

  /** The digests whose mismatch was logged: each one once, however often the grants are read. Never logged themselves. */
  private val mismatchesLogged = mutableSetOf<String>()

  /**
   * One logcat line for a grant whose request doesn't hash to its digest: the phone shows "doesn't match" and signs nothing, and
   * the line says so where diagnostics are read. Its status and `digest_v` only: no id, digest or words.
   */
  private fun logMismatch(digest: String, status: String, digestV: JsonElement?, cause: String) {
    if (!synchronized(mismatchesLogged) { mismatchesLogged.add(digest) }) return
    runCatching { android.util.Log.w(LOG_TAG, mismatchLine(status, digestV, cause)) }
  }

  /** One read of the account's grants, forwarded by tafs cloud; it grants and signs nothing there. */
  suspend fun grantsReadProof(sign: (ByteArray) -> String): String {
    val account = tenant ?: throw PlanqueError.NotSigning
    val uri = "/v1/accounts/${escaped(account)}/grants"
    val at = signingTime.next()
    val device = deviceId ?: deviceLoader?.invoke()?.also { if (tenant == account) deviceId = it } ?: throw PlanqueError.NoDevice
    return "t=$at,v1=${sign(message(baseUrl, account, "GET", uri, ByteArray(0), at))},d=$device"
  }

  /**
   * One read of planque's export, forwarded by tafs cloud for Download my data (docs/data.md): the person's own part
   * (`export/mine`), or with [account] the account's (`export`, which planque gives only to an admin). It grants and signs
   * nothing there, and planque takes it once, within its five minutes.
   */
  suspend fun exportReadProof(account: Boolean, sign: (ByteArray) -> String): String {
    val tenant = this.tenant ?: throw PlanqueError.NotSigning
    val uri = "/v1/accounts/${escaped(tenant)}/export" + if (account) "" else "/mine"
    val at = signingTime.next()
    val device = deviceId ?: deviceLoader?.invoke()?.also { if (this.tenant == tenant) deviceId = it } ?: throw PlanqueError.NoDevice
    return "t=$at,v1=${sign(message(baseUrl, tenant, "GET", uri, ByteArray(0), at))},d=$device"
  }

  /**
   * Approves [grant] as shown: its digest is signed. Refused here when the digest isn't the hash of the request the owner was
   * shown. With [words], KIFF's words for its profile that the owner read, the body carries `kiff_profile` (KIFF's profile contract), so the
   * same signature covers the profile and the words.
   */
  suspend fun approve(grant: Grant, words: ProfileWords? = null, chromeSitesSig: String? = null): Approved = approveAt(grant, words, "approve", chromeSitesSig)

  /**
   * A new sign-in for a signed-out connection planque can't sign in again on its old account (`reconnect: fresh`): the first
   * step in place of [approve], with the same body, signature and answer. Its confirm brings back every connection signed out
   * on that account.
   */
  suspend fun connectFresh(grant: Grant, words: ProfileWords? = null, chromeSitesSig: String? = null, withSha256: String? = null): Approved =
    approveAt(grant, words, "connect-fresh", chromeSitesSig, withSha256)

  /**
   * The approve body. [chromeSitesSig], for a grant that uses the owner's own Chrome, is this phone's signature over its sites
   * (`tafs-chrome/sites/v1`, raw r‖s): planque approves such a grant only with it. Added by the phone, never by tafs cloud.
   */
  private suspend fun approveAt(grant: Grant, words: ProfileWords?, step: String, chromeSitesSig: String? = null, withSha256: String? = null): Approved {
    if (!grant.digestMatches) throw PlanqueError.DigestMismatch
    // `with_sha256` goes on a fresh sign-in alone: planque refuses it on any other approve.
    require(withSha256 == null || step == "connect-fresh")
    val fields = buildMap {
      put("digest", kotlinx.serialization.json.JsonPrimitive(grant.digest))
      words?.let { put("kiff_profile", it.approval()) }
      chromeSitesSig?.let { put("chrome_sites_sig", kotlinx.serialization.json.JsonPrimitive(it)) }
      withSha256?.let { put("with_sha256", kotlinx.serialization.json.JsonPrimitive(it)) }
    }
    val body = KiffClient.json.encodeToString(JsonObject.serializer(), JsonObject(fields)).toByteArray()
    return decode(raw("POST", "grants/${escaped(grant.id)}/$step", body))
  }

  /**
   * Approves [grant] for a computer's ask: this phone's own full approve body, in its JCS bytes (the digest, and for a grant with
   * a profile KIFF's [words] for it as this phone shows them), naming the ask (`Kiff-Ask`), so planque has KIFF close that ask
   * when it checks the signature. Signed by [approval], the approval key behind its own fingerprint, as a `planque.request.v1`:
   * never inside an approval window, since KIFF closes an ask only on the approval key's signature.
   */
  suspend fun approveAsked(
    grant: Grant, ask: String, words: ProfileWords?, withSha256: String? = null, approval: suspend (built: () -> ByteArray) -> String,
  ): Approved {
    // [withSha256]: a computer's ask for a new sign-in (`connect-fresh`), signed over the list this phone drew, by its own hash.
    val asked = if (withSha256 == null) askedApproveBody(grant) else askedFreshBody(grant, withSha256)
    if (!grant.digestMatches || asked == null) throw PlanqueError.DigestMismatch
    // A profile is approved only with KIFF's words for exactly it, as the person read them.
    if (grant.request.profile != null && words == null) throw PlanqueError.DigestMismatch
    val fields = buildMap<String, kotlinx.serialization.json.JsonElement> {
      put("digest", kotlinx.serialization.json.JsonPrimitive(grant.digest))
      words?.let { put("kiff_profile", it.approval()) }
      withSha256?.let { put("with_sha256", kotlinx.serialization.json.JsonPrimitive(it)) }
    }
    val body = Jcs.canonical(JsonObject(fields)).toByteArray()
    val step = if (withSha256 == null) "approve" else "connect-fresh"
    return decode(raw("POST", "grants/${escaped(grant.id)}/$step", body, headers = mapOf(Asks.HEADER to ask), approval = approval))
  }

  /**
   * The person's yes over the account a held fresh sign-in landed on (`connect-landed`): the grant's digest, KIFF's [words] for
   * its profile as shown, and [landedSha256], this phone's own hash of the account, mode and list it drew
   * ([LandedAccount.yesSha256]), never planque's. Signed by [approval], the approval key behind its own fingerprint, as a
   * `planque.request.v1`: planque moves the list only on the approval key of the person whose connection it is, and KIFF closes
   * a computer's ask ([ask], sent as `Kiff-Ask`) only on it. Nothing moves when what planque works out now isn't what the yes names.
   */
  suspend fun connectLanded(
    grant: Grant, words: ProfileWords?, landedSha256: String, ask: String? = null, approval: suspend (built: () -> ByteArray) -> String,
  ): Approved {
    if (!grant.digestMatches) throw PlanqueError.DigestMismatch
    if (grant.request.profile != null && words == null) throw PlanqueError.DigestMismatch
    val body = landedBody(grant, words, landedSha256)
    return decode(raw("POST", "grants/${escaped(grant.id)}/connect-landed", body, headers = ask?.let { mapOf(Asks.HEADER to it) } ?: emptyMap(), approval = approval))
  }

  /** The body of [connectLanded], in its JCS bytes: `digest`, `kiff_profile` where the grant has a profile, and `landed_sha256`. */
  internal fun landedBody(grant: Grant, words: ProfileWords?, landedSha256: String): ByteArray {
    val fields = buildMap<String, kotlinx.serialization.json.JsonElement> {
      put("digest", kotlinx.serialization.json.JsonPrimitive(grant.digest))
      words?.let { put("kiff_profile", it.approval()) }
      put("landed_sha256", kotlinx.serialization.json.JsonPrimitive(landedSha256))
    }
    return Jcs.canonical(JsonObject(fields)).toByteArray()
  }

  /**
   * Approves the re-ask of Setup's reads on [grant]: the body is its digest and, where the person said a tool only reads, the
   * [kinds] and each Card's [kindsSaid] from KIFF's preview for exactly them, and nothing else. Signed by [approveReask]'s
   * `approval`, the approval key behind its own fingerprint, as a `planque.request.v1`, with or without kinds, never inside an
   * approval window (KIFF refuses a window for a pick that lowers a kind, and a re-ask grants authority either way).
   */
  internal fun reaskBody(ask: SetupReadsAsk, kinds: Map<String, String>?, kindsSaid: Map<String, String>?): ByteArray {
    val fields = buildMap {
      put("digest", kotlinx.serialization.json.JsonPrimitive(ask.digest))
      if (!kinds.isNullOrEmpty()) {
        // The two go together: planque and KIFF refuse one without the other.
        require(!kindsSaid.isNullOrEmpty()) { "kinds go with kinds_said" }
        put("kinds", JsonObject(kinds.toSortedMap().mapValues { kotlinx.serialization.json.JsonPrimitive(it.value) }))
        put("kinds_said", JsonObject(kindsSaid.toSortedMap().mapValues { kotlinx.serialization.json.JsonPrimitive(it.value) }))
      }
    }
    return KiffClient.json.encodeToString(JsonObject.serializer(), JsonObject(fields)).toByteArray()
  }

  suspend fun approveReask(grant: Grant, kinds: Map<String, String>?, kindsSaid: Map<String, String>?, approval: suspend (built: () -> ByteArray) -> String): Approved {
    val ask = grant.setupReadsAsk ?: throw PlanqueError.DigestMismatch
    val body = reaskBody(ask, kinds, kindsSaid)
    // Always the approval key behind its own fingerprint, with or without picks: a v1, never a tap inside a window.
    return decode(raw("POST", "grants/${escaped(grant.id)}/approve", body, approval = approval))
  }

  /**
   * Approves [grantId] with the body tafs cloud built for it (kiff/tafs#413): sent as it is, signed by the device. The phone
   * checks nothing of it; tafs cloud read the grant and decided.
   */
  suspend fun approveAsAsked(grantId: String, body: kotlinx.serialization.json.JsonElement, chromeSitesSig: String? = null): Approved =
    decode(raw("POST", "grants/${escaped(grantId)}/approve", KiffClient.json.encodeToString(kotlinx.serialization.json.JsonElement.serializer(), withSites(body, chromeSitesSig)).toByteArray()))

  /** [body] with this phone's `chrome_sites_sig` added when it has one: tafs cloud builds the rest, never this field. */
  internal fun withSites(body: kotlinx.serialization.json.JsonElement, chromeSitesSig: String?): kotlinx.serialization.json.JsonElement =
    if (chromeSitesSig == null) body else JsonObject(body.jsonObject + ("chrome_sites_sig" to kotlinx.serialization.json.JsonPrimitive(chromeSitesSig)))

  /**
   * Gives an API-key connection its key, as shown, with the same checks as approving: the body carries the digest the owner
   * approved, the key's SHA-256 and `kiff_profile` when it has one, and is signed; the key itself goes once, in
   * `Planque-Vendor-Key`, to planque, which keeps it. Neither the phone nor tafs cloud keeps it.
   */
  suspend fun giveKey(grant: Grant, key: String, words: ProfileWords? = null): Grant {
    if (!grant.digestMatches) throw PlanqueError.DigestMismatch
    val trimmed = key.trim()
    val fields = buildMap {
      put("digest", kotlinx.serialization.json.JsonPrimitive(grant.digest))
      put("key_sha256", kotlinx.serialization.json.JsonPrimitive(sha256Hex(trimmed.toByteArray())))
      words?.let { put("kiff_profile", it.approval()) }
    }
    val body = KiffClient.json.encodeToString(JsonObject.serializer(), JsonObject(fields)).toByteArray()
    return decode(raw("POST", "grants/${escaped(grant.id)}/key", body, headers = mapOf(VENDOR_KEY to trimmed)))
  }

  /** The key route's body, exactly as it's sent: the digest shown, the key's SHA-256, KIFF's words for its profile. */
  fun keyBody(grant: Grant, key: String, words: ProfileWords? = null): ByteArray {
    val fields = buildMap {
      put("digest", kotlinx.serialization.json.JsonPrimitive(grant.digest))
      put("key_sha256", kotlinx.serialization.json.JsonPrimitive(sha256Hex(key.trim().toByteArray())))
      words?.let { put("kiff_profile", it.approval()) }
    }
    return KiffClient.json.encodeToString(JsonObject.serializer(), JsonObject(fields)).toByteArray()
  }

  private fun keyUri(account: String, grantId: String) = "/v1/accounts/${escaped(account)}/grants/${escaped(grantId)}/key"

  /** planque's own message for giving [grant] its key at [signedAt] (`planque.request.v1`), whose SHA-256 goes into `kiff.requests.v1`. */
  fun keyMessage(grant: Grant, key: String, words: ProfileWords?, signedAt: String): ByteArray {
    val account = tenant ?: throw PlanqueError.NotSigning
    return message(baseUrl, account, "POST", keyUri(account, grant.id), keyBody(grant, key, words), signedAt)
  }

  /**
   * Gives [grant] its key signed together with another request (`kiff.requests.v1`, docs/secure-connection.md): [signature] is
   * the approval key's over both requests' hashes, [with] the other request's message hash. planque rebuilds this request's
   * message and has KIFF check the one signature over both. The key goes in its header alone, as for [giveKey].
   */
  suspend fun giveKeyTogether(grant: Grant, key: String, words: ProfileWords?, signedAt: String, signature: String, with: String): Grant {
    if (!grant.digestMatches) throw PlanqueError.DigestMismatch
    val account = tenant ?: throw PlanqueError.NotSigning
    val device = deviceId ?: deviceLoader?.invoke()?.also { if (tenant == account) deviceId = it } ?: throw PlanqueError.NoDevice
    val sent = linkedMapOf(
      "Accept" to "application/json",
      "User-Agent" to "tafs-android",
      "Accept-Language" to KiffClient.screenLanguage(),
      "Content-Type" to "application/json",
      "Planque-Device-Signature" to "t=$signedAt,v3=$signature,with=sha256:$with,d=$device",
      VENDOR_KEY to key.trim(),
    )
    val response = transport.send(HttpRequest("POST", baseUrl.trimEnd('/') + keyUri(account, grant.id), sent, keyBody(grant, key, words)))
    if (response.status !in 200..299) {
      val fields = runCatching { KiffClient.json.parseToJsonElement(String(response.body)).jsonObject }.getOrNull()
      val said = runCatching { fields?.get("error")?.jsonPrimitive?.content }.getOrNull()
      val code = runCatching { fields?.get("code")?.jsonPrimitive?.content }.getOrNull()
      val words = runCatching { (fields?.get("words") as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() } }.getOrNull()
      throw PlanqueError.Server(response.status, said ?: Words.Error.connectionAnswered(status = response.status.toString()), code, words)
    }
    return decode(response.body)
  }

  private fun approveUri(account: String, grantId: String) = "/v1/accounts/${escaped(account)}/grants/${escaped(grantId)}/approve"

  /** planque's own message for approving [grantId] with [body] at [signedAt] (`planque.request.v1`), for `kiff.requests.v1`. */
  fun approveMessage(grantId: String, body: ByteArray, signedAt: String): ByteArray {
    val account = tenant ?: throw PlanqueError.NotSigning
    return message(baseUrl, account, "POST", approveUri(account, grantId), body, signedAt)
  }

  /**
   * Approves [grantId] with [body], exactly as tafs cloud built it, signed together with another request (`kiff.requests.v1`,
   * `tools_and_cards`, docs/secure-connection.md): [signature] is the approval key's over both requests' hashes, [with] the
   * other's message hash. planque rebuilds this request's message and has KIFF check the one signature over both.
   */
  suspend fun approveTogether(grantId: String, body: ByteArray, signedAt: String, signature: String, with: String): Approved {
    val account = tenant ?: throw PlanqueError.NotSigning
    val device = deviceId ?: deviceLoader?.invoke()?.also { if (tenant == account) deviceId = it } ?: throw PlanqueError.NoDevice
    val sent = linkedMapOf(
      "Accept" to "application/json",
      "User-Agent" to "tafs-android",
      "Accept-Language" to KiffClient.screenLanguage(),
      "Content-Type" to "application/json",
      "Planque-Device-Signature" to "t=$signedAt,v3=$signature,with=sha256:$with,d=$device",
    )
    val response = transport.send(HttpRequest("POST", baseUrl.trimEnd('/') + approveUri(account, grantId), sent, body))
    if (response.status !in 200..299) {
      val fields = runCatching { KiffClient.json.parseToJsonElement(String(response.body)).jsonObject }.getOrNull()
      val code = runCatching { fields?.get("code")?.jsonPrimitive?.content }.getOrNull()
      // planque's `error` is for the log: the person reads planque's `words` when sent, else a plain line by status (ErrorWords).
      val words = runCatching { (fields?.get("words") as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() } }.getOrNull()
      throw PlanqueError.Server(response.status, Words.Error.connectionAnswered(status = response.status.toString()), code, words)
    }
    return decode(response.body)
  }

  /**
   * Confirms [grantId]'s vendor sign-in with its one-use [code], signed by the approval key behind its own fingerprint ([signApproval]
   * builds the message only once the person approved, so its signed time is theirs). Never inside an approval window: the window
   * ended when the vendor's page took the screen, and a confirm signed in it is refused. planque's confirm is a routine route, which
   * the approval key always passes (kiff/tafs#494).
   */
  suspend fun confirmWithApprovalKey(
    grantId: String, code: String, picked: List<String>? = null, signApproval: suspend (built: () -> ByteArray) -> String,
  ): Grant {
    val account = tenant ?: throw PlanqueError.NotSigning
    val device = deviceId ?: deviceLoader?.invoke()?.also { if (tenant == account) deviceId = it } ?: throw PlanqueError.NoDevice
    val uri = "/v1/accounts/${escaped(account)}/grants/${escaped(grantId)}/confirm"
    val sentBody = confirmBody(code, picked)
    var signedAt = ""
    val signature = signApproval {
      signedAt = signingTime.next()
      message(baseUrl, account, "POST", uri, sentBody, signedAt)
    }
    // A signer that never built the message signed nothing of this request's: nothing is sent.
    if (signedAt.isEmpty()) throw PlanqueError.NotSigning
    val sent = linkedMapOf(
      "Accept" to "application/json",
      "User-Agent" to "tafs-android",
      "Accept-Language" to KiffClient.screenLanguage(),
      "X-Time-Zone" to java.time.ZoneId.systemDefault().id,
      "Content-Type" to "application/json",
      "Planque-Device-Signature" to "t=$signedAt,v1=$signature,d=$device",
    )
    val response = transport.send(HttpRequest("POST", baseUrl.trimEnd('/') + uri, sent, sentBody))
    if (response.status !in 200..299) {
      val fields = runCatching { KiffClient.json.parseToJsonElement(String(response.body)).jsonObject }.getOrNull()
      val refusal = runCatching { fields?.get("code")?.jsonPrimitive?.content }.getOrNull()
      val words = runCatching { (fields?.get("words") as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() } }.getOrNull()
      throw PlanqueError.Server(response.status, Words.Error.connectionAnswered(status = response.status.toString()), refusal, words)
    }
    return decode(response.body)
  }

  /** Confirms the vendor sign-in with the code it handed back to the app. Only the phone that approved can, within 15 minutes; then planque registers the tools in KIFF. */
  suspend fun confirm(grantId: String, code: String, picked: List<String>? = null): Grant =
    decode(raw("POST", "grants/${escaped(grantId)}/confirm", confirmBody(code, picked)))

  /**
   * A confirm's body: the one-use [code], and for an app that reaches only the files the owner picks, `picked`, the ids of the
   * files picked for this sign-in ([Grant.pickedForSignIn]), exactly those. planque connects only with exactly the files picked;
   * for any other app it's left out.
   */
  private fun confirmBody(code: String, picked: List<String>?): ByteArray {
    val fields = linkedMapOf<String, JsonElement>("confirm" to JsonPrimitive(code))
    picked?.takeIf { it.isNotEmpty() }?.let { ids -> fields["picked"] = kotlinx.serialization.json.JsonArray(ids.map { JsonPrimitive(it) }) }
    return KiffClient.json.encodeToString(JsonObject.serializer(), JsonObject(fields)).toByteArray()
  }

  /**
   * Asks planque for its picker page, to change which files a connected grant reaches: a link to planque's own page
   * (`/oauth/pick`), with its one-use key in the fragment, so it's never logged. Nothing changes until the files picked there are
   * signed ([setPicked]). A link anywhere else is refused, never opened. [approval] signs it behind the person's fingerprint.
   */
  suspend fun askPicking(grantId: String, approval: (suspend (built: () -> ByteArray) -> String)? = null): String {
    val answer = KiffClient.json.parseToJsonElement(String(raw("POST", "grants/${escaped(grantId)}/picking", "{}".toByteArray(), approval = approval)))
    val link = runCatching { (answer.jsonObject["pick_url"] as? JsonPrimitive)?.takeIf { it.isString }?.content }.getOrNull()
    if (link == null || !ownsPickLink(link)) throw PlanqueError.Server(502, Words.Connect.Picked.notOpened)
    return link
  }

  /** Signs exactly the files a change picked ([Grant.pickedForChange]), which then replace the grant's. */
  suspend fun setPicked(grantId: String, picked: List<String>, approval: (suspend (built: () -> ByteArray) -> String)? = null): Grant {
    val sent = JsonObject(mapOf("picked" to kotlinx.serialization.json.JsonArray(picked.map { JsonPrimitive(it) })))
    return decode(raw("POST", "grants/${escaped(grantId)}/picked", KiffClient.json.encodeToString(JsonObject.serializer(), sent).toByteArray(), approval = approval))
  }

  /** planque's own picker page: its scheme, host and port, the path `/oauth/pick`, no user info and no query. */
  fun ownsPickLink(link: String): Boolean {
    val url = runCatching { java.net.URI(link) }.getOrNull() ?: return false
    val base = runCatching { java.net.URI(baseUrl) }.getOrNull() ?: return false
    return url.scheme == base.scheme && url.host != null && url.host == base.host && url.port == base.port &&
      url.rawUserInfo == null && url.rawQuery == null && url.rawPath == "/oauth/pick"
  }

  /** The channels a Slack bot connection can see (at most 200, no message content), for a Slack door. A signed read. */
  /**
   * Opens a browser connection's live sign-in view (kiff/planque#86, step 4), signed by this device: a one-time URL good for ten
   * minutes, which the app opens in a web view and nothing more, and the words to show over it.
   */
  suspend fun siteSignIn(grantId: String, signedBy: ((ByteArray) -> String)? = null): SiteSignInView =
    decode(raw("POST", "grants/${escaped(grantId)}/sign-in", "{}".toByteArray(), signedBy))

  /**
   * A step a taf handed its owner in the hosted browser: its live view, asked for with this device's signature, fresh on each open
   * (a one-time URL, ten minutes). 410 when the step no longer waits.
   */
  suspend fun handView(grantId: String, hand: String, signedBy: ((ByteArray) -> String)? = null): SiteSignInView =
    decode(raw("POST", "grants/${escaped(grantId)}/hands/${escaped(hand)}/view", "{}".toByteArray(), signedBy))

  /** Not now on a handed step, signed: the view ends, nothing is kept, and the taf reads that it was put off. */
  suspend fun handDecline(grantId: String, hand: String, signedBy: ((ByteArray) -> String)? = null) {
    raw("POST", "grants/${escaped(grantId)}/hands/${escaped(hand)}/decline", "{}".toByteArray(), signedBy)
  }

  suspend fun slackChannels(grantId: String, signedBy: ((ByteArray) -> String)? = null): List<SlackChannel> {
    val data = raw("GET", "grants/${escaped(grantId)}/channels", null, signedBy)
    // A list, or an object holding one.
    val json = KiffClient.json.parseToJsonElement(String(data))
    return if (json is kotlinx.serialization.json.JsonArray) KiffClient.json.decodeFromJsonElement(kotlinx.serialization.builtins.ListSerializer(SlackChannel.serializer()), json)
    else KiffClient.json.decodeFromJsonElement(SlackChannels.serializer(), json).channels
  }

  /**
   * Subscribes a Slack bot connection's [slug] to [channels], signed by this device: planque builds the provider's configuration
   * from these channels alone and pins the trigger's definition. Without it, a Slack door hears nothing.
   */
  suspend fun subscribe(grantId: String, account: String, slug: String, channels: List<String>): GrantTrigger {
    val body = KiffClient.json.encodeToString(
      JsonObject.serializer(),
      JsonObject(mapOf(
        "account" to kotlinx.serialization.json.JsonPrimitive(account),
        "slug" to kotlinx.serialization.json.JsonPrimitive(slug),
        "channels" to kotlinx.serialization.json.JsonArray(channels.map { kotlinx.serialization.json.JsonPrimitive(it) }),
      )),
    ).toByteArray()
    return decode(raw("POST", "grants/${escaped(grantId)}/triggers", body))
  }

  /**
   * Subscribes a connection to an app's event, [slug], with the owner's filters [config] as tafs cloud gave them, signed by
   * this device: planque checks them against the event's own schema and subscribes exactly those.
   */
  suspend fun subscribeEvent(grantId: String, account: String, slug: String, config: JsonObject): GrantTrigger =
    decode(raw("POST", "grants/${escaped(grantId)}/triggers", subscribeEventBody(account, slug, config)))

  /** planque's app-event subscribe body (`{account, slug, config}`), encoded once, so the hash signed is the hash of what's sent. */
  fun subscribeEventBody(account: String, slug: String, config: JsonObject): ByteArray =
    KiffClient.json.encodeToString(
      JsonObject.serializer(),
      JsonObject(mapOf(
        "account" to kotlinx.serialization.json.JsonPrimitive(account),
        "slug" to kotlinx.serialization.json.JsonPrimitive(slug),
        "config" to config,
      )),
    ).toByteArray()

  /**
   * planque's own message for subscribing [grantId] with [body] at [signedAt] (`planque.request.v1`), whose SHA-256 goes into
   * `kiff.requests.v1` beside an install's: the install carries the subscription, and tafs cloud forwards it as signed.
   */
  fun subscribeEventMessage(grantId: String, body: ByteArray, signedAt: String): ByteArray {
    val account = tenant ?: throw PlanqueError.NotSigning
    return message(baseUrl, account, "POST", "/v1/accounts/${escaped(account)}/grants/${escaped(grantId)}/triggers", body, signedAt)
  }

  /**
   * planque's header for a request signed together with another (`kiff.requests.v1`): [signature] is the approval key's over both
   * hashes, [with] the other request's message hash, and this device's id. As [approveTogether] sends it, for tafs cloud to carry.
   */
  suspend fun togetherSignature(signedAt: String, signature: String, with: String): String {
    val account = tenant ?: throw PlanqueError.NotSigning
    val device = deviceId ?: deviceLoader?.invoke()?.also { if (tenant == account) deviceId = it } ?: throw PlanqueError.NoDevice
    return "t=$signedAt,v3=$signature,with=sha256:$with,d=$device"
  }

  /** Removes a trigger planque subscribed, signed by this device: its delivery stops first, then the provider's listener. */
  suspend fun unsubscribe(grantId: String, trigger: String, account: String) {
    raw("DELETE", "grants/${escaped(grantId)}/triggers/${escaped(trigger)}", body("account" to account))
  }

  /** Removes the grant's tools from KIFF and revokes its token at the vendor. */
  suspend fun disconnect(grantId: String): Grant = decode(raw("DELETE", "grants/${escaped(grantId)}", null))

  /**
   * The owner's Cancel on a sign-in under way (`POST …/grants/{id}/sign-in/cancel`): planque refuses every link issued before it,
   * revokes a sign-in that came back and nobody confirmed, and leaves a working connection as it is. It takes authority away, so the
   * device key alone signs it ([signedBy], no prompt), never inside a window.
   */
  suspend fun cancelSignIn(grantId: String, signedBy: (ByteArray) -> String): Grant =
    decode(raw("POST", "grants/${escaped(grantId)}/sign-in/cancel", "{}".toByteArray(), signedBy))

  // Chrome (docs/chrome.md, "Pairing"), as iOS's PlanqueClient.

  /** The Chromes paired to the account. planque answers 404 while it doesn't offer them, and the app then shows nothing. */
  suspend fun chromes(): List<Chrome> = decode<ChromeList>(raw("GET", "chromes", null)).chromes

  /** Opens a pairing: its id, and the four characters of the code planque looks it up by. */
  suspend fun openChromePairing(): ChromePairingOpened = decode(raw("POST", "chromes/pairings", "{}".toByteArray()))

  /**
   * Claims the pairing a Chrome started and showed as a QR (docs/chrome.md, "Pairing by QR"), by its lookup: this phone's key
   * and its proof under the QR's secret. planque answers the pairing's id and the extension's key, proof and offer, which the
   * phone checks before showing the match code. 404 for a code no Chrome shows now.
   */
  suspend fun claimChromePairing(lookup: String, phoneKey: String, phoneProof: String): ChromePairingClaimed {
    val body = KiffClient.json.encodeToString(JsonObject.serializer(), JsonObject(mapOf("phone_key" to JsonPrimitive(phoneKey), "phone_proof" to JsonPrimitive(phoneProof)))).toByteArray()
    val bytes = raw("POST", "chromes/pairings/${escaped(lookup)}/claim", body)
    val id = (KiffClient.json.parseToJsonElement(String(bytes)).jsonObject["pairing"] as? JsonPrimitive)?.takeIf { it.isString }?.content
      ?: throw PlanqueError.Server(502, Words.Error.ours)
    return ChromePairingClaimed(id, ChromePairingState.read(bytes))
  }

  /**
   * Reads the Chrome behind a QR code before claiming it (docs/chrome.md, "Pairing by QR"): its key, proof, browser, system and
   * KIFF offer, so the phone can check the extension's proof under the QR's secret and make its own proof over that key. It
   * claims nothing. 404 for a code no Chrome shows now (unknown, expired or claimed: planque answers them alike).
   */
  suspend fun readStartedChrome(lookup: String): ChromeOffer {
    val o = KiffClient.json.parseToJsonElement(String(raw("GET", "chromes/pairings/${escaped(lookup)}/chrome", null))).jsonObject
    fun text(name: String) = (o[name] as? JsonPrimitive)?.takeIf { it.isString }?.content
    return ChromeOffer(
      key = text("key") ?: throw PlanqueError.Server(502, Words.Error.ours),
      browser = text("browser").orEmpty(),
      os = text("os").orEmpty(),
      proof = text("proof") ?: throw PlanqueError.Server(502, Words.Error.ours),
      kiffOffer = text("kiff_offer").orEmpty(),
    )
  }

  /** Ends a claimed pairing before its confirm: the owner said the codes differ, or stopped. */
  suspend fun cancelChromePairing(pairing: String) {
    raw("DELETE", "chromes/pairings/${escaped(pairing)}", null)
  }

  /** A pairing as planque has it: `waiting_for_chrome`, `waiting_for_phone` with the extension's offer, or `confirmed`. 404 once expired. */
  suspend fun chromePairing(id: String): ChromePairingState = ChromePairingState.read(raw("GET", "chromes/pairings/${escaped(id)}", null))

  /**
   * Confirms the pairing: the confirmation the approval key signed, with that signature as raw r‖s. With [together], `phone_sig`
   * is the one `kiff.requests.v1` signature over the pairing and KIFF's device, and the confirm carries what the extension
   * rebuilds it from (`tenant`, `signed_at`, `kiff_request_sha256`), which planque relays beside it.
   */
  /**
   * Confirms pairing [id]; the answer's `chrome_id`, which the phone pins the proven key under ([ChromePins]), or empty when
   * planque sent none.
   */
  suspend fun confirmChromePairing(id: String, c: ChromePairing.Confirmation, phoneSig: String, together: ChromeTogether? = null, replaces: String? = null): String {
    val fields = linkedMapOf<String, JsonElement>(
      "chrome_key_sha256" to JsonPrimitive(c.chromeKeySha256), "name" to JsonPrimitive(c.name), "phone_key" to JsonPrimitive(c.phoneKey),
      "phone_proof" to JsonPrimitive(c.phoneProof), "phone_sig" to JsonPrimitive(phoneSig),
    )
    // A re-pairing (docs/chrome.md "Your Chrome" 1): the Chrome it replaces, on this request's own signature, and the
    // connections that move, which are also inside the pairing the extension checks.
    replaces?.let { fields["replaces"] = JsonPrimitive(it) }
    if (c.carried.isNotEmpty()) {
      fields["carried"] = kotlinx.serialization.json.JsonArray(c.carried.map { e ->
        JsonObject(mapOf("grant" to JsonPrimitive(e.grant), "sites" to kotlinx.serialization.json.JsonArray(e.sites.map { JsonPrimitive(it) })))
      })
    }
    together?.let {
      fields["tenant"] = JsonPrimitive(it.tenant)
      fields["signed_at"] = JsonPrimitive(it.signedAt)
      fields["kiff_request_sha256"] = JsonPrimitive(it.kiffRequestSha256)
    }
    val body = KiffClient.json.encodeToString(JsonObject.serializer(), JsonObject(fields)).toByteArray()
    val answer = raw("POST", "chromes/pairings/${escaped(id)}/confirm", body)
    return runCatching {
      KiffClient.json.parseToJsonElement(String(answer)).let { it as JsonObject }["chrome_id"]?.let { (it as JsonPrimitive).content }
    }.getOrNull().orEmpty()
  }

  /**
   * The picture kept for a Chrome step, signed by this device as the Chromes list is, as iOS's `chromeScreenshot(step:)`. null
   * when none is kept: planque answers 404 for a step with none, one past its 30 days, and while it keeps none. A picture that
   * doesn't check out ([ChromeScreenshot.read]), or is another step's, is an error, never shown.
   */
  suspend fun chromeScreenshot(step: String): ChromeScreenshot? {
    val bytes = try {
      raw("GET", "chromes/screenshots/${escaped(step)}", null)
    } catch (e: PlanqueError.Server) {
      if (e.status == 404) return null
      throw e
    }
    // The picture is the step asked for, or none: another step's picture is never shown under this one.
    return ChromeScreenshot.read(bytes)?.takeIf { it.step == step } ?: throw PlanqueError.Server(0, "bad_picture")
  }

  /**
   * The pictures kept for one operation's Chrome steps (`?op=`, KIFF's `proposal_id` on an Activity row), without their bytes:
   * oldest first, at most 20, within their 30 days; each is read with [chromeScreenshot]. Empty when there are none or planque
   * keeps none; a planque without the route (404) is none too.
   */
  suspend fun chromeShots(op: String): List<ChromeShotRef> = try {
    decode<ChromeShotList>(raw("GET", "chromes/screenshots?op=${escaped(op)}", null)).shots.filter { it.step.isNotBlank() }
  } catch (e: PlanqueError.Server) {
    if (e.status == 404) emptyList() else throw e
  }

  /**
   * Moves [grant] to the paired Chrome [chromeId] ("Your Chrome" 2, planque's `use_another_chrome` action):
   * `PUT …/grants/{grant}/chrome {chrome_id, chrome_sites_sig}`, the sites signature raw r‖s for that Chrome. Its sites and
   * Card stay.
   */
  suspend fun switchChrome(grant: String, chromeId: String, sitesSig: String) {
    val body = kotlinx.serialization.json.buildJsonObject {
      put("chrome_id", kotlinx.serialization.json.JsonPrimitive(chromeId))
      put("chrome_sites_sig", kotlinx.serialization.json.JsonPrimitive(sitesSig))
    }
    raw("PUT", "grants/${escaped(grant)}/chrome", body.toString().toByteArray())
  }

  /** Unpairs a Chrome: planque deletes its key at once. */
  suspend fun removeChrome(id: String) {
    raw("DELETE", "chromes/${escaped(id)}", null)
  }

  /**
   * Coach step 4b: a link to watch the runs of [grantId] in planque's hosted browser, good for 15 minutes and signed by this
   * device (planque answers only the grant's owner), as iOS's `startRunWatch(grantID:)`. Asking again ends the link asked
   * for before. A link anywhere but planque's own `/browser/watch/{token}` is refused, never read.
   */
  suspend fun startRunWatch(grantId: String): String {
    val link = decode<RunWatchLink>(raw("POST", "grants/${escaped(grantId)}/watch", "{}".toByteArray())).watch
    if (!ownsRunWatchLink(link)) throw PlanqueError.Server(502, Words.Error.down)
    return link
  }

  private val TOKEN = Regex("[A-Za-z0-9_-]+")

  /**
   * planque's own watch link: its scheme, host and port, the path `/browser/watch/{token}`, no user info, no query and no fragment, and a token
   * of letters, digits, `-` and `_` only, so `.` or `..` can never take the poll outside the watch route.
   */
  fun ownsRunWatchLink(link: String): Boolean {
    val url = runCatching { java.net.URI(link) }.getOrNull() ?: return false
    val base = runCatching { java.net.URI(baseUrl) }.getOrNull() ?: return false
    val parts = url.path.orEmpty().split('/')
    return url.scheme == base.scheme && url.host == base.host && url.port == base.port && url.rawUserInfo == null && url.rawQuery == null && url.rawFragment == null &&
      parts.size == 4 && parts[0].isEmpty() && parts[1] == "browser" && parts[2] == "watch" && TOKEN.matches(parts[3])
  }

  /**
   * One poll of a watch link from [startRunWatch] (`GET {link}/frame`). Not signed: the link's token is the proof, and it's
   * good only while it's the grant's latest. Never cached. An answer that isn't one of [RunWatchFrame]'s is an error.
   */
  suspend fun runWatchFrame(link: String): RunWatchFrame {
    if (!ownsRunWatchLink(link)) return RunWatchFrame.Ended
    val r = transport.send(HttpRequest("GET", link.trimEnd('/') + "/frame", mapOf("User-Agent" to "tafs-android", "Cache-Control" to "no-store")))
    return RunWatchFrame.read(r.status, r.headers["content-type"], r.headers["watch-step"], r.headers["watch-at"], r.body)
      ?: throw PlanqueError.Server(r.status, Words.Error.down)
  }

  /** Forgets the account (kiff/tafs#185): every connection disconnected and its tokens revoked. Safe to ask again. */
  suspend fun eraseAccount() {
    raw("DELETE", "", null)
  }

  private inline fun <reified T> decode(bytes: ByteArray): T = KiffClient.json.decodeFromString(String(bytes))

  private fun body(vararg fields: Pair<String, String>): ByteArray =
    KiffClient.json.encodeToString(JsonObject.serializer(), JsonObject(fields.associate { (k, v) -> k to kotlinx.serialization.json.JsonPrimitive(v) })).toByteArray()

  private fun escaped(s: String): String = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")

  private suspend fun raw(
    method: String, path: String, body: ByteArray?, override: ((ByteArray) -> String)? = null, headers: Map<String, String> = emptyMap(),
    /**
     * Signs with the approval key behind its own fingerprint, as KIFF's approvalSigner does: the message is built inside it, so the
     * signed time is when the person confirmed. A `planque.request.v1`, never inside a window.
     */
    approval: (suspend (built: () -> ByteArray) -> String)? = null,
  ): ByteArray {
    val account = tenant
    // A routine call's own signing, carried with that call (`PlanqueCall`): never another call's, made beside it.
    val scoped = kotlinx.coroutines.currentCoroutineContext()[PlanqueCall]
    val sign = override ?: scoped?.signer ?: signer
    // A routine call with no window to hold: the approval key signs it, unless the caller signs it itself.
    @Suppress("NAME_SHADOWING") val approval = approval ?: scoped?.approval.takeIf { override == null }
    if (account == null || (sign == null && approval == null)) throw PlanqueError.NotSigning
    // The account itself when path is empty (erasing it), else one of its routes.
    val uri = "/v1/accounts/${escaped(account)}" + if (path.isEmpty()) "" else "/$path"
    var signedAt = signingTime.next()
    // Inside an approval window, the device key signs with the window's id; only the calls of a step that takes one, or a routine
    // call in the window it was given.
    val held = (scoped?.window ?: window).takeIf { override == null && approval == null }
    val message = messageWindow(baseUrl, account, method, uri, body ?: ByteArray(0), signedAt, held)
    // planque asks KIFF whether this device signed: never a key alone. One read while the account changed is kept only if the
    // account is still this request's: kept otherwise, it would name the last account's device to the next.
    val device = deviceId ?: deviceLoader?.invoke()?.also { if (tenant == account) deviceId = it } ?: throw PlanqueError.NoDevice
    // Signed only once the device is known: a call that can't be sent signs nothing.
    val signature = if (approval != null) {
      approval { signingTime.next().also { signedAt = it }.let { at -> messageWindow(baseUrl, account, method, uri, body ?: ByteArray(0), at, null) } }
    } else sign!!(message)
    val sent = linkedMapOf(
      "Accept" to "application/json",
      "User-Agent" to "tafs-android",
      // The person's language, as tafs cloud gets it: planque writes the words they approve in it, and says which (`lang`).
      "Accept-Language" to KiffClient.screenLanguage(),
      // The person's time zone, as tafs cloud gets it: the times in planque's words are in it ("last used 00:32").
      "X-Time-Zone" to java.time.ZoneId.systemDefault().id,
      "Planque-Device-Signature" to if (held != null) "t=$signedAt,v2=$signature,w=$held,d=$device" else "t=$signedAt,v1=$signature,d=$device",
    )
    if (body != null) sent["Content-Type"] = "application/json"
    sent.putAll(headers)
    val response = transport.send(HttpRequest(method, baseUrl.trimEnd('/') + uri, sent, body))
    if (response.status !in 200..299) {
      val fields = runCatching { KiffClient.json.parseToJsonElement(String(response.body)).jsonObject }.getOrNull()
      val said = runCatching { fields?.get("error")?.jsonPrimitive?.content }.getOrNull()
      if (response.status == 403 && held != null && runCatching { fields?.get("code")?.jsonPrimitive?.content }.getOrNull() == KiffClient.WINDOW_REQUIRED) {
        if (window == held) window = null
        // The app's own words: planque's `error` is for the log, never the person.
        throw PlanqueError.WindowRequired(Words.Error.approvalWindowEnded)
      }
      val code = runCatching { fields?.get("code")?.jsonPrimitive?.content }.getOrNull()
      val words = runCatching { (fields?.get("words") as? JsonPrimitive)?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() } }.getOrNull()
      throw PlanqueError.Server(response.status, said ?: Words.Error.connectionAnswered(status = response.status.toString()), code, words)
    }
    return response.body
  }

  companion object {
    /**
     * A grant's approve body as a computer's ask carries it, in its JCS bytes: `{"digest":…}`, and for a grant with a profile
     * `kiff_profile` with the profile's own hash alone (`profile_sha256`, [ProfileWords.digest]). KIFF's words for the profile
     * are this phone's to read and sign ([approveAsked]); KIFF closes the ask only on a signed approve with the same digest and
     * profile hash. Null for a grant that uses the owner's own Chrome (its sites are signed here, never asked), so it isn't drawn
     * from an ask. As the iPhone's `askedApproveBody`.
     */
    fun askedApproveBody(grant: Grant): ByteArray? {
      if (grant.request.usesOwnChrome) return null
      val fields = buildMap<String, kotlinx.serialization.json.JsonElement> {
        put("digest", kotlinx.serialization.json.JsonPrimitive(grant.digest))
        grant.request.profile?.let { put("kiff_profile", JsonObject(mapOf("profile_sha256" to kotlinx.serialization.json.JsonPrimitive(ProfileWords.digest(it))))) }
      }
      return Jcs.canonical(JsonObject(fields)).toByteArray()
    }

    /**
     * The body of a computer's ask for a new sign-in on [grant] (`connect-fresh`), as this phone builds it: the approve's, with
     * [withSha256], the hash of the list it brings back as this phone drew it ([FreshMoves.sha256]). The ask is drawn only when its
     * bytes are these.
     */
    fun askedFreshBody(grant: Grant, withSha256: String): ByteArray? {
      if (grant.request.usesOwnChrome) return null
      val fields = buildMap<String, kotlinx.serialization.json.JsonElement> {
        put("digest", kotlinx.serialization.json.JsonPrimitive(grant.digest))
        grant.request.profile?.let { put("kiff_profile", JsonObject(mapOf("profile_sha256" to kotlinx.serialization.json.JsonPrimitive(ProfileWords.digest(it))))) }
        put("with_sha256", kotlinx.serialization.json.JsonPrimitive(withSha256))
      }
      return Jcs.canonical(JsonObject(fields)).toByteArray()
    }

    /**
     * The body of a computer's ask for the yes over the account a new sign-in landed on [grant] (`connect-landed`), as this phone
     * builds it: the approve's, with [landedSha256], this phone's own hash of what it drew ([LandedAccount.yesSha256]). The ask is
     * drawn only when its bytes are these.
     */
    fun askedLandedBody(grant: Grant, landedSha256: String): ByteArray? {
      if (grant.request.usesOwnChrome) return null
      val fields = buildMap<String, kotlinx.serialization.json.JsonElement> {
        put("digest", kotlinx.serialization.json.JsonPrimitive(grant.digest))
        grant.request.profile?.let { put("kiff_profile", JsonObject(mapOf("profile_sha256" to kotlinx.serialization.json.JsonPrimitive(ProfileWords.digest(it))))) }
        put("landed_sha256", kotlinx.serialization.json.JsonPrimitive(landedSha256))
      }
      return Jcs.canonical(JsonObject(fields)).toByteArray()
    }
    /** planque's address, unless a build sets another. */
    const val DEFAULT_URL = "https://planque.kiff.dev"

    /** The header an API-key connection's key goes to planque in, once. */
    const val VENDOR_KEY = "Planque-Vendor-Key"

    /** Logcat's tag for planque's reads. */
    const val LOG_TAG = "TafsPlanque"

    /**
     * The mismatch's logcat line: which way it failed ([mismatchCause]), the grant's status and its `digest_v` (1 when it has
     * none), nothing that names it.
     */
    fun mismatchLine(status: String, digestV: JsonElement?, cause: String): String {
      val v = (digestV as? JsonPrimitive)?.content?.takeIf { it.isNotEmpty() && it.all(Char::isLetterOrDigit) }?.take(8) ?: if (digestV == null) "1" else "unknown"
      val st = status.takeIf { it.isNotEmpty() && it.all { c -> c.isLetter() || c == '_' } }?.take(32) ?: "unknown"
      return "grant digest doesn't match: $cause; status $st, digest_v $v"
    }

    /**
     * Each decoded grant's entry as planque sent it, by its place in the list, never looked up by id: with two entries under one
     * id, a lookup would check the second grant (shown as its own request) against the first's bytes, and its Approve would sign
     * the first's digest. An entry whose id isn't its grant's, an id that repeats, or a list whose length differs gives none, so
     * nothing there matches and nothing is signed.
     */
    fun pairedRaws(ids: List<String>, raws: List<JsonElement>): List<JsonObject?> {
      if (raws.size != ids.size) return ids.map { null }
      val repeated = ids.groupingBy { it }.eachCount().filterValues { it > 1 }.keys
      return ids.mapIndexed { i, id ->
        (raws[i] as? JsonObject)?.takeIf { id !in repeated && (it["id"] as? JsonPrimitive)?.content == id }
      }
    }

    /**
     * The list's entries as planque sent them. An answer that isn't a JSON object, or whose `grants` isn't a list, is no read at all
     * and fails as before; with no `grants`, there are none.
     */
    fun grantEntries(text: String): List<JsonElement> {
      val grants = KiffClient.json.parseToJsonElement(text).jsonObject["grants"] ?: return emptyList()
      return grants as? JsonArray ?: throw kotlinx.serialization.SerializationException("planque's grants aren't a list")
    }

    /**
     * How one grant is read: a `null` where the app keeps a default reads as that default, as the iPhone and the Mac read it
     * (planque writes a request's `tools` with no `omitempty`, so one with none yet, a "see what it offers" request, may come as
     * `null`). A grant with no `id`, or a value of the wrong kind, still can't be read, and is left out alone. The digest is
     * always checked against the entry as sent, never this reading of it.
     */
    val grantJson = kotlinx.serialization.json.Json { ignoreUnknownKeys = true; coerceInputValues = true }

    /** The diagnostics line for grants left out unread: the count alone. */
    fun unreadableLine(count: Int): String = "grants left out, unreadable: $count"

    /** Why a grant has no entry to check ([pairedRaws]), in a few fixed words. */
    fun unpairedCause(ids: List<String>, raws: List<JsonElement>, i: Int): String = when {
      raws.size != ids.size -> "a list of another length"
      ids.count { it == ids[i] } > 1 -> "an id repeated in the list"
      else -> "not in the list as sent"
    }

    /**
     * Why a grant's digest didn't match, in a few fixed words: planque's list didn't hold the grant as sent, or no request;
     * a version or a v2 grant's words or language the phone can't cover; or what it covers hashed to another digest.
     */
    fun mismatchCause(raw: JsonObject?, covered: JsonElement?): String = when {
      raw == null -> "not in the list as sent"
      raw["request"] !is JsonObject -> "no request"
      covered == null -> if ((raw["digest_v"] as? JsonPrimitive)?.let { !it.isString && it.content == "2" } == true) "v2 without its words or language" else "a digest_v the app doesn't know"
      else -> "the hash differs"
    }

    /**
     * What the phone signs inside an approval window (planque's `device.MessageWindow`): [message]'s lines under
     * `planque.request.v2`, with the window's id last. With no window, [message].
     */
    fun messageWindow(base: String, tenant: String, method: String, uri: String, body: ByteArray, signedAt: String, window: String?): ByteArray =
      if (window == null) message(base, tenant, method, uri, body, signedAt)
      else listOf("planque.request.v2", base.trimEnd('/'), tenant, method, uri, sha256Hex(body), signedAt, window).joinToString("\n").toByteArray()

    /** What the phone signs (planque's `device.Message`): seven lines, no trailing newline. */
    fun message(base: String, tenant: String, method: String, uri: String, body: ByteArray, signedAt: String): ByteArray =
      listOf("planque.request.v1", base.trimEnd('/'), tenant, method, uri, sha256Hex(body), signedAt).joinToString("\n").toByteArray()

    /** What a vendor sign-in handed back, or null for a link that isn't one. */
    fun signedIn(url: String): SignedIn? {
      val uri = runCatching { java.net.URI(url) }.getOrNull() ?: return null
      if (uri.scheme != "tafs" || uri.host != "planque" || uri.path != "/signed-in") return null
      val query = (uri.rawQuery ?: return null).split("&").mapNotNull { part ->
        val i = part.indexOf('=')
        if (i <= 0) null else part.substring(0, i) to java.net.URLDecoder.decode(part.substring(i + 1), "UTF-8")
      }.toMap()
      fun value(name: String) = query[name]?.takeIf { it.isNotEmpty() }
      return SignedIn(value("tenant") ?: return null, value("grant") ?: return null, value("confirm") ?: return null)
    }

    internal fun sha256Hex(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
  }
}

private fun sha256Hex(bytes: ByteArray): String = PlanqueClient.sha256Hex(bytes)

/** A Chrome paired to the account, as planque lists it: the owner's name for it, and what its extension reported. */
@Serializable
data class Chrome(
  @SerialName("chrome_id") val id: String,
  val name: String,
  val browser: String? = null,
  val os: String? = null,
  @SerialName("paired_at") val pairedAt: String? = null,
  /** The id the extension keeps for its Chrome profile, a hint only: a new pairing with the same one is that Chrome again. */
  @SerialName("profile_id") val profileId: String? = null,
  /**
   * Its live connections, as planque decides them ("Your Chrome" 3 and 4): asked for or approved, not ended or failed. What
   * unpairing it ends, and the only connections a re-pairing can carry. Null from a planque that doesn't list them yet.
   */
  val connections: List<ChromeConnection>? = null,
  /**
   * The pairing that carried connections to this Chrome, as this phone signed it for the extension (planque#373): what vouches
   * for a connection carried here, which has no signature of its own, when it's carried again. Checked with this phone's key
   * ([ChromePairing.pairingVouches]), never taken as planque's word. Null when no re-pairing carried anything here.
   */
  @SerialName("paired_with") val pairedWith: ChromePairedWith? = null,
)

/** A re-pairing as this phone signed it (`paired_with`): the extension's pairing body, its signature, and the one-touch form's parts. */
@Serializable
data class ChromePairedWith(
  val body: ChromePairedBody,
  @SerialName("phone_sig") val phoneSig: String,
  val tenant: String? = null,
  @SerialName("signed_at") val signedAt: String? = null,
  @SerialName("kiff_request_sha256") val kiffRequestSha256: String? = null,
)

/** The pairing body the extension checks (`pairing.js` `checkConfirmation`). */
@Serializable
data class ChromePairedBody(
  val pairing: String,
  @SerialName("chrome_key_sha256") val chromeKeySha256: String,
  val name: String,
  @SerialName("phone_key") val phoneKey: String,
  @SerialName("phone_proof") val phoneProof: String,
  val carried: List<ChromePairedCarried> = emptyList(),
)

@Serializable
data class ChromePairedCarried(val grant: String, val sites: List<String> = emptyList())

/** A connection a Chrome runs, as planque lists it: its grant, the taf's name, and its sites. */
@Serializable
data class ChromeConnection(val grant: String, val name: String = "", val sites: List<String>? = null)

/** The sites of [connections], each once, in planque's order, as the owner reads them: "wikipedia.org, shop.example". */
fun chromeSites(connections: List<ChromeConnection>?): String =
  connections.orEmpty().flatMap { it.sites.orEmpty() }.distinct().joinToString(", ")

@Serializable
private data class ChromeList(val chromes: List<Chrome> = emptyList())

/**
 * One picture kept for an operation's step, as planque lists it: the step, when it was taken, its hash, and whether the cloud
 * browser took it (planque's `hosted`, only there as `true`). No bytes.
 */
@Serializable
data class ChromeShotRef(
  val step: String,
  @SerialName("taken_at") val takenAt: String? = null,
  val sha256: String? = null,
  @SerialName("hosted") val hostedField: JsonElement? = null,
) {
  /** The cloud browser's picture: planque's `hosted` is `true`. Absent, or anything else, is the person's own Chrome's. */
  val hosted: Boolean get() = (hostedField as? JsonPrimitive)?.takeIf { !it.isString }?.content == "true"
}

@Serializable
private data class ChromeShotList(val shots: List<ChromeShotRef> = emptyList())

/**
 * The picture a Chrome kept just before a taf's step acted (docs/chrome.md, "Screenshots of a run's acts"), as iOS's
 * `ChromeScreenshot`: the step's id at the Chrome, when it was taken, and the bytes, whose hash is checked against planque's
 * before they're shown. A Chrome's picture is WebP; a hosted browser's step (planque's `hosted: true`) is a JPEG, named
 * `image/jpeg`. Neither is ever taken for the other.
 */
class ChromeScreenshot(val step: String, val takenAt: java.time.Instant, val image: ByteArray, val hosted: Boolean = false) {
  companion object {
    /** The most a picture may weigh: planque keeps none over 120 KB. */
    const val LARGEST = 120 * 1024

    /**
     * planque's answer, or null when it isn't a picture to show: not the shape, not base64url, too big, not the kind it says
     * (WebP, or with `hosted` a JPEG named `image/jpeg`), or bytes whose SHA-256 isn't the one planque kept.
     */
    fun read(body: ByteArray): ChromeScreenshot? {
      val o = runCatching { KiffClient.json.parseToJsonElement(String(body)).jsonObject }.getOrNull() ?: return null
      fun text(key: String): String? = (o[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
      val step = text("step") ?: return null
      val sha = text("sha256")?.lowercase() ?: return null
      val bytes = text("image")?.let { ChromePairing.base64UrlDecoded(it) } ?: return null
      if (bytes.size < 12 || bytes.size > LARGEST) return null
      val hosted = (o["hosted"] as? JsonPrimitive)?.takeIf { !it.isString }?.content == "true"
      val webp = String(bytes, 0, 4, Charsets.US_ASCII) == "RIFF" && String(bytes, 8, 4, Charsets.US_ASCII) == "WEBP"
      val jpeg = bytes[0] == 0xFF.toByte() && bytes[1] == 0xD8.toByte() && bytes[2] == 0xFF.toByte()
      if (if (hosted) !(jpeg && text("type") == "image/jpeg") else !webp) return null
      val hash = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
      if (hash != sha) return null
      val at = text("taken_at")?.let { runCatching { java.time.OffsetDateTime.parse(it).toInstant() }.getOrNull() } ?: return null
      return ChromeScreenshot(step, at, bytes, hosted)
    }
  }
}

/** A pairing this phone opened. */
@Serializable
data class ChromePairingOpened(val pairing: String, val lookup: String)

/**
 * What an extension sent for a pairing: its key (SPKI DER, base64url), what it says it is, its KIFF device's `kiff.pair.v1` offer
 * as its text (empty when it sent none), and its proof of both under the code's secret.
 */
data class ChromeOffer(
  val key: String,
  val version: String = "",
  val browser: String = "",
  val os: String = "",
  val proof: String,
  val kiffOffer: String = "",
  /**
   * The extension checks one fingerprint's signature over the pairing and its KIFF device together (`one_touch`, docs/chrome.md
   * "Your Chrome" 5), with its proof of that under the code's secret ([oneTouchProof]). The phone uses it only when the proof
   * holds; without it, it asks twice, as an older extension expects.
   */
  val oneTouch: Boolean = false,
  val oneTouchProof: String = "",
  /** The extension's id for its Chrome profile (a hint, not in its proof): which paired Chrome a re-pairing pre-selects. */
  val profileId: String = "",
)

/** The one-touch fields planque's confirm carries and relays to the extension (all three or none): docs/chrome.md "Your Chrome" 5. */
data class ChromeTogether(val tenant: String, val signedAt: String, val kiffRequestSha256: String)

/** A QR pairing this phone claimed: its id, and planque's state with the extension's offer. */
data class ChromePairingClaimed(val pairing: String, val state: ChromePairingState)

/** A pairing's state, with the extension's offer once it sent one. */
data class ChromePairingState(val status: String, val offer: ChromeOffer? = null) {
  companion object {
    fun read(bytes: ByteArray): ChromePairingState {
      val o = KiffClient.json.parseToJsonElement(String(bytes)).jsonObject
      fun field(k: String) = (o[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
      val key = field("key")
      val proof = field("proof")
      val offer = if (key != null && proof != null) {
        val oneTouch = (o["one_touch"] as? JsonPrimitive)?.takeIf { !it.isString }?.content == "true"
        ChromeOffer(key, field("version").orEmpty(), field("browser").orEmpty(), field("os").orEmpty(), proof, field("kiff_offer").orEmpty(), oneTouch, field("one_touch_proof").orEmpty(), field("profile_id").orEmpty())
      } else {
        null
      }
      return ChromePairingState(field("status").orEmpty(), offer)
    }
  }
}

@Serializable
internal data class RunWatchLink(val watch: String)

/**
 * What a watch's poll answers (iOS's `RunWatchFrame`): the picture of the page the run's latest step ended on, with every
 * password, card and code field and every other site's frame covered; why it's withheld; nothing running now; or the link is
 * no longer good. planque's step words are drawn as sent.
 */
sealed class RunWatchFrame {
  class Picture(val jpeg: ByteArray, val step: String, val at: java.time.Instant?) : RunWatchFrame()
  /** `look_payment` for a page that takes a payment, else the worker's reason (`look_uncovered`…). */
  data class Held(val why: String, val step: String?) : RunWatchFrame()
  data object Idle : RunWatchFrame()
  data object Ended : RunWatchFrame()

  companion object {
    /** The most a picture may weigh: planque sends none over 300 KB. */
    const val LARGEST = 300 * 1024

    /**
     * planque's answer, or null when it isn't one of these: a picture that isn't a JPEG is never shown, and one too big is
     * held (`look_too_big`), so the watch goes on to the next step's.
     */
    fun read(status: Int, contentType: String?, step: String?, at: String?, body: ByteArray): RunWatchFrame? {
      if (status == 404) return Ended
      if (status != 200) return null
      if (contentType?.lowercase()?.startsWith("image/jpeg") == true) {
        if (body.size < 3 || body[0] != 0xFF.toByte() || body[1] != 0xD8.toByte()) return null
        val words = step?.let { runCatching { String(java.util.Base64.getDecoder().decode(it), Charsets.UTF_8) }.getOrNull() }.orEmpty()
        if (body.size > LARGEST) return Held("look_too_big", words.ifEmpty { null })
        return Picture(body, words, at?.let { runCatching { java.time.Instant.parse(it) }.getOrNull() })
      }
      val o = runCatching { KiffClient.json.parseToJsonElement(String(body, Charsets.UTF_8)).jsonObject }.getOrNull() ?: return null
      fun text(k: String) = (o[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
      fun flag(k: String) = (o[k] as? JsonPrimitive)?.content == "true"
      if (flag("ended")) return Ended
      text("held")?.let { return Held(it, text("step")) }
      if (flag("idle")) return Idle
      return null
    }
  }
}
