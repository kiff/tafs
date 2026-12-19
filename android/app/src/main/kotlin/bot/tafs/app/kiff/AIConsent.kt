package bot.tafs.app.kiff

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * The person's AI-data consent, as tafs cloud keeps it (docs/accounts.md, "Your data and the AI"): whether they allowed it for
 * the [version] of the words they're shown, and the screen's words in their language. The app draws the words as sent and sends
 * the answer; tafs cloud decides whether anything reaches the model.
 */
@Serializable
data class AIConsent(
  val given: Boolean = false,
  val at: String? = null,
  val version: String = "",
  val words: AIConsentWords = AIConsentWords(),
  /** The version the yes was given to, when tafs cloud still counts a yes at an earlier one. */
  @SerialName("given_version") val givenVersion: String? = null,
  /** For a yes at an earlier version: what's new, and the current version's lines, shown once (tafs cloud's `upgrade`). */
  val upgrade: AIConsentUpgrade? = null,
) {
  /** tafs cloud sent the screen's words: a title, a line, Allow and Not now. Without them nothing is drawn, never a blank sheet. */
  val drawable: Boolean get() =
    KiffMapping.shows(words.title) && words.lines.any(KiffMapping::shows) && KiffMapping.shows(words.allow) && KiffMapping.shows(words.notNow)

  /**
   * A yes tafs cloud still counts, given to an earlier version, with what's new to show once: drawn only when it sent every word
   * of it (what's new, a current line, and the screen's own words), never a part.
   */
  val upgradeDrawable: Boolean
    get() = given && drawable && upgrade != null && upgrade.whatsNew.isNotBlank() && upgrade.lines.any { it.isNotBlank() }
}

/** What's new since the version a yes was given to, and the current version's lines, as tafs cloud serves them. */
@Serializable
data class AIConsentUpgrade(
  @SerialName("whats_new") val whatsNew: String = "",
  val lines: List<String> = emptyList(),
)

@Serializable
data class AIConsentWords(
  val title: String = "",
  val lines: List<String> = emptyList(),
  val allow: String = "",
  @SerialName("not_now") val notNow: String = "",
  val withdraw: String = "",
  val given: String = "",
)

@Serializable
internal data class AIConsentAnswer(val consent: AIConsent)

/** tafs cloud's code for a model turn refused until the person allows AI use. */
const val AI_CONSENT_REQUIRED = "ai_consent_required"
