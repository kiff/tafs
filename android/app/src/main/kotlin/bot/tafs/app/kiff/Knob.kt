package bot.tafs.app.kiff

import bot.tafs.app.model.Knob
import bot.tafs.app.model.KnobRim
import bot.tafs.app.model.KnobRing
import bot.tafs.app.model.Words
import bot.tafs.app.model.KnobStop
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/**
 * A taf's dial as tafs cloud sends it (`GET /v1/tafs/{id}/knob`, the knob API): When · What · Where around its Why. Every label,
 * line and word is tafs cloud's; the app draws them and composes none.
 */
@Serializable
data class KnobWire(
  /** The live version. */
  val version: Int? = null,
  /** The version this dial shows, when it's a change waiting to go live (`?version=N`). */
  val shown: Int? = null,
  /** The rings, inner to outer, with their names: When (`wakes`), What (`what`), Where (`results`). */
  val rings: List<RingName> = emptyList(),
  /** The face's word when nothing is chosen: the taf's purpose, as Coach wrote it. */
  val why: String? = null,
  val does: Does = Does(),
  val wakes: List<Item> = emptyList(),
  /** The recipe, its steps in order. */
  val what: List<Item> = emptyList(),
  val results: List<Item> = emptyList(),
  /** The connections the stops come from, in order, for "Showing ▾". */
  val connections: List<Connection> = emptyList(),
  val rim: Rim = Rim(),
  /** The newest dial change waiting to go live, or null. */
  val draft: Draft? = null,
  /** The change Make it live switches to, and how many stops it changes from the live dial; null, nothing waits. */
  val pending: Pending? = null,
  /** Whether ⏻ applies: false for a taf that works from its chat, which has no schedule to pause. */
  @SerialName("can_pause") val canPause: Boolean = true,
  /** Pause every start's ⓘ sheet, only where Pause applies, as served: read apart ([pauseSheetShown]). */
  @SerialName("pause_sheet") val pauseSheet: kotlinx.serialization.json.JsonElement? = null,
  /** The shown version's rings as `PUT` takes them. */
  val setting: JsonObject? = null,
) {
  @Serializable
  data class RingName(val key: String, val name: String)

  @Serializable
  data class Does(val label: String = "", val line: String = "")

  @Serializable
  data class Connection(val grant: String, val name: String = "")

  @Serializable
  data class Pending(val version: Int, val changes: Int = 1)

  /** One stop: a trigger on When, a step on What, a place on Where. */
  @Serializable
  data class Item(
    val id: String = "",
    /** When: door, schedule, run_now, app_event, follow_up… */
    val kind: String? = null,
    val place: String? = null,
    /** A step's number on What. */
    val step: Int? = null,
    val label: String = "",
    val words: String = "",
    /** Whether it's on; a stop that doesn't say is on. */
    val on: Boolean = true,
    /** The face's big word when it's chosen ("Open"), when tafs cloud sends one. */
    val state: String? = null,
    /** What pressing the face (OK) does, said under it, when tafs cloud sends it; none, OK does nothing. */
    val tap: String? = null,
    val expires: String? = null,
    /** A door's id: OK opens or closes it through the doors API. */
    val door: String? = null,
    /** A follow-up the taf set itself, by its id: OK removes it. */
    @SerialName("follow_up") val followUp: String? = null,
    /** The connection a connected app's stop comes from; none on the taf's own. */
    val grant: String? = null,
    /** Its one choice for − and +, when it has one. */
    val size: Size? = null,
    /** What OK (pressing the face) does on it: door, run, remove_follow_up or coach; none, nothing. */
    val ok: String? = null,
    /** A door stop's look: open, closed, resting or knock. */
    val look: String? = null,
    /** An app's event on When: whether the owner approved its filters at planque, and what approving signs. */
    val approval: Approval? = null,
    /** A trigger's form exactly as `PUT …/knob` takes it in `setting.wakes`: Stop takes it out. */
    val trigger: kotlinx.serialization.json.JsonElement? = null,
  )

  /**
   * An `app_event` stop's approval, as tafs cloud sends it: `needed` until planque's subscription for exactly these filters is
   * recorded, then `approved` with it. The phone subscribes [config] as it is and tells tafs cloud planque's id.
   */
  @Serializable
  data class Approval(
    val state: String = "",
    val grant: String = "",
    val event: String = "",
    val config: JsonObject = JsonObject(emptyMap()),
    val subscription: String? = null,
  ) {
    val needed: Boolean get() = state == "needed"
  }

  /** A stop's one choice: its name, the value now, and each value's whole `PUT` body. */
  @Serializable
  data class Size(val label: String = "", val index: Int = 0, val choices: List<Choice> = emptyList()) {
    @Serializable
    data class Choice(val label: String = "", val setting: JsonObject)

    val now: Choice? get() = choices.getOrNull(index)

    /** The choice one step lower or higher, or null at the end. */
    fun step(by: Int): Choice? = choices.getOrNull(index + by)
  }

  @Serializable
  data class Rim(
    val done: Int = 0,
    val working: Int = 0,
    val retrying: Int = 0,
    @SerialName("needs_you") val needsYou: Int = 0,
    val line: String? = null,
  )

  /** The newest dial version made after the live one, waiting to go live: its words by ring, and by connection for Coach's card. */
  @Serializable
  data class Draft(
    val version: Int,
    val words: List<String> = emptyList(),
    val wakes: List<String> = emptyList(),
    val what: List<String> = emptyList(),
    @SerialName("when") val whenLines: List<String> = emptyList(),
    val results: List<String> = emptyList(),
    val groups: List<Group> = emptyList(),
  ) {
    /** Every line, ring by ring. */
    val lines: List<String> get() = (wakes + what + results).ifEmpty { wakes + whenLines + results }.ifEmpty { words }
  }

  /** One connection's lines in a draft, or This taf's (no grant). */
  @Serializable
  data class Group(
    val grant: String? = null,
    val name: String = "",
    val wakes: List<String> = emptyList(),
    val what: List<String> = emptyList(),
    val results: List<String> = emptyList(),
  )

  /** What `PUT` answers: the taf's next version, and its words. Nothing runs from it until it's live. */
  @Serializable
  data class Change(val version: Int, val words: List<String> = emptyList())

  /** All of a ring's stops, by its key. */
  fun items(key: String): List<Item> = when (key) {
    "wakes" -> wakes
    "what" -> what
    "results" -> results
    else -> emptyList()
  }

  /** A stop by its id, on any ring. */
  fun item(id: String): Item? = (wakes + what + results).firstOrNull { it.id == id }

  /**
   * The dial's model, inner ring to outer: When, What, Where, as [rings] names them. [showing] keeps one connection's stops (its
   * grant), the taf's own ([THIS_TAF]), or all of them (null).
   */
  fun knob(showing: String? = null): Knob {
    val names = rings.ifEmpty { listOf(RingName("wakes", Words.Knob.Ring.`when`), RingName("what", Words.Knob.Ring.what), RingName("results", Words.Knob.Ring.where)) }
    fun keep(i: Item) = when (showing) {
      null -> true
      THIS_TAF -> i.grant == null
      else -> i.grant == showing
    }
    return Knob(
      does = why ?: does.label,
      overview = does.line,
      rings = names.mapNotNull { r ->
        val kind = when (r.key) {
          "wakes" -> KnobRing.Kind.WakesIt
          "what" -> KnobRing.Kind.What
          "results" -> KnobRing.Kind.ResultsGo
          else -> return@mapNotNull null
        }
        KnobRing(kind, items(r.key).filter(::keep).map(::stop), r.name)
      },
      rim = KnobRim(rim.done, rim.working, rim.retrying, rim.needsYou),
      summary = rim.line,
    )
  }

  // A recipe step reads "1 · Check"; anything else, its label as tafs cloud wrote it.
  private fun stop(i: Item) = KnobStop(i.id, i.step?.let { "$it · ${i.label}" } ?: i.label, i.on, i.state, i.tap, i.words, i.size?.now?.label, i.look)

  companion object {
    /** "Showing ▾"'s choice for the taf's own stops, the ones with no connection. */
    const val THIS_TAF = "this-taf"
  }
}

/** Connect apps (`GET /v1/connect/apps`, the knob API): the catalog first, then KIFF's own apps for Google, Microsoft and Slack. */
@Serializable
data class ConnectApps(
  val apps: List<App> = emptyList(),
  /** Coach can draft a vendor that isn't listed. */
  @SerialName("by_key") val byKey: Boolean = false,
  /** The managed provider this page came from, sent back with the next page's request. */
  val provider: String? = null,
  /** The next page's cursor; none on the last page. */
  @SerialName("next_cursor") val nextCursor: String? = null,
  /**
   * The tafs removed since, as tafs cloud names them from KIFF's archived agents, newest first: a grant whose `request.agent` is one
   * is from a removed taf. Only for someone who manages Cards; empty otherwise, or from a tafs cloud without it.
   */
  @SerialName("removed_tafs") val removedTafs: List<RemovedTaf> = emptyList(),
  /**
   * tafs cloud's line when it couldn't read the removed tafs (`removed_tafs_unread`), in the person's language: none are offered to
   * clear then, and this says why, as sent (docs/api.md). Read leniently, so one that isn't text never fails the page; see
   * [removedTafsNote].
   */
  @SerialName("removed_tafs_note") val removedTafsNoteRead: kotlinx.serialization.json.JsonElement? = null,
  /**
   * How a taf uses websites, both ways at the account level (docs/api.md, "The two ways"), with or without a browser
   * connection: `cloud` and `chrome`, each in tafs cloud's words. Read one at a time; one without its title is left out.
   */
  @Serializable(with = EachWay::class) val ways: List<Way> = emptyList(),
  /** Each cloud connection's saved sign-in, per site, with its health in tafs cloud's words (docs/api.md, "Sign-in health"). */
  @SerialName("saved_sign_ins") @Serializable(with = EachSavedSignIn::class) val savedSignIns: List<SavedSignIn> = emptyList(),
) {
  /** tafs cloud's line for an unread list of removed tafs, trimmed: null when absent, blank or not text. */
  val removedTafsNote: String? get() = (removedTafsNoteRead as? kotlinx.serialization.json.JsonPrimitive)
    ?.takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() }

  /** A cloud connection's saved sign-in on one site: the tafs that use it, its health, and the action that signs in again. */
  @Serializable
  data class SavedSignIn(
    val grant: String,
    val site: String,
    @SerialName("used_by") val usedBy: List<String> = emptyList(),
    /** The tafs that use it, joined in tafs cloud's words ("used by Month end and Payroll"); none when no taf uses it. */
    @SerialName("used_by_words") val usedByWords: String? = null,
    val health: SiteHealth,
    @SerialName("sign_in") val signIn: SiteSignIn? = null,
  )

  /** A site's sign-in health, as tafs cloud decides it from planque's check: its state and its words. */
  @Serializable
  data class SiteHealth(
    val state: String,
    @SerialName("checked_at") val checkedAt: String? = null,
    @SerialName("needs_you_by") val needsYouBy: String? = null,
    val words: HealthWords,
  ) {
    /** Needs the owner (ends soon, or stopped working): its line in amber, and Sign in again offered. */
    val needsYou: Boolean get() = state == "needs_you_soon" || state == "stopped"
  }

  @Serializable
  data class HealthWords(val line: String, val why: String = "")

  /**
   * One way a taf uses websites, in tafs cloud's words: its title, its line, two facts and its state on this account. `cloud`'s
   * [available] says whether the hosted browser is offered on the account (false: [WayWords.reason] says why, in Connect's place);
   * `chrome`'s [paired] whether a Chrome is paired (false: the card opens Account › Chrome). Null when tafs cloud didn't say.
   */
  @Serializable
  data class Way(val way: String, val words: WayWords, val available: Boolean? = null, val paired: Boolean? = null) {
    /** The cloud browser isn't offered on this account: tafs cloud's reason, drawn where Connect would be. */
    val notOffered: String? get() = words.reason?.trim()?.takeIf { way == "cloud" && available == false && it.isNotEmpty() }
    /** No Chrome is paired yet: the card leads to pairing one. */
    val unpairedChrome: Boolean get() = way == "chrome" && paired == false
  }

  @Serializable
  data class WayWords(
    val title: String,
    val line: String = "",
    val facts: List<String> = emptyList(),
    val status: String? = null,
    /** Why a way isn't offered on this account, in the person's language ("Not offered on this account yet"). */
    val reason: String? = null,
  )

  /** One route to an app (docs/api.md, "One row per app"): our own registered app (`own`) or the managed sign-in (`managed`). */
  @Serializable
  data class Route(
    val entry: String,
    val kind: String = "",
    val how: String = "oauth",
    val state: String = "available",
    val name: String = "",
    val subtitle: String? = null,
    val words: String? = null,
    val grant: String? = null,
    val login: Boolean = false,
    /** Who keeps this route's sign-in or key, by name (tafs cloud's `holder`: "tafs", or the provider); null when nobody is named. */
    val holder: String? = null,
    /** That, in the person's words ("tafs keeps it encrypted", "Composio holds it"), drawn as sent; null draws nothing. */
    @SerialName("holder_words") val holderWords: String? = null,
  )

  /**
   * One of an app's connections under the taf it's for (tafs cloud's `connections`, docs/api.md › Connect apps): the grant Remove
   * access removes, the taf, the account it works in, the route it was made on with who keeps its sign-in or key, its health in
   * planque's words, and the day it was asked for. Read whole or left out, never guessed at.
   */
  @Serializable
  data class Connection(
    val grant: String,
    val taf: ConnectionTaf,
    val account: String? = null,
    val route: ConnectionRoute,
    val health: ConnectionHealth,
    val since: String? = null,
  )

  @Serializable
  data class ConnectionTaf(val id: String, val name: String)

  @Serializable
  data class ConnectionRoute(
    val entry: String,
    val how: String = "oauth",
    val holder: String? = null,
    @SerialName("holder_words") val holderWords: String? = null,
  )

  @Serializable
  data class ConnectionHealth(val status: String, val words: String? = null)

  @Serializable
  data class RemovedTaf(
    val agent: String,
    @SerialName("removed_at") val removedAt: String? = null,
    /**
     * Its live connections, each with the live tafs whose Card in force still uses one of its actions, which Clear keeps. Only with
     * this phone's signed grants read, and only when tafs cloud could read planque and KIFF's Cards: null means no Clear.
     */
    val grants: List<RemovedGrant>? = null,
  )

  @Serializable
  data class RemovedGrant(val grant: String, @SerialName("used_by") val usedBy: List<UsedBy> = emptyList())

  @Serializable
  data class UsedBy(val taf: String = "", val name: String = "")

  /** A connection made under a taf that doesn't use the app: its grant, and that taf by tafs cloud's id and name. */
  @Serializable
  data class Misplaced(val grant: String = "", val taf: String = "", val name: String = "")

  @Serializable
  data class App(
    val entry: String,
    val vendor: String = "",
    val title: String = "",
    /** The app's name for people ("Qonto", "Gmail"), tafs cloud's; null from a tafs cloud before it. */
    val name: String? = null,
    /** What this entry of the app is, drawn under its name ("Invoicing: reads, and invoice drafts from quotes"). */
    val subtitle: String? = null,
    val icon: String? = null,
    /** The app's logo, a path on tafs cloud (`/v1/logos/{key}`), never a URL: loaded from tafs cloud alone. */
    val logo: String? = null,
    /** oauth or key. */
    val how: String = "oauth",
    /**
     * tafs cloud's mark that the app's key goes with the owner's own login at the vendor, an email (Zendesk's): Connect asks for it
     * and starts the connection with it. Its format is tafs cloud's to check (`400 login_invalid`).
     */
    val login: Boolean = false,
    /** connected, available, needs_reconnect or needs_setup. */
    val state: String = "available",
    /** For `needs_setup`: tafs cloud's line in place of Connect. */
    val words: String? = null,
    val grant: String? = null,
    /** How it connects, `sign_in` or `key`, as tafs cloud names it; it wins over [how] when sent. */
    val method: String? = null,
    /** The row's second line, in tafs cloud's words ("Sign in · Connected · Used by Refunds"): drawn as sent when present. */
    val line: String? = null,
    /** Whose it is (the person's own, or the account's), in tafs cloud's words, drawn as sent. */
    val whose: String? = null,
    /** The tafs that use it, as tafs cloud reads them; null from a tafs cloud that sends none, and this phone reads them itself. */
    @SerialName("used_by") val usedBy: List<UsedBy>? = null,
    /**
     * Who uses one of the account's own, on its own, in tafs cloud's words ("Used by Rae", "Not used by any taf"): the row's grey
     * line, beside its status. Null when tafs cloud couldn't read it, or from a tafs cloud before it, and then [line] is drawn.
     */
    @SerialName("used_by_words") val usedByWords: String? = null,
    /**
     * The tafs that need it, as tafs cloud decides (their recipe, or their Card): "Which taf?" lists only these, and with none the
     * row offers Ask Coach. Null from a tafs cloud before it, and then every taf the person manages is asked.
     */
    @SerialName("needed_by") val neededBy: List<UsedBy>? = null,
    /** Its live connections held by a taf that doesn't need it (only with this phone's signed read): each can be withdrawn. */
    val misplaced: List<Misplaced> = emptyList(),
    /**
     * The app's key, one row per app (docs/api.md, "One row per app"): tafs cloud merges an app's routes into one row, whose other
     * fields are the chosen route's. Null from a tafs cloud before it, and then the row is its [entry].
     */
    val app: String? = null,
    /** The chosen route's entry, the one Connect starts. */
    val route: String? = null,
    /** Every route to the app, the chosen one first, each with its grant when it has one. */
    val routes: List<Route> = emptyList(),
    /**
     * Its connections under the tafs they're for, read with the phone's signed proof (tafs cloud's `connections`). Null when tafs
     * cloud didn't send them (no proof, or someone who doesn't manage Cards): not read, never "none". Each read on its own.
     */
    @Serializable(with = EachConnection::class) val connections: List<Connection>? = null,
  ) {
    /** What makes a row one: the app's key, else its entry. */
    val key: String get() = app?.takeIf { it.isNotBlank() } ?: entry
    /** The entries of all its routes, its own first. */
    val entries: Set<String> get() = setOf(entry) + routes.map { it.entry }.filter { it.isNotBlank() }
    /** Every route's grant, so a connection made through the route not chosen can still be ended. */
    val grants: Set<String> get() = (listOfNotNull(grant) + routes.mapNotNull { it.grant }).filter { it.isNotBlank() }.toSet()
    /** The account's own: connected, signed in, or to sign in again. Listed under Yours; the rest under Discover. */
    val yours: Boolean get() = connected || needsReconnect || signedIn
    /** Connects with a key the person pastes, rather than a sign-in page. */
    val byKey: Boolean get() = (method ?: how) == "key"
    val connected: Boolean get() = state == "connected"
    /** Not set up for anyone to connect yet (kiff/planque#87): no Connect, only tafs cloud's words. */
    val needsSetup: Boolean get() = state == "needs_setup"
    val needsReconnect: Boolean get() = state == "needs_reconnect"
    /** Signed in at the app, its actions still to choose with Coach (`signed_in`, or `listed` as planque names it). */
    val signedIn: Boolean get() = state == "signed_in" || state == "listed"
  }
}

/**
 * What starting a connection answers: its grant, and whether the vendor takes a key. Then the approval as for any grant: KIFF's
 * words, the signature, and only then planque's sign-in page.
 */
@Serializable
data class ConnectStart(
  /** planque's grant: its view as an object, or its id. */
  @SerialName("grant") val grantValue: kotlinx.serialization.json.JsonElement,
  @SerialName("needs_key") val needsKey: Boolean = false,
) {
  /** The grant's id, from either form. */
  val grant: String
    get() = (grantValue as? kotlinx.serialization.json.JsonObject)?.get("id")?.let { (it as? kotlinx.serialization.json.JsonPrimitive)?.content }
      ?: (grantValue as? kotlinx.serialization.json.JsonPrimitive)?.content ?: ""
}

/**
 * The list after a further page: one row per app (docs/api.md, "One row per app"), as the iPhone's `ConnectApps.merged`. planque
 * lists its reviewed routes on every page, so a later page can bring an app again, by another route only. A connection already
 * made keeps its row: the earlier row stays when it's the person's own ([ConnectApps.App.yours]) and the later one isn't, else the
 * later read takes the spot. Either way the row keeps every route both pages listed, so each connection stays reachable
 * ([ConnectApps.App.grants]). Apps new to the list go under it.
 */
fun mergedConnectApps(shown: List<ConnectApps.App>, page: List<ConnectApps.App>): List<ConnectApps.App> {
  fun routesOf(a: ConnectApps.App) = a.routes.ifEmpty { listOf(ConnectApps.Route(entry = a.entry, state = a.state, grant = a.grant)) }
  val rows = shown.toMutableList()
  for (app in page) {
    val at = rows.indexOfFirst { it.key == app.key }
    if (at < 0) { rows += app; continue }
    val earlier = rows[at]
    val keepEarlier = earlier.yours && !app.yours
    val row = if (keepEarlier) earlier else app
    val other = if (keepEarlier) app else earlier
    val seen = routesOf(row).map { it.entry }.toMutableSet()
    rows[at] = row.copy(routes = routesOf(row) + routesOf(other).filter { seen.add(it.entry) })
  }
  return rows
}

/** What a Connect apps row reads as: tafs cloud's `name`, else its `title` (a tafs cloud before `name`). */
val ConnectApps.App.displayName: String get() = name?.takeIf { it.isNotBlank() } ?: title

/** An app's connections, each read on its own: one that can't be read is left out, never the app; none sent stays null (not read). */
internal object EachConnection : EachReadable<ConnectApps.Connection>(ConnectApps.Connection.serializer())

/** The ways, each read on its own: one that can't be read, or has no title, is left out, never the list. */
internal object EachWay : EachReadable<ConnectApps.Way>(ConnectApps.Way.serializer()) {
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): List<ConnectApps.Way> =
    super.deserialize(decoder).filter { it.words.title.isNotBlank() }
}

/** Saved sign-ins, each read on its own: one without its line is left out, never the list. */
internal object EachSavedSignIn : EachReadable<ConnectApps.SavedSignIn>(ConnectApps.SavedSignIn.serializer()) {
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): List<ConnectApps.SavedSignIn> =
    super.deserialize(decoder).filter { it.grant.isNotBlank() && it.site.isNotBlank() && it.health.words.line.isNotBlank() }
}

/** Pause every start's ⓘ sheet, only when tafs cloud serves it whole. */
val KnobWire.pauseSheetShown: SettingSheet? get() = SettingSheet.read(pauseSheet)
