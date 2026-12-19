package bot.tafs.app.views

import bot.tafs.app.kiff.Grant

/** What a taf's connections ask of the model. */
class ConnectionActions(
  val disconnect: suspend (String) -> Boolean,
  /** Disconnect on a connection tafs cloud offered as unused: tafs cloud checks again first (by taf, then connection). */
  val disconnectUnused: suspend (String, String) -> Boolean = { _, _ -> false },
  /** Signs in again to a connection its vendor signed out: one approval, then the vendor's page. */
  val reconnect: (Grant) -> Unit = {},
  val reconnectId: (String) -> Unit = {},
  /** Gives a key-based connection a new key, on the key sheet, behind the fingerprint (gap 13). */
  val replaceKey: (Grant) -> Unit = {},
  /** A browser connection's sign-in to a site: asks planque for its live view, by the connection's id. */
  val siteSignIn: suspend (String) -> Unit = {},
)
