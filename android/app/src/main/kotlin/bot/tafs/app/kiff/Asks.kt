package bot.tafs.app.kiff

import java.net.URI
import java.security.MessageDigest
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * An ask (design/add-this-mac.md): a computer the phone paired as `phone` can't approve, so it sends KIFF the exact request it
 * would send, and the phone decides. The phone reads its open asks (`GET /v1/me/asks?for=me`); approving sends [method] on [url]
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
)

@Serializable
internal data class AsksAnswer(val asks: List<Ask> = emptyList())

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

  /** Going back from a version (`POST /v1/tafs/{taf}/versions/{n}/go-back`, tafs cloud). */
  data class GoBack(val taf: String, val version: Int) : AskAct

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
}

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

  /** A version's switch or live: its note, and the Cards its draft brings; with no draft, the taf's Cards don't change. */
  data class Version(val note: String?, val draft: AgentDraft?) : AskFrame

  /**
   * A held call's Approve once: KIFF's held call [exception], drawn as Needs you holds it from this phone's own read of KIFF,
   * found there wherever it's drawn or approved (`heldAskable`), so a later read of the held calls draws it.
   */
  data class Held(val exception: String) : AskFrame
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
  fun act(ask: Ask, kiff: String, tafs: String): AskAct? {
    if (ask.method != "POST") return null
    if (!bodyMatches(ask)) return null
    val uri = runCatching { URI(ask.url) }.getOrNull() ?: return null
    if (uri.scheme != "https" || uri.rawUserInfo != null || uri.rawQuery != null || uri.rawFragment != null) return null
    if (uri.port != -1 && uri.port != 443) return null
    val host = uri.host?.lowercase() ?: return null
    val onKiff = host == hostOf(kiff)
    val onTafs = host == hostOf(tafs)
    if (!onKiff && !onTafs) return null
    val parts = (uri.rawPath ?: return null).split("/")
    if (parts.size < 3 || parts[0] != "" || parts[1] != "v1") return null
    val seg = parts.drop(2)
    // Each part as the route writes it: URL-safe characters a server never decodes (no %), and never a "." or ".." path step.
    // An id outside them isn't drawn, so the person does that act on the phone itself.
    if (seg.any { !SEGMENT.matches(it) || it == "." || it == ".." }) return null
    return when {
      onKiff && seg.size == 4 && seg[0] == "me" && seg[1] == "agent-drafts" && seg[3] == "confirm" -> AskAct.ConfirmDraft(seg[2])
      onKiff && seg.size == 2 && seg[0] == "me" && seg[1] == "mandates" -> AskAct.NewCard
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
          "go-back" -> AskAct.GoBack(seg[1], n)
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
