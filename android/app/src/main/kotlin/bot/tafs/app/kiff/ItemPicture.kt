package bot.tafs.app.kiff

import kotlin.coroutines.cancellation.CancellationException

/**
 * An item's picture (a file's first page, a chart), as the typed items design draws it at full width. tafs cloud's preview route
 * (`preview.src`, [TafsCloud.itemPicture]) answers a short-lived link to the file the taf made, never one the taf named; the bytes
 * are then read from that link bare: https to a named host with no user info, no sign-in and no cookie sent, no redirect followed,
 * at most [MAX_BYTES]. Anything else is no picture, and the item's words stand for it, as before.
 */
object ItemPicture {
  /** The most a picture is read at its link: 10 MiB, what a file a taf delivers may weigh, the one number every app reads. */
  const val MAX_BYTES = 10 * 1024 * 1024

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

  /** A preview path as every app reads it (vectors/item-preview.json): the taf's id and the item's, each within its letters and length. */
  private val PREVIEW_PATH = Regex("/v1/tafs/[A-Za-z0-9-]{1,64}/items/([A-Za-z0-9%_.~-]{1,512})/preview")

  /**
   * Whether [src] is tafs cloud's own preview route, the only path asked with the session: exactly
   * `/v1/tafs/{taf}/items/{item}/preview`, and the item's id, decoded, never `.` or `..` and holding no `/`, `\`, `?`, `#` or control
   * character. Anything else is never asked, and the item's words stand for it.
   */
  fun isPreviewPath(src: String): Boolean {
    val item = PREVIEW_PATH.matchEntire(src)?.groupValues?.get(1) ?: return false
    val id = decoded(item) ?: return false
    return id != "." && id != ".." && id.none { it == '/' || it == '\\' || it == '?' || it == '#' || Character.isISOControl(it) }
  }

  /** [s] with every `%` and its two hex digits decoded as UTF-8; null for a short or bad escape or bytes that aren't UTF-8. */
  private fun decoded(s: String): String? {
    val bytes = java.io.ByteArrayOutputStream()
    var i = 0
    while (i < s.length) {
      if (s[i] == '%') {
        if (i + 2 >= s.length) return null
        val hi = Character.digit(s[i + 1], 16)
        val lo = Character.digit(s[i + 2], 16)
        if (hi < 0 || lo < 0) return null
        bytes.write(hi * 16 + lo)
        i += 3
      } else {
        bytes.write(s[i].code)
        i += 1
      }
    }
    return try {
      Charsets.UTF_8.newDecoder()
        .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
        .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
        .decode(java.nio.ByteBuffer.wrap(bytes.toByteArray())).toString()
    } catch (e: java.nio.charset.CharacterCodingException) {
      null
    }
  }

  /** The address in tafs cloud's preview answer, as [checked]: an object whose `url` is a string; null for anything else. */
  fun previewUrl(body: String): String? {
    val url = try {
      ((KiffClient.json.parseToJsonElement(body) as? kotlinx.serialization.json.JsonObject)?.get("url") as? kotlinx.serialization.json.JsonPrimitive)
        ?.takeIf { it.isString }?.content
    } catch (e: Exception) {
      null
    } ?: return null
    return checked(url)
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
