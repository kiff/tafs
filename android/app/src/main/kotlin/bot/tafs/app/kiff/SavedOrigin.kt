package bot.tafs.app.kiff

/**
 * The exact https origin a saved sign-in is for (design: sealed fill, "Where the value lives"), and the match a release's
 * origin must make with it: the same host, after IDNA, and the same port, never a registrable domain. So another port, a
 * subdomain or a lookalike name written in other letters is another origin, and nothing is sealed for it.
 */
object SavedOrigin {
  /**
   * [text] as `https://host[:port]`: https only, the host in ASCII (IDNA) and lower case, port 443 left out, and nothing else
   * (no user, path beyond "/", query or fragment). Null when it isn't one.
   */
  fun exact(text: String): String? {
    val uri = runCatching { java.net.URI(text.trim()) }.getOrNull() ?: return null
    if (!uri.scheme.equals("https", ignoreCase = true)) return null
    if (uri.rawUserInfo != null || uri.rawQuery != null || uri.rawFragment != null) return null
    if (!(uri.rawPath.isNullOrEmpty() || uri.rawPath == "/")) return null
    // java.net.URI keeps a name that isn't ASCII as a bare authority (no host, no port): it's split here.
    val (raw, portNumber) = if (uri.host != null) uri.host to uri.port else split(uri.rawAuthority) ?: return null
    // java.net.IDN is IDNA 2003, and a browser maps names by UTS #46: they differ on these letters, so a name with one is none.
    if (raw.codePoints().anyMatch { it in DEVIATIONS }) return null
    val host = runCatching { java.net.IDN.toASCII(raw, java.net.IDN.USE_STD3_ASCII_RULES) }.getOrNull()
      ?.lowercase(java.util.Locale.ROOT)?.trimEnd('.')
      ?.takeIf { it.isNotEmpty() } ?: return null
    val port = when (portNumber) {
      -1, 443 -> ""
      in 1..65535 -> ":$portNumber"
      else -> return null
    }
    return "https://$host$port"
  }

  /**
   * A site as the person types it on Saved sign-ins' Add (design/saved-signins-mockup): with no scheme it's `https://` and
   * that, so `decathlon.fr` is `https://decathlon.fr`; with one, it's [exact] as it is, so `http://…` stays refused.
   */
  fun typed(text: String): String? {
    val t = text.trim()
    if (t.isEmpty()) return null
    return exact(if ("://" in t) t else "https://$t")
  }

  /** Whether a release for [releaseOrigin] may use a sign-in saved for [savedOrigin]: both exact, and the same. */
  fun matches(savedOrigin: String, releaseOrigin: String): Boolean {
    val saved = exact(savedOrigin) ?: return false
    return saved == exact(releaseOrigin)
  }

  /**
   * UTS #46's deviation characters, which IDNA 2003 maps to other letters (or drops) and a browser keeps: sharp s, final sigma,
   * the zero-width non-joiner and joiner, and capital sharp s. Written as code points, so none sits unseen in this file.
   */
  private val DEVIATIONS = setOf(0x00DF, 0x03C2, 0x200C, 0x200D, 0x1E9E)

  /** An authority `host[:port]` with no user and no IPv6 literal, as host and port (-1 for none); null otherwise. */
  private fun split(authority: String?): Pair<String, Int>? {
    val a = authority?.takeIf { it.isNotEmpty() && !it.contains('@') && !it.startsWith("[") } ?: return null
    return when (a.count { it == ':' }) {
      0 -> a to -1
      1 -> a.substringBefore(':').takeIf { it.isNotEmpty() }?.let { h ->
        val p = a.substringAfter(':')
        h to (if (p.isNotEmpty() && p.all { it in '0'..'9' } && p.length <= 5) p.toInt() else return null)
      }
      else -> null
    }
  }
}
