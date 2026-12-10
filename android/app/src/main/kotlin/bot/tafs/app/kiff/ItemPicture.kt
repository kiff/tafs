package bot.tafs.app.kiff

import kotlin.coroutines.cancellation.CancellationException

/**
 * An item's picture (a file's first page, a chart), as the typed items design draws it at full width. tafs cloud's preview route
 * (`preview.src`, [TafsCloud.itemPicture]) answers a short-lived link to the file the taf made, never one the taf named; the bytes
 * are then read from that link bare: https to a named host with no user info, no sign-in and no cookie sent, no redirect followed,
 * at most [MAX_BYTES]. Anything else is no picture, and the item's words stand for it, as before.
 */
object ItemPicture {
  /** The most a picture may be: a file's first page or a chart, never a whole file. */
  const val MAX_BYTES = 8 * 1024 * 1024

  /**
   * The link as checked, or null: https, a host, no user info. What's fetched is this parsed address, never the served string, so
   * one `java.net.URI` reads differently can't reach another host.
   */
  fun checked(url: String): String? {
    val uri = try {
      java.net.URI(url)
    } catch (e: Exception) {
      return null
    }
    if (!uri.scheme.equals("https", ignoreCase = true) || uri.host.isNullOrEmpty() || uri.rawUserInfo != null) return null
    return uri.toASCIIString()
  }

  /** The picture's bytes from [url], read bare through [transport]; null on any refusal or failure. */
  suspend fun fetch(url: String, transport: Transport): ByteArray? {
    val address = checked(url) ?: return null
    val answer = try {
      transport.send(HttpRequest("GET", address, maxBytes = MAX_BYTES))
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      return null
    }
    return answer.body.takeIf { answer.status == 200 && it.isNotEmpty() && it.size <= MAX_BYTES }
  }
}
