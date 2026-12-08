package bot.tafs.app.app

import bot.tafs.app.kiff.KiffError

/**
 * Logcat's line for a give of Coach's tools that failed (`AppModel.giveCoachTools`): which request it was and how it failed, so
 * the next one is readable from the phone. KIFF's status and its `error`, `code` and `reason` fields where each is a code, or the
 * exception's class; never a body, a detail, a token or anything that names the account. KiffClient keeps KIFF's `error` as the
 * exception's message (app words stand in when KIFF sends none, and they read "unknown" here, never as text).
 */
internal object CoachGiveLog {
  /** Logcat's tag for Coach's give. */
  const val TAG = "TafsCoach"

  /** The connect batch, to KIFF's gateway. */
  const val BATCH = "POST /v1/connections/batch"

  /** Coach's Cards, the draft. */
  const val DRAFT = "POST /v1/me/agent-drafts"

  /** Where a line goes: logcat, and a test's own list in its place. */
  internal var write: (String) -> Unit = { line -> runCatching { android.util.Log.w(TAG, line) } }

  fun line(request: String, e: Throwable): String {
    val how = if (e is KiffError.Server) "status ${e.status}, error ${code(e.message)}, code ${code(e.code)}, reason ${code(e.reason)}"
    else "threw ${code(e.javaClass.simpleName.ifEmpty { e.javaClass.name.substringAfterLast('.') })}"
    return "coach tools not given: $request, $how"
  }

  /** A code as sent when it's one (ASCII letters, digits, `_`, `.`, `-`, at most 48), else "unknown"; "none" when there's none. */
  private fun code(value: String?): String = when {
    value.isNullOrEmpty() -> "none"
    value.length <= 48 && value.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '_' || it == '.' || it == '-' } -> value
    else -> "unknown"
  }
}
