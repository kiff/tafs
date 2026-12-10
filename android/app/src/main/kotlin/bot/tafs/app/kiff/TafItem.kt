package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull

/**
 * A taf's item (contracts/taf-item.json, `served`): what a taf made and keeps up to date, as tafs cloud serves it to every app.
 * Android draws it with one generic card ([TafItemCard]) and decides nothing: every word and every value's `display` comes in
 * the viewer's language. `kind` and `look` are kept as read and never used to pick a drawing (the contract's "no kind switch";
 * `TafItemsTest` checks it on the sources). Read leniently, as the iPhone, Windows and Linux read it: what every card needs (its
 * id, title, state and source line) must be there; anything else that doesn't read is left out of the card, and a list it leaves
 * out is empty.
 */
data class TafItem(
  val id: String,
  val kind: String,
  val kindLabel: Said,
  val icon: String,
  val look: String?,
  val taf: String,
  val title: Said,
  val state: State,
  val sourceLine: String,
  val headline: Value? = null,
  val facts: List<Value> = emptyList(),
  val preview: Preview? = null,
  val steps: List<Step> = emptyList(),
  val stepsLine: String? = null,
  val links: List<Link> = emptyList(),
  val actions: List<Action> = emptyList(),
) {
  /**
   * A line and whose words it is: `taf` (the taf's own), `them` (someone else's, which the taf quoted) or `tafs` (tafs cloud's
   * own word).
   */
  data class Said(val text: String, val by: String = "taf") {
    /** Someone else's words the taf quoted: drawn as a quotation, never in a state's place. */
    val quoted: Boolean get() = by == "them"
  }

  /** An item's state, or a step's: its code, its label in the viewer's language, its tone, and a note. */
  data class State(val code: String, val label: String?, val tone: String, val note: Said? = null)

  /**
   * A labelled value: tafs cloud's `display` is drawn exactly as served, never formatted here. [card]: a fact tafs cloud marks for
   * the card (`card: true`); the opened item draws every fact.
   */
  data class Value(val label: Said, val display: String, val by: String? = null, val card: Boolean = false) {
    val quoted: Boolean get() = by == "them"
  }

  /** A step; [current]: the one tafs cloud marks as under way (`current: true`), named on the card beside `steps_line`. */
  data class Step(val text: String, val by: String, val state: State, val atDisplay: String? = null, val current: Boolean = false)

  data class Link(val text: String, val host: String, val url: String)

  /** A producer's action (a case's, a purchase's), from tafs cloud's own list. A taf's item never has one. */
  data class Action(val id: String, val label: String)

  /**
   * What an item shows under its facts: plain text, a small table, a picture the taf made, or a type this app doesn't know,
   * which is drawn as nothing.
   */
  sealed interface Preview {
    data class Text(val line: Said) : Preview
    data class Table(val columns: List<String>, val rows: List<List<String>>, val by: String) : Preview
    data class Picture(val src: String, val alt: String) : Preview

    /**
     * A product search's picks (`type: "products"`, the purchase companion's frame 2): the ranked picks by rank, then the late
     * finds, with how they were picked under them. Each price is the shop's `display` as served, never formatted here; no pick carries a buy action.
     */
    data class Products(val how: Said, val picks: List<Pick>) : Preview

    /**
     * One pick: [from] when the price is a lowest-of-several ("from €429"), [was] the shop's earlier price as the shop states it,
     * [late] when it arrived after the list was first served, [alt] the thumbnail's words.
     */
    data class Pick(
      val product: String,
      val rank: Int?,
      val title: Said,
      val price: String,
      val from: Boolean,
      val was: String?,
      val shop: String,
      val late: Boolean,
      val alt: String?,
    )
    data object Unknown : Preview
  }

  companion object {
    /** The icons the contract names (`icons`); any other is drawn as `item`, the generic card's fallback. */
    val icons: Set<String> = setOf(
      "item", "receipt", "cart", "plane", "train", "car", "bed", "calendar", "clock", "document", "signature", "person", "people",
      "chat", "mail", "phone", "ticket", "chart", "image", "money", "box", "truck", "pin", "star", "bell", "check", "flag", "tag",
      "link", "folder",
    )

    /** The tones the contract names (`tones`); any other is drawn as `neutral`. */
    val tones: Set<String> = setOf("done", "waiting_on_you", "in_progress", "failed", "neutral")

    /**
     * The action ids this app answers. None yet: a taf's item never carries one, and a producer's is answered on its own screen.
     * An id outside this list draws no button.
     */
    val knownActions: Set<String> = emptySet()

    fun drawnIcon(icon: String): String = if (icon in icons) icon else "item"
    fun drawnTone(tone: String): String = if (tone in tones) tone else "neutral"

    /**
     * The address a link opens, as it was checked: https, to exactly the host the item names (case aside), with no user info or
     * port. Anything else is null: drawn as text, never opened. What opens is this checked address, never the served string, so
     * the check and the launch read it the same way. A backslash, a space, a tab or a missing slash doesn't parse, or has no
     * host, so it never opens.
     */
    fun opened(link: Link): String? {
      val u = try { java.net.URI(link.url) } catch (e: java.net.URISyntaxException) { return null }
      if (!u.scheme.equals("https", ignoreCase = true) || u.isOpaque) return null
      if (u.port != -1 || u.rawUserInfo != null) return null
      val host = u.host?.takeIf { it.isNotEmpty() } ?: return null
      if (!host.equals(link.host, ignoreCase = true)) return null
      // The authority is the host alone (no user info, no port), so the address is rebuilt from the parsed parts: the checked
      // host, then the path, query and fragment as they parsed (already escaped, so never escaped again).
      return "https://" + host + u.rawPath.orEmpty() + (u.rawQuery?.let { "?$it" } ?: "") + (u.rawFragment?.let { "#$it" } ?: "")
    }

    /** Whether a link opens ([opened]). */
    fun opens(link: Link): Boolean = opened(link) != null

    /**
     * A served `facts` list, `preview` or `state` read on its own, for a case row tafs cloud serves in the item's shape (the case
     * card in Activity): what doesn't read is nothing, never a failed read of the list.
     */
    internal fun factsOf(e: JsonElement?): List<Value> = each(e, ::value)
    internal fun previewOf(e: JsonElement?): Preview? = (e as? JsonObject)?.let(::preview)?.takeIf { it != Preview.Unknown }
    internal fun stateOf(e: JsonElement?): State? = state(e)

    /** One item as tafs cloud serves it, or null when what every card needs isn't there: it's left out, never the page. */
    fun read(element: JsonElement?): TafItem? {
      val o = element as? JsonObject ?: return null
      val id = o.text("id")?.ifEmpty { null } ?: return null
      val title = said(o["title"]) ?: return null
      val state = state(o["state"]) ?: return null
      val sourceLine = (o["source"] as? JsonObject)?.text("line")?.ifEmpty { null } ?: return null
      return TafItem(
        id = id,
        kind = o.text("kind") ?: "",
        kindLabel = said(o["kind_label"]) ?: Said("", by = "tafs"),
        icon = o.text("icon") ?: "",
        look = o.text("look"),
        taf = o.text("taf") ?: "",
        title = title,
        state = state,
        sourceLine = sourceLine,
        headline = value(o["headline"]),
        facts = each(o["facts"], ::value),
        preview = (o["preview"] as? JsonObject)?.let(::preview),
        steps = each(o["steps"], ::step),
        stepsLine = o.text("steps_line"),
        links = each(o["links"], ::link),
        actions = each(o["actions"], ::action),
      )
    }

    private fun said(e: JsonElement?): Said? {
      val o = e as? JsonObject ?: return null
      val text = o.text("text")?.ifEmpty { null } ?: return null
      return Said(text, o.text("by") ?: "taf")
    }

    private fun state(e: JsonElement?): State? {
      val o = e as? JsonObject ?: return null
      val code = o.text("code")?.ifEmpty { null } ?: return null
      val tone = o.text("tone")?.ifEmpty { null } ?: return null
      return State(code, o.text("label"), tone, said(o["note"]))
    }

    private fun value(e: JsonElement?): Value? {
      val o = e as? JsonObject ?: return null
      val label = said(o["label"]) ?: return null
      val display = o.text("display") ?: return null
      return Value(label, display, o.text("by"), o.flag("card"))
    }

    private fun step(e: JsonElement?): Step? {
      val o = e as? JsonObject ?: return null
      val text = o.text("text") ?: return null
      val state = state(o["state"]) ?: return null
      return Step(text, o.text("by") ?: "taf", state, o.text("at_display"), o.flag("current"))
    }

    private fun link(e: JsonElement?): Link? {
      val o = e as? JsonObject ?: return null
      return Link(o.text("text") ?: return null, o.text("host") ?: return null, o.text("url") ?: return null)
    }

    private fun action(e: JsonElement?): Action? {
      val o = e as? JsonObject ?: return null
      return Action(o.text("id") ?: return null, o.text("label") ?: return null)
    }

    private fun preview(o: JsonObject): Preview {
      val by = o.text("by") ?: "taf"
      return when (o.text("type")) {
        "text" -> o.text("text")?.ifEmpty { null }?.let { Preview.Text(Said(it, by)) } ?: Preview.Unknown
        // A cell that isn't a string reads as empty, never a failed read.
        "table" -> Preview.Table(
          columns = (o["columns"] as? JsonArray).orEmpty().map { cell(it) },
          rows = (o["rows"] as? JsonArray).orEmpty().map { r -> (r as? JsonArray).orEmpty().map { cell(it) } },
          by = by,
        )
        "image", "chart" -> {
          val src = o.text("src")?.ifEmpty { null }
          val alt = o.text("alt")?.ifEmpty { null }
          if (src != null && alt != null) Preview.Picture(src, alt) else Preview.Unknown
        }
        // A pick that doesn't read is left out, never the list; a list with none that read is drawn as nothing. As the contract
        // orders them: the ranked picks by rank, then the late finds in the order served.
        // As the contract has it: `how` is required, at most 12 items, and a rank drawn once (a second with it is left out).
        "products" -> {
          val read = (o["items"] as? JsonArray).orEmpty().take(MOST_PRODUCTS).mapNotNull(::pick)
          val picks = read.filter { it.rank != null }.distinctBy { it.rank }.sortedBy { it.rank } + read.filter { it.rank == null }
          val how = said(o["how"])
          if (how != null && picks.isNotEmpty()) Preview.Products(how, picks) else Preview.Unknown
        }
        else -> Preview.Unknown
      }
    }

    /**
     * One pick, as contracts/taf-item.json allows it: a product, title, price and shop, and exactly one of a `rank` from 1 to 8
     * or `late: true`. Anything else is left out, as the other apps leave it out. The earlier price is kept only in the price's
     * own currency, as the shop's claim about this price.
     */
    /** At most this many products in a preview: 8 picks and the late finds after them (the contract's `maxItems`). */
    const val MOST_PRODUCTS = 12

    private fun pick(e: JsonElement?): Preview.Pick? {
      val o = e as? JsonObject ?: return null
      val product = o.text("product")?.ifEmpty { null } ?: return null
      val title = said(o["title"]) ?: return null
      val price = o["price"] as? JsonObject ?: return null
      val display = price.text("display")?.ifEmpty { null } ?: return null
      val currency = (price["value"] as? JsonObject)?.text("currency")?.ifEmpty { null } ?: return null
      val shop = o.text("shop_domain")?.ifEmpty { null } ?: return null
      val rank = (o["rank"] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
      val late = (o["late"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true
      if (o["rank"] != null && rank !in 1..8) return null
      if ((rank != null) == late) return null
      val was = (o["was"] as? JsonObject)?.takeIf { (it["value"] as? JsonObject)?.text("currency") == currency }?.text("display")?.ifEmpty { null }
      return Preview.Pick(
        product = product,
        rank = rank,
        title = title,
        price = display,
        from = (price["from"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true,
        was = was,
        shop = shop,
        late = late,
        alt = (o["thumb"] as? JsonObject)?.text("alt")?.ifEmpty { null },
      )
    }

    private fun cell(e: JsonElement): String = (e as? JsonPrimitive)?.takeIf { it.isString }?.content ?: ""

    /** A list's entries that read; one that doesn't is left out, never the list. */
    private fun <T> each(e: JsonElement?, read: (JsonElement?) -> T?): List<T> = (e as? JsonArray).orEmpty().mapNotNull(read)

    private fun JsonObject.text(name: String): String? = (this[name] as? JsonPrimitive)?.takeIf { it.isString }?.content

    /** A served mark: only a JSON `true` counts; absent, false or anything else is no mark. */
    private fun JsonObject.flag(name: String): Boolean = (this[name] as? JsonPrimitive)?.takeIf { !it.isString }?.content == "true"
  }
}

/**
 * One page of a taf's items, newest change first, and the cursor of the next page when there is one. An item that doesn't read
 * is left out, never the page.
 */
data class TafItemPage(val items: List<TafItem> = emptyList(), val next: String? = null) {
  /**
   * The items to draw once this page, the next, is read after [drawn]: those already drawn, then this page's others. Items come
   * newest change first, so one that changed between the reads can come back here though it's drawn: it's left out, as on the
   * other apps, so no id is drawn twice.
   */
  fun after(drawn: List<TafItem>): List<TafItem> {
    val ids = drawn.mapTo(HashSet()) { it.id }
    return drawn + items.filter { it.id !in ids }
  }

  companion object {
    fun read(element: JsonElement?): TafItemPage {
      val o = element as? JsonObject ?: return TafItemPage()
      val items = (o["items"] as? JsonArray).orEmpty().mapNotNull { TafItem.read(it) }
      val next = (o["next"] as? JsonPrimitive)?.takeIf { it.isString }?.content?.ifEmpty { null }
      return TafItemPage(items, next)
    }
  }
}

/**
 * What the generic card draws, in order, made from a served item and nothing else: the one place an item becomes the card's
 * parts. An item's kind and look are never read here, so two items that differ only there make the same card. An icon or tone the
 * contract doesn't name falls back, a preview of a type this app doesn't know is drawn as nothing, and an action id this app
 * doesn't answer draws no button.
 */
data class TafItemCard(
  val icon: String,
  val tone: String,
  val kindLabel: TafItem.Said,
  val title: TafItem.Said,
  val stateLabel: String?,
  val note: TafItem.Said?,
  val source: String,
  val headline: TafItem.Value?,
  val facts: List<TafItem.Value>,
  val preview: TafItem.Preview?,
  val steps: List<TafItem.Step>,
  val stepsLine: String?,
  /** The step tafs cloud marks as under way (`current`), named beside [stepsLine]; none when it marks none. */
  val currentStep: TafItem.Step?,
  /**
   * The facts the card shows: those tafs cloud marks `card`. While it marks none (before it serves the mark), every fact, as
   * before; the opened item draws [facts], every one.
   */
  val cardFacts: List<TafItem.Value>,
  val links: List<TafItem.Link>,
  val actions: List<TafItem.Action>,
) {
  companion object {
    fun of(item: TafItem) = TafItemCard(
      icon = TafItem.drawnIcon(item.icon),
      tone = TafItem.drawnTone(item.state.tone),
      kindLabel = item.kindLabel,
      title = item.title,
      stateLabel = item.state.label,
      note = item.state.note,
      source = item.sourceLine,
      headline = item.headline,
      facts = item.facts,
      preview = item.preview.takeIf { it != TafItem.Preview.Unknown },
      steps = item.steps,
      stepsLine = item.stepsLine,
      currentStep = item.steps.firstOrNull { it.current },
      cardFacts = item.facts.filter { it.card }.ifEmpty { item.facts },
      links = item.links,
      actions = item.actions.filter { it.id in TafItem.knownActions },
    )
  }
}
