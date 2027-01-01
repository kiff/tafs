package bot.tafs.app.kiff

import java.security.MessageDigest
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** One connection a fresh sign-in brings back, as planque serves it (`fresh_moves`): its id, and its taf's name ("" for none). */
@Serializable
data class FreshMove(val id: String = "", val taf: String = "")

/**
 * The hash a fresh sign-in's yes signs (`with_sha256`) of the list the phone drew: sha256, lowercase hex, of each connection's
 * id, a tab, its taf's name and a line break, in the list's order, as UTF-8. planque works the same out of the list it would
 * move and refuses a yes over another (`fresh_list_changed`); the shared cases are `vectors/fresh-moves.json`.
 */
object FreshMoves {
  fun sha256(moves: List<FreshMove>): String {
    val text = buildString { moves.forEach { append(it.id).append('\t').append(it.taf).append('\n') } }
    return MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
  }
}

/**
 * The account a held fresh sign-in landed on, as planque serves it on the grant read alone by its person's own session
 * (`fresh_landed`): the account's name to read (never hashed, since two accounts can share one), the vendor's own id for it or
 * its login (`vendor_account`), its mode ("live", "test", "unread" for an app with modes that didn't say, "none" for one
 * without), the connections a yes brings back onto it, planque's hash over the three (absent when the list couldn't be read now:
 * no yes, try again), and when the hold runs out.
 */
@Serializable
data class LandedView(
  @SerialName("account_name") val accountName: String? = null,
  @SerialName("vendor_account") val vendorAccount: String? = null,
  val mode: String = "",
  val list: List<FreshMove> = emptyList(),
  @SerialName("landed_sha256") val landedSha256: String? = null,
  val until: String? = null,
)

/**
 * The hash a yes over the account a fresh sign-in landed on signs (`landed_sha256`): sha256, lowercase hex, of the JCS bytes of
 * `{"account": the vendor's id or login, "list": the list's hash ([FreshMoves.sha256]), "mode": its mode}`. The phone works it
 * out of what it drew and signs its own, never planque's; the shared cases are `vectors/fresh-landed.json`.
 */
object LandedAccount {
  fun sha256(account: String, mode: String, list: List<FreshMove>): String {
    val value = JsonObject(mapOf(
      "account" to JsonPrimitive(account),
      "list" to JsonPrimitive(FreshMoves.sha256(list)),
      "mode" to JsonPrimitive(mode),
    ))
    return MessageDigest.getInstance("SHA-256").digest(Jcs.canonical(value).toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
  }

  /**
   * The hash a yes over [view] may sign: ours, worked out of what's drawn, and only when it names an account, planque gave its
   * own and the two agree. None means no yes: the list couldn't be read, or what planque hashed isn't what the phone draws.
   */
  fun yesSha256(view: LandedView): String? {
    val account = view.vendorAccount?.takeIf { it.isNotBlank() } ?: return null
    val theirs = view.landedSha256?.takeIf { it.isNotBlank() } ?: return null
    if (view.mode.isBlank()) return null
    val ours = sha256(account, view.mode, view.list)
    return ours.takeIf { it == theirs }
  }
}
