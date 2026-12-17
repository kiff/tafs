package bot.tafs.app.app

import bot.tafs.app.kiff.Brief
import bot.tafs.app.model.Words

/**
 * Where a brief's decision is answered (Missions design v2.1 §7): the route it already has, where its own signed answer is given.
 * The brief only opens it; it never answers, signs or chooses an answer in advance (docs/android-app.md, Your brief).
 */
object BriefRoutes {
  /** Needs you's own list, as today. */
  const val NEEDS_YOU = "needs-you"
  private const val HOLD = "hold:"
  private const val STEP = "step:"
  private const val TAF = "taf:"
  /** Connect apps, where a connection that needs its owner to sign in again has its own Sign in again. */
  const val CONNECT_APPS = "connect-apps"

  /** The change a brief's alert, or an urgent one, asks the open app to read again. */
  const val BRIEF_CHANGE = "brief"

  /**
   * Where [decision] is answered, whichever [answer] was tapped: a held call opens on its own card in Needs you with **no answer
   * chosen**, so the person approves on KIFF's card, with the fingerprint asked there and a fresh signature; a step opens on its own
   * panel; a taf whose scheduled check couldn't read (`check`, answered "Open the taf") opens the taf's page, by tafs cloud's id in
   * `ref.taf`, where the owner sees why; a connection that needs its owner to sign in again (`connection`, answered "Sign in again")
   * opens Connect apps, where that app's row has its own Sign in again; anything else (a proposal, or no id) opens Needs you's
   * list, which lists no connection, so a sign-in never lands where nothing can be done. The answer tapped
   * is deliberately not part of the destination.
   */
  @Suppress("UNUSED_PARAMETER")
  fun destination(decision: Brief.Decision, answer: Brief.Answer): String {
    val id = decision.ref.id
    if (id.isEmpty()) return NEEDS_YOU
    return when (decision.ref.kind) {
      "hold" -> HOLD + id
      "step" -> STEP + id
      "check" -> decision.ref.taf.takeIf { it.isNotEmpty() }?.let { TAF + it } ?: NEEDS_YOU
      "connection" -> CONNECT_APPS
      else -> NEEDS_YOU
    }
  }

  /** The taf whose page a destination opens, by tafs cloud's id; null for any other. */
  fun tafOf(open: String?): String? = open?.takeIf { it.startsWith(TAF) }?.removePrefix(TAF)?.takeIf { it.isNotEmpty() }

  /** The held call a destination opens, by KIFF's id; null for any other. */
  fun holdOf(open: String?): String? = open?.takeIf { it.startsWith(HOLD) }?.removePrefix(HOLD)?.takeIf { it.isNotEmpty() }

  /** The step a destination opens, by its hand-off; null for any other. */
  fun stepOf(open: String?): String? = open?.takeIf { it.startsWith(STEP) }?.removePrefix(STEP)?.takeIf { it.isNotEmpty() }

  /**
   * What Needs you holds that the brief doesn't show, even when tafs cloud sent no `rest` line, so nothing waiting is out of reach.
   * It's matched by item, never by count: a brief can show as many decisions as Needs you holds and still not the same ones (a step
   * it shows beside a held call Later moved out). [held] are KIFF's ids, [steps] the hand-offs, [others] the items a brief never
   * carries (a card's exception, an unsure call, a Coach chat waiting). Whatever tafs cloud's [count] holds beyond the app's lists
   * is counted too. Null when the brief shows it all.
   */
  fun needsYouBeyondBrief(count: Int, held: List<String>, steps: List<String>, others: Int, decisions: List<Brief.Decision>): String? {
    val shown = decisions.mapNotNull { d -> d.ref.id.takeIf { it.isNotEmpty() }?.let { d.ref.kind + ":" + it } }.toSet()
    val listed = held.size + steps.size + others
    val beyond = held.count { HOLD + it !in shown } + steps.count { STEP + it !in shown } + others + (count - listed).coerceAtLeast(0)
    return if (beyond > 0) Words.NeedsYou.count(count = beyond) else null
  }
}
