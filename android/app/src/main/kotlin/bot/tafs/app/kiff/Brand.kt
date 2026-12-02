package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Account › Brand (docs/api.md, contracts/brand-kit*.json): the account's brand kit as tafs cloud keeps it, read leniently, and
 * the check before it's signed. The phone hashes by no rule of its own: `signed_form` is exactly the object tafs cloud hashed, and
 * the phone recomputes `kit_sha256` as SHA-256 of its JCS form (RFC 8785, [Jcs]), so the fingerprint approves only what was
 * drawn. As the iPhone's `TafsCloud.Brand`, on the same contract files.
 */
data class Brand(
  /** The last signed kit; none when there is none (mail stays plain) or when it can't be read ([kitUnread]). */
  val kit: Kit?,
  /**
   * tafs cloud sent a kit this app can't read, one whose hash doesn't rebuild, or one whose drawn members aren't exactly what was
   * hashed: said, never drawn as "no kit" nor as the kit the mail uses.
   */
  val kitUnread: Boolean,
  val ownHosts: List<String>,
  val limits: Limits,
  val words: Words,
) {
  data class Company(val legalName: String, val registry: String, val address: String, val vat: String)

  /**
   * A link as signed: its label and URL, and its host in ASCII (punycode), which is the signed URL's own host. The screen draws
   * that host only, never the Unicode form tafs cloud sends beside it, so a link can't be drawn as one site and signed to another.
   */
  data class Link(val label: String, val url: String, val hostAscii: String) {
    /** The signed URL's host, lower case, as it resolves: https only. */
    val urlHost: String? get() = httpsHost(url)
  }

  /**
   * The kit's logo, by the SHA-256 that's signed: a PNG tafs cloud drew again from what was uploaded. It's read only from
   * `/v1/brand/logo/<sha256>` ([logoPath]); the `url` tafs cloud sends beside it isn't kept, since it isn't signed.
   */
  data class Logo(val sha256: String, val width: Int? = null, val height: Int? = null)

  /** The last signed kit. */
  data class Kit(
    /** 1: the links are a list, each with its own label; 2: named slots ([slots]). The phone draws either as it was signed. */
    val shape: Int = 1,
    val version: Int?,
    val name: String,
    val signature: String,
    val company: Company,
    /** Each footer line, by language code. */
    val footer: Map<String, String>,
    val accent: String,
    val ink: String,
    val links: List<Link>,
    val logo: Logo?,
    /** Exactly the object tafs cloud hashed. */
    val signedForm: JsonObject,
    val kitSha256: String,
    val signedAt: String?,
    /**
     * tafs cloud's line for when it was signed and its version, in the person's language and the account's zone ("Signed Dec 1,
     * 2026 · version 1"): drawn as sent, never formatted here.
     */
    val signedWords: String? = null,
    /** Shape 2's named links, as signed; none on a shape 1 kit, whose links are [links]. */
    val slots: Slots? = null,
  ) {
    /** The phone's own recompute: SHA-256 of `signed_form`'s JCS form is `kit_sha256`. A kit for which it isn't is shown as unread. */
    val hashMatches: Boolean get() = sha256(signedForm) == kitSha256

    /** What the screen draws, as the form it would sign: every member, and nothing more. Drawn is signed only when this equals `signed_form`. */
    val drawnForm: JsonObject
      get() = form(name, signature, company, footer, accent, ink, slots?.form ?: listForm(links.map { it.label to it.url }), logo?.sha256 ?: "")

    /** Every link's host is its signed URL's own. */
    val hostsSigned: Boolean get() = links.all { it.urlHost != null && it.urlHost == it.hostAscii.lowercase() } && slots?.hostsSigned != false

    /** Every line the screen draws, hosts included. */
    val drawnLines: List<String>
      get() = listOf(name, signature, company.legalName, company.registry, company.address, company.vat, accent, ink) +
        footer.keys + footer.values + links.flatMap { listOf(it.label, it.url, it.hostAscii) } + (slots?.lines ?: emptyList())

    /**
     * Readable as the kit the mail uses: its hash rebuilds, what's drawn is exactly what was hashed, each link's host is its signed
     * URL's, and no line holds a character `visible` would change (tafs cloud refuses them when a kit is signed, so one here is
     * never drawn).
     */
    val readable: Boolean get() = hashMatches && drawnForm == signedForm && hostsSigned && drawnLines.all { KiffMapping.visible(it) == it }
  }

  /**
   * Shape 2's links: named slots, each optional and absent when empty, in the order mail draws them. A page slot is an https URL
   * with its host in ASCII as signed; the support email an address on the domain of one of the account's email doors; `other`
   * the one link the owner names. As tafs cloud's `KitSlots` (docs/api.md, contracts/brand-kit-v2.json).
   */
  data class Slots(
    val website: Page? = null,
    val privacy: Page? = null,
    val terms: Page? = null,
    val support: Page? = null,
    val supportEmail: Email? = null,
    val other: Link? = null,
  ) {
    data class Page(val url: String, val hostAscii: String) {
      val urlHost: String? get() = httpsHost(url)
    }

    data class Email(val address: String, val hostAscii: String) {
      /** The address's domain, lower case: the host it's signed under; "" for an address that isn't one. */
      val domain: String get() = emailDomain(address) ?: ""
    }

    /** The page slots that are present, by slot id, in mail's order. */
    val pages: List<Pair<String, Page>>
      get() = listOfNotNull(website?.let { "website" to it }, privacy?.let { "privacy" to it }, terms?.let { "terms" to it }, support?.let { "support" to it })

    /** The links as signed: each present slot, the support email as its address, `other` with its label. */
    val form: JsonObject
      get() = JsonObject(buildMap {
        pages.forEach { (slot, p) -> put(slot, JsonPrimitive(p.url)) }
        supportEmail?.let { put("support_email", JsonPrimitive(it.address)) }
        other?.let { put("other", JsonObject(mapOf("label" to JsonPrimitive(it.label), "url" to JsonPrimitive(it.url)))) }
      })

    /** Every slot's host is its own signed value's: a page's URL, the support email's domain. */
    val hostsSigned: Boolean
      get() = pages.all { (_, p) -> p.urlHost != null && p.urlHost == p.hostAscii.lowercase() } &&
        (supportEmail == null || supportEmail.domain.isNotEmpty() && supportEmail.domain == supportEmail.hostAscii.lowercase()) &&
        (other == null || other.urlHost != null && other.urlHost == other.hostAscii.lowercase())

    val lines: List<String>
      get() = pages.flatMap { (_, p) -> listOf(p.url, p.hostAscii) } + listOfNotNull(supportEmail?.address, supportEmail?.hostAscii) +
        (other?.let { listOf(it.label, it.url, it.hostAscii) } ?: emptyList())
  }

  /** The caps and the logo's types, bytes and pixels, as data: the screen draws them, it holds none of its own. */
  data class Limits(
    val nameChars: Int? = null,
    val signatureChars: Int? = null,
    val lineChars: Int? = null,
    val linksMax: Int? = null,
    val labelChars: Int? = null,
    val logoTypes: List<String> = emptyList(),
    val logoMaxBytes: Int? = null,
    val logoMaxPx: Int? = null,
    val logoSourceMaxPx: Int? = null,
    /** The drawn PNG's cap, when tafs cloud gives it. */
    val logoDrawnMaxBytes: Int? = null,
    /** The languages a footer line may be written in. */
    val languages: List<String> = emptyList(),
  )

  /** Every label, help line, button and heading the screen draws, in the person's language: the app writes none. */
  data class Words(
    val title: String? = null,
    val none: String? = null,
    val fields: Map<String, String> = emptyMap(),
    val help: Map<String, String> = emptyMap(),
    /** The buttons: `edit`, `check`, `logo_add`, `logo_change`, `logo_remove`, `link_add`, `link_remove`, `footer_add`. */
    val actions: Map<String, String> = emptyMap(),
    val signHeading: String? = null,
    val signFooters: String? = null,
    val signHosts: String? = null,
    /** What the screen says when tafs cloud's kit can't be shown here ([kitUnread]). */
    val unread: String? = null,
    /** What the edit screen says when a check came back that the phone can't sign (not [BrandCheck.signable]): nothing was signed. */
    val checkUnread: String? = null,
    /** Where each field shows in the mail, by field (`name`, `company`, `accent`, `links`…). */
    val where: Map<String, String> = emptyMap(),
    /** Where each named link shows in the mail, by slot. */
    val whereSlots: Map<String, String> = emptyMap(),
    /** Each named link's name, by slot ("Website", "Privacy policy", "Other link"). */
    val slots: Map<String, String> = emptyMap(),
    val previewTitle: String? = null,
    val previewNote: String? = null,
    /** The line for a kit signed with a list of links (shape 1) on this screen, built for named ones. */
    val reshape: String? = null,
  )

  companion object {
    /** Read from `GET /v1/brand`, leniently: a field of another shape is none, and a kit missing a part it needs is unread, never a kit with blanks. */
    fun read(bytes: ByteArray): Brand {
      val answer = KiffClient.json.parseToJsonElement(String(bytes, Charsets.UTF_8)) as? JsonObject ?: JsonObject(emptyMap())
      val kitValue = answer["kit"]
      var kit: Kit? = null
      var unread = false
      if (kitValue != null && kitValue != JsonNull) {
        kit = kit(kitValue)
        unread = kit?.readable != true
        if (unread) kit = null
      }
      return Brand(kit, unread, strings(answer["own_hosts"]), limits(answer["limits"]), words(answer["words"]))
    }

    /** SHA-256 of a value's JCS form, in lowercase hex; none for a value JCS refuses. */
    fun sha256(value: JsonElement): String? =
      runCatching { PlanqueClient.sha256Hex(Jcs.canonical(value).toByteArray(Charsets.UTF_8)) }.getOrNull()

    /** The fields in the shape tafs cloud checks and hashes: every member, with nothing more. */
    /** Shape 1's links as signed: a list of label and URL. */
    fun listForm(links: List<Pair<String, String>>): JsonArray =
      JsonArray(links.map { (label, url) -> JsonObject(mapOf("label" to JsonPrimitive(label), "url" to JsonPrimitive(url))) })

    fun form(name: String, signature: String, company: Company, footer: Map<String, String>, accent: String, ink: String, links: JsonElement, logoSha256: String): JsonObject =
      JsonObject(mapOf(
        "name" to JsonPrimitive(name),
        "signature" to JsonPrimitive(signature),
        "company" to JsonObject(mapOf("legal_name" to JsonPrimitive(company.legalName), "registry" to JsonPrimitive(company.registry),
          "address" to JsonPrimitive(company.address), "vat" to JsonPrimitive(company.vat))),
        "footer" to JsonObject(footer.mapValues { JsonPrimitive(it.value) }),
        "colours" to JsonObject(mapOf("accent" to JsonPrimitive(accent), "ink" to JsonPrimitive(ink))),
        "links" to links,
        "logo_sha256" to JsonPrimitive(logoSha256),
      ))

    /**
     * tafs cloud's route for a signed logo: `/v1/brand/logo/` and its SHA-256 as 64 lowercase hex digits; none for any other value,
     * so nothing taken from an answer becomes a path.
     */
    fun logoPath(sha256: String): String? = if (isSha256(sha256)) "/v1/brand/logo/$sha256" else null

    /** The logo's bytes are the signed ones: their SHA-256 is [sha256] (hex in either case). */
    fun logoMatches(bytes: ByteArray, sha256: String): Boolean = sha256.isNotEmpty() && PlanqueClient.sha256Hex(bytes) == sha256.lowercase()

    /** A kit colour (`#rrggbb`, as tafs cloud keeps it) as 0xRRGGBB, or none for any other shape. */
    fun colour(hex: String): Int? {
      if (hex.length != 7 || !hex.startsWith("#")) return null
      val digits = hex.substring(1)
      if (!digits.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }) return null
      return digits.toInt(16)
    }

    internal fun isSha256(s: String): Boolean = s.length == 64 && s.all { it in '0'..'9' || it in 'a'..'f' }

    /** An address's domain, lower case, as the host it's signed under: exactly one `@`, a local part, and an ASCII domain; none otherwise. */
    internal fun emailDomain(address: String): String? {
      if (address.count { it == '@' } != 1) return null
      val (local, domain) = address.split('@')
      if (local.isEmpty() || domain.isEmpty() || !domain.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '.' || it == '-' }) return null
      return httpsHost("https://$domain")
    }

    /** An `https` URL's host, lower case; none for another scheme, no host, or a URL that doesn't parse. */
    internal fun httpsHost(url: String): String? = runCatching {
      val u = java.net.URI(url)
      if (u.scheme != "https") return null
      u.host?.takeIf { it.isNotEmpty() }?.lowercase()
    }.getOrNull()

    private fun kit(v: JsonElement): Kit? {
      val o = v as? JsonObject ?: return null
      val c = o["company"] as? JsonObject ?: return null
      val colours = o["colours"] as? JsonObject ?: return null
      val signedForm = o["signed_form"] as? JsonObject ?: return null
      val footer = mutableMapOf<String, String>()
      (o["footer"] as? JsonObject)?.forEach { (lang, line) -> footer[lang] = string(line) ?: return null }
      // 1 (or absent, every kit from before named links): a list; 2: named slots. Any other shape is unread.
      val shape = if (o["shape"] == null) 1 else int(o["shape"]) ?: return null
      if (shape != 1 && shape != 2) return null
      val links = if (shape == 2) emptyList() else (o["links"] as? JsonArray ?: JsonArray(emptyList())).map { l ->
        val lo = l as? JsonObject ?: return null
        Link(string(lo["label"]) ?: return null, string(lo["url"]) ?: return null, string(lo["host_ascii"]) ?: return null)
      }
      val slots = if (shape != 2) null else slots(o["links"] ?: JsonObject(emptyMap())) ?: return null
      val logo = o["logo"]?.takeIf { it != JsonNull }?.let { lv ->
        val lo = lv as? JsonObject ?: return null
        Logo(string(lo["sha256"]) ?: return null, int(lo["width"]), int(lo["height"]))
      }
      val signed = o["signed"] as? JsonObject
      return Kit(
        version = int(o["version"]),
        name = string(o["name"]) ?: return null,
        signature = string(o["signature"]) ?: return null,
        company = Company(string(c["legal_name"]) ?: return null, string(c["registry"]) ?: return null, string(c["address"]) ?: return null, string(c["vat"]) ?: return null),
        footer = footer,
        accent = string(colours["accent"]) ?: return null,
        ink = string(colours["ink"]) ?: return null,
        links = links,
        logo = logo,
        signedForm = signedForm,
        kitSha256 = string(o["kit_sha256"]) ?: return null,
        signedAt = string(signed?.get("at")),
        signedWords = string(signed?.get("words")),
        shape = shape,
        slots = slots,
      )
    }

    /** Shape 2's slots as tafs cloud sends them (`{url, host_ascii, host}` per page, `{address, ...}`, `{label, url, ...}`); none when one doesn't read. */
    private fun slots(v: JsonElement): Slots? {
      val o = v as? JsonObject ?: return null
      fun need(x: String?): String = x ?: throw IllegalArgumentException()
      fun page(key: String): Slots.Page? {
        val po = (o[key] ?: return null) as? JsonObject ?: throw IllegalArgumentException(key)
        return Slots.Page(need(string(po["url"])), need(string(po["host_ascii"])))
      }
      return runCatching {
        val email = o["support_email"]?.let { e ->
          val eo = e as? JsonObject ?: throw IllegalArgumentException()
          Slots.Email(need(string(eo["address"])), need(string(eo["host_ascii"])))
        }
        val other = o["other"]?.let { e ->
          val eo = e as? JsonObject ?: throw IllegalArgumentException()
          Link(need(string(eo["label"])), need(string(eo["url"])), need(string(eo["host_ascii"])))
        }
        Slots(page("website"), page("privacy"), page("terms"), page("support"), email, other)
      }.getOrNull()
    }

    private fun limits(v: JsonElement?): Limits {
      val o = v as? JsonObject ?: return Limits()
      val logo = o["logo"] as? JsonObject
      return Limits(
        nameChars = int(o["name_chars"]), signatureChars = int(o["signature_chars"]), lineChars = int(o["line_chars"]),
        linksMax = int(o["links_max"]), labelChars = int(o["label_chars"]), logoTypes = strings(logo?.get("types")),
        logoMaxBytes = int(logo?.get("max_bytes")), logoMaxPx = int(logo?.get("max_px")), logoSourceMaxPx = int(logo?.get("source_max_px")),
        logoDrawnMaxBytes = int(logo?.get("drawn_max_bytes")), languages = strings(o["languages"]),
      )
    }

    private fun words(v: JsonElement?): Words {
      val o = v as? JsonObject ?: return Words()
      return Words(
        title = string(o["title"]), none = string(o["none"]), fields = stringMap(o["fields"]), help = stringMap(o["help"]),
        actions = stringMap(o["actions"]), signHeading = string(o["sign_heading"]), signFooters = string(o["sign_footers"]),
        signHosts = string(o["sign_hosts"]), unread = string(o["unread"]), checkUnread = string(o["check_unread"]),
        where = stringMap(o["where"]), whereSlots = stringMap((o["where"] as? JsonObject)?.get("slots")), slots = stringMap(o["slots"]),
        previewTitle = string((o["preview"] as? JsonObject)?.get("title")), previewNote = string((o["preview"] as? JsonObject)?.get("note")),
        reshape = string(o["reshape"]),
      )
    }
  }
}

/**
 * `POST /v1/brand/check`: the fields checked and never kept. What the phone asks the fingerprint for: [prompt], over [kitSha256],
 * once it has rebuilt both from [signedForm] itself ([consistent]). As the iPhone's `TafsCloud.BrandCheck`.
 */
data class BrandCheck(
  /** Exactly the object to hash and sign, as tafs cloud normalised it (a colour in lowercase, say): what the sheet draws before the fingerprint. */
  val signedForm: JsonObject,
  val jcs: String,
  val kitSha256: String,
  val hostsAscii: List<String>,
  val prompt: String,
) {
  /** The phone's own check: [jcs] is [signedForm]'s JCS form, byte for byte, and [kitSha256] is its SHA-256. A check for which either fails is never signed. */
  val consistent: Boolean
    get() {
      val canonical = runCatching { Jcs.canonical(signedForm) }.getOrNull() ?: return false
      return canonical.toByteArray(Charsets.UTF_8).contentEquals(jcs.toByteArray(Charsets.UTF_8)) && Brand.sha256(signedForm) == kitSha256
    }

  /**
   * The https hosts of [signedForm]'s links, lower case, each once, in the order the links first name them: what the kit's mail
   * will link to, as tafs cloud lists them. None when a link isn't an https URL with a host.
   */
  val formHosts: List<String>?
    get() {
      val hosts = mutableListOf<String>()
      // Links are absent, a list (shape 1) or named slots (shape 2); anything else would be signed and never drawn.
      val links = signedForm["links"]
      if (links != null && links !is JsonArray && links !is JsonObject) return null
      (links as? JsonObject)?.let { slots ->
        // Shape 2, in tafs cloud's order: the page slots, the support email's domain, then the other link. A key outside the six,
        // or an other link with more than its label and URL, would be signed but not drawn: never signable.
        if (!SLOT_KEYS.containsAll(slots.keys)) return null
        slots["other"]?.let { if (it !is JsonObject || it.keys != setOf("label", "url") || string(it["label"]) == null) return null }
        for (key in listOf("website", "privacy", "terms", "support")) {
          val v = slots[key] ?: continue
          hosts += Brand.httpsHost(string(v) ?: return null) ?: return null
        }
        slots["support_email"]?.let { e ->
          hosts += Brand.emailDomain(string(e) ?: return null) ?: return null
        }
        slots["other"]?.let { e ->
          hosts += Brand.httpsHost(string((e as? JsonObject)?.get("url")) ?: return null) ?: return null
        }
        return hosts.distinct()
      }
      for (link in signedForm["links"] as? JsonArray ?: JsonArray(emptyList())) {
        val url = string((link as? JsonObject)?.get("url")) ?: return null
        val host = Brand.httpsHost(url) ?: return null
        if (host !in hosts) hosts += host
      }
      return hosts
    }

  /**
   * May be signed: [consistent], and the prompt and hosts the fingerprint shows are tied to what's signed. [hostsAscii] is exactly
   * the form's link hosts, in order; the prompt names the sender and every host; and no line of the form or the prompt holds a
   * character `visible` would change. A check that fails any of these is never drawn or signed, so a prompt can't name one site
   * over a form that links to another.
   */
  val signable: Boolean
    get() {
      if (!consistent) return false
      val hosts = formHosts ?: return false
      if (hostsAscii.map { it.lowercase() } != hosts) return false
      val name = string(signedForm["name"])?.takeIf { it.isNotEmpty() } ?: return false
      if (!prompt.contains(name) || !hosts.all { prompt.contains(it) }) return false
      return (lines(signedForm) + prompt).all { KiffMapping.visible(it) == it }
    }

  /** What `PUT /v1/brand` sends: the signed form's members and `kit_sha256` beside them, as exact JCS bytes, which the approval key signs over. */
  fun putBody(): ByteArray = Jcs.canonical(JsonObject(signedForm + ("kit_sha256" to JsonPrimitive(kitSha256)))).toByteArray(Charsets.UTF_8)

  /** The signed form's footers, by language code, in a stable order. */
  val footers: List<Pair<String, String>>
    get() = (signedForm["footer"] as? JsonObject)?.keys?.sorted()?.mapNotNull { k -> string(signedForm["footer"]?.let { it as? JsonObject }?.get(k))?.let { k to it } } ?: emptyList()

  /** The signed form's logo hash, or none for a kit with no logo. */
  val logoSha256: String? get() = string(signedForm["logo_sha256"])?.takeIf { it.isNotEmpty() }

  /** A line of the signed form, by its member (and the company's or colours' member under it), as drawn on the sign sheet. */
  fun line(key: String): String? = when (key) {
    "legal_name", "registry", "address", "vat" -> string((signedForm["company"] as? JsonObject)?.get(key))
    "accent", "ink" -> string((signedForm["colours"] as? JsonObject)?.get(key))
    else -> string(signedForm[key])
  }

  /** Shape 2's signed links, in mail's order: the slot id, the other link's label (else none), and the URL or address. */
  val slotLinks: List<Triple<String, String?, String>>
    get() {
      val slots = signedForm["links"] as? JsonObject ?: return emptyList()
      return listOf("website", "privacy", "terms", "support", "support_email").mapNotNull { k -> string(slots[k])?.let { Triple(k, null, it) } } +
        listOfNotNull((slots["other"] as? JsonObject)?.let { o -> Triple("other", string(o["label"]) ?: "", string(o["url"]) ?: "") })
    }

  /** Each signed link, by its label and URL, as it goes into each mail. */
  val links: List<Pair<String, String>>
    get() = (signedForm["links"] as? JsonArray ?: JsonArray(emptyList())).mapNotNull { l ->
      val o = l as? JsonObject ?: return@mapNotNull null
      (string(o["label"]) ?: "") to (string(o["url"]) ?: "")
    }

  companion object {
    /** Shape 2's slots, the only keys a signed form's links may hold. */
    val SLOT_KEYS = setOf("website", "privacy", "terms", "support", "support_email", "other")

    fun lines(value: JsonElement): List<String> = when (value) {
      is JsonPrimitive -> if (value.isString) listOf(value.content) else emptyList()
      is JsonArray -> value.flatMap { lines(it) }
      is JsonObject -> value.values.flatMap { lines(it) }
    }

    /** Read from the check's answer; none for one missing a part, or whose prompt or hosts can't be drawn. */
    fun read(bytes: ByteArray): BrandCheck? {
      val answer = runCatching { KiffClient.json.parseToJsonElement(String(bytes, Charsets.UTF_8)) }.getOrNull() as? JsonObject ?: return null
      val form = answer["signed_form"] as? JsonObject ?: return null
      val jcs = string(answer["jcs"]) ?: return null
      val sha = string(answer["kit_sha256"]) ?: return null
      val prompt = string(answer["prompt"])?.takeIf { it.isNotBlank() } ?: return null
      val hosts = answer["hosts_ascii"] as? JsonArray ?: return null
      val ascii = hosts.map { h ->
        // A host in a prompt is drawn as it resolves: ASCII only (punycode for any other).
        val s = string(h)?.takeIf { it.isNotEmpty() } ?: return null
        if (!s.all { it.code in 0x21..0x7e }) return null
        s
      }
      return BrandCheck(form, jcs, sha, ascii, prompt)
    }
  }
}

/** A refusal tafs cloud writes for the brand kit (`brand_*`): its words and code, as the screen shows them. */
data class BrandRefusal(val error: String, val code: String) {
  companion object {
    fun read(bytes: ByteArray): BrandRefusal? {
      val o = runCatching { KiffClient.json.parseToJsonElement(String(bytes, Charsets.UTF_8)) }.getOrNull() as? JsonObject ?: return null
      val error = string(o["error"]) ?: return null
      val code = string(o["code"])?.takeIf { it.startsWith("brand_") } ?: return null
      return BrandRefusal(error, code)
    }
  }
}

/** A logo tafs cloud drew again from what was uploaded: its SHA-256 (64 lowercase hex, or the answer isn't taken) and size. */
data class UploadedLogo(val sha256: String, val width: Int?, val height: Int?)

private fun string(v: JsonElement?): String? = (v as? JsonPrimitive)?.takeIf { it.isString }?.content

private fun int(v: JsonElement?): Int? = (v as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toIntOrNull()

private fun strings(v: JsonElement?): List<String> = (v as? JsonArray)?.mapNotNull { string(it) } ?: emptyList()

private fun stringMap(v: JsonElement?): Map<String, String> =
  (v as? JsonObject)?.mapNotNull { (k, x) -> string(x)?.let { k to it } }?.toMap() ?: emptyMap()

/** `POST /v1/brand/preview`: the draft as real mail draws it, the reply a customer gets and the mail to the owner, never kept. */
data class BrandPreview(val replyHtml: String, val replyText: String, val ownerHtml: String, val ownerText: String) {
  companion object {
    /** Read from the preview's answer; none for one missing a part. */
    fun read(bytes: ByteArray): BrandPreview? {
      val o = runCatching { KiffClient.json.parseToJsonElement(String(bytes, Charsets.UTF_8)) }.getOrNull() as? JsonObject ?: return null
      val reply = o["reply"] as? JsonObject ?: return null
      val owner = o["owner"] as? JsonObject ?: return null
      return BrandPreview(string(reply["html"]) ?: return null, string(reply["text"]) ?: return null,
        string(owner["html"]) ?: return null, string(owner["text"]) ?: return null)
    }
  }
}
