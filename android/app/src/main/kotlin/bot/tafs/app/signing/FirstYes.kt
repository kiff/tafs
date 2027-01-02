package bot.tafs.app.signing

import java.security.Signature

/**
 * "Your fingerprint is your yes", before the first fingerprint this person is asked for, whatever it's for (contracts/flows/
 * welcome.json, `first_yes`; docs/onboarding.md). Every fingerprint this phone asks passes here: [ask] answers true to go on to
 * the system's prompt, and false when the person left the page, which ends the ask as a closed prompt does ([PromptClosed]):
 * nothing is approved, and nobody was asked for a fingerprint. With no ask set, it goes straight on.
 */
class FirstYesAuthenticator(
  private val inner: Authenticator,
  private val ask: () -> (suspend () -> Boolean)?,
) : Authenticator {
  override val canAuthenticate: Boolean get() = inner.canAuthenticate

  override suspend fun authenticate(reason: String): Boolean {
    first()
    return inner.authenticate(reason)
  }

  override suspend fun authenticate(reason: String, signature: Signature): Boolean {
    first()
    return inner.authenticate(reason, signature)
  }

  /** The page, asked ahead of a confirmation bounded in time (Resume): once read, the prompt that follows goes straight on. */
  override suspend fun beforePrompt() {
    first()
    inner.beforePrompt()
  }

  private suspend fun first() {
    val asking = ask() ?: return
    if (!asking()) throw PromptClosed()
  }
}
