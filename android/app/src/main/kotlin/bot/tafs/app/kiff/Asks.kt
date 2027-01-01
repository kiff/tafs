package bot.tafs.app.kiff

import java.net.URI
import java.security.MessageDigest
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * An ask (design/add-this-mac.md): a computer the phone paired as `phone` can't approve, so it sends KIFF the exact request it
 * would send, and the phone decides. The phone reads its open asks (`GET /v1/me/asks?for=me&says=who_asks`, so a computer no phone paired may ask it too); approving sends [method] on [url]
 * with [body] itself, signed with its approval key behind the fingerprint, with the ask's id in `Kiff-Ask`; declining is
 * `POST /v1/me/asks/{id}/decline`, signed the same way. Only the computer's name ([computerName]) is drawn beside the act.
 */
@Serializable
data class Ask(
  val id: String,
  val status: String = "",
  val computer: String = "",
  @SerialName("computer_name") val computerName: String = "",
  val method: String = "",
  val url: String = "",
  val body: String = "",
  @SerialName("body_sha256") val bodySha256: String = "",
  @SerialName("expires_at") val expiresAt: String = "",
  /**
   * A computer this phone never let in (signed in through the browser, no phone paired it), with since when, from KIFF's own
   * record of the sign-in: drawn as such, with "This wasn't me". Only on a read that says who asks (`says=who_asks`).
   */
  val unpaired: AskUnpaired? = null,
)

/** When the computer that asks signed in ([Ask.unpaired]). */
@Serializable
data class AskUnpaired(val since: String = "") {
  val sinceAt: java.time.Instant? get() = runCatching { java.time.Instant.parse(since) }.getOrNull()
}

@Serializable
internal data class AsksAnswer(val asks: List<Ask> = emptyList())

/** KIFF's answer to a decline: `signed_out` only when "This wasn't me" removed the computer and its sessions ended. */
@Serializable
internal data class AskDeclined(@SerialName("signed_out") val signedOut: Boolean = false)

/**
 * The act an ask asks for, when the phone has an approval screen for it. Only these, on the host the phone already talks to for
 * each: KIFF's for a Card and its room, tafs cloud's for a version and a trial. Anything else is never drawn and never signed,
 * so a computer can't put a request in front of the fingerprint that the phone doesn't know how to show.
 */
sealed interface AskAct {
  /** Confirming a Card Coach drafted (`POST /v1/me/agent-drafts/{id}/confirm`, KIFF). */
  data class ConfirmDraft(val draft: String) : AskAct

  /** A new Card (`POST /v1/me/mandates`, KIFF). */
  data object NewCard : AskAct

  /** More room on a Card for today (`POST /v1/me/mandates/{id}/extra-room`, KIFF). */
  data class ExtraRoom(val card: String) : AskAct

  /** Switching a taf to one of its versions (`POST /v1/tafs/{taf}/versions/{n}/switch`, tafs cloud). */
  data class Switch(val taf: String, val version: Int) : AskAct


  /** Making a version live (`POST /v1/tafs/{taf}/versions/{n}/live`, tafs cloud). */
  data class Live(val taf: String, val version: Int) : AskAct

  /** Installing a taf's trial (`POST /v1/tafs/{taf}/trial/install`, tafs cloud). */
  data class TrialInstall(val taf: String) : AskAct

  /**
   * Approving a held call once (`POST /v1/me/card-exceptions/{id}/approve-once`, KIFF), for a computer that can't sign
   * (design/2026-12-15-computer-asks-phone.md): the ask carries no body at all, since the answer's body is this phone's own
   * signature over KIFF's record of the held call, read by its id. Never the computer's words.
   */
  data class ApproveOnce(val exception: String) : AskAct

  /**
   * Coach's tools step (`POST /v1/connections/batch`, KIFF's gateway): only the account's control server's tools, every
   * connection `control: true` and no key named twice, as KIFF takes the ask. The phone draws the step from its own read of
   * tafs cloud's start, never from the ask's body, and sends it with Coach's draft under one signature. A draft's submit alone
   * is never asked: the computer submits it and asks for its confirm ([ConfirmDraft]).
   */
  data object CoachTools : AskAct

  /**
   * A connection's approve at planque (`POST /v1/accounts/{tenant}/grants/{id}/approve`), asked with the approve body the computer
   * showed: hashes only, in its JCS bytes ([Asks.grantApproveAskable]). The phone reads the grant itself from planque, builds its
   * own approve body, and signs only when its bytes are the ask's. Sent to planque, never to KIFF or tafs cloud ([onPlanque]).
   * As the iPhone's `AskAct.planqueGrant`.
   */
  data class PlanqueGrant(val tenant: String, val grant: String, val fresh: Boolean = false, val landed: Boolean = false) : AskAct
}

/** planque's grant approve: sent to planque alone, never to KIFF or tafs cloud. */
val AskAct.onPlanque: Boolean get() = this is AskAct.PlanqueGrant

/**
 * What the phone shows for an ask before it signs it (design/add-this-mac.md, "The phone signs what it shows"), read from what
 * the ask names, with the frame the phone already has for that act, never only its title. An act with no frame here, or one
 * that couldn't be read, is drawn as one a phone can't approve: Decline only.
 */
sealed interface AskFrame {
  /** A new Card: KIFF's own lines for the stored body (`POST /v1/me/mandates/preview`), as it would issue it. */
  data class Lines(val lines: List<String>) : AskFrame

  /** A drafted Card's confirm: the draft, read by its id, as the version sheet shows it (now and after, new, removed). */
  data class Draft(val draft: AgentDraft) : AskFrame

  /**
   * A taf with no app's confirm: KIFF's draft read and holding no Card, unsigned, at the version the ask names, by the same draft
   * check as this phone's own no-app card (`AppModel.noAppDraft`). Its Cards unread (null or absent) is never this: no frame.
   * Drawn with the phone's own line, since a computer's ask brings no card of tafs cloud's to take words from.
   */
  data class NoApp(val draft: AgentDraft) : AskFrame

  /**
   * A version's switch or live, as tafs cloud makes it ready for its yes (`POST …/versions/{n}/ready`): its note, and the Cards
   * its draft brings; with no draft, [kept] are the taf's Cards in force, each in KIFF's own lines, which the yes leaves as they
   * are. [refused] is tafs cloud's word that it can't be made ready: no yes, and its words drawn.
   */
  data class Version(
    val note: String?,
    val draft: AgentDraft?,
    val kept: List<List<String>>? = null,
    val refused: String? = null,
    /** tafs cloud's `ready` where one signature takes the switch and [draft] at its version: one fingerprint answers both. */
    val together: VersionReady? = null,
    /** A switch whose Card this yes doesn't sign: its note, and that the Card comes next for a yes of its own. */
    val cardNext: Boolean = false,
  ) : AskFrame

  /**
   * A held call's Approve once: KIFF's held call [exception], drawn as Needs you holds it from this phone's own read of KIFF,
   * found there wherever it's drawn or approved (`heldAskable`), so a later read of the held calls draws it.
   */
  data class Held(val exception: String) : AskFrame

  /**
   * A connection's approve: the grant as this phone's own read of planque has it (a request nobody answered, its digest planque's),
   * drawn in planque's own words for it, never the computer's copy, and for a grant with a profile KIFF's [words] for exactly that
   * profile, in this phone's language: what the fingerprint signs.
   */
  data class Grant(
    val grant: bot.tafs.app.kiff.Grant, val words: ProfileWords? = null,
    /** A new sign-in's ask: the connections it brings back, as this phone read them alone, in planque's order. */
    val freshMoves: List<FreshMove>? = null,
    /** A yes over the account a new sign-in landed on: that account, its mode and what it brings back, as this phone read them alone. */
    val landed: LandedView? = null,
  ) : AskFrame
}

object Asks {
  /** The header a phone names the ask with, on the request it sends for it (KIFF's `auth.AskHeader`, tafs cloud's `kiff-ask`). */
  const val HEADER = "Kiff-Ask"

  /** What KIFF answers of the ask on that request (`auth.AskStatusHeader`): "changed" when it didn't match the stored one. */
  const val STATUS_HEADER = "Kiff-Ask-Status"

  /** The decline route for [id]: the phone's answer, signed with its approval key. */
  fun declinePath(id: String): String = "/v1/me/asks/${java.net.URLEncoder.encode(id, Charsets.UTF_8).replace("+", "%20")}/decline"

  /** Whether [path] is an ask's decline (`/v1/me/asks/{id}/decline`, one ask, never the list). */
  fun isDecline(path: String): Boolean {
    val parts = path.split("/")
    return parts.size == 6 && path.startsWith("/v1/me/asks/") && parts[5] == "decline" && parts[4].isNotEmpty()
  }

  /**
   * The act [ask] asks for, or null when the phone won't draw it: not a POST; a URL that isn't plain https on [kiff]'s or
   * [tafs]'s own host (no user info, no other port, no query or fragment); a route not in [AskAct]; one service's route on the
   * other's host; or a body whose SHA-256 isn't the one KIFF stored. Never a guess: a null ask is declined, never signed.
   */
  fun act(ask: Ask, kiff: String, tafs: String, gateway: String? = null, planque: String? = null): AskAct? {
    if (ask.method != "POST") return null
    if (!bodyMatches(ask)) return null
    val uri = runCatching { URI(ask.url) }.getOrNull() ?: return null
    if (uri.scheme != "https" || uri.rawUserInfo != null || uri.rawQuery != null || uri.rawFragment != null) return null
    if (uri.port != -1 && uri.port != 443) return null
    val host = uri.host?.lowercase() ?: return null
    val onKiff = host == hostOf(kiff)
    val onTafs = host == hostOf(tafs)
    // KIFF's gateway, only where the caller names it: Coach's tools step is its one askable route.
    val onGateway = gateway != null && host == hostOf(gateway)
    // planque, only where the caller names it: a connection's approve is its one askable route.
    val onPlanque = planque != null && host == hostOf(planque)
    if (!onKiff && !onTafs && !onGateway && !onPlanque) return null
    val parts = (uri.rawPath ?: return null).split("/")
    if (parts.size < 3 || parts[0] != "" || parts[1] != "v1") return null
    val seg = parts.drop(2)
    // Each part as the route writes it: URL-safe characters a server never decodes (no %), and never a "." or ".." path step.
    // An id outside them isn't drawn, so the person does that act on the phone itself.
    if (seg.any { !SEGMENT.matches(it) || it == "." || it == ".." }) return null
    if (onPlanque) {
      if (seg.size != 5 || seg[0] != "accounts" || seg[2] != "grants") return null
      return when {
        seg[4] == "approve" && grantApproveAskable(ask.body) -> AskAct.PlanqueGrant(seg[1], seg[3])
        // A new sign-in (`connect-fresh`): the same body with the hash of the list it brings back, as the computer drew it.
        seg[4] == "connect-fresh" && grantFreshAskable(ask.body) -> AskAct.PlanqueGrant(seg[1], seg[3], fresh = true)
        // The yes over the account a new sign-in landed on (`connect-landed`): the approve's body with the hash of what the computer
        // drew of that account, its mode and the connections a yes brings back.
        seg[4] == "connect-landed" && grantLandedAskable(ask.body) -> AskAct.PlanqueGrant(seg[1], seg[3], landed = true)
        else -> null
      }
    }
    return when {
      onKiff && seg.size == 4 && seg[0] == "me" && seg[1] == "agent-drafts" && seg[3] == "confirm" -> AskAct.ConfirmDraft(seg[2])
      onKiff && seg.size == 2 && seg[0] == "me" && seg[1] == "mandates" -> AskAct.NewCard
      onGateway && seg.size == 2 && seg[0] == "connections" && seg[1] == "batch" -> if (batchAskable(ask.body)) AskAct.CoachTools else null
      onKiff && seg.size == 4 && seg[0] == "me" && seg[1] == "mandates" && seg[3] == "extra-room" -> AskAct.ExtraRoom(seg[2])
      // A held call's answer is the phone's own signature over KIFF's record: an ask for it carries zero bytes, and any body at
      // all ({}, null, a space) is no such ask. Its reject, change-card and allow-draft are never asked.
      onKiff && seg.size == 4 && seg[0] == "me" && seg[1] == "card-exceptions" && seg[3] == "approve-once" ->
        if (ask.body.isEmpty()) AskAct.ApproveOnce(seg[2]) else null
      onTafs && seg.size == 4 && seg[0] == "tafs" && seg[2] == "trial" && seg[3] == "install" -> AskAct.TrialInstall(seg[1])
      onTafs && seg.size == 5 && seg[0] == "tafs" && seg[2] == "versions" -> {
        val n = seg[3].toIntOrNull()?.takeIf { it > 0 && seg[3] == it.toString() } ?: return null
        when (seg[4]) {
          "switch" -> AskAct.Switch(seg[1], n)
          "live" -> AskAct.Live(seg[1], n)
          else -> null
        }
      }
      else -> null
    }
  }

  /** Whether [ask]'s body is the one KIFF stored: its SHA-256, hex, as `body_sha256` says. */
  fun bodyMatches(ask: Ask): Boolean {
    val want = ask.bodySha256.lowercase()
    if (want.length != 64) return false
    val got = MessageDigest.getInstance("SHA-256").digest(ask.body.toByteArray()).joinToString("") { "%02x".format(it) }
    return got == want
  }

  private val SEGMENT = Regex("[A-Za-z0-9._~-]{1,128}")

  /**
   * Whether [body] is a batch a computer may ask for, as KIFF's `BatchAskable` reads it: one JSON object, no key named twice
   * anywhere in it, and connections, each `control: true` (the account's control server's tools). Anything else isn't drawn.
   */
  fun batchAskable(body: String): Boolean {
    if (!JsonKeysOnce(body).wholeValue()) return false
    val connections = runCatching {
      (kotlinx.serialization.json.Json.parseToJsonElement(body) as? kotlinx.serialization.json.JsonObject)?.get("connections") as? kotlinx.serialization.json.JsonArray
    }.getOrNull() ?: return false
    return connections.isNotEmpty() && connections.all { c ->
      val control = (c as? kotlinx.serialization.json.JsonObject)?.get("control") as? kotlinx.serialization.json.JsonPrimitive
      control != null && !control.isString && control.content == "true"
    }
  }

  /**
   * Whether [body] is a grant approve body a computer may ask for, as KIFF's `GrantApproveAskable` takes it: exactly its own JCS
   * bytes, with `digest` (64 lower-case hex) and, for a grant with a profile, `kiff_profile` with `profile_sha256` alone (64
   * lower-case hex). A profile is named by its own hash: KIFF's words for it are this phone's to read, in its own language, and
   * sign. Hashes only: no word of the grant.
   */
  fun grantApproveAskable(body: String): Boolean {
    if (!JsonKeysOnce(body).wholeValue()) return false
    val value = runCatching { kotlinx.serialization.json.Json.parseToJsonElement(body) }.getOrNull() as? kotlinx.serialization.json.JsonObject ?: return false
    if (runCatching { Jcs.canonical(value) }.getOrNull() != body) return false
    if (!value.keys.all { it == "digest" || it == "kiff_profile" }) return false
    if (!isHex64(value["digest"])) return false
    val profile = value["kiff_profile"] ?: return true
    val p = profile as? kotlinx.serialization.json.JsonObject ?: return false
    return p.keys == setOf("profile_sha256") && isHex64(p["profile_sha256"])
  }

  /**
   * Whether [body] is a new sign-in's ask (`connect-fresh`): JCS bytes of the approve's [grantApproveAskable] fields and
   * `with_sha256`, the hash of the list of connections it brings back as the computer drew it (64 lower-case hex). Hashes only.
   */
  fun grantFreshAskable(body: String): Boolean {
    if (!JsonKeysOnce(body).wholeValue()) return false
    val value = runCatching { kotlinx.serialization.json.Json.parseToJsonElement(body) }.getOrNull() as? kotlinx.serialization.json.JsonObject ?: return false
    if (runCatching { Jcs.canonical(value) }.getOrNull() != body) return false
    if (!isHex64(value["with_sha256"])) return false
    return grantApproveAskable(Jcs.canonical(kotlinx.serialization.json.JsonObject(value - "with_sha256")))
  }

  /**
   * Whether [body] is the ask of a yes over the account a new sign-in landed on (`connect-landed`): JCS bytes of the approve's
   * [grantApproveAskable] fields and `landed_sha256`, the hash of the account, its mode and the list as the computer drew them
   * (64 lower-case hex). Hashes only.
   */
  fun grantLandedAskable(body: String): Boolean {
    if (!JsonKeysOnce(body).wholeValue()) return false
    val value = runCatching { kotlinx.serialization.json.Json.parseToJsonElement(body) }.getOrNull() as? kotlinx.serialization.json.JsonObject ?: return false
    if (runCatching { Jcs.canonical(value) }.getOrNull() != body) return false
    if (!isHex64(value["landed_sha256"])) return false
    return grantApproveAskable(Jcs.canonical(kotlinx.serialization.json.JsonObject(value - "landed_sha256")))
  }

  /** A SHA-256 as KIFF takes one in an ask: a JSON string of 64 lower-case hex digits. */
  private fun isHex64(v: kotlinx.serialization.json.JsonElement?): Boolean {
    val p = v as? kotlinx.serialization.json.JsonPrimitive ?: return false
    return p.isString && p.content.length == 64 && p.content.all { it in '0'..'9' || it in 'a'..'f' }
  }

  /** Reads one JSON value whole, false on any object naming a key twice, bad JSON, or anything after the value. */
  private class JsonKeysOnce(private val s: String) {
    private var i = 0
    fun wholeValue(): Boolean = value() && run { space(); i == s.length }
    private fun space() { while (i < s.length && s[i] in " \t\r\n") i++ }
    private fun value(): Boolean {
      space()
      if (i >= s.length) return false
      return when (s[i]) {
        '{' -> obj()
        '[' -> arr()
        '"' -> str() != null
        else -> literal()
      }
    }
    private fun obj(): Boolean {
      i++
      val seen = HashSet<String>()
      space()
      if (i < s.length && s[i] == '}') { i++; return true }
      while (true) {
        space()
        val key = str() ?: return false
        if (!seen.add(key)) return false
        space()
        if (i >= s.length || s[i] != ':') return false
        i++
        if (!value()) return false
        space()
        if (i >= s.length) return false
        when (s[i]) { ',' -> i++; '}' -> { i++; return true }; else -> return false }
      }
    }
    private fun arr(): Boolean {
      i++
      space()
      if (i < s.length && s[i] == ']') { i++; return true }
      while (true) {
        if (!value()) return false
        space()
        if (i >= s.length) return false
        when (s[i]) { ',' -> i++; ']' -> { i++; return true }; else -> return false }
      }
    }
    /** A string's decoded text, so "a" and "\u0061" are the same key, as Go reads them. */
    private fun str(): String? {
      if (i >= s.length || s[i] != '"') return null
      val start = i
      i++
      while (i < s.length && s[i] != '"') { if (s[i] == '\\') i++; i++ }
      if (i >= s.length) return null
      i++
      return runCatching { kotlinx.serialization.json.Json.decodeFromString<String>(s.substring(start, i)) }.getOrNull()
    }
    private fun literal(): Boolean {
      val start = i
      while (i < s.length && s[i] !in ",}] \t\r\n") i++
      if (i == start) return false
      return runCatching { kotlinx.serialization.json.Json.parseToJsonElement(s.substring(start, i)) is kotlinx.serialization.json.JsonPrimitive }.getOrDefault(false)
    }
  }

  /**
   * The stored body's fields, when it's a JSON object (an empty body reads as none); null when it isn't one. The phone signs
   * these bytes, so a frame is drawn only when every field says what the frame shows ([AskFrame]).
   */
  fun bodyFields(ask: Ask): Map<String, kotlinx.serialization.json.JsonElement>? {
    if (ask.body.isBlank()) return emptyMap()
    return runCatching { kotlinx.serialization.json.Json.parseToJsonElement(ask.body) as? kotlinx.serialization.json.JsonObject }.getOrNull()
  }

  /** A field that asks for nothing: absent, null or false. */
  fun asksNothing(value: kotlinx.serialization.json.JsonElement?): Boolean =
    value == null || value is kotlinx.serialization.json.JsonNull ||
      ((value as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { !it.isString }?.content == "false")

  private fun hostOf(base: String): String? = runCatching { URI(base).host?.lowercase() }.getOrNull()
}
