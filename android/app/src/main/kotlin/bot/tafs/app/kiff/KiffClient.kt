package bot.tafs.app.kiff

import bot.tafs.app.model.Words
import java.net.URI
import java.security.MessageDigest
import java.util.Locale
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

sealed class KiffError(message: String?) : Exception(message) {
  data object AuthorizationPending : KiffError(null) { override val message: String get() = Words.Error.signInPending }
  data object SlowDown : KiffError(null) { override val message: String get() = Words.Error.slowDown }
  data object Expired : KiffError(null) { override val message: String get() = Words.Error.signInCodeExpired }
  data object Unauthorized : KiffError(null) { override val message: String get() = Words.Error.signedOut }

  /**
   * [reason] is KIFF's machine-readable why, when it gives one ("card_revised"); [code] its `code` where a route names one
   * there instead, and [words] KIFF's own words for a person, where it sends them (its `words`, or a refusal's `message`).
   */
  class Server(val status: Int, message: String, val reason: String? = null, val code: String? = null, val words: String? = null) : KiffError(message) {
    /** Whether KIFF refused with [why], whichever field the route puts it in. */
    fun refused(why: String): Boolean = reason == why || code == why || message == why
  }

  /**
   * KIFF takes this act only signed by the session's approval key, and this phone doesn't hold it
   * (kiff/tafs#233): approving waits for a new sign-in.
   */
  data object ApprovalKeyRequired : KiffError(null) { override val message: String get() = KiffClient.APPROVAL_KEY_LOST }

  /**
   * Refused inside an approval window (kiff/tafs#494): [code] is KIFF's, `critical_key_required` (the act takes the approval key
   * every time) or `window_required` (the window has ended). Thrown only where no approval key can sign it again.
   */
  class WindowRefused(val code: String, message: String) : KiffError(message)

  /** The session has an approval key already: KIFF's fingerprint of it. */
  class ApprovalKeyExists(val fingerprint: String?) : KiffError(null) { override val message: String get() = Words.Error.approvalKeyExists }
}

@Serializable
data class DeviceStart(
  @SerialName("device_code") val deviceCode: String,
  @SerialName("user_code") val userCode: String,
  @SerialName("verification_uri") val verificationUri: String,
  @SerialName("verification_uri_complete") val verificationUriComplete: String,
  @SerialName("expires_in") val expiresIn: Int,
  val interval: Int,
)

/**
 * The approval page's link in the language the app's lines resolved to (`lang`), so KIFF's page speaks the app's language
 * whatever the browser's; a link that already names one keeps it.
 */
fun DeviceStart.inAppLanguage(language: String = bot.tafs.app.model.Res.pageLanguage): DeviceStart {
  val link = verificationUriComplete
  if (link.isEmpty() || Regex("[?&]lang=").containsMatchIn(link)) return this
  return copy(verificationUriComplete = link + (if ('?' in link) "&" else "?") + "lang=" + language)
}

@Serializable
data class DeviceToken(
  @SerialName("access_token") val accessToken: String,
  @SerialName("expires_in") val expiresIn: Int,
  val tenant: String,
  val subject: String,
)

/** The person's code sign-in setting (kiff/cloud `GET`/`PUT /v1/me/sign-in`): on or off, and whether KIFF can send codes. */
@Serializable
data class CodeSignIn(
  @kotlinx.serialization.SerialName("email_code") val emailCode: Boolean = false,
  val available: Boolean = false,
)

/** The KIFF account a sign-in is in (kiff/tafs#73): its name and slug, and the person's email when KIFF says it. */
@Serializable
data class Account(
  @SerialName("tenant_id") val tenantId: String,
  @SerialName("tenant_slug") val slug: String,
  @SerialName("tenant_display_name") val displayName: String? = null,
  val email: String? = null,
  /** The account's time zone, which ends a Card's day. */
  @SerialName("time_zone") val timeZone: String? = null,
  /** What this person may do on the account ("cards.manage", …); null from a KIFF that doesn't say. */
  val capabilities: List<String>? = null,
  /**
   * How this device's session approves, in KIFF's word: "view" (nothing it signs approves), "key" (its approval key),
   * "passkey", or "device_key" (a session from before approval modes). Null from a KIFF that doesn't say.
   */
  @SerialName("approval_mode") val approvalMode: String? = null,
) {
  /** KIFF keeps this session view-only: nothing this phone signs approves. */
  val viewOnly: Boolean get() = approvalMode == "view"

  /** The account as the owner knows it: its name, else its slug. */
  val name: String get() = displayName?.takeIf { it.isNotEmpty() } ?: slug

  /** A personal account, named after its owner's email: its name already says who's signed in, and its id is a raw one. */
  val personal: Boolean get() = !email.isNullOrBlank() && email.trim().equals(name.trim(), ignoreCase = true)

  /** "Signed in as", only when it says something the account's name doesn't. */
  val signedInAs: String? get() = email?.takeIf { it.isNotBlank() && !personal }
}

/**
 * An approval window as KIFF answers it (kiff/tafs#494): one fingerprint opened it, and inside it a routine approval is a tap,
 * signed by the device key with the window's id. KIFF alone says whether it is open; [words] are KIFF's for the next tap.
 */
@Serializable
data class ApprovalWindow(
  val id: String,
  val expires: String = "",
  val cap: String = "",
  val open: Boolean = false,
  val words: String? = null,
)

/** `GET /v1/me/window`: the open window, if any, and KIFF's words for the next approval. */
@Serializable
data class WindowRead(val window: ApprovalWindow? = null, val words: String? = null)

/** A device signed in as this person on the account. */
@Serializable
data class Device(
  val id: String,
  val name: String? = null,
  /** KIFF's name for it in the app's language (from its kind); left out by a KIFF without one. */
  @SerialName("display_name") val displayName: String? = null,
  @SerialName("last_used_at") val lastUsedAt: String? = null,
  @SerialName("last_seen_at") val lastSeenAt: String? = null,
  @SerialName("this_device") val thisDevice: Boolean = false,
  /**
   * KIFF's word that this computer's asks to this phone are paused (three declined or unanswered within an hour), served only on
   * a computer that asks through this phone. Read leniently: absent or not a boolean is not paused, so nothing is offered.
   */
  @SerialName("ask_paused") val askPausedValue: kotlinx.serialization.json.JsonElement? = null,
) {
  /** What the list calls it: KIFF's name in the app's language, else the name it gave at sign-in. */
  val shown: String? get() = displayName ?: name

  /** Whether KIFF says this computer's asks are paused ([askPausedValue] a JSON true). */
  val askPaused: Boolean get() = (askPausedValue as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { !it.isString }?.content == "true"
}

/**
 * A group of the account's people: its manager sees the group's work on the tafs it uses; its members use them. Everyone is
 * the group KIFF made of the account's people when groups arrived, so no one lost a taf.
 */
@Serializable
data class Group(
  val id: String,
  val name: String,
  val everyone: Boolean? = null,
  val members: List<GroupMember> = emptyList(),
  /** The KIFF agents the group is shared. */
  val agents: List<String> = emptyList(),
)

@Serializable
data class GroupMember(val subject: String, /** manager or member. */ val role: String) {
  val isManager: Boolean get() = role == "manager"
}

/** One of the account's people, as KIFF lists them. KIFF names them by email. */
@Serializable
data class Person(val subject: String, val role: String = "", val status: String = "", val email: String? = null, val you: Boolean? = null) {
  val active: Boolean get() = status == "active"

  /** What the app shows: their email, else KIFF's id for them. */
  val label: String get() = email?.takeIf { it.isNotEmpty() } ?: subject
}

/** Who a taf is shared with: a group, or one person. */
@Serializable
data class Share(val group: String? = null, val subject: String? = null)

@Serializable
internal data class GroupsResponse(val groups: List<Group> = emptyList())

@Serializable
internal data class PeopleResponse(val members: List<Person> = emptyList())

@Serializable
internal data class SharesResponse(val grants: List<Share> = emptyList())

/** One of the account's tool connections in KIFF's gateway: its name (a held call's action), the server it reaches, and whether it is the account's control server. */
@Serializable
data class Connection(val name: String, val url: String? = null, val control: Boolean? = null)

@Serializable
private class FingerprintBody(val fingerprint: String? = null)

@Serializable
private class DevicesBody(val devices: List<Device> = emptyList())

/**
 * The KIFF API as the phone uses it: device sign-in (RFC 034-B), the account, its devices, and the
 * signed requests KIFF takes only from a phone that holds the session's key. tafs is a KIFF
 * customer like any other: it only uses the public API.
 */
class KiffClient(
  private val transport: Transport,
  val baseUrl: String = "https://api.kiff.dev",
  /** Where a person answers in KIFF's own app. */
  val webUrl: String = "https://app.kiff.dev",
  /** KIFF's MCP gateway, which lists the account's connected tools. */
  val gatewayUrl: String = "https://mcp.kiff.dev",
  var token: String? = null,
  /**
   * The language the app's lines are in, so KIFF writes what it says to the owner in it, at its source (kiff/tafs#75): read
   * at each request, as Android resolved it ([bot.tafs.app.model.Res.language]), never the phone's own setting.
   */
  private val acceptLanguage: () -> String = { screenLanguage() },
  private val signingTime: SigningTime = SigningTime(),
) {
  /** The account the phone signed in to, for signed setup calls. */
  var tenant: String? = null

  /** Signs a setup call for a phone session bound to its key. */
  var setupSigner: ((ByteArray) -> String)? = null

  /**
   * Signs, with the approval key, a call that grants authority ([grantsAuthority]), for a session
   * that registered one (kiff/tafs#233): it asks for a fingerprint for that one request, then signs
   * the message [built] after it, with its time. Null
   * otherwise, and the setup signer signs it as before.
   */
  var approvalSigner: (suspend (built: () -> ByteArray) -> String)? = null

  /**
   * Whether a held approval window may sign what the approval key would: on only around the one call whose button said
   * "Approve" (a tap), as iOS's `signsInWindow`. Off, every authority request asks for the fingerprint even while a window is
   * open, so a later card under "Approve with your fingerprint" never rides an earlier fingerprint's window.
   */
  var signsInWindow: Boolean = false

  /** Called when KIFF answers that an act needs the approval key this phone doesn't hold. */
  var approvalKeyRequired: (() -> Unit)? = null

  /**
   * The approval window this phone holds at KIFF (kiff/tafs#494), as KIFF last answered it. While it is held, a call the approval
   * key would sign goes with the device key and the window's id, a tap; KIFF decides whether it takes it. A refusal drops back to
   * the approval key, and `window_required` forgets the window (`window_scope`, another taf's window, keeps it).
   */
  @Volatile var window: ApprovalWindow? = null

  /** The open window, if any, with KIFF's words for the next approval. */
  suspend fun readWindow(): WindowRead = call("GET", WINDOW)

  /**
   * Opens an approval window with the approval key, behind its fingerprint: KIFF's `kiff.window.v1`, to [expires] at most five
   * minutes ahead, with a fresh [nonce]; KIFF takes the signer's own session and device. The window is held once KIFF answers it.
   */
  suspend fun openWindow(seconds: Long, agent: String?, now: () -> java.time.Instant, sign: suspend (() -> ByteArray) -> String): ApprovalWindow {
    // The body is built once the person approved, inside the prompt's success: its `expires` counts from the touch, never from
    // when the prompt came up, so a slow touch still opens a whole window (a prompt left up five minutes sent one already past).
    var prepared: Prepared? = null
    val signature = sign {
      val expires = java.time.format.DateTimeFormatter.ISO_INSTANT.format(now().plusSeconds(seconds).truncatedTo(java.time.temporal.ChronoUnit.SECONDS))
      val nonce = ByteArray(16).also { java.security.SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
      val body = buildJsonObject {
        put("message", WINDOW_MESSAGE)
        put("expires", expires)
        put("nonce", nonce)
        // The taf whose step opens it (its KIFF agent), signed with the rest: KIFF holds the window to that taf and confirms no
        // other's Card in it. Left out for a window no taf's step opens, which confirms no Card.
        agent?.takeIf { it.isNotBlank() }?.let { put("agent", it) }
      }
      prepare("POST", WINDOW, body, gateway = false, signedAt = signingTime.next()).also { prepared = it }.message
    }
    val p = prepared ?: throw KiffError.Server(0, Words.Error.kiffOpenedNoWindow)
    val opened = json.decodeFromString<WindowRead>(String(sendSigned(p, signature))).window ?: throw KiffError.Server(0, Words.Error.kiffOpenedNoWindow)
    window = opened
    return opened
  }

  /** Closes the held window, signed by the device key ([sign]): the app went to the background or the screen locked. Forgotten either way. */
  suspend fun closeWindow(held: ApprovalWindow? = window, sign: (ByteArray) -> String) {
    held ?: return
    if (window?.id == held.id) window = null
    sendJson("POST", "$WINDOW/${escaped(held.id)}/close", JsonObject(emptyMap()), signedBy = sign)
  }

  /**
   * The person is using the app (a touch, a key): KIFF slides the held window five minutes from now (`POST /v1/me/window/{id}/renew`,
   * an empty body signed by the device key, [sign]). The window KIFF answers is kept. One KIFF no longer holds open for this session
   * (409 `window_required`, 404 `no_such_window`) is forgotten, so the next approval asks for the fingerprint, and answers null.
   * Anything else (offline, 503) changes nothing here and is thrown: the window ends at KIFF's own time.
   */
  suspend fun renewWindow(held: ApprovalWindow? = window, sign: (ByteArray) -> String): ApprovalWindow? {
    held ?: return null
    val slid = try {
      json.decodeFromString<WindowRead>(String(sendJson("POST", "$WINDOW/${escaped(held.id)}/renew", JsonObject(emptyMap()), signedBy = sign))).window
    } catch (e: KiffError.Server) {
      if (e.status == 409 || e.status == 404) {
        if (window?.id == held.id) window = null
        return null
      }
      throw e
    }
    // Kept only while it's still the window this phone holds: one closed or replaced meanwhile stays as it is. A 200 that answers
    // this window closed, or another one, is forgotten as a 409 is: the next approval asks for the fingerprint, never tries it.
    if (window?.id == held.id) window = slid?.takeIf { it.id == held.id && it.open }
    return slid
  }

  /** The held call's page in KIFF, where it can be answered today. */
  /** The held call's page in KIFF, in the language the app's lines resolved to (`lang`); the browser's is KIFF's fallback. */
  fun answerPage(exceptionId: String, language: String = bot.tafs.app.model.Res.pageLanguage): String =
    "$webUrl/needs-you/$exceptionId?lang=$language"

  // MARK: Device keys

  /**
   * Registers the approval key for a session that signed in without one (kiff/tafs#233), signed by
   * the current key with [signer], and answers KIFF's fingerprint of the key it now holds. KIFF takes
   * one per session: a session that has one throws [KiffError.ApprovalKeyExists] with its
   * fingerprint, and replacing it means signing in again.
   */
  suspend fun registerApprovalKey(publicKey: ByteArray, signer: (ByteArray) -> String): String? {
    return call<FingerprintBody>("POST", "/v1/me/device/approval-key", mapOf("public_key" to base64(publicKey)), signedBy = signer).fingerprint
  }

  /**
   * Row 39's sign-in, its last step (docs/android-app.md "Onboarding"): KIFF's [code] from the Custom Tab,
   * with this attempt's [verifier] and the terms the person ticked ([termsVersion]), for a session. The device's keys and name go
   * with it (`public_key`, `approval_public_key`, `device_name`, `platform`, `kind`), so KIFF makes the device with its first-key
   * rule, new-device email and second-device approval. Answers today's [DeviceToken]. KIFF's refusals come as [KiffError.Server] whose
   * message is KIFF's `error`: `invalid_grant` (the code expired or was used), `terms_outdated` (the tick is asked again), and
   * the device flow's own.
   */
  suspend fun appToken(
    code: String,
    verifier: String,
    termsVersion: String,
    publicKey: ByteArray? = null,
    approvalPublicKey: ByteArray? = null,
    deviceName: String? = null,
    platform: String? = null,
    kind: String? = null,
  ): DeviceToken {
    val body = buildMap {
      put("code", code)
      put("code_verifier", verifier)
      put("redirect_uri", AppSignIn.REDIRECT)
      put("client_id", AppSignIn.CLIENT_ID)
      put("terms_version", termsVersion)
      publicKey?.let { put("public_key", base64(it)) }
      approvalPublicKey?.let { put("approval_public_key", base64(it)) }
      deviceName?.let { put("device_name", it) }
      platform?.let { put("platform", it) }
      kind?.let { put("kind", it) }
    }
    return call("POST", "/v1/auth/app/token", body, authorized = false)
  }

  /** The terms' version in force (`GET /v1/auth/app/terms`): read when the welcome shows, so the version sent is the one the person saw. */
  suspend fun appTerms(): String = call<AppTerms>("GET", "/v1/auth/app/terms", authorized = false).termsVersion

  @Serializable
  private data class AppTerms(@SerialName("terms_version") val termsVersion: String)

  // MARK: Approving again

  /**
   * Asks KIFF to make [approvalPublicKey] this session's approval key in place of the one it holds, once the person approves it in
   * their browser: no new session, so the phone's alerts and list stay. [proof] signs, with the new key behind its fingerprint, that
   * the phone holds it (`kiff.approval-key-relink.v1`); [signer] signs the request with the device key ([deviceKey], SPKI DER), which
   * names the session. Answers a code to approve, as a sign-in does; a new one cancels the last.
   */
  suspend fun startRelink(
    approvalPublicKey: ByteArray,
    deviceKey: ByteArray,
    proof: suspend (built: () -> ByteArray) -> String,
    signer: (ByteArray) -> String,
  ): DeviceStart {
    val account = tenant ?: throw KiffError.Unauthorized
    var signedAt = ""
    // The time is taken once the fingerprint was given.
    val signature = proof {
      signedAt = signingTime.next()
      relinkMessage(account, deviceKey, approvalPublicKey, signedAt)
    }
    val body = mapOf("approval_public_key" to base64(approvalPublicKey), "signed_at" to signedAt, "signature" to signature)
    return call<DeviceStart>("POST", RELINK, body, signedBy = signer).inAppLanguage()
  }

  /**
   * One poll of a re-link. Throws [KiffError.AuthorizationPending] until the person approves; then answers KIFF's fingerprint of
   * the key it holds now. A sign-in's token here would be KIFF's mistake, and isn't taken as one.
   */
  suspend fun pollRelink(deviceCode: String): String? {
    val answer = pollToken<Relinked>(deviceCode)
    if (answer.status != "relinked") throw KiffError.Server(200, Words.Error.kiffNoRelink)
    return answer.fingerprint
  }

  @Serializable
  private data class Relinked(val status: String = "", val fingerprint: String? = null)

  /**
   * The new device's side of pairing (KIFF's pairing contract): with no session, it claims the session the other phone approved,
   * proving with [proof] (the device key's signature over [PairOffer.claimMessage], base64 DER) that it holds the key. Until the
   * approval KIFF answers as the device sign-in does: pending, slow down, or expired.
   */
  suspend fun claimPairing(nonce: String, pub: String, proof: String, termsVersion: String): DeviceToken {
    // The terms the welcome showed ticked (docs/onboarding.md): KIFF records them against this device as the session is made,
    // and a claim never goes without them.
    val body = mapOf("nonce" to nonce, "pub" to pub, "proof" to proof, "terms_version" to termsVersion)
    try {
      return call("POST", "/v1/pair/claim", body, authorized = false)
    } catch (e: KiffError.Server) {
      if (e.status != 400) throw e
      throw when (e.message) {
        "authorization_pending" -> KiffError.AuthorizationPending
        "slow_down" -> KiffError.SlowDown
        "expired_token" -> KiffError.Expired
        else -> e
      }
    }
  }

  private suspend inline fun <reified T> pollToken(deviceCode: String): T {
    try {
      return call("POST", "/v1/auth/device/token", mapOf("device_code" to deviceCode), authorized = false)
    } catch (e: KiffError.Server) {
      if (e.status != 400) throw e
      throw when (e.message) {
        "authorization_pending" -> KiffError.AuthorizationPending
        "slow_down" -> KiffError.SlowDown
        "expired_token" -> KiffError.Expired
        else -> e
      }
    }
  }

  /** Ends a session at KIFF: this client's, or [bearer]'s, a token the app didn't keep (a sign-in the person stopped). */
  suspend fun signOut(bearer: String? = null) {
    send("POST", "/v1/auth/device/logout", mapOf<String, String>(), bearer = bearer)
  }

  suspend fun me(): Account = call("GET", "/v1/me")

  /**
   * Sends a Google Play purchase to KIFF for this account (KIFF's side: tracked privately): KIFF verifies the token with Google, records
   * it and acknowledges it. Safe to send again. [requestId] is the member's request it answers, when it does.
   */
  suspend fun recordGooglePurchase(product: String, purchaseToken: String, requestId: String? = null) {
    send("POST", "/v1/me/billing/google/purchases", buildMap {
      put("product", product)
      put("purchase_token", purchaseToken)
      requestId?.let { put("request_id", it) }
    })
  }

  /** Sets the account's time zone, which ends a Card's day. KIFF takes it only signed by this phone: set [setupSigner] first. */
  suspend fun setTimeZone(zone: String) {
    send("PUT", "/v1/me/time-zone", mapOf("time_zone" to zone))
  }

  /**
   * The person's own sign-in setting (kiff/cloud `GET /v1/me/sign-in`): whether they sign in with a code sent by email. Off for
   * everyone until they turn it on; `available` is false when KIFF can't send codes.
   */
  suspend fun codeSignIn(): CodeSignIn = call("GET", CODE_SIGN_IN)

  /**
   * Turns code sign-in off, straight from the app (`PUT /v1/me/sign-in`). Turning it on needs a recent sign-in, which a device
   * session never passes, so the app opens KIFF's own page for that ([codeSignInPage]).
   */
  suspend fun turnCodeSignInOff(): CodeSignIn {
    val bytes = sendJson("PUT", CODE_SIGN_IN, buildJsonObject { put("email_code", false) })
    return json.decodeFromString(if (bytes.isEmpty()) "{}" else String(bytes))
  }

  /** KIFF's own Settings › Sign-in page, where the person turns code sign-in on after a recent sign-in. */
  val codeSignInPage: String get() = "$webUrl/dashboard/sign-in"

  /**
   * This device's id in KIFF (`dev_…`), from the person's device list: planque asks KIFF about the
   * device by it. Null when KIFF lists this session without a device yet.
   */
  suspend fun thisDeviceId(): String? = devices().firstOrNull { it.thisDevice && it.id.startsWith("dev_") }?.id

  /** The devices signed in as this person on the account. */
  suspend fun devices(): List<Device> {
    return call<DevicesBody>("GET", "/v1/me/devices").devices
  }

  // MARK: A computer's asks (design/add-this-mac.md)

  /**
   * The asks waiting on this phone, each with the computer's name: KIFF lists only this phone's, and none for a phone that
   * approves nothing. What the phone draws of one is [Asks.act]'s, never the ask's own words.
   */
  suspend fun asksForMe(): List<Ask> = call<AsksAnswer>("GET", "/v1/me/asks?for=me&says=who_asks&says=connect_fresh&says=connect_landed").asks

  /**
   * KIFF's lines for a Card as [body] would issue it, issuing nothing (`POST /v1/me/mandates/preview`): a computer's ask for a
   * new Card is drawn with these, the lines the phone then signs.
   */
  suspend fun previewCard(body: ByteArray): List<String> =
    json.decodeFromString<CardPreview>(String(sendJson("POST", "/v1/me/mandates/preview", null, inWindow = false, raw = body))).lines

  /**
   * Declines [id]: the phone's answer, signed with its approval key behind the fingerprint (KIFF refuses it otherwise). With
   * [notMe], "This wasn't me" (`{"reason":"not_me"}`): a computer no phone paired is removed too. Whether KIFF said its sessions
   * ended (`signed_out`).
   */
  suspend fun declineAsk(id: String, notMe: Boolean = false): Boolean {
    val answer = send("POST", Asks.declinePath(id), if (notMe) mapOf("reason" to "not_me") else mapOf())
    return runCatching { json.decodeFromString<AskDeclined>(String(answer)).signedOut }.getOrDefault(false)
  }

  /**
   * Answers a computer's ask on KIFF's own route ([path], from [Asks.act]): the stored request sent by this phone, its body byte
   * for byte as KIFF stored it, signed with the approval key behind the fingerprint, never in an approval window, and naming
   * the ask (`Kiff-Ask`). What KIFF says of the ask (`Kiff-Ask-Status`: "changed" when the request didn't match, so it ran as
   * signed and the ask stays open), or null when it said nothing.
   */
  suspend fun answerAsk(path: String, body: ByteArray, ask: String): String? {
    var status: String? = null
    sendJson("POST", path, null, inWindow = false, raw = body, extra = mapOf(Asks.HEADER to ask), answered = { h ->
      status = h.entries.firstOrNull { it.key.equals(Asks.STATUS_HEADER, ignoreCase = true) }?.value
    })
    return status
  }

  // MARK: Held calls and activity

  /** The calls KIFF holds for the owner's answer. */
  /**
   * KIFF's held calls, each read on its own: one that can't be read is left out and counted, never the list, so a hold of a shape
   * this build doesn't know never hides the others from Needs you or stops the account's read (docs/approvals.md).
   */
  suspend fun heldCalls(): HeldRead {
    // A reply that isn't KIFF's list fails the read, as on iPhone and iPad: never "nothing held" while KIFF holds calls.
    val items = call<JsonObject>("GET", "/v1/me/card-exceptions?status=held")["exceptions"] as? kotlinx.serialization.json.JsonArray
      ?: throw kotlinx.serialization.SerializationException("no held calls list")
    val held = readHeld(items)
    // The count to the device's log, the number only (docs/approvals.md), as iOS writes it.
    if (held.unread > 0) runCatching { android.util.Log.i(bot.tafs.watchlink.HeldLog.TAG, "held calls left out, unread: ${held.unread}") }
    return held
  }

  /** One exception as KIFF has it now, read again before it is answered. */
  suspend fun cardException(id: String): CardException = call("GET", "/v1/me/card-exceptions/${escaped(id)}")

  /** The money calls whose outcome KIFF can't prove, newest first, for someone who answers held calls. */
  suspend fun didThisHappen(): List<UnsureCall> = call<UnsureCalls>("GET", "/v1/me/did-this-happen").calls

  /** The owner's answer to "Did this happen?", signed by the approval key whichever it is. The first answer stands. */
  suspend fun answerDidThisHappen(proposal: String, happened: Boolean) {
    sendJson("POST", "$DID_THIS_HAPPEN/${escaped(proposal)}", JsonObject(mapOf("happened" to JsonPrimitive(happened))))
  }

  /**
   * "Not sure, help me check": decides nothing, so it's signed by the device key alone ([sign]), window or not. KIFF marks the
   * call as being checked by this person for a day.
   */
  suspend fun checkDidThisHappen(proposal: String, sign: (ByteArray) -> String) {
    sendJson("POST", "$DID_THIS_HAPPEN/${escaped(proposal)}/check", JsonObject(emptyMap()), signedBy = sign)
  }

  /** The account's latest calls, for Activity and the Record. */
  suspend fun activity(limit: Int = 100): List<ActivityCall> = call<ActivityCalls>("GET", "/v1/me/activity?limit=$limit").calls

  /** The phone's signature on an answer, as KIFF checks it. */
  class AnswerSignature(val signedAt: String, val value: String)

  private fun answerBody(nextStep: String?, signature: AnswerSignature?, note: String? = null): JsonObject = buildJsonObject {
    nextStep?.let { put("next_step", it) }
    note?.takeIf { it.isNotEmpty() }?.let { put("note", it) }
    signature?.let {
      put("signature", buildJsonObject {
        put("signed_at", it.signedAt)
        put("value", it.value)
      })
    }
  }

  /** A step a taf handed its owner, as KIFF keeps it: its version is what the phone signs. */
  suspend fun handoff(id: String): Handoff = call("GET", "/v1/me/handoffs/${escaped(id)}")

  /**
   * Answers a step a taf handed its owner: "done" or "skipped", signed over `kiff.handoff.v1`. KIFF counts it only once it verifies
   * [signature] against this phone's key, then tells the taf's run.
   */
  suspend fun answerHandoff(id: String, answer: String, signature: AnswerSignature) {
    sendJson("POST", "/v1/me/handoffs/${escaped(id)}/answer", buildJsonObject {
      put("answer", answer)
      put("signature", buildJsonObject {
        put("signed_at", signature.signedAt)
        put("value", signature.value)
      })
    })
  }

  /**
   * Approves a held call once. KIFF counts it only once it verifies [signature] against this phone's key.
   */
  suspend fun approveOnce(id: String, signature: AnswerSignature? = null, ask: String? = null) {
    val body = answerBody(null, signature)
    // A computer's ask for it ([ask]): the same answer, naming the ask, so KIFF closes it once it verifies this phone's signature.
    sendJson(
      "POST", "/v1/me/card-exceptions/${escaped(id)}/approve-once", body,
      extra = ask?.let { mapOf(Asks.HEADER to it) } ?: emptyMap(),
    )
  }

  /**
   * Refuses a held call; [nextStep] is one of the Card's next steps ("return first"), [note] the person's own words for the taf
   * (Change on a mail send), signed by its hash in `kiff.answer.v1`.
   */
  suspend fun reject(id: String, nextStep: String? = null, signature: AnswerSignature? = null, note: String? = null) {
    sendJson("POST", "/v1/me/card-exceptions/${escaped(id)}/reject", answerBody(nextStep, signature, note))
  }

  /**
   * Gives the held call's Card the extra room this call needs, until that total resets, and lets the
   * call go on (kiff/tafs#211, 6.13): KIFF's change-card, signed as an answer. Only for a call over a
   * total kept across calls; it needs Card management.
   */
  suspend fun changeCard(id: String, signature: AnswerSignature? = null) {
    sendJson("POST", "/v1/me/card-exceptions/${escaped(id)}/change-card", answerBody(null, signature))
  }

  // MARK: Drafts and access

  /**
   * A draft as it is now: has someone confirmed it since it was submitted? Every Card the phone draws before a confirmation is
   * read here or by [draftRaw], so a Card that opens a category without KIFF's lines is refused here, once, for every path.
   */
  suspend fun draft(id: String): AgentDraft {
    val bytes = send("GET", "/v1/me/agent-drafts/${escaped(id)}", null, true, null)
    val text = if (bytes.isEmpty()) "{}" else String(bytes)
    return worded(json.decodeFromString<AgentDraft>(text))
  }

  /**
   * A draft and its bytes as KIFF sent them, for the check that reads every key of its Cards before the phone signs it
   * ([bot.tafs.app.model.HoldAllow.keysKnown], docs/allow-from-now-on.md).
   */
  suspend fun draftRaw(id: String): Pair<AgentDraft, String> {
    val text = String(send("GET", "/v1/me/agent-drafts/${escaped(id)}"))
    return worded(json.decodeFromString<AgentDraft>(text.ifEmpty { "{}" })) to text
  }

  /**
   * [draft], refused when a Card opens a category and KIFF sent no lines for it ([AgentDraft.opensUnworded]): the app's own
   * lines can't word an opening, so it would read as a Card that opens nothing. Said as KIFF's words missing, nothing approved.
   * A draft signed already is read as it is: nothing more is signed on it, and its status is what the flows after it read.
   */
  private fun worded(draft: AgentDraft): AgentDraft {
    if (!draft.signed && draft.opensUnworded) throw bot.tafs.app.model.OwnWords(Words.Approval.cardWordsMissing)
    // A version that takes something away and doesn't say so: nothing here says what goes, so it needs a newer app, or another device.
    if (!draft.signed && draft.takesAwayUnsaid) throw bot.tafs.app.model.OwnWords(Words.Coach.cardOtherDevice)
    return draft
  }

  /**
   * The draft with the person's kinds written in (`GET …/agent-drafts/{id}?kind=<action>:<kind>`, once for each): its Cards'
   * "You said…" lines and each Card's `kinds_said` are what a confirm with these picks is held to. Read as [draft] is.
   */
  suspend fun draftPicked(id: String, kinds: Map<String, String>): AgentDraft {
    val query = kinds.entries.sortedBy { it.key }.joinToString("&") { (a, k) -> "kind=" + java.net.URLEncoder.encode("$a:$k", "UTF-8") }
    val bytes = send("GET", "/v1/me/agent-drafts/${escaped(id)}?$query", null, true, null)
    val text = if (bytes.isEmpty()) "{}" else String(bytes)
    return worded(json.decodeFromString<AgentDraft>(text))
  }

  /**
   * Setup's read Card for planque's re-ask of [grant]'s reads, as KIFF would issue it on the owner's approve, with [kinds] (the
   * person's "It only reads") written in: `GET /v1/me/setup-reads/preview`. Read as a one-Card draft keyed `reask:<grant>` at the
   * re-ask's digest, so a new re-ask is a new key and asks again. KIFF issues nothing for it.
   */
  suspend fun setupReadsPreview(grant: String, ask: SetupReadsAsk, kinds: Map<String, String>? = null): AgentDraft {
    fun enc(s: String) = java.net.URLEncoder.encode(s, "UTF-8")
    val query = (listOf("grant=" + enc(grant)) + ask.tools.sorted().map { "tool=" + enc(it) } +
      kinds.orEmpty().entries.sortedBy { it.key }.map { (a, k) -> "kind=" + enc("$a:$k") }).joinToString("&")
    val bytes = send("GET", "/v1/me/setup-reads/preview?$query", null, true, null)
    val text = if (bytes.isEmpty()) "{}" else String(bytes)
    val card = json.decodeFromString<DraftCard>(text)
    return worded(AgentDraft(id = REASK + grant, version = ask.digest, cards = listOf(card)))
  }

  /**
   * As [confirmDraft], with the person's [kinds] by tool and [kindsSaid], each Card's digest of the lines they read for them
   * ([draftPicked]). KIFF issues each pick as the person's kind; one that lowers a kind takes the approval key.
   */
  suspend fun confirmDraft(id: String, version: String, kinds: Map<String, String>, kindsSaid: Map<String, String>): AgentDraft {
    val body = buildJsonObject {
      put("version", version)
      put("kinds", buildJsonObject { kinds.forEach { (a, k) -> put(a, k) } })
      put("kinds_said", buildJsonObject { kindsSaid.forEach { (c, d) -> put(c, d) } })
    }
    val bytes = sendJson("POST", "/v1/me/agent-drafts/${escaped(id)}/confirm", body)
    return json.decodeFromString(if (bytes.isEmpty()) "{}" else String(bytes))
  }

  /**
   * Confirms a draft another agent submitted, exactly the [version] the owner was shown: KIFF issues its Cards. A
   * signed setup call, by the approval key where the session has one: set [setupSigner] first.
   */
  suspend fun confirmDraft(id: String, version: String): AgentDraft =
    call("POST", "/v1/me/agent-drafts/${escaped(id)}/confirm", mapOf("version" to version))

  /**
   * As [confirmDraft], naming Coach's held version_install this draft's version answers: KIFF approves that hold once under the
   * same signature, so one fingerprint covers both, and says so in the draft's `hold`. A KIFF that doesn't take [hold] ignores it
   * and confirms the draft alone: the hold is then answered as any other.
   */
  suspend fun confirmDraft(id: String, version: String, hold: HoldAnswered): AgentDraft {
    val body = buildJsonObject {
      put("version", version)
      put("hold", buildJsonObject {
        put("id", hold.id)
        put("accounting_version", hold.accountingVersion)
      })
    }
    val bytes = sendJson("POST", "/v1/me/agent-drafts/${escaped(id)}/confirm", body)
    return json.decodeFromString(if (bytes.isEmpty()) "{}" else String(bytes))
  }

  /** Coach's held call a draft's confirm answers: its KIFF id, at the version it was shown. */
  class HoldAnswered(val id: String, val accountingVersion: Int)

  /**
   * Confirms a version's draft as a **trial**: KIFF issues its Cards as trial Cards of their own, with their own
   * counters, and the live Cards stay as they are. The draft's status becomes "trying". A signed setup call, as any confirm.
   */
  suspend fun confirmDraftAsTrial(id: String, version: String): AgentDraft =
    call("POST", "/v1/me/agent-drafts/${escaped(id)}/confirm", mapOf("version" to version, "as" to "trial"))

  /**
   * Go back: KIFF ends the draft's trial, so its Cards stop at once. A signed setup call: it takes authority away, so it
   * needs no confirmation. A trial that had ended already answers 404 or 409, which counts as ended.
   */
  suspend fun endTrial(draftId: String) {
    try {
      send("DELETE", "/v1/me/agent-drafts/${escaped(draftId)}/trial")
    } catch (e: KiffError.Server) {
      if (e.status != 404 && e.status != 409) throw e
    }
  }

  /**
   * Points the account's held-call alerts at [url], replacing the target there before (KIFF shows the new signing secret only
   * this once). A signed setup call: the owner confirms it first, so set [setupSigner].
   */
  suspend fun registerAlertTarget(url: String): AlertTarget = call("POST", "/v1/me/alert-targets", mapOf("url" to url))

  // MARK: Starting Coach

  /**
   * A draft for an agent that holds no tools (Coach). From the phone, signed, it is confirmed at once, and tafs cloud then
   * claims the agent's key with the claim secret it shows this once. [signedBy], for Coach's talks-first start, signs it with
   * the device key alone, with no approval key and no prompt: KIFF takes a `no_tools` draft so, as it grants no Card.
   */
  suspend fun submitNoToolsDraft(agentId: String, label: String, signedBy: ((ByteArray) -> String)? = null): AgentDraft {
    val body = buildJsonObject {
      put("agent_id", agentId)
      put("label", label)
      put("no_tools", true)
    }
    return json.decodeFromString(String(sendJson("POST", "/v1/me/agent-drafts", body, signedBy = signedBy)))
  }

  /**
   * The key planque keeps to register a taf's tools in KIFF: it connects tools and does nothing else. Minted from the phone
   * with a signed setup call; the plaintext is shown this once and goes straight to planque, never to storage.
   */
  suspend fun mintConnectorKey(): String {
    val body = buildJsonObject {
      put("label", "planque")
      put("roles", kotlinx.serialization.json.buildJsonArray { add(JsonPrimitive("connector")) })
    }
    return json.parseToJsonElement(String(sendJson("POST", "/v1/keys", body))).jsonObject["plaintext"]?.jsonPrimitive?.contentOrNull
      ?: throw KiffError.Server(502, Words.Error.kiffNoKey)
  }

  /** The account's tool connections in KIFF's gateway. */
  suspend fun connections(): List<Connection> {
    val root = json.parseToJsonElement(String(sendJson("GET", "/v1/connections", null, gateway = true)).ifEmpty { "[]" })
    val list = (root as? JsonObject)?.get("connections") ?: root
    return runCatching { json.decodeFromJsonElement(kotlinx.serialization.builtins.ListSerializer(Connection.serializer()), list) }.getOrDefault(emptyList())
  }

  /**
   * Gives Coach its tools: KIFF's batch of connections as tafs cloud sent it (`tools.connect.body`), sent as it is. A signed setup
   * call to the gateway; a name already connected the same way is left as it is, so sending it again is safe.
   */
  suspend fun connectBatch(body: JsonObject) {
    sendJson("POST", "/v1/connections/batch", body, gateway = true)
  }

  /** [connectBatch] for a computer's ask: its stored bytes as KIFF holds them, naming the ask (`Kiff-Ask`), which KIFF closes. */
  suspend fun connectBatchAsked(stored: ByteArray, ask: String) {
    sendJson("POST", "/v1/connections/batch", null, gateway = true, raw = stored, extra = mapOf(Asks.HEADER to ask))
  }

  /** Submits a draft exactly as tafs cloud sent it (Coach's Cards, `tools.card.body`): from the phone, signed by the approval key, it is issued at once. */
  suspend fun submitDraft(body: JsonObject) {
    sendJson("POST", "/v1/me/agent-drafts", body)
  }

  /**
   * KIFF's own words for a draft as [draft]'s exact bytes would submit it, storing nothing (`POST /v1/me/agent-drafts/preview`):
   * its Cards with their lines and its digests, which [SignCheck.draft] holds those same bytes to before the phone signs them.
   */
  suspend fun previewDraft(draft: ByteArray): JsonObject =
    json.parseToJsonElement(String(sendJson("POST", "/v1/me/agent-drafts/preview", null, inWindow = false, raw = draft))) as? JsonObject
      ?: throw KiffError.Server(0, Words.Error.badPath)

  /**
   * KIFF's own words for [draft] as it would read once [connections] are connected, connecting and storing nothing
   * (`POST /v1/connections/batch/preview`, `{connections, draft}`): a first start's Cards over tools the same signature connects.
   * The preview's body isn't signed, so it's built here from the two bodies' own values; the bytes signed are sent apart.
   */
  suspend fun previewBatch(connections: ByteArray, draft: ByteArray): JsonObject {
    val c = (json.parseToJsonElement(String(connections)) as? JsonObject)?.get("connections") ?: throw KiffError.Server(0, Words.Error.badPath)
    val d = json.parseToJsonElement(String(draft)) as? JsonObject ?: throw KiffError.Server(0, Words.Error.badPath)
    val body = JsonObject(mapOf("connections" to c, "draft" to d))
    return json.parseToJsonElement(String(sendJson("POST", "/v1/connections/batch/preview", body, gateway = true, inWindow = false))) as? JsonObject
      ?: throw KiffError.Server(0, Words.Error.badPath)
  }

  /** Submits a draft as exactly [draft]'s bytes, the ones [SignCheck.draft] passed: signed by the approval key, it is issued at once. */
  suspend fun submitDraftAsChecked(draft: ByteArray) {
    sendJson("POST", "/v1/me/agent-drafts", null, raw = draft)
  }

  /** What this person may do with each of the account's agents, by KIFF agent. */
  suspend fun myAccess(): Map<String, Access> = call<AccessResponse>("GET", "/v1/me/access").agents

  // MARK: Groups and sharing
  // Each change is the person's act behind their confirmation: set [setupSigner] first (signsSetup lists the routes).

  suspend fun groups(): List<Group> = call<GroupsResponse>("GET", "/v1/groups").groups

  suspend fun people(): List<Person> = call<PeopleResponse>("GET", "/v1/tenant/members").members

  suspend fun createGroup(name: String) {
    send("POST", "/v1/groups", mapOf("name" to name))
  }

  suspend fun renameGroup(id: String, name: String) {
    send("PATCH", "/v1/groups/" + escaped(id), mapOf("name" to name))
  }

  suspend fun deleteGroup(id: String) {
    send("DELETE", "/v1/groups/" + escaped(id), mapOf())
  }

  /** Adds someone to a group, or changes their role in it: manager or member. */
  suspend fun setGroupMember(group: String, subject: String, role: String) {
    send("PUT", "/v1/groups/${escaped(group)}/members/${escaped(subject)}", mapOf("role" to role))
  }

  suspend fun removeGroupMember(group: String, subject: String) {
    send("DELETE", "/v1/groups/${escaped(group)}/members/${escaped(subject)}", mapOf())
  }

  /** Who a taf's KIFF agent is shared with. */
  suspend fun shares(agent: String): List<Share> = call<SharesResponse>("GET", "/v1/agents/${escaped(agent)}/grants").grants

  suspend fun share(agent: String, with: Share) {
    send("POST", "/v1/agents/${escaped(agent)}/grants", with.group?.let { mapOf("group" to it) } ?: with.subject?.let { mapOf("subject" to it) } ?: mapOf())
  }

  suspend fun unshare(agent: String, from: Share) {
    val query = from.group?.let { "group=" + escaped(it) } ?: from.subject?.let { "subject=" + escaped(it) } ?: ""
    send("DELETE", "/v1/agents/${escaped(agent)}/grants?$query", mapOf())
  }

  // MARK: Usage and halting

  /** KIFF's usage read: the plan, its period, the store, who bills it, and requests. */
  suspend fun usage(): Usage = call("GET", "/v1/me/usage")

  /**
   * Every Card in force that [agent] holds, from KIFF's own list (`GET /v1/me/mandates`, by `subject` or `subjects`), each as its
   * lines in KIFF's own words, read beside the account's other Cards as a call is decided. A revoked Card isn't there; one KIFF
   * gives no lines for is there with none, so nothing stands in for it.
   */
  suspend fun cardLinesInForce(agent: String): List<List<String>> {
    val cards = call<JsonObject>("GET", "/v1/me/mandates")["mandates"] as? kotlinx.serialization.json.JsonArray
      ?: throw IllegalStateException("/v1/me/mandates has no mandates list")
    fun text(e: kotlinx.serialization.json.JsonElement?) = (e as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull
    return cards.mapNotNull { c ->
      val o = c as? JsonObject ?: return@mapNotNull null
      // In force by KIFF's own word, which counts its dates as well as a revocation: a Card that ended last week, or one that
      // says nothing of it, isn't drawn as what stays.
      if ((o["active"] as? kotlinx.serialization.json.JsonPrimitive)?.booleanOrNull != true) return@mapNotNull null
      val holders = listOfNotNull(text(o["subject"])) + (o["subjects"] as? kotlinx.serialization.json.JsonArray)?.mapNotNull { text(it) }.orEmpty()
      if (agent !in holders) return@mapNotNull null
      KiffMapping.shownLines((o["lines"] as? kotlinx.serialization.json.JsonArray)?.mapNotNull { text(it)?.takeIf(String::isNotBlank) })
    }
  }

  /**
   * What [agent] may do by all its Cards in force, with what's left of each limit ([CardInForce]). Null from a KIFF that doesn't
   * have it, or whose answer this build can't draw whole.
   */
  suspend fun cardInForce(agent: String): CardInForce? = try {
    CardInForce.of(call<JsonObject>("GET", "/v1/me/agents/${escaped(agent)}/card-lines?include=use"))
  } catch (e: KiffError.Server) {
    // KIFF's own answer that there's nothing to draw: one from before (404), or none for this person (403). Anything else is
    // a read that failed, which the tab says ([AppModel.loadCardInForce]).
    if (e.status == 404 || e.status == 403) null else throw e
  }

  /**
   * What KIFF sells this account on Google Play, in display order, in KIFF's words ([Offering]); no price is in it. [country] is
   * Play's billing country, for KIFF's words only (whether "VAT included" is true); it never changes what's sold or charged.
   */
  suspend fun offering(country: String? = null): Offering = call("GET", OfferingWords.path(country))

  /**
   * Resumes a halted agent in KIFF, or with none the whole account. KIFF takes it only signed by this phone,
   * after the owner's confirmation: set [setupSigner] first.
   */
  suspend fun resume(agent: String?) {
    send("POST", agent?.let { "/v1/agents/${escaped(it)}/resume" } ?: "/v1/resume", mapOf<String, String>())
  }

  /** KIFF's receipt for a call, as KIFF wrote it: its bytes are what [ReceiptCheck] checks, never decoded and written again. */
  suspend fun receipt(traceId: String): ByteArray = send("GET", "/v1/receipts/${escaped(traceId)}")

  /** KIFF's signed receipt for a purchase case, once the case has ended (404 before): `contracts/purchase.json`, `receipt.value`. */
  suspend fun purchaseReceipt(caseId: String): ByteArray = send("GET", "/v1/me/purchases/${escaped(caseId)}/receipt")

  /**
   * KIFF's words for a connection's [profile] (KIFF's profile contract, `kiff.words.v1`), with this person's session: the words the owner reads before
   * approving, checked against their digests here ([ProfileWords.checked]), in [language], the app's own (`?lang=`). English is
   * asked with none, as before. A language KIFF has no words in (400) is asked again by its language alone ("pt" for "pt-PT"),
   * then with none: English, drawn and signed as English. What's signed is the language the words carry, never this one.
   */
  suspend fun profileWords(profile: JsonObject, language: String = "en"): ProfileWords {
    // `kiff.words.v2`: the owner's words without KIFF's bookkeeping (no "isn't pinned to a version", and the lost-answer line only
    // where money moves). A KIFF before v2 answers v1, which is still taken.
    val tags = listOf(language, language.substringBefore('-')).map { it.trim() }
      .filter { it != "en" && !it.startsWith("en-") && ProfileWords.TAG.matches(it) }.distinct()
    for (tag in tags) {
      val answer = try {
        sendJson("POST", "/v1/profiles/words?v=2&lang=${escaped(tag)}", profile)
      } catch (e: KiffError.Server) {
        if (e.status == 400) continue else throw e
      }
      return ProfileWords.checked(profile, json.parseToJsonElement(String(answer)).jsonObject)
    }
    val answer = json.parseToJsonElement(String(sendJson("POST", "/v1/profiles/words?v=2", profile))).jsonObject
    return ProfileWords.checked(profile, answer)
  }

  /**
   * Raises the spend limit by one step from [fromCents], the limit the balance read gave, signed: the tafs go on at once. KIFF
   * refuses (403) without `billing.manage`, a replayed signature, and a limit that changed meanwhile (409 `limit_changed`), so one
   * tap adds one step; and past its ceiling (409 `limit_ceiling`).
   */
  suspend fun raiseLimit(fromCents: Long) {
    sendJson("PUT", USAGE_LIMIT, JsonObject(mapOf("raise" to JsonPrimitive(true), "from_cents" to JsonPrimitive(fromCents))))
  }

  /** Asks the account's admins for a pack, with a reason; with no [pack], for a raise of the spend limit. */
  suspend fun askForPack(pack: String?, reason: String): PackRequest =
    call("POST", "/v1/me/pack-requests", if (pack == null) mapOf("kind" to PackRequest.RAISE, "reason" to reason) else mapOf("pack" to pack, "reason" to reason))

  /** Takes back this person's request. */
  suspend fun withdrawRequest(id: String): PackRequest = call("POST", "/v1/me/pack-requests/${escaped(id)}/withdraw", mapOf())

  /** Declines a member's request, with a note: a signed call from a phone. */
  suspend fun declineRequest(id: String, note: String): PackRequest = call("POST", "/v1/me/pack-requests/${escaped(id)}/decline", mapOf("note" to note))

  /** Revokes one of a taf's Cards: no new action under it goes through. It takes authority away, so it isn't signed. */
  suspend fun revoke(cardId: String) {
    send("POST", "/v1/me/mandates/${escaped(cardId)}/revoke", mapOf<String, String>())
  }

  /**
   * Signs a device out of the account: it no longer approves, and its sessions are over. Removing a device that holds an
   * approval key takes an approval (KIFF's pairing contract), and the phone can't tell which do, so it's always
   * signed: by the approval key behind its fingerprint, never inside an approval window. Set [setupSigner] first.
   */
  suspend fun removeDevice(id: String) {
    sendJson("DELETE", DEVICES + escaped(id), null, inWindow = false)
  }

  /**
   * Lets a computer whose asks KIFF paused ask this phone again (`POST /v1/me/devices/{id}/lift-ask-pause`, an empty body):
   * signed by the approval key behind its fingerprint, never inside an approval window, as a device's removal is. KIFF takes it
   * only from the phone that computer asks through (403 `not_its_phone` otherwise) and answers 204.
   */
  suspend fun liftAskPause(id: String) {
    sendJson("POST", DEVICES + escaped(id) + LIFT_ASK_PAUSE, JsonObject(emptyMap()), inWindow = false)
  }

  /** The account's passkeys, a computer's own among them (it has no id: it goes with its device). */
  suspend fun passkeys(): List<Passkey> = json.decodeFromString(PasskeyList.serializer(), String(send("GET", PASSKEYS, null))).passkeys

  /**
   * Registers a passkey made on this phone, with proof of possession ([PasskeyRegistration.registerBody]). Only the approval
   * key behind its fingerprint registers one, never inside an approval window: otherwise a stolen session could add its own.
   */
  suspend fun registerPasskey(body: JsonObject): Passkey =
    json.decodeFromString(PasskeyBody.serializer(), String(sendJson("POST", PASSKEYS, body, inWindow = false))).passkey

  /** Removes one of the account's passkeys: signed by the approval key behind its fingerprint, as a device's removal is. */
  suspend fun removePasskey(id: String) {
    sendJson("DELETE", "$PASSKEYS/" + escaped(id), null, inWindow = false)
  }

  /**
   * Pairs the computer whose QR the person scanned (KIFF's pairing contract): its fields as the QR gave them, signed by the
   * approval key behind the fingerprint, and never inside an approval window, which never covers a pairing.
   */
  suspend fun pair(qr: PairQr): Pairing =
    Pairing.read(sendJson("POST", PAIRINGS, qr.body(), inWindow = false))

  /**
   * Deletes the account in KIFF (kiff/tafs#185): its keys stop at once, and KIFF erases its data after its grace window.
   * KIFF takes it only signed by this phone, after the owner's confirmation: set [setupSigner] first. It ends this
   * phone's session too, so it comes last.
   */
  suspend fun deleteAccount() {
    send("POST", "/v1/me/delete", mapOf<String, String>())
  }

  // MARK: Requests

  private suspend inline fun <reified T> call(
    method: String,
    path: String,
    body: Map<String, String>? = null,
    authorized: Boolean = true,
    noinline signedBy: ((ByteArray) -> String)? = null,
  ): T {
    val bytes = send(method, path, body, authorized, signedBy)
    return json.decodeFromString(if (bytes.isEmpty()) "{}" else String(bytes))
  }

  /** One time for requests the phone signs together (`kiff.requests.v1`): the same `signed_at` in both. */
  fun nextSignedAt(): String = signingTime.next()

  /** The draft confirm's body, exactly as it's sent, so its message can be signed together with another request's. */
  fun confirmBody(version: String): ByteArray = json.encodeToString(JsonObject.serializer(), buildJsonObject { put("version", version) }).toByteArray()

  /** The path a draft's confirm goes to. */
  fun confirmPath(id: String): String = "/v1/me/agent-drafts/${escaped(id)}/confirm"

  /** KIFF's own message for the draft confirm at [signedAt] (`kiff.request.v1`), whose SHA-256 goes into `kiff.requests.v1`. */
  fun confirmMessage(id: String, version: String, signedAt: String): ByteArray {
    val account = tenant ?: throw KiffError.Unauthorized
    return requestMessage(account, "POST", URI.create(baseUrl + confirmPath(id)).rawPath, confirmBody(version), signedAt)
  }

  /**
   * The draft confirm signed together with another request (`kiff.requests.v1`, docs/secure-connection.md): [signature] is the
   * approval key's over both requests' hashes, [with] the other request's message hash. KIFF rebuilds this request's message and
   * checks the one signature over both.
   */
  suspend fun confirmDraftTogether(id: String, version: String, signedAt: String, signature: String, with: String): AgentDraft {
    val headers = linkedMapOf(
      "Accept" to "application/json",
      "User-Agent" to "tafs-android",
      "Accept-Language" to acceptLanguage(),
      "Content-Type" to "application/json",
      "KIFF-Device-Signature" to "t=$signedAt,v3=$signature,with=sha256:$with",
    )
    headers["Authorization"] = "Bearer ${token ?: throw KiffError.Unauthorized}"
    val response = transport.send(HttpRequest("POST", baseUrl + confirmPath(id), headers, confirmBody(version)))
    if (response.status == 401) throw KiffError.Unauthorized
    if (response.status !in 200..299) {
      val fields = errorFields(response.body)
      throw KiffError.Server(response.status, fields["error"] ?: Words.Error.kiffAnswered(status = response.status.toString()), fields["reason"], fields["code"], fields["words"] ?: fields["message"])
    }
    return json.decodeFromString(if (response.body.isEmpty()) "{}" else String(response.body))
  }

  /**
   * A request the phone signs together with another one (`kiff.requests.v1`): its body as tafs cloud wrote it, encoded once so
   * what's signed is what's sent, and KIFF's own message for it at [signedAt]. [gateway] sends it to KIFF's gateway.
   */
  class Prepared(val method: String, val path: String, val gateway: Boolean, val payload: ByteArray, val signedAt: String, val message: ByteArray) {
    /** The message's SHA-256: what `kiff.requests.v1` lists, and what the other request names with `with=sha256:`. */
    val hash: String get() = messageHash(message)
  }

  fun prepare(method: String, path: String, body: JsonObject, gateway: Boolean, signedAt: String): Prepared =
    prepare(method, path, json.encodeToString(JsonObject.serializer(), body).toByteArray(), gateway, signedAt)

  /** [prepare] for exactly [payload]'s bytes, the ones [SignCheck] passed against KIFF's own preview of them: what's signed is what's checked. */
  fun prepare(method: String, path: String, payload: ByteArray, gateway: Boolean, signedAt: String): Prepared {
    val account = tenant ?: throw KiffError.Unauthorized
    val url = (if (gateway) gatewayUrl else baseUrl) + path
    val uri = try { URI.create(url) } catch (_: IllegalArgumentException) { throw KiffError.Server(0, Words.Error.badPath) }
    val requestUri = uri.path + (uri.rawQuery?.let { "?$it" } ?: "")
    return Prepared(method, path, gateway, payload, signedAt, requestMessage(account, method, requestUri, payload, signedAt))
  }

  /**
   * Sends [prepared] under the one approval-key [signature] over both requests' hashes, naming the other's hash ([with]): each
   * service rebuilds its own request's message and checks the one signature over both (docs/secure-connection.md).
   */
  suspend fun sendTogether(prepared: Prepared, signature: String, with: String, ask: String? = null): ByteArray =
    sendPrepared(prepared, "t=${prepared.signedAt},v3=$signature,with=sha256:$with", ask)

  /** Sends [prepared] alone, under the approval-key [signature] over its own message (`kiff.request.v1`), taken before it went. */
  suspend fun sendSigned(prepared: Prepared, signature: String): ByteArray = sendPrepared(prepared, "t=${prepared.signedAt},v1=$signature")

  private suspend fun sendPrepared(prepared: Prepared, signatureHeader: String, ask: String? = null): ByteArray {
    val headers = linkedMapOf(
      "Accept" to "application/json",
      "User-Agent" to "tafs-android",
      "Accept-Language" to acceptLanguage(),
      "Content-Type" to "application/json",
      "KIFF-Device-Signature" to signatureHeader,
    )
    // A computer's ask this request answers (the gateway passes it to KIFF's check, which closes it).
    ask?.let { headers[Asks.HEADER] = it }
    headers["Authorization"] = "Bearer ${token ?: throw KiffError.Unauthorized}"
    val url = (if (prepared.gateway) gatewayUrl else baseUrl) + prepared.path
    val response = transport.send(HttpRequest(prepared.method, url, headers, prepared.payload))
    if (response.status !in 200..299) bot.tafs.app.drive.DriveDiagnostics.failed(prepared.method, prepared.path, response.status)
    if (response.status == 401) throw KiffError.Unauthorized
    if (response.status !in 200..299) {
      val fields = errorFields(response.body)
      // As sendJson: KIFF no longer takes this phone's approval key, so the phone is told approving needs a new sign-in.
      if (response.status == 403 && (fields["error"] == "approval_key_required" || fields["reason"] == "approval_key_required")) {
        approvalKeyRequired?.invoke()
        throw KiffError.ApprovalKeyRequired
      }
      throw KiffError.Server(response.status, fields["error"] ?: Words.Error.kiffAnswered(status = response.status.toString()), fields["reason"], fields["code"], fields["words"] ?: fields["message"])
    }
    return response.body
  }

  /** Sends one request with a body of text fields. [signedBy] signs this one request, whatever [setupSigner] holds. */
  internal suspend fun send(
    method: String,
    path: String,
    body: Map<String, String>? = null,
    authorized: Boolean = true,
    signedBy: ((ByteArray) -> String)? = null,
    bearer: String? = null,
  ): ByteArray = sendJson(method, path, body?.let { JsonObject(it.mapValues { (_, v) -> JsonPrimitive(v) }) }, authorized, signedBy, bearer = bearer)

  /** Sends one request with a JSON body, which may nest. [gateway] sends it to KIFF's MCP gateway rather than the API. */
  internal suspend fun sendJson(
    method: String,
    path: String,
    body: JsonObject?,
    authorized: Boolean = true,
    signedBy: ((ByteArray) -> String)? = null,
    gateway: Boolean = false,
    inWindow: Boolean = true,
    // Another session's token than this client's (a stopped sign-in's, ended at KIFF).
    bearer: String? = null,
    // A body sent byte for byte as given, never encoded again (a computer's ask: KIFF matches its SHA-256), in place of [body].
    raw: ByteArray? = null,
    // Headers this one request adds (`Kiff-Ask`), and what the answer's headers say back.
    extra: Map<String, String> = emptyMap(),
    answered: ((Map<String, String>) -> Unit)? = null,
  ): ByteArray {
    val url = (if (gateway) gatewayUrl else baseUrl) + path
    val uri = try { URI.create(url) } catch (_: IllegalArgumentException) { throw KiffError.Server(0, Words.Error.badPath) }
    val headers = linkedMapOf(
      "Accept" to "application/json",
      "User-Agent" to "tafs-android",
      "Accept-Language" to acceptLanguage(),
    )
    val payload = raw ?: body?.let { json.encodeToString(JsonObject.serializer(), it).toByteArray() }
    if (payload != null) headers["Content-Type"] = "application/json"

    // The gateway takes a control-server connection from a phone only signed (kiff/tafs#206).
    val signed = if (gateway) path == "/v1/connections" || path == "/v1/connections/batch" else signsSetup(path) || path == "/v1/me/device/approval-key" || path == RELINK
    // What grants authority is signed by the approval key, once the session has one, each request
    // behind its own fingerprint; KIFF picks the key by route, so the header is the same (kiff/tafs#233).
    val plain = (signedBy ?: setupSigner)?.let { s -> val signs: suspend (() -> ByteArray) -> String = { built -> s(built()) }; signs }
    val authority = signedBy == null && plain != null && !gateway && grantsAuthority(method, path)
    // Inside a held approval window, what the approval key would sign goes with the device key and the window's id: a tap
    // (kiff/tafs#494). Opening a window is never signed in one, and neither is adding someone to a group: KIFF would take a
    // window-named signature on that route as the device key's, so it's the approval key's, behind its fingerprint, always.
    // A Card's confirm rides the window only where KIFF's draft says `confirm_key: "window"` (it widens nothing, for the taf whose
    // step opened the window) and tafs cloud's ask says so; otherwise KIFF answers `critical_key_required` or `window_scope`, and
    // the approval key signs it again, behind its fingerprint (below).
    val held = window?.id?.takeIf { inWindow && signsInWindow && authority && path != WINDOW && !(method == "PUT" && isGroupMember(path)) }
    val signer = if (held != null) plain else if (authority) approvalSigner ?: plain else plain
    val account = tenant
    if (method in WRITES && signed && signer != null && account != null) {
      val requestUri = uri.path + (uri.rawQuery?.let { "?$it" } ?: "")
      // The time is taken once the person approved: after the fingerprint, for the approval key.
      var signedAt = ""
      val value = signer {
        signedAt = signingTime.next()
        if (held != null) requestMessageWindow(account, method, requestUri, payload ?: ByteArray(0), signedAt, held)
        else requestMessage(account, method, requestUri, payload ?: ByteArray(0), signedAt)
      }
      headers["KIFF-Device-Signature"] = if (held != null) "t=$signedAt,v2=$value,w=$held" else "t=$signedAt,v1=$value"
    }
    if (authorized) {
      val sent = bearer ?: token ?: throw KiffError.Unauthorized
      headers["Authorization"] = "Bearer $sent"
    }

    headers.putAll(extra)
    val response = transport.send(HttpRequest(method, url, headers, payload))
    val status = response.status
    if (status !in 200..299) bot.tafs.app.drive.DriveDiagnostics.failed(method, path, status)
    if (status == 401) throw KiffError.Unauthorized
    if (status !in 200..299) {
      val fields = errorFields(response.body)
      // Refused in the window: the act takes the fingerprint every time, the window ended, or it was opened for another taf
      // (`window_scope`). The approval key signs it
      // again, once, behind its fingerprint; an ended window is forgotten.
      val refused = fields["error"]
      if (status == 403 && held != null && (refused == CRITICAL_KEY_REQUIRED || refused == WINDOW_REQUIRED || refused == WINDOW_SCOPE)) {
        if (refused == WINDOW_REQUIRED && window?.id == held) window = null
        // The app's own words: KIFF's `detail` is for the log, never the person.
        if (approvalSigner == null) throw KiffError.WindowRefused(refused, if (refused == WINDOW_REQUIRED) Words.Error.approvalWindowEnded else Words.Error.needsConfirmationFirst)
        return sendJson(method, path, body, authorized, signedBy, gateway, inWindow = false, raw = raw, extra = extra, answered = answered)
      }
      if (status == 403 && (fields["error"] == "approval_key_required" || fields["reason"] == "approval_key_required")) {
        approvalKeyRequired?.invoke()
        throw KiffError.ApprovalKeyRequired
      }
      if (status == 409 && path == "/v1/me/device/approval-key") throw KiffError.ApprovalKeyExists(fields["fingerprint"])
      throw KiffError.Server(status, fields["error"] ?: Words.Error.kiffAnswered(status = status.toString()), fields["reason"], fields["code"], fields["words"] ?: fields["message"])
    }
    answered?.invoke(response.headers)
    return response.body
  }

  /** The strings of an error body: `error`, `reason`, `fingerprint`. Anything else is ignored. */
  private fun errorFields(body: ByteArray): Map<String, String> = runCatching {
    json.parseToJsonElement(String(body)).jsonObject.mapNotNull { (key, value) ->
      (value as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.let { key to it }
    }.toMap()
  }.getOrDefault(emptyMap())

  private fun escaped(s: String): String = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")

  companion object {
    /** The key prefix of a re-ask's Setup read Card, read as a draft: `reask:<grant>`. */
    const val REASK = "reask:"
    /**
     * KIFF's held list, leniency only inside it: each call is read on its own, and one that doesn't read is left out and counted.
     * `arguments` that aren't an object are read apart, so that call is still listed (Refuse only), never left out.
     */
    internal fun readHeld(items: kotlinx.serialization.json.JsonArray): HeldRead {
      val read = items.mapNotNull { item ->
        val args = (item as? JsonObject)?.get("arguments")
        val apart = args != null && args !is JsonObject && args !is kotlinx.serialization.json.JsonNull
        val body = if (apart) JsonObject((item as JsonObject) - "arguments") else item
        runCatching { json.decodeFromJsonElement(CardException.serializer(), body).let { if (apart) it.copy(argumentsUnread = true) else it } }.getOrNull()
      }
      return HeldRead(read, items.size - read.size)
    }

    /** What the person reads when this phone can't approve until they sign in again. */
    val APPROVAL_KEY_LOST: String get() = Words.Approval.keyLost

    private val WRITES = setOf("POST", "PUT", "PATCH", "DELETE")

    /** Approve again: a new approval key for this session, approved in the browser. */
    const val RELINK = "/v1/me/device/relink"

    internal val json = Json { ignoreUnknownKeys = true }

    private fun base64(bytes: ByteArray): String = java.util.Base64.getEncoder().encodeToString(bytes)

    /**
     * The calls KIFF takes from a phone's session only with its signature: the draft that starts a
     * taf, the alert target that tells tafs cloud when a call is held, the connector key planque
     * keeps, the account's time zone, deleting the account (kiff/tafs#185), and raising the spend limit.
     */
    val SIGNED_SETUP_PATHS = setOf("/v1/me/agent-drafts", "/v1/me/alert-targets", "/v1/keys", "/v1/me/time-zone", "/v1/me/delete", USAGE_LIMIT, PAIRINGS)

    /** A new Card (`/v1/me/mandates`) or more room on one (`/v1/me/mandates/{id}/extra-room`): what gives a taf authority. */
    fun isCardGrant(path: String): Boolean {
      if (path == "/v1/me/mandates") return true
      val parts = path.split("/")
      return parts.size == 6 && path.startsWith("/v1/me/mandates/") && parts[4].isNotEmpty() && parts[5] == "extra-room"
    }

    /** The account's passkeys: registering one, or removing one by id after it, is signed by the approval key. */
    const val PASSKEYS = "/v1/me/passkeys"

    /** The person's own code sign-in setting: read, and turned off, with the session alone. */
    const val CODE_SIGN_IN = "/v1/me/sign-in"

    /** A device of the account, by id after it: removing one is signed by the approval key (KIFF's pairing contract). */
    const val DEVICES = "/v1/me/devices/"

    /** Pairing a computer (KIFF's pairing contract): signed by the approval key, never inside an approval window. */
    const val PAIRINGS = "/v1/me/pairings"

    /** KIFF's "Did this happen?": each answer is a POST under it, signed by the approval key. */
    const val DID_THIS_HAPPEN = "/v1/me/did-this-happen"

    /** KIFF's spend limit: Raise is a PUT here, signed by the device key (KIFF's phone-signed routes, not the approval key's). */
    const val USAGE_LIMIT = "/v1/me/usage/limit"

    /**
     * Whether KIFF takes [path] from a phone only with its signature: the paths above, confirming a
     * draft someone else submitted, resuming a halt, declining a request for more tasks, and the
     * changes to groups and sharing.
     */
    fun signsSetup(path: String): Boolean {
      if (path in SIGNED_SETUP_PATHS) return true
      // Declining a computer's ask (design/add-this-mac.md): the phone's answer, signed.
      if (Asks.isDecline(path)) return true
      // A new Card, and more room on one: KIFF takes them only signed by the approval key (a computer asks the phone for them).
      if (isCardGrant(path)) return true
      if (isDevice(path)) return true
      // Letting a paused computer ask again: the phone's act, signed.
      if (isLiftAskPause(path)) return true
      // Registering one of the account's passkeys, or removing one.
      if (path == PASSKEYS || isPasskey(path)) return true
      // Opening an approval window, closing it (kiff/tafs#494), and renewing it by use: KIFF takes a renewal only device-signed.
      if (path == WINDOW || (path.startsWith("$WINDOW/") && (path.endsWith("/close") || path.endsWith("/renew")))) return true
      if (path.startsWith("$DID_THIS_HAPPEN/")) return true
      val parts = path.split("/")
      // Groups and sharing: each change is the person's act behind their confirmation. A group,
      // renamed or deleted (/v1/groups/{id}), or its people (/v1/groups/{id}/members/{subject});
      // who a taf is shared with (/v1/agents/{id}/grants, with ?group= or ?subject= on a removal).
      if (path == "/v1/groups") return true
      if (path.startsWith("/v1/groups/") && (parts.size == 4 || (parts.size == 6 && parts[4] == "members")) && parts[3].isNotEmpty()) return true
      val bare = path.split("?", limit = 2).first()
      val bareParts = bare.split("/")
      if (bareParts.size == 5 && bare.startsWith("/v1/agents/") && bareParts[4] == "grants" && bareParts[3].isNotEmpty()) return true
      if (parts.size == 6 && path.startsWith("/v1/me/pack-requests/") && parts[5] == "decline" && parts[4].isNotEmpty()) return true
      // Resuming a halted agent, or the whole account: it gives authority back.
      if (path == "/v1/resume" || (parts.size == 5 && path.startsWith("/v1/agents/") && parts[4] == "resume" && parts[3].isNotEmpty())) return true
      // Confirming a draft, and ending its trial (kiff/tafs#247): KIFF takes both only signed.
      return parts.size == 6 && path.startsWith("/v1/me/agent-drafts/") && (parts[5] == "confirm" || parts[5] == "trial") && parts[4].isNotEmpty()
    }

    /**
     * Whether KIFF takes [method] on [path] only signed by the approval key, once the session has one
     * (kiff/tafs#233): submitting a draft, confirming one, plain or as a trial, sharing a taf, and
     * resuming a halt. Taking authority away (ending a trial, unsharing) is the current key.
     */
    fun grantsAuthority(method: String, path: String): Boolean {
      // Removing a device: one that holds an approval key or a passkey goes only with an approval (§6).
      // A passkey of the account: removing one takes an approval, as a device's does.
      if (method == "DELETE") return isDevice(path) || isPasskey(path)
      // Adding someone to a group, or changing their role there, gives them what the group can do: the approval key signs it,
      // and KIFF's trail says so (`+critical`). Taking someone out (DELETE) takes authority away: the current key, as before.
      if (method == "PUT") return isGroupMember(path)
      if (method != "POST") return false
      // Opening an approval window stands for a fingerprint: only the approval key opens one (kiff/tafs#494).
      if (path == WINDOW) return true
      // A computer's ask is answered by the phone's approval key, behind the fingerprint: KIFF takes a decline only so.
      if (Asks.isDecline(path)) return true
      // Letting a paused computer ask again: KIFF takes it only signed by the approval key of the phone it asks.
      if (isLiftAskPause(path)) return true
      // A new Card, and more room on one, give a taf authority: the approval key.
      if (isCardGrant(path)) return true
      // "Did this happen?": No gives the Card its room back, and KIFF takes either answer only from the approval key.
      // "Not sure" decides nothing: the device key takes it.
      if (path.startsWith("$DID_THIS_HAPPEN/") && path.length > DID_THIS_HAPPEN.length + 1 && !path.endsWith("/check")) return true
      if (path == "/v1/me/agent-drafts") return true
      // Pairing a computer gives it approval authority: only the approval key grants it.
      if (path == PAIRINGS) return true
      // A passkey approves for the person: only the approval key registers one (a stolen session would add its own).
      if (path == PASSKEYS) return true
      val parts = path.split("/")
      // Sharing a taf gives people its use. Taking it away is the current key.
      if (parts.size == 5 && path.startsWith("/v1/agents/") && parts[4] == "grants" && parts[3].isNotEmpty()) return true
      if (path == "/v1/resume" || (parts.size == 5 && path.startsWith("/v1/agents/") && parts[4] == "resume" && parts[3].isNotEmpty())) return true
      return parts.size == 6 && path.startsWith("/v1/me/agent-drafts/") && parts[5] == "confirm" && parts[4].isNotEmpty()
    }

    /** `/v1/groups/{id}/members/{subject}`: one person in one group, never the list. */
    private fun isGroupMember(path: String): Boolean {
      val parts = path.split("/")
      return parts.size == 6 && path.startsWith("/v1/groups/") && parts[4] == "members" && parts[3].isNotEmpty() && parts[5].isNotEmpty()
    }

    /** `/v1/me/passkeys/{id}`: one passkey, never the list. */
    private fun isPasskey(path: String): Boolean = path.startsWith("$PASSKEYS/") && path.length > PASSKEYS.length + 1 && '/' !in path.substring(PASSKEYS.length + 1)

    /** `/v1/me/devices/{id}`: one device, never the list. */
    private fun isDevice(path: String): Boolean = path.startsWith(DEVICES) && path.length > DEVICES.length && '/' !in path.substring(DEVICES.length)

    /** `/v1/me/devices/{id}/lift-ask-pause`: one device's id, then the lift, nothing else. */
    private const val LIFT_ASK_PAUSE = "/lift-ask-pause"
    private fun isLiftAskPause(path: String): Boolean =
      path.startsWith(DEVICES) && path.endsWith(LIFT_ASK_PAUSE) && isDevice(path.removeSuffix(LIFT_ASK_PAUSE))

    /** KIFF's approval window (kiff/tafs#494): read, opened with the approval key, closed with the device key. */
    const val WINDOW = "/v1/me/window"

    /** What opening a window signs, as its body's `message`. */
    const val WINDOW_MESSAGE = "kiff.window.v1"

    /** KIFF's refusals inside a window: the act takes the approval key every time, or the window has ended. */
    const val CRITICAL_KEY_REQUIRED = "critical_key_required"
    const val WINDOW_REQUIRED = "window_required"
    /** The window was opened for another taf: the approval key signs this one again, and the window stays for its own taf. */
    const val WINDOW_SCOPE = "window_scope"

    /**
     * What the device key signs inside an approval window: `kiff.request.v1`'s lines under `kiff.request.v2`, with the window's id
     * last, so the signature can't be moved to another window (KIFF's `RequestMessageWindow`).
     */
    fun requestMessageWindow(tenant: String, method: String, uri: String, body: ByteArray, signedAt: String, window: String): ByteArray =
      listOf("kiff.request.v2", tenant, method, uri, sha256Hex(body), signedAt, window).joinToString("\n").toByteArray()

    /**
     * What the phone signs, once, with its approval key, to send two requests under one fingerprint (`kiff.requests.v1`,
     * docs/secure-connection.md): the account, the one `signed_at`, and each request message's SHA-256 (lowercase hex), sorted.
     */
    fun requestsMessage(tenant: String, signedAt: String, one: String, other: String): ByteArray {
      val (a, b) = if (other < one) other to one else one to other
      return listOf("kiff.requests.v1", tenant, signedAt, a, b).joinToString("\n").toByteArray()
    }

    /** A request message's SHA-256, lowercase hex: what `kiff.requests.v1` lists and `with=sha256:` names. */
    fun messageHash(message: ByteArray): String = sha256Hex(message)

    /** What the phone signs for a setup call: KIFF's signed request message, `kiff.request.v1`. */
    fun requestMessage(tenant: String, method: String, uri: String, body: ByteArray, signedAt: String): ByteArray =
      listOf("kiff.request.v1", tenant, method, uri, sha256Hex(body), signedAt).joinToString("\n").toByteArray()

    /**
     * What the new approval key signs to ask for re-linking, `kiff.approval-key-relink.v1`: the account, the device key that names
     * the session and the new key, each as the SHA-256 of its SPKI DER in lowercase hex, and the time.
     */
    fun relinkMessage(tenant: String, deviceKey: ByteArray, approvalKey: ByteArray, signedAt: String): ByteArray =
      listOf("kiff.approval-key-relink.v1", tenant, sha256Hex(deviceKey), sha256Hex(approvalKey), signedAt).joinToString("\n").toByteArray()

    /**
     * What the phone signs to answer a step a taf handed its owner: KIFF's `kiff.handoff.v1`, one field per line. Its first line
     * differs from a hold's, so one answer never stands for the other.
     */
    fun handoffMessage(tenant: String, handoff: String, answer: String, version: Int, signedAt: String): ByteArray =
      listOf("kiff.handoff.v1", tenant, handoff, answer, version.toString(), signedAt).joinToString("\n").toByteArray()

    /**
     * What the phone signs to answer a held call: KIFF's signed answer message, `kiff.answer.v1`, one field per line. For a held
     * sealed fill, [browserSha256] (the hold's `browser_sha256`) is a ninth line, so the answer covers the block the card drew;
     * no line otherwise. For a held purchase, [purchase] (`purchase:<case_id>:<version>:<digest>`, [PurchaseHold.line]) is the last
     * line, so the answer binds that case's digest (contracts/purchase.json, `answer`); a purchase never has a browser line.
     */
    fun answerMessage(
      tenant: String,
      exceptionId: String,
      answer: String,
      nextStep: String?,
      note: String? = null,
      accountingVersion: Int,
      signedAt: String,
      browserSha256: String? = null,
      purchase: String? = null,
    ): ByteArray {
      require(purchase.isNullOrEmpty() || browserSha256.isNullOrEmpty()) { "a purchase has no browser line" }
      val noteHash = note?.takeIf { it.isNotEmpty() }?.let { sha256Hex(it.toByteArray()) } ?: ""
      val lines = listOf("kiff.answer.v1", tenant, exceptionId, answer, nextStep ?: "", noteHash, accountingVersion.toString(), signedAt) +
        listOfNotNull(browserSha256?.takeIf { it.isNotEmpty() }, purchase?.takeIf { it.isNotEmpty() })
      return lines.joinToString("\n").toByteArray()
    }

    /**
     * A key's fingerprint as KIFF shows it: the first 8 bytes of the SHA-256 of its SPKI DER, in hex,
     * in groups of four ("ab12 cd34 ef56 7890").
     */
    fun fingerprint(der: ByteArray): String =
      sha256Hex(der).take(16).chunked(4).joinToString(" ")

    /** Whether [fingerprint], as KIFF wrote it, is [der]'s. */
    fun sameKey(fingerprint: String?, der: ByteArray): Boolean {
      if (fingerprint == null) return false
      return fingerprint.lowercase().filter { it.isDigit() || it in 'a'..'f' } == fingerprint(der).filter { it.isDigit() || it in 'a'..'f' }
    }

    /**
     * The languages to ask KIFF for, most preferred first, so KIFF writes what it says to the owner (a
     * held call's reason, a Record line's) in the app's language at its source, never translated by the
     * app (kiff/tafs#75). English is the last fallback.
     */
    /**
     * `Accept-Language` for the language the app's lines resolved to, English after it: "de, en;q=0.9". A regional variant
     * comes first and its language after it ("pt-BR, pt;q=0.9, en;q=0.8"): a service that has the variant's words can use
     * them, and one that matches tags exactly still finds the language.
     */
    fun screenLanguage(language: String = bot.tafs.app.model.Res.language): String =
      acceptLanguage(listOf(language, language.substringBefore('-')).distinct())

    fun acceptLanguage(preferred: List<String>): String {
      val tags = preferred.take(4).map { it.replace('_', '-') }.toMutableList()
      if (tags.none { it == "en" || it.startsWith("en-") }) tags += "en"
      return tags.mapIndexed { i, tag ->
        if (i == 0) tag else "$tag;q=${String.format(Locale.ROOT, "%.1f", maxOf(0.1, 1.0 - i * 0.1))}"
      }.joinToString(", ")
    }

    private fun sha256Hex(bytes: ByteArray): String =
      MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
  }
}

/** KIFF's preview of a Card it would issue: its lines (`POST /v1/me/mandates/preview`). */
@Serializable
internal data class CardPreview(val lines: List<String> = emptyList())
