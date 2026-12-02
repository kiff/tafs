package bot.tafs.app.kiff

import bot.tafs.app.model.Words
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.decodeFromString
import java.net.URLEncoder

@Serializable data class AlertChoice(val id: String, val title: String, val words: String = "", val enabled: Boolean = true)
@Serializable data class AlertTaf(val id: String, val name: String)
@Serializable data class AlertTafs(val title: String = "", val tafs: List<AlertTaf> = emptyList())
@Serializable data class PhoneAlerts(val enabled: Boolean = false, val sound: Boolean = true, val kinds: List<AlertChoice> = emptyList(), val answering: AlertTafs = AlertTafs())
@Serializable data class TimeZoneChoice(val id: String, val title: String)
@Serializable private data class TimeZoneChoices(val zones: List<TimeZoneChoice> = emptyList())

@Serializable data class ActivityChoice(val id: String, val title: String)
/**
 * A Card asked to take a currency it has no limit for (KIFF's `card_unit` exception), ready to draw: what it is, its history
 * of tries, Coach's way to change the Card, and Dismiss. Never approved once: only a changed Card lets those calls through.
 */
@Serializable data class CardUnitException(val id: String, val kind: String = "card_unit", val taf: String, val name: String, val title: String,
  val words: String, val history: String = "", @SerialName("action_title") val actionTitle: String, @SerialName("coach_text") val coachText: String,
  @SerialName("dismiss_title") val dismissTitle: String, @SerialName("can_approve_once") val canApproveOnce: Boolean = false)
@Serializable data class TafActivityEntry(val id: String, val at: String, val kind: String, val title: String, val detail: String,
  val time: String, @SerialName("amount_text") val amountText: String? = null, val call: ActivityCall,
  /** tafs cloud: KIFF says this done call moved money. Without it an amount moved nothing (an invoice written, a transfer asked). */
  @SerialName("money_moved") val moneyMoved: Boolean = false,
  /** What the owner can do about a call that wasn't done, as tafs cloud says it (kiff/tafs#476, gap 10). */
  val next: NextStep? = null,
  /** "Report this payment": only on a payment tafs cloud says this person may report (docs/record.md). */
  val report: ReportOffer? = null,
  /** When this payment was reported, as KIFF keeps it. */
  @SerialName("reported_at") val reportedAt: String? = null)
/**
 * A payment the person may report as one they didn't expect: tafs cloud decides who sees it (an owner or admin, a payment KIFF
 * signed, not reported yet); [traceId] is its receipt's, and [at] when it was made, the sheet's date.
 */
@Serializable data class ReportOffer(@SerialName("trace_id") val traceId: String, val at: String)
/**
 * The owner's next step for a call that wasn't done: [kind] is `reconnect` (the connection whose tools include [tool]), `ask_coach`
 * (Coach on the taf, [message] written in) or `try_later`; [words] are its button's, or its line's for a kind the app doesn't know.
 */
@Serializable data class NextStep(val kind: String, val words: String, val tool: String = "", val taf: String? = null, val message: String? = null)
@Serializable data class TafActivityGroup(val id: String, val title: String, val entries: List<TafActivityEntry> = emptyList())
@Serializable data class TafActivityPage(val entries: List<TafActivityEntry> = emptyList(), val groups: List<TafActivityGroup> = emptyList(),
  val filters: List<ActivityChoice> = emptyList(), val filter: String = "all", val revision: String = "", @SerialName("next_cursor") val nextCursor: String? = null,
  /** The taf's open currency requests, as of this page: drawn above its entries, ahead of what Home last said. */
  @SerialName("card_unit_exceptions") val cardUnitExceptions: List<CardUnitException> = emptyList(),
  /** Why no requests show, when KIFF's couldn't be read for this page; its history is still there. */
  @SerialName("card_unit_exceptions_notice") val cardUnitExceptionsNotice: String? = null,
  /** Under the last page, in tafs cloud's words: "Nothing older in this view". */
  @SerialName("end_words") val endWords: String? = null)
@Serializable data class TafRunsPage(val requests: List<WorkRequest> = emptyList(), @SerialName("next_cursor") val nextCursor: String? = null,
  val title: String = Words.Taf.itsWork, @SerialName("more_title") val moreTitle: String = Words.Taf.showAllRuns, @SerialName("end_words") val endWords: String? = null,
  /** On the first page: recent firings that started no run (a Run now whose check couldn't read among them), in tafs cloud's words. */
  val skipped: List<SkippedFiring> = emptyList())

@Serializable data class ConnectedAction(val name: String, val title: String, val limits: List<String> = emptyList(), val steps: List<Int> = emptyList(), @SerialName("step_words") val stepWords: String = "")
@Serializable data class ConnectedStats(val calls: Int = 0, val done: Int = 0, val held: Int = 0, val words: String = "", val complete: Boolean = false, @SerialName("activity_query") val activityQuery: String = "")
@Serializable data class ConnectedApp(val id: String, val name: String, val status: String, @SerialName("status_words") val statusWords: String = "", val reconnect: Boolean = false, @SerialName("action_count") val actionCount: Int = 0,
  @SerialName("action_words") val actionWords: String = "", val actions: List<ConnectedAction> = emptyList(), val steps: List<Int> = emptyList(),
  val running: Boolean = false, val stats: ConnectedStats = ConnectedStats(), @SerialName("workflow_steps") val workflowSteps: List<WorkflowStep> = emptyList(),
  /** With no saved workflow, what its own Workflow line says, once: "Ask Coach to set its workflow". */
  @SerialName("workflow_words") val workflowWords: String? = null,
  /** Who keeps its sign-in, in tafs cloud's one line (kiff/planque#87); none when the connection service doesn't say. */
  @SerialName("custody_words") val custodyWords: String? = null,
  /** Which vendor account it works in and in which mode, tafs cloud's one line from planque's words: "Demo Shop · Live". */
  @SerialName("account_words") val accountWords: String? = null,
  /** A browser connection's own sign-in to a site (kiff/planque#86): tafs cloud's title and line; none on any other connection. */
  @SerialName("site_sign_in") val siteSignIn: SiteSignIn? = null,
  /** A browser connection's way (`cloud` or `chrome`, from planque's grant) and its words; none on any other connection. */
  val way: String? = null,
  @SerialName("way_words") @Serializable(with = LenientWayLine::class) val wayWords: WayLine? = null,
  /** A `chrome` connection's paired Chrome, by the name planque keeps. */
  @SerialName("chrome_name") val chromeName: String? = null,
  /** A `cloud` connection's sites, each with its sign-in health in tafs cloud's words (docs/api.md, "Sign-in health"). */
  @Serializable(with = EachConnectedSite::class) val sites: List<ConnectedSite> = emptyList(),
  /**
   * No version of the taf uses this connection and nothing waits on it (docs/api.md, "A connection no version uses"): tafs cloud's
   * line, its Disconnect button and the confirmation's words. Only to someone who manages the taf; the app works out none of it.
   */
  @Serializable(with = LenientUnused::class) val unused: Unused? = null,
  /**
   * The taf uses this connection (docs/api.md, "The taf's setup"): tafs cloud's line saying what the plain Remove access stops,
   * shown in its confirmation. None when nothing stops, or when tafs cloud doesn't say; the app works out none of it.
   */
  @Serializable(with = LenientRemoval::class) val removal: Removal? = null)

/** What removing a connection the taf uses stops, in tafs cloud's words (the live version, a Card waiting on the owner). */
@Serializable data class Removal(val words: String = "")

/** tafs cloud's words for a connection no version uses: the line, the button ("Disconnect") and the confirmation it asks. */
@Serializable data class Unused(val words: String = "", val remove: String = "", val confirm: UnusedConfirm = UnusedConfirm())
@Serializable data class UnusedConfirm(val title: String = "", val body: String = "")
@Serializable data class SiteSignIn(val title: String, val words: String = "")

/** A way's title and one line, in tafs cloud's words: "Cloud browser", "Works while your computer is off." */
@Serializable data class WayLine(val title: String = "", val line: String = "")

/** One site of a cloud browser connection, and its sign-in health. */
@Serializable data class ConnectedSite(val site: String, val health: ConnectApps.SiteHealth? = null)

/**
 * How the taf browses (docs/api.md, "Coach's pick, and why"): the way, why Coach chose it, in tafs cloud's words, and the other
 * way's button, which asks Coach (`switch`). The app decides none of it.
 */
@Serializable data class Browsing(
  val way: String = "",
  @SerialName("way_words") @Serializable(with = LenientWayLine::class) val wayWords: WayLine? = null,
  val reason: String? = null,
  val why: String = "",
  @SerialName("chosen_by") val chosenBy: String? = null,
  @Serializable(with = LenientBrowsingSwitch::class) val switch: BrowsingSwitch? = null,
  @Serializable(with = LenientBrowsingRefused::class) val refused: BrowsingRefused? = null,
)

/**
 * A site refused this route's hosted browser (a captcha, a bot check, an access-denied or empty page): tafs cloud's line, drawn
 * as sent, and the sites, in the switch's place (docs/api.md, "A route a site refused has no switch"). Moving the taf to the
 * owner's Chrome would get past the site's answer, so a refused route never offers the switch.
 */
@Serializable data class BrowsingRefused(val words: String = "", val sites: List<String> = emptyList())

/** The other way's button: its word, and what's written in Coach for the owner to send ("Change File invoices to use my Chrome…"). */
@Serializable data class BrowsingSwitch(val words: SwitchWords = SwitchWords(), val ask: String = "")
@Serializable data class SwitchWords(val button: String = "")

/** Reads one value on its own: another shape, or one [keep] refuses, is none, and the rest of the setup still reads. */
open class LenientOne<T : Any>(private val item: kotlinx.serialization.KSerializer<T>, private val keep: (T) -> Boolean) :
  kotlinx.serialization.KSerializer<T?> {
  override val descriptor = kotlinx.serialization.json.JsonElement.serializer().descriptor
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): T? {
    val d = decoder as kotlinx.serialization.json.JsonDecoder
    val e = d.decodeJsonElement()
    return runCatching { d.json.decodeFromJsonElement(item, e) }.getOrNull()?.takeIf(keep)
  }
  override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: T?) {
    val j = encoder as kotlinx.serialization.json.JsonEncoder
    j.encodeJsonElement(if (value == null) kotlinx.serialization.json.JsonNull else j.json.encodeToJsonElement(item, value))
  }
}

/** Drawn only with every word tafs cloud sends for it: the app has none of its own for this. */
object LenientUnused : LenientOne<Unused>(Unused.serializer(), { it.words.isNotBlank() && it.remove.isNotBlank() && it.confirm.title.isNotBlank() })
object LenientRemoval : LenientOne<Removal>(Removal.serializer(), { it.words.isNotBlank() })
object LenientWayLine : LenientOne<WayLine>(WayLine.serializer(), { it.title.isNotBlank() })
object LenientBrowsingSwitch : LenientOne<BrowsingSwitch>(BrowsingSwitch.serializer(), { it.words.button.isNotBlank() && it.ask.isNotBlank() })
/**
 * Drawn only with tafs cloud's line. The sites are read one by one: one that isn't text, or is blank, is left out, and the line
 * still shows; each is shown without direction marks.
 */
object LenientBrowsingRefused : LenientOne<BrowsingRefused>(BrowsingRefused.serializer(), { it.words.isNotBlank() }) {
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): BrowsingRefused? {
    val o = (decoder as kotlinx.serialization.json.JsonDecoder).decodeJsonElement() as? kotlinx.serialization.json.JsonObject ?: return null
    fun text(e: kotlinx.serialization.json.JsonElement?) = (e as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content
    val words = text(o["words"])?.takeIf { it.isNotBlank() } ?: return null
    val sites = (o["sites"] as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull { text(it)?.let(KiffMapping::visible)?.trim()?.ifEmpty { null } }
    return BrowsingRefused(words, sites)
  }
}

/**
 * Nothing to draw without the way's title: then the taf's browsing isn't shown. A `refused` in any shape but null means the
 * route was refused: no switch, even one sent beside it, and even when the refusal has no words to draw.
 */
object LenientBrowsing : LenientOne<Browsing>(Browsing.serializer(), { it.wayWords != null }) {
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): Browsing? {
    val d = decoder as kotlinx.serialization.json.JsonDecoder
    val e = d.decodeJsonElement()
    val read = runCatching { d.json.decodeFromJsonElement(Browsing.serializer(), e) }.getOrNull()?.takeIf { it.wayWords != null }
      ?: return null
    val refused = (e as? kotlinx.serialization.json.JsonObject)?.get("refused")
    return if (refused != null && refused !is kotlinx.serialization.json.JsonNull) read.copy(switch = null) else read
  }
}

/** Each site read on its own: one without its name is left out; a health without its line is none, and the site still shows. */
internal object EachConnectedSite : EachReadable<ConnectedSite>(ConnectedSite.serializer()) {
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): List<ConnectedSite> =
    super.deserialize(decoder).filter { it.site.isNotBlank() }.map { s -> s.health?.takeIf { it.words.line.isBlank() }?.let { s.copy(health = null) } ?: s }
}
@Serializable data class WorkflowStep(val number: Int, val label: String, val words: String, val app: String? = null, val grant: String? = null, val running: Boolean = false)
@Serializable data class WorkflowView(val title: String = Words.Taf.Workflow.title, val summary: String = "", val steps: List<WorkflowStep> = emptyList(),
  @SerialName("running_step") val runningStep: Int? = null)
@Serializable data class MemorySummary(val count: Int = 0, val title: String = "", val latest: String? = null)
@Serializable data class VersionSummary(val title: String = Words.Version.changesRow, val summary: String = "", val live: Int? = null, val earlier: Int = 0)
@Serializable data class TafSetup(val connections: List<ConnectedApp> = emptyList(), val workflow: WorkflowView = WorkflowView(),
  val memory: MemorySummary = MemorySummary(), val versions: VersionSummary = VersionSummary(), @SerialName("connections_error") val connectionsError: String? = null,
  @SerialName("card_unit_exceptions") val cardUnitExceptions: List<CardUnitException> = emptyList(),
  /** The taf's own Connect again, when tafs cloud says a connection's sign-in expired (docs/api.md): the connection it names, in its words. */
  @SerialName("connect_again") @Serializable(with = LenientConnectAgain::class) val connectAgain: ConnectAgain? = null,
  /** Read after a fresh sign-in (`?connected_again=`): which account it went to and which tafs use it now, in tafs cloud's words. */
  @SerialName("connected_again") @Serializable(with = LenientConnectedAgain::class) val connectedAgain: ConnectedAgain? = null,
  /** How the taf uses websites, when it has a browser connection: the way, Coach's reason, and the other way's button. */
  @Serializable(with = LenientBrowsing::class) val browsing: Browsing? = null)

/** After a fresh sign-in, tafs cloud's words naming the account it went to and the tafs that use it now. */
@Serializable data class ConnectedAgain(val grant: String = "", val words: String = "")

/** Read leniently: another shape is none, and the app keeps the done words. */
object LenientConnectedAgain : kotlinx.serialization.KSerializer<ConnectedAgain?> {
  override val descriptor = kotlinx.serialization.json.JsonElement.serializer().descriptor
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): ConnectedAgain? {
    val d = decoder as kotlinx.serialization.json.JsonDecoder
    val e = d.decodeJsonElement()
    return runCatching { d.json.decodeFromJsonElement(ConnectedAgain.serializer(), e) }.getOrNull()?.takeIf { it.grant.isNotBlank() && it.words.isNotBlank() }
  }
  override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: ConnectedAgain?) {
    val j = encoder as kotlinx.serialization.json.JsonEncoder
    j.encodeJsonElement(if (value == null) kotlinx.serialization.json.JsonNull else j.json.encodeToJsonElement(ConnectedAgain.serializer(), value))
  }
}

/**
 * A taf's own Connect again, as tafs cloud sends it: the connection ([grant]) to sign in again, the app's name, the button's
 * [title], the line above it, and what's said once planque says it's connected again ([doneWords]).
 */
@Serializable data class ConnectAgain(val grant: String = "", val app: String = "", val title: String = "", val words: String = "",
  @SerialName("done_words") val doneWords: String = "",
  /** planque can't sign it in again on the same account: a new sign-in (`connect-fresh`), never a reconnect first. */
  val fresh: Boolean = false)

/** Read leniently: a shape this build doesn't know is no Connect again, never a Setup page that can't be read. */
object LenientConnectAgain : kotlinx.serialization.KSerializer<ConnectAgain?> {
  override val descriptor = kotlinx.serialization.json.JsonElement.serializer().descriptor
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): ConnectAgain? {
    val d = decoder as kotlinx.serialization.json.JsonDecoder
    val e = d.decodeJsonElement()
    return runCatching { d.json.decodeFromJsonElement(ConnectAgain.serializer(), e) }.getOrNull()
      ?.takeIf { it.grant.isNotBlank() && it.title.isNotBlank() }
  }
  override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: ConnectAgain?) {
    val j = encoder as kotlinx.serialization.json.JsonEncoder
    j.encodeJsonElement(if (value == null) kotlinx.serialization.json.JsonNull else j.json.encodeToJsonElement(ConnectAgain.serializer(), value))
  }
}

data class Representation<T>(val value: T?, val etag: String?)
private fun encoded(value: String) = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

suspend fun TafsCloud.activityPage(id: String, filter: String, cursor: String? = null, etag: String? = null, selection: String = ""): Representation<TafActivityPage> {
  val query = "filter=${encoded(filter)}" + (if (selection.isBlank()) "" else "&$selection") + (cursor?.let { "&cursor=${encoded(it)}" } ?: "")
  val res = representation("/v1/tafs/${encoded(id)}/activity?$query", etag)
  return Representation(if (res.status == 304) null else KiffClient.json.decodeFromString<TafActivityPage>(String(res.body)), res.headers["etag"] ?: etag)
}
suspend fun TafsCloud.runsPage(id: String, cursor: String? = null, etag: String? = null, limit: Int = 20): Representation<TafRunsPage> {
  val res = representation("/v1/tafs/${encoded(id)}/work/runs?limit=$limit" + (cursor?.let { "&cursor=${encoded(it)}" } ?: ""), etag)
  return Representation(if (res.status == 304) null else KiffClient.json.decodeFromString<TafRunsPage>(String(res.body)), res.headers["etag"] ?: etag)
}
/**
 * Asked at the tap on a connection's Disconnect when tafs cloud offered it as unused (`POST /v1/tafs/{id}/connections/{grant}/disconnect-check`,
 * with this phone's signed grants read): it disconnects nothing. A 409 `in_use` comes back as a [CloudError] with tafs cloud's words.
 */
suspend fun TafsCloud.disconnectCheck(id: String, grant: String, proof: String?) {
  send("POST", "/v1/tafs/${encoded(id)}/connections/${encoded(grant)}/disconnect-check", "{}".toByteArray(),
    extra = proof?.let { mapOf("Planque-Device-Signature" to it) } ?: emptyMap())
}
/** [connectedAgain]: the grant a fresh sign-in just brought back, so the page says which account it's on now. */
suspend fun TafsCloud.setupView(id: String, proof: String?, connectedAgain: String? = null): TafSetup = KiffClient.json.decodeFromString(String(representation(
  "/v1/tafs/${encoded(id)}/setup" + (connectedAgain?.let { "?connected_again=${encoded(it)}" } ?: ""),
  extra = proof?.let { mapOf("Planque-Device-Signature" to it) } ?: emptyMap()).body))
suspend fun TafsCloud.phoneAlerts(token: String): PhoneAlerts = KiffClient.json.decodeFromString(String(representation("/v1/push", extra = mapOf("Tafs-Device-Token" to token)).body))
suspend fun TafsCloud.timeZones(query: String): List<TimeZoneChoice> = KiffClient.json.decodeFromString<TimeZoneChoices>(String(representation("/v1/time-zones?q=${encoded(query)}").body)).zones
