package bot.tafs.app.app

import bot.tafs.app.kiff.CloudError
import bot.tafs.app.kiff.KiffError
import bot.tafs.app.kiff.PlanqueError

/**
 * A Coach answer that didn't reach Setup, named in the phone's log so the next one says which call threw: the error's kind, its
 * HTTP status and the service's code where it has them. Never a body, an id, a token or any value from the account.
 */
object AnswerLog {
  const val TAG = "CoachAnswer"

  fun line(e: Throwable): String {
    val (status, code) = when (e) {
      is CloudError -> e.status to e.code
      is KiffError.Server -> e.status to e.code
      is PlanqueError.Server -> e.status to e.code
      else -> null to null
    }
    return "answer not reached: ${e.javaClass.simpleName} ${status ?: "-"} ${code ?: "-"}"
  }
}
