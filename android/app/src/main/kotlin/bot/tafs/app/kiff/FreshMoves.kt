package bot.tafs.app.kiff

import java.security.MessageDigest
import kotlinx.serialization.Serializable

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
