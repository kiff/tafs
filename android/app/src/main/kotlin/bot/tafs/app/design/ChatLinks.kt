package bot.tafs.app.design

import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.TafsCloud
import java.net.URI
import java.text.Normalizer

/**
 * Links in an answer, a taf's or Coach's, as the chat draws and opens them (docs/chat.md, "The confirm"). A link's words and
 * its address can both come from a page the taf read, so neither is trusted. As the iPhone's `ChatLinks`:
 * - **Drawn** ([linkedWords], [bareLinks]): a bare `https://…` address becomes a link too. Words that are the link's own
 *   address are shown readable ([shown]); words that name another site get the real one after them, in brackets.
 * - **Opened** ([refusal]): only a clean `https` address with no user or password in it and no host of tafs' own, exactly as
 *   written, in the browser.
 *
 * It's the phone's own check, not a rule tafs cloud could hold for it: it binds what this phone opens to the address it
 * parsed, so it runs where the tap is.
 */
object ChatLinks {
  /** The most characters a link's address shows in the chat. */
  const val CAP = 64

  /** tafs' own schemes: a link to one opens tafs itself. */
  val ownSchemes = setOf("tafs")

  /**
   * tafs' services' domains, subdomains included: KIFF's, and the hosts the app talks to for tafs cloud (its stream's too) and
   * planque. A link to one acts on the owner's account in a browser (a sign-in or approval link), so a page can't hand one over.
   */
  val ownDomains: List<String>
    get() = listOf("kiff.dev") + listOf(TafsCloud.DEFAULT_URL, TafsCloud.DEFAULT_STREAM_URL, PlanqueClient.DEFAULT_URL)
      .mapNotNull { runCatching { URI(it).host?.lowercase() }.getOrNull() }

  /** Why a link doesn't open. */
  enum class Refusal {
    /** Not a clean `https` address ([clean]), one with a user or password in it, or one whose host hides a code point. */
    NotSecure,

    /** tafs' own scheme or one of its services' domains ([isOwn]). */
    Own,
  }

  /** Why [url] doesn't open, or null when it does. */
  fun refusal(url: String): Refusal? {
    if (isOwn(url)) return Refusal.Own
    val u = parse(url) ?: return Refusal.NotSecure
    if (!clean(url) || u.rawUserInfo != null || hidesCodePoints(u.host.orEmpty())) return Refusal.NotSecure
    return null
  }

  fun opens(url: String): Boolean = refusal(url) == null

  /**
   * Whether [url] is a clean `https` address: a host, and no control, format (direction), line-breaking or space character in
   * it as written, nor in its host decoded. Decoded, the address may hold the plain ASCII space (a search address writes its
   * words `55%20zoll`) but no other space and none of the rest. An escape that doesn't decode to UTF-8 isn't clean: what it
   * shows can't be checked.
   */
  fun clean(url: String): Boolean {
    val u = parse(url) ?: return false
    if (!u.scheme.equals("https", ignoreCase = true) || u.host.isNullOrEmpty()) return false
    if (hides(url, spaces = true)) return false
    val host = decodedFully(u.rawAuthority.substringAfterLast('@')) ?: return false
    if (hides(host, spaces = true)) return false
    val decoded = decodedFully(url) ?: return false
    return !hides(decoded, spaces = false)
  }

  /** The address as java.net.URI reads it, or null when it doesn't read. */
  private fun parse(url: String): URI? = runCatching { URI(url) }.getOrNull()

  private fun hides(text: String, spaces: Boolean): Boolean {
    var i = 0
    while (i < text.length) {
      val cp = text.codePointAt(i)
      when (Character.getType(cp).toByte()) {
        Character.CONTROL, Character.FORMAT, Character.LINE_SEPARATOR, Character.PARAGRAPH_SEPARATOR, Character.UNASSIGNED,
        Character.PRIVATE_USE, Character.SURROGATE -> return true
        Character.SPACE_SEPARATOR -> if (spaces || cp != ' '.code) return true
      }
      if (defaultIgnorable(cp)) return true
      i += Character.charCount(cp)
    }
    return false
  }

  /**
   * Whether [url] goes to tafs' own: its scheme, or a host that is one of [ownDomains] or under one, compared as a browser
   * would resolve it ([comparable]). The host is read from the address's authority even where java.net.URI gives none (a
   * percent-escape in it), so an escape can't hide one.
   */
  fun isOwn(url: String): Boolean {
    val scheme = url.substringBefore(':', "").lowercase()
    if (scheme in ownSchemes) return true
    val raw = authorityHost(url) ?: return false
    val host = comparable(raw) ?: return false
    return ownDomains.any { host == it || host.endsWith(".$it") }
  }

  /** The host part of the address's authority as written, after any `user@` and before any port; none without `//`. */
  private fun authorityHost(url: String): String? {
    val rest = url.substringAfter("://", "").takeIf { it.isNotEmpty() } ?: return null
    val authority = rest.takeWhile { it != '/' && it != '?' && it != '#' && it != '\\' }
    val host = authority.substringAfterLast('@')
    return (if (host.startsWith("[")) host.substringBefore(']') + "]" else host.substringBefore(':')).takeIf { it.isNotEmpty() }
  }

  /**
   * A host as a browser would resolve it, for comparing: percent-escapes decoded until nothing changes (`planque%2Ekiff%2Edev`,
   * `%252E`), compatibility forms folded (fullwidth `ｋｉｆｆ`), default-ignorable code points taken out (a soft hyphen, a
   * zero-width space), the other full stops a browser reads as dots (`。`, `．`, `｡`) made dots, lowercased, with no dot at
   * either end (`KIFF.DEV.`). Null when an escape doesn't decode: such a host doesn't open either.
   */
  fun comparable(raw: String): String? {
    var host = decodedFully(raw) ?: return null
    host = Normalizer.normalize(host, Normalizer.Form.NFKC)
    host = buildString { host.codePoints().filter { !defaultIgnorable(it) }.forEach { appendCodePoint(it) } }
    host = host.replace('\u3002', '.').replace('\uFF0E', '.').replace('\uFF61', '.').lowercase()
    return host.trim('.')
  }

  /** Whether [host] holds a default-ignorable code point, as written or decoded: a browser drops it, so a host may read as one site and open another. */
  fun hidesCodePoints(host: String): Boolean {
    val decoded = decodedFully(host) ?: return true
    return host.codePoints().anyMatch(::defaultIgnorable) || decoded.codePoints().anyMatch(::defaultIgnorable)
  }

  /** Unicode's default-ignorable code points (DerivedCoreProperties), the ones a browser's host parsing drops. */
  fun defaultIgnorable(cp: Int): Boolean = cp == 0x00AD || cp == 0x034F || cp == 0x061C || cp in 0x115F..0x1160 ||
    cp in 0x17B4..0x17B5 || cp in 0x180B..0x180F || cp in 0x200B..0x200F || cp in 0x202A..0x202E || cp in 0x2060..0x206F ||
    cp == 0x3164 || cp in 0xFE00..0xFE0F || cp == 0xFEFF || cp == 0xFFA0 || cp in 0xFFF0..0xFFF8 || cp in 0x1BCA0..0x1BCA3 ||
    cp in 0x1D173..0x1D17A || cp in 0xE0000..0xE0FFF

  /**
   * [text] with its percent-escapes decoded as UTF-8, again until nothing changes, so a double-encoded escape can't wait for a
   * second decode elsewhere. Null when an escape is broken (`%G1`, a lone `%`) or its bytes aren't UTF-8: nothing is let through
   * on a decode that failed.
   */
  fun decodedFully(text: String): String? {
    var s = text
    repeat(8) {
      val next = decoded(s) ?: return null
      if (next == s) return s
      s = next
    }
    return null
  }

  private fun decoded(text: String): String? {
    if ('%' !in text) return text
    val out = StringBuilder()
    val bytes = java.io.ByteArrayOutputStream()
    var i = 0
    fun flush(): Boolean {
      if (bytes.size() == 0) return true
      val decoder = Charsets.UTF_8.newDecoder()
        .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
        .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
      val chars = runCatching { decoder.decode(java.nio.ByteBuffer.wrap(bytes.toByteArray())) }.getOrNull() ?: return false
      out.append(chars)
      bytes.reset()
      return true
    }
    while (i < text.length) {
      val c = text[i]
      if (c == '%') {
        if (i + 2 >= text.length) return null
        val hi = Character.digit(text[i + 1], 16)
        val lo = Character.digit(text[i + 2], 16)
        // Character.digit reads fullwidth and other digits too: an escape is ASCII hex only.
        if (hi < 0 || lo < 0 || text[i + 1].code >= 0x80 || text[i + 2].code >= 0x80) return null
        bytes.write(hi * 16 + lo)
        i += 3
      } else {
        if (!flush()) return null
        out.append(c)
        i += 1
      }
    }
    if (!flush()) return null
    return out.toString()
  }

  // Shown

  /** The host as the chat and the question show it: lowercase ASCII, percent-escapes decoded, a label that mixes scripts in punycode, no "www.". */
  fun host(url: String): String? {
    val encoded = parse(url)?.host?.lowercase()?.takeIf { it.isNotEmpty() } ?: return null
    val raw = decodedFully(encoded) ?: encoded
    val host = raw.split('.').joinToString(".") { label ->
      if (label.all { it.code < 0x80 } || singleScript(label)) label else "xn--" + (Punycode.encode(label) ?: label)
    }
    return if (host.startsWith("www.") && host.length > 4) host.drop(4) else host
  }

  /**
   * The part of a host someone registered, which is what the owner should read: its last two labels, or three under a country's
   * second level (`shop.co.uk`) or a host anyone can publish under (`someone.github.io`). An IP address is itself.
   */
  fun registrable(host: String): String {
    val labels = host.split('.').filter { it.isNotEmpty() }
    if (labels.size <= 2 || labels.all { it.toIntOrNull() != null }) return host
    val n = labels.size
    val shared = labels.takeLast(2).joinToString(".") in sharedSuffixes
    val take = if (shared || (labels[n - 1].length == 2 && labels[n - 2] in secondLevels)) 3 else 2
    return labels.takeLast(take).joinToString(".")
  }

  private val secondLevels = setOf("co", "com", "net", "org", "gov", "edu", "ac", "or", "ne", "go", "gob", "nic", "ltd", "plc", "mil")

  /** Hosts under which anyone can publish their own site, so the site is the label before them. */
  val sharedSuffixes = setOf(
    "github.io", "gitlab.io", "netlify.app", "vercel.app", "pages.dev", "workers.dev", "web.app", "firebaseapp.com",
    "herokuapp.com", "appspot.com", "blogspot.com", "azurewebsites.net", "cloudfront.net", "amazonaws.com", "glitch.me",
    "onrender.com", "fly.dev", "ngrok.io", "ngrok-free.app", "wordpress.com", "wixsite.com", "myshopify.com",
  )

  /**
   * A link's address as the chat shows it: the host first, then the path percent-decoded, "?…" for a query, at most [CAP]
   * characters, with no direction, control or line-breaking character. Display only: what opens is the address as written.
   */
  fun shown(url: String): String {
    val u = parse(url)
    var out = host(url) ?: url
    var path = u?.rawPath?.let { decodedFully(it) ?: it }.orEmpty()
    if (path.endsWith("/")) path = path.dropLast(1)
    out += path
    if (u?.rawQuery != null) out += "?\u2026"
    out = buildString {
      out.codePoints().forEach { cp ->
        when (Character.getType(cp).toByte()) {
          Character.CONTROL, Character.FORMAT, Character.LINE_SEPARATOR, Character.PARAGRAPH_SEPARATOR -> {}
          else -> if (!defaultIgnorable(cp)) appendCodePoint(cp)
        }
      }
    }
    return if (out.codePointCount(0, out.length) > CAP) out.substring(0, out.offsetByCodePoints(0, CAP - 1)) + "\u2026" else out
  }

  private val namedHostRe = Regex("""^(?:[a-z][a-z0-9+.-]*://)?(?:[^@/\s]+@)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)\.?(?::\d+)?(?:[/?#]\S*)?$""")

  /**
   * Words that read as an address or a host (`otto.de`, `https://otto.de/x`), and the host they name. They're read without the
   * characters the reader can't see (a default-ignorable code point, a format character, a control that isn't whitespace), so
   * `paypal<soft hyphen>.com` names `paypal.com`. A space or a no-break space still ends the host.
   */
  fun namedHost(words: String): String? {
    val seen = buildString { words.codePoints().filter { !unseen(it) }.forEach { appendCodePoint(it) } }
    val host = namedHostRe.find(seen.trim().lowercase())?.groupValues?.get(1) ?: return null
    return if (host.startsWith("www.")) host.drop(4) else host
  }

  /** A character the reader can't see in a link's words: default-ignorable, a format character, or a control that isn't whitespace. */
  private fun unseen(cp: Int): Boolean = defaultIgnorable(cp) || when (Character.getType(cp).toByte()) {
    Character.FORMAT -> true
    // Unicode's White_Space controls are 0009-000D and 0085; Java's isWhitespace adds 001C-001F, which aren't.
    Character.CONTROL -> cp !in 0x09..0x0D && cp != 0x85
    else -> false
  }

  // Drawn

  /**
   * The words a link to [url] shows: its readable address where the words are that site's address; the words and the real
   * site in brackets where they name another ("otto.de (evil.example)"); otherwise the words as written.
   */
  fun linkedWords(words: String, url: String): String {
    val target = host(url) ?: return words
    val named = namedHost(words) ?: return words
    return if (registrable(named) == registrable(target)) shown(url) else "$words (${registrable(target)})"
  }

  private val bareRe = Regex("""(?i)https://[^\s<>"'`\[\]()]+""")

  /** A bare `https://…` address starting at [from] in [text], without a sentence's own punctuation after it; null when none starts there. */
  fun bareLink(text: String, from: Int): String? {
    if (!text.regionMatches(from, "https://", 0, 8, ignoreCase = true)) return null
    var m = bareRe.matchAt(text, from)?.value ?: return null
    while (m.isNotEmpty() && m.last() in ".,;:!?'\"") m = m.dropLast(1)
    return m.takeIf { it.length > 8 }
  }

  // Scripts

  /**
   * Whether a host label's letters are all in one script (digits and hyphens go with any). Han, kana and Hangul count as one,
   * as Japanese and Korean names mix them. A letter in no script listed here counts as mixing.
   */
  fun singleScript(label: String): Boolean {
    var seen: Int? = null
    for (cp in label.codePoints().toArray()) {
      if (cp < 0x80 && !Character.isLetter(cp)) continue
      val script = script(cp) ?: return false
      if (seen != null && seen != script) return false
      seen = script
    }
    return true
  }

  private fun script(v: Int): Int? = when (v) {
    in 0x41..0x5A, in 0x61..0x7A, in 0xC0..0x24F, in 0x1E00..0x1EFF -> 1
    in 0x370..0x3FF, in 0x1F00..0x1FFF -> 2
    in 0x400..0x52F -> 3
    in 0x530..0x58F -> 4
    in 0x590..0x5FF -> 5
    in 0x600..0x6FF, in 0x750..0x77F -> 6
    in 0x900..0x97F -> 7
    in 0x980..0x9FF -> 8
    in 0xE00..0xE7F -> 9
    in 0x10A0..0x10FF -> 10
    in 0x3040..0x30FF, in 0x3400..0x4DBF, in 0x4E00..0x9FFF, in 0xAC00..0xD7AF -> 11
    else -> null
  }
}

/** RFC 3492's encoder, for a host label shown as punycode ([ChatLinks.host]). */
object Punycode {
  fun encode(label: String): String? {
    val base = 36; val tMin = 1; val tMax = 26; val skew = 38; val damp = 700
    val input = label.codePoints().toArray()
    val output = StringBuilder()
    input.filter { it < 0x80 }.forEach { output.appendCodePoint(it) }
    val basic = output.length
    var handled = basic
    if (basic > 0) output.append('-')
    var n = 0x80; var delta = 0L; var bias = 72
    fun digit(d: Int): Char = if (d < 26) 'a' + d else '0' + (d - 26)
    fun adapt(d0: Long, count: Int, first: Boolean): Int {
      var d = if (first) d0 / damp else d0 / 2
      d += d / count
      var k = 0
      while (d > ((base - tMin) * tMax) / 2) { d /= (base - tMin); k += base }
      return (k + (base - tMin + 1) * d / (d + skew)).toInt()
    }
    while (handled < input.size) {
      val m = input.filter { it >= n }.minOrNull() ?: return null
      delta += (m - n).toLong() * (handled + 1)
      if (delta > Int.MAX_VALUE) return null
      n = m
      for (c in input) {
        if (c < n) delta++
        if (c == n) {
          var q = delta
          var k = base
          while (true) {
            val t = if (k <= bias) tMin else if (k >= bias + tMax) tMax else k - bias
            if (q < t) break
            output.append(digit((t + (q - t) % (base - t)).toInt()))
            q = (q - t) / (base - t)
            k += base
          }
          output.append(digit(q.toInt()))
          bias = adapt(delta, handled + 1, handled == basic)
          delta = 0
          handled++
        }
      }
      delta++
      n++
    }
    return output.toString()
  }
}
