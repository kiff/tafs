package bot.tafs.app.kiff

import bot.tafs.app.model.InstantAsString
import bot.tafs.app.model.RecordAnswer
import bot.tafs.app.model.RecordReceipt
import java.time.Instant
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

// What tafs cloud and KIFF send, as the phone reads it. Anything the app doesn't use is left out, and
// anything it doesn't know yet is ignored.

// MARK: tafs cloud's home list

/** An amount and what KIFF says it means ("EUR", 2); no unit for a bare number. */
@Serializable
data class HomeAmount(val minor: Long, val unit: String? = null, val scale: Int = 0)

@Serializable
data class HomeRule(
  val action: String,
  val label: String,
  val outside: String = "hold",
  @SerialName("per_action") val perAction: HomeAmount? = null,
  @SerialName("per_window") val perWindow: HomeAmount? = null,
  @SerialName("count_per_window") val countPerWindow: Int? = null,
  val window: String = "day",
  /** Of perWindow, the extra room KIFF says is active, the Card's own limit, and when the room ends. */
  @SerialName("extra_room") val extraRoom: HomeAmount? = null,
  @SerialName("base_limit") val baseLimit: HomeAmount? = null,
  @SerialName("room_window_end") @Serializable(with = InstantAsString::class) val roomWindowEnd: Instant? = null,
)

/** A Card's total for its window and what it has used; no use when KIFF couldn't read it. */
@Serializable
data class HomeTotal<V>(
  val limit: V,
  val used: V? = null,
  /** What's left of [limit] this window, as KIFF says it (never below zero); absent where use wasn't read. Never limit minus used. */
  val remaining: V? = null,
  val window: String = "day",
  @SerialName("extra_room") val extraRoom: V? = null,
  @SerialName("base_limit") val baseLimit: V? = null,
  @SerialName("room_window_end") @Serializable(with = InstantAsString::class) val roomWindowEnd: Instant? = null,
  /** KIFF's words for how much of it is from calls the tool refused, which count until KIFF confirms nothing moved; null for none. */
  @SerialName("pending_text") val pendingText: String? = null,
  /** KIFF's words for why its amount has no currency (a tool the Card grants isn't connected); null otherwise. */
  @SerialName("unit_words") val unitWords: String? = null,
  /** Which tools that is, and whether they're connected, as KIFF says. */
  @SerialName("unit_missing") val unitMissing: UnitMissing? = null,
)

/** The tools a Card's currency waits on, as KIFF says: they aren't connected. */
@Serializable
data class UnitMissing(val tools: List<String> = emptyList(), val connected: Boolean = false)

/** One KIFF Card on its own (kiff/tafs#211). */
@Serializable
data class HomeCardView(
  val id: String,
  val title: String,
  /** As KIFF names it; empty for every environment. */
  val environment: String = "",
  /** Production, or every environment: what the taf does for real. */
  val live: Boolean = true,
  val active: Boolean = true,
  @Serializable(with = InstantAsString::class) val expires: Instant? = null,
  val rules: List<HomeRule> = emptyList(),
  val total: HomeTotal<HomeAmount>? = null,
  val calls: HomeTotal<Int>? = null,
  /** How this is counted: each covered tool's lines in KIFF's words, as the owner approved them; none when KIFF has none. */
  val counted: List<CountedTool>? = null,
  /** Its totals for each item apart, in tafs cloud's words ("1 call in any 7 days for each invoice id"); none without any. */
  @SerialName("each_item") val eachItem: List<String>? = null,
  /**
   * The Card in force in KIFF's own words, as its owner signed it (what it opens, its purchase rule, its totals): drawn as sent in
   * place of the app's words for its limits. Absent when KIFF sends none, and when any line isn't text: a list missing one
   * of its lines would draw a Card as if it had fewer limits.
   */
  @Serializable(with = TextLines::class) val lines: List<String>? = null,
  /** Several Cards shown as one: each Card's own lines in KIFF's words, never merged. Absent when any Card of it doesn't read whole. */
  @Serializable(with = EachCardLines::class) val cards: List<CardLinesView>? = null,
  /** Several Cards shown as one: their ids, so the app can tell whether KIFF's lines cover every one of them. */
  val ids: List<String>? = null,
)

/** One Card's own lines, in KIFF's words, within several shown as one. */
@Serializable
data class CardLinesView(val id: String = "", @Serializable(with = TextLines::class) val lines: List<String>? = null)

/** A list of lines, all or nothing: any line that isn't text makes the whole list absent; blank lines are left out; none left, none. */
object TextLines : kotlinx.serialization.KSerializer<List<String>?> {
  override val descriptor = kotlinx.serialization.json.JsonElement.serializer().descriptor
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): List<String>? {
    val e = (decoder as kotlinx.serialization.json.JsonDecoder).decodeJsonElement() as? kotlinx.serialization.json.JsonArray ?: return null
    val lines = e.map { (it as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { p -> p.isString }?.content ?: return null }
    return lines.filter { it.isNotBlank() }.ifEmpty { null }
  }
  override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: List<String>?) {
    val j = encoder as kotlinx.serialization.json.JsonEncoder
    j.encodeJsonElement(value?.let { v -> kotlinx.serialization.json.JsonArray(v.map { kotlinx.serialization.json.JsonPrimitive(it) }) } ?: kotlinx.serialization.json.JsonNull)
  }
}

/** Each Card's lines, all or nothing: any Card that doesn't read, or has no id or no lines, makes the whole list absent. */
object EachCardLines : kotlinx.serialization.KSerializer<List<CardLinesView>?> {
  override val descriptor = kotlinx.serialization.json.JsonElement.serializer().descriptor
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): List<CardLinesView>? {
    val d = decoder as kotlinx.serialization.json.JsonDecoder
    val e = d.decodeJsonElement() as? kotlinx.serialization.json.JsonArray ?: return null
    val cards = e.map { el ->
      runCatching { d.json.decodeFromJsonElement(CardLinesView.serializer(), el) }.getOrNull()
        ?.takeIf { it.id.isNotBlank() && !it.lines.isNullOrEmpty() } ?: return null
    }
    return cards.ifEmpty { null }
  }
  override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: List<CardLinesView>?) {
    val j = encoder as kotlinx.serialization.json.JsonEncoder
    j.encodeJsonElement(value?.let { j.json.encodeToJsonElement(kotlinx.serialization.builtins.ListSerializer(CardLinesView.serializer()), it) } ?: kotlinx.serialization.json.JsonNull)
  }
}

/** One tool's "How this is counted": its title, and KIFF's lines for its profile, shown as they are. */
@Serializable
data class CountedTool(val tool: String = "", val title: String = "", val lines: List<String> = emptyList())

@Serializable
data class HomeCardSummary(
  /** The live Cards: what revoking stops. */
  val ids: List<String> = emptyList(),
  val active: Boolean = true,
  @Serializable(with = InstantAsString::class) val expires: Instant? = null,
  val tools: List<String> = emptyList(),
  val rules: List<HomeRule> = emptyList(),
  val used: Map<String, HomeAmount> = emptyMap(),
  @SerialName("usage_unknown") val usageUnknown: List<String> = emptyList(),
  /** Each Card on its own, the live ones first; null from an older tafs cloud. */
  val cards: List<HomeCardView>? = null,
  /**
   * Whether KIFF lists any Card for it at all, revoked or ended included, as tafs cloud says: false for a taf that never had
   * one, which is no revoked Card. An older tafs cloud sends none, and the app reads it as before.
   */
  val issued: Boolean = true,
)

/**
 * One holder of Cards on the home list, as tafs cloud makes it from its records and KIFF's Cards and
 * held calls (#91): the app shows it and combines nothing itself.
 */
@Serializable
data class HomeTaf(
  /** tafs cloud's id; null for an agent tafs doesn't run. */
  val id: String? = null,
  val name: String,
  val job: String? = null,
  /** It works from its chat, with no schedule (kiff/tafs#138). */
  val unscheduled: Boolean? = null,
  /** Its job in words (kiff/tafs#167); absent for an agent tafs doesn't run. */
  @SerialName("job_summary") val jobSummary: String? = null,
  @SerialName("kiff_agent") val kiffAgent: String,
  /** Where its results go: `door_reply`, `app`, `owner_email` (an action place isn't listed here). */
  val results: List<String> = emptyList(),
  /** The account's clock its times are in, in tafs cloud's words ("Times in Europe/Paris"), and the zone its schedule runs in. */
  @SerialName("time_zone") val timeZone: String? = null,
  @SerialName("time_zone_words") val timeZoneWords: String? = null,
  /** tafs cloud's word on whether it belongs in a tablet's sidebar now (docs/api.md, Home); absent from a tafs cloud before it. */
  @SerialName("relevant_now") val relevantNow: Boolean? = null,
  @SerialName("schedule_time_zone") val scheduleTimeZone: String? = null,
  /** Only while its recurring schedule still runs in another zone: what to do about it, in tafs cloud's words. */
  @SerialName("schedule_time_zone_words") val scheduleTimeZoneWords: String? = null,
  val status: String? = null,
  @SerialName("next_run") @Serializable(with = InstantAsString::class) val nextRun: Instant? = null,
  /** The next run in the person's language, its weekday when it isn't today ("Next run Mon 08:00"): drawn as is. */
  @SerialName("next_run_words") val nextRunWords: String? = null,
  @SerialName("last_run") @Serializable(with = InstantAsString::class) val lastRun: Instant? = null,
  val color: Int = 0,
  /** working, paused, waiting, idle (an agent tafs doesn't run) or stopped (no active Card). */
  val state: String = "idle",
  /** Its calls held for the owner. */
  val waiting: Int = 0,
  val card: HomeCardSummary = HomeCardSummary(),
  @SerialName("avatar_rim") val avatarRim: bot.tafs.app.model.AvatarRim? = null,
  /** Its doors' lights, for whoever manages it: each door's knocks waiting for the owner. Absent for anyone else. */
  val doors: List<HomeDoorLight>? = null,
  /** Where its work stands, in tafs cloud's words: its status and line (`GET /v1/tafs/{id}/work`'s `summary`). */
  val work: bot.tafs.app.kiff.WorkSummary? = null,
  /** How it's doing, in tafs cloud's words (docs/reliability.md › Its health); absent when it can't be read in time. */
  val health: bot.tafs.app.kiff.TafHealth? = null,
  /** Another agent whose setup stopped partway: Coach's chat where it stopped, and tafs cloud's words for the row (docs/tafs.md). */
  val finish: HomeFinish? = null,
  /** Its labels, by id (0 to 3): Coach-managed chips the list filters by (docs/android-app.md, Labels). */
  val labels: List<String>? = null,
  /** Whether this person may ask it something in its chat: tafs cloud's word, the rule a message there is held to (docs/api.md, Home). */
  // Read as it comes: only a JSON true says yes, as every app reads it; a quoted "true" or another shape says no, and never
  // costs the rest of Home its read.
  @SerialName("may_ask") val mayAsk: JsonElement? = null,
)

/**
 * One of the account's labels, as tafs cloud lists it on Home (docs/labels.md, "What the apps get"): a name in the person's
 * language, a colour token (Explore's categories: money, customers, operations, errands), how many tafs carry it, how many of them
 * wait for the person, and the list's headline filtered to it ("2 tafs working · Money"). A label holds no Card, permission or
 * context: the app only filters by it.
 */
@Serializable
data class HomeLabel(
  val id: String = "",
  val name: String = "",
  val color: String? = null,
  val count: Int = 0,
  val waiting: Int = 0,
  val headline: HomeHeadline? = null,
  /**
   * The mission this label stands for, when it is one (Missions v2.1, docs/missions.md): its id for the log, its name, and the
   * person's own words for its goal. A label that isn't a mission's leaves it out.
   */
  val mission: HomeLabelMission? = null,
)

/**
 * A step a taf handed its owner in planque's hosted browser (docs/approvals.md, "Your turn"): the connection and hand, the site,
 * and tafs cloud's words. The owner does it in planque's live view, asked for fresh and signed on each Open.
 */
@Serializable
data class YourTurn(
  val grant: String,
  val hand: String,
  val site: String = "",
  val expires: String? = null,
  val taf: YourTurnTaf? = null,
  val words: YourTurnWords,
  /**
   * `turn` for a handed step (`your_turns`); `send` for a send the hosted browser held for the person, or `send_not_shown` for
   * one it couldn't show (`held_sends`). A held send opens the same signed view, where planque's page shows what it would send,
   * with Send it and Don't send.
   */
  val kind: String = TURN,
  /** A held send's destination host, as tafs cloud names it. */
  val to: String = "",
) {
  /** A held send planque couldn't show: tafs cloud's line and OK only, which puts it off. */
  val notShown: Boolean get() = kind == SEND_NOT_SHOWN

  companion object {
    const val TURN = "turn"
    const val SEND = "send"
    const val SEND_NOT_SHOWN = "send_not_shown"
  }
}

@Serializable
data class YourTurnTaf(val id: String = "", val name: String = "")

/**
 * A saved sign-in in the cloud browser that needs the owner (docs/api.md): `sign_in_soon` before it ends, or `sign_in_stopped`,
 * which holds the taf's run until the owner signs in again or skips it. Every word is tafs cloud's.
 */
@Serializable
data class SignInItem(
  val kind: String,
  val grant: String,
  /** tafs cloud's id for the item, as Needs you's order names it ([NeedsYouRef]); empty from a tafs cloud before it. */
  val id: String = "",
  val site: String = "",
  @SerialName("needs_you_by") val needsYouBy: String? = null,
  @SerialName("checked_at") val checkedAt: String? = null,
  @SerialName("run_at") val runAt: String? = null,
  val taf: YourTurnTaf? = null,
  val words: SignInItemWords,
) {
  val stopped: Boolean get() = kind == STOPPED

  /**
   * One row each: tafs cloud sends no id, and two tafs on one site are two items (each its own run held, or its own soon item), so
   * the row is its kind, connection, site and taf together.
   */
  val key: String get() = listOf(kind, grant, site, taf?.id.orEmpty()).joinToString("|")

  companion object {
    const val SOON = "sign_in_soon"
    const val STOPPED = "sign_in_stopped"
  }
}

/** tafs cloud's words for a sign-in item: its title and line, Sign in again, Later (soon) or Skip this run (stopped), and why. */
@Serializable
data class SignInItemWords(
  /** The line above the title ("Sign-in · needs you soon"). */
  val eyebrow: String = "",
  val title: String = "",
  val line: String = "",
  @SerialName("sign_in") val signIn: String = "",
  val later: String = "",
  val skip: String = "",
  val why: String = "",
  /** The label of the control that shows [why] ("Why?"), sent with it. */
  @SerialName("why_title") val whyTitle: String = "",
)

/**
 * Sign-in items read one at a time: one of a kind this build doesn't know, or without what its buttons need, is left out. Later
 * needs the site and its word; Skip this run needs the taf whose run it skips. A repeat of a row already read is left out too.
 */
internal object EachSignInItem : EachReadable<SignInItem>(SignInItem.serializer()) {
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): List<SignInItem> =
    super.deserialize(decoder).filter {
      it.grant.isNotBlank() && it.site.isNotBlank() && it.words.title.isNotBlank() && it.words.signIn.isNotBlank() &&
        ((it.kind == SignInItem.SOON && it.words.later.isNotBlank()) ||
          (it.kind == SignInItem.STOPPED && it.words.skip.isNotBlank() && !it.taf?.id.isNullOrBlank()))
    }.distinctBy { it.key }
}

/** A proposed phone line while it waits, as Home lists it: its taf, its last four digits, and tafs cloud's words and route. */
@Serializable
data class HomePhoneLine(
  val taf: YourTurnTaf? = null,
  val last4: String = "",
  val expires: String = "",
  val route: String = "",
  val words: HomePhoneLineWords = HomePhoneLineWords(),
) {
  /** Drawn only when it's whole: its taf, a route to open, and tafs cloud's title, line and button. */
  val drawable: Boolean get() =
    !taf?.id.isNullOrBlank() && route.isNotBlank() && words.title.isNotBlank() && words.line.isNotBlank() && words.open.isNotBlank()

  /** Its row in Needs you: its taf, its number and its route, so no two lines tafs cloud lists share one. */
  val key: String get() = "pl|" + taf?.id.orEmpty() + "|" + last4 + "|" + route
}

@Serializable
data class HomePhoneLineWords(val title: String = "", val line: String = "", val open: String = "")

/**
 * A connection a taf uses that needs its owner to sign in again, as Home lists it with `can=reconnect` (docs/api.md, Home): the
 * brief's own `connection` decision, with its id and words. [entry] is the Connect-apps entry its sign-in starts from; with
 * none, Sign in again opens Connect apps. Every word is tafs cloud's.
 */
@Serializable
data class HomeReconnect(
  val kind: String = "",
  /** Stable, the brief decision's own id (`connection:<taf>:<vendor>`): its row's key in Needs you. */
  val id: String = "",
  val taf: YourTurnTaf? = null,
  val vendor: String = "",
  val entry: String? = null,
  /** The taf's own signed-out connection, when tafs cloud names it: the only one Sign in again opens a sheet for. */
  val grant: String? = null,
  val words: HomeReconnectWords = HomeReconnectWords(),
) {
  /** Drawn only when it's whole: its id, its taf, and tafs cloud's title, line and button. */
  val drawable: Boolean get() =
    id.isNotBlank() && !taf?.id.isNullOrBlank() && words.title.isNotBlank() && words.line.isNotBlank() && words.signIn.isNotBlank()
}

/**
 * A question that ran out (docs/api.md › A question that ran out, Home with `can=ran_out`): a call KIFF held whose person didn't
 * answer in time, so KIFF closed it and nothing was done. It stays a week in its taf's chat, with Do it now and Leave it, and counts
 * in no number. Facts and times only, and KIFF's and the taf's own words: [title], [amount], [about]. [nothing] is `paid` for a call
 * that moves money, else `done`.
 */
@Serializable
data class RanOut(
  val id: String = "",
  val taf: YourTurnTaf? = null,
  val title: String = "",
  val amount: String? = null,
  val about: String? = null,
  val asked: String = "",
  @SerialName("ran_out") val ranOut: String = "",
  val nothing: String = "",
) {
  val askedAt: java.time.Instant? get() = runCatching { java.time.Instant.parse(asked) }.getOrNull()
  val ranOutAt: java.time.Instant? get() = runCatching { java.time.Instant.parse(ranOut) }.getOrNull()

  /** It moved money: "Nothing was paid."; anything else, "Nothing was done.". */
  val money: Boolean get() = nothing == "paid"

  /** Drawn only when it's whole: its id, its taf, its title and both times. */
  val drawable: Boolean get() = id.isNotBlank() && !taf?.id.isNullOrBlank() && title.isNotBlank() && askedAt != null && ranOutAt != null

  /** Do it now's or Leave it's route, by the taf's and the hold's ids. */
  fun path(now: Boolean): String = "/v1/tafs/${escapedPart(taf?.id.orEmpty())}/holds/${escapedPart(id)}/" + if (now) "again" else "leave"
}

private fun escapedPart(s: String): String = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")

/** Home's `ran_out`, each read on its own: one that isn't whole is left out, never the rest; one per hold. */
internal object EachRanOut : EachReadable<RanOut>(RanOut.serializer()) {
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): List<RanOut> =
    super.deserialize(decoder).filter { it.drawable }.distinctBy { it.id }
}

@Serializable
data class HomeReconnectWords(val title: String = "", val line: String = "", @SerialName("sign_in") val signIn: String = "")

/**
 * A taf's fill and click that KIFF refused because it's closed on its Card (docs/api.md › Needs you, refusals), as tafs cloud
 * serves it: its words, and the message the button writes in Coach for the owner to send. Every word is tafs cloud's.
 */
@Serializable
data class RefusalItem(
  val id: String,
  val kind: String,
  val code: String = "",
  val action: String,
  val taf: YourTurnTaf? = null,
  val site: String = "",
  val since: String = "",
  val ask: RefusalAsk,
  val words: RefusalWords,
) {
  companion object {
    const val KIND = "refusal"
    /** Opens Coach with [RefusalAsk.message] written in, for the owner to send: Coach drafts the Card's change, the owner signs. */
    const val OPEN_CARD = "open_card"
  }
}

/** What the button asks: Coach about [taf], with [message] in its box. */
@Serializable
data class RefusalAsk(val taf: String = "", val message: String = "")

/** tafs cloud's words for a refusal card: its title, its line, and the button's. */
@Serializable
data class RefusalWords(val title: String = "", val body: String = "", val add: String = "")

/**
 * Home's refusals, one at a time: one of a kind or action this build doesn't know, or without the words and ask its button
 * needs, is left out, and so is a repeat of an id already read.
 */
internal object EachRefusal : EachReadable<RefusalItem>(RefusalItem.serializer()) {
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): List<RefusalItem> =
    super.deserialize(decoder).filter {
      it.kind == RefusalItem.KIND && it.action == RefusalItem.OPEN_CARD && it.id.isNotBlank() &&
        it.ask.taf.isNotBlank() && it.ask.message.isNotBlank() &&
        it.words.title.isNotBlank() && it.words.body.isNotBlank() && it.words.add.isNotBlank()
    }.distinctBy { it.id }
}

/**
 * A taf's question its run waits on this person with (docs/api.md › replies_waiting, docs/chat.md "A taf's question"): the taf,
 * the run, the chat it waits in, the question card, the question and its choices, and tafs cloud's words for the row. Every word
 * is tafs cloud's or the taf's own; the app decides nothing about it.
 */
@Serializable
data class ReplyWaiting(
  val taf: YourTurnTaf = YourTurnTaf(),
  val run: String = "",
  val session: String = "",
  val card: String = "",
  val question: String = "",
  val choices: List<String> = emptyList(),
  val since: String = "",
  val until: String = "",
  val words: ReplyWaitingWords = ReplyWaitingWords(),
)

/** tafs cloud's words for the row: its line, and the button that opens the taf's chat. */
@Serializable
data class ReplyWaitingWords(val line: String = "", val open: String = "")

/**
 * Home's replies_waiting, one at a time: one without its taf, run, chat or words is left out, and so is a second for a run
 * already read (tafs cloud lists one per run).
 */
internal object EachReplyWaiting : EachReadable<ReplyWaiting>(ReplyWaiting.serializer()) {
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): List<ReplyWaiting> =
    super.deserialize(decoder).filter {
      it.taf.id.isNotBlank() && it.run.isNotBlank() && it.session.isNotBlank() && it.words.line.isNotBlank() && it.words.open.isNotBlank()
    }.distinctBy { it.run }
}

/** tafs cloud's words: "Your turn on {site}", the taf's ask in quotes, "Open until {HH:MM}", Open and Not now. */
@Serializable
data class YourTurnWords(
  val title: String = "",
  val ask: String = "",
  val until: String = "",
  val open: String = "",
  @SerialName("not_now") val notNow: String = "",
  /** A held send's line: what it is and that nothing was sent yet. */
  val line: String = "",
  /** A held send planque couldn't show: its one button. */
  val ok: String = "",
)

/** Home's `your_turns` and `held_sends`, one at a time: one that can't be read, or has no words to draw, is left out. */
object EachYourTurn : EachReadable<YourTurn>(YourTurn.serializer())

/** One door's light on Home: how many knocks wait at it for the owner (docs/doors.md). */
@Serializable
data class HomeDoorLight(
  val knocks: Int = 0,
  /** Replies at this door waiting for the owner to send them, and the newest one's line, as its notification said it. */
  val replies: Int = 0,
  @SerialName("reply_line") val replyLine: String? = null,
  /** The newest held reply's run, and Set aside's words, when tafs cloud offers it: Needs you's row sets that reply aside. */
  @SerialName("reply_run") val replyRun: String? = null,
  @SerialName("reply_set_aside") val replySetAside: String? = null,
)

/** A mission, as its label carries it on Home: what the filtered list's mission row shows, and the id its log is read by. */
@Serializable
data class HomeLabelMission(val id: String = "", val name: String = "", val goal: String? = null)

/** The label row's own words from tafs cloud: "All". */
@Serializable
data class HomeLabelsWords(val all: String? = null)

/**
 * The way back to a taf whose setup stopped partway (Coach drafted it, its Card is signed, and no taf was made): Coach's taf, the
 * chat where it stopped, and the row's words ("Finish setting up"). Reading that chat makes the taf, at tafs cloud.
 */
@Serializable
data class HomeFinish(val taf: String = "", val session: String = "", val words: String = "")

/** A taf whose removal began and didn't finish: archived, so no longer listed as a taf. */
@Serializable
data class PendingRemoval(val id: String, val name: String)

/** The home list: the account's tafs, its other agents with Cards (listed apart), and the removals still to finish. */
@Serializable
data class Home(
  val tafs: List<HomeTaf> = emptyList(),
  /** Agents from before `setting_up`; a tafs cloud that sends `setting_up` repeats it here, and the app draws `setting_up` then. */
  val others: List<HomeTaf> = emptyList(),
  /** The tafs whose setup stopped partway, by the name Coach gave each, with the chat that finishes it (docs/tafs.md); null from a tafs cloud from before it. */
  @SerialName("setting_up") @Serializable(with = SettingUpList::class) val settingUp: List<HomeSettingUp>? = null,
  val removing: List<PendingRemoval> = emptyList(),
  /** The doors tafs cloud offers here (docs/doors.md); absent when none, and the app shows no Doors. */
  @SerialName("doors_offered") val doorsOffered: List<String>? = null,
  /** What Needs you holds, counted by tafs cloud with its words; absent when it couldn't count all of it. */
  @SerialName("needs_you") val needsYou: NeedsYouCount? = null,
  /** Home's first line, in tafs cloud's words ("1 taf ready."); absent from a tafs cloud from before it. */
  val headline: HomeHeadline? = null,
  /** The account's labels, for the list's filter row; none, and no row is drawn (docs/android-app.md, Labels). */
  val labels: List<HomeLabel>? = null,
  @SerialName("labels_words") val labelsWords: HomeLabelsWords? = null,
  /** Cards asked to take a currency they have no limit for, for the tafs this person sees: Needs you draws them. */
  @SerialName("card_unit_exceptions") val cardUnitExceptions: List<CardUnitException>? = null,
  /** Steps a taf handed its owner in planque's hosted browser ("Your turn"), in tafs cloud's words; absent while it's off. */
  @SerialName("your_turns") @Serializable(with = EachYourTurn::class) val yourTurns: List<YourTurn>? = null,
  /** Sends the hosted browser held for the person (tafs cloud's `held_sends`), drawn as Your turn is. */
  @SerialName("held_sends") @Serializable(with = EachYourTurn::class) val heldSends: List<YourTurn>? = null,
  /** A cloud browser sign-in that needs the owner, or holds a run (docs/api.md, "Needs you, and the run that waits"). */
  @SerialName("sign_ins") @Serializable(with = EachSignInItem::class) val signIns: List<SignInItem>? = null,
  /** A taf's fill and click refused because it's closed on its Card, with its one action (docs/api.md): Needs you draws them. */
  @Serializable(with = EachRefusal::class) val refusals: List<RefusalItem>? = null,
  /** A taf's question its run waits on this person with, oldest first (docs/api.md › replies_waiting): Needs you draws them. */
  @SerialName("replies_waiting") @Serializable(with = EachReplyWaiting::class) val repliesWaiting: List<ReplyWaiting>? = null,
  /** Steps a taf handed its owner, oldest first (docs/api.md › Your step): Needs you draws them. */
  @SerialName("your_steps") val yourSteps: List<YourStep>? = null,
  /** Proposed phone lines that wait, for tafs the person manages (a card in Coach's chat too): Needs you draws each, by its route. */
  @SerialName("phone_lines") val phoneLines: List<HomePhoneLine>? = null,
  /** Connections that need signing in again (`can=reconnect`): Needs you's rows for the brief's `connection` decisions. */
  val reconnects: List<HomeReconnect>? = null,
  /** Questions that ran out in the last week (`can=ran_out`): each in its taf's chat, counted nowhere. */
  @SerialName("ran_out") @Serializable(with = EachRanOut::class) val ranOut: List<RanOut>? = null,
  /** KIFF couldn't be read for [ranOut]: what was shown stays. */
  @SerialName("ran_out_unread") val ranOutUnread: Boolean = false,
  /** Coach's chats waiting on this person for an answer or approval, oldest first (docs/api.md › Coach waiting): Needs you draws them. */
  @SerialName("coach_waiting") val coachWaiting: List<CoachWaiting>? = null,
  /** "Set all aside", when two or more Coach chats wait: drawn only when sent. */
  @SerialName("coach_waiting_clear") val coachWaitingClear: CoachWaitingClear? = null,
  /** How every app moves the mascot (`look.mascot_motion`), so it changes without a release; absent from a tafs cloud from before it. */
  val look: HomeLook? = null,
  /** Needs you's one order, newest first, made once by tafs cloud for every app ([NeedsYouRef.read]); none from a tafs cloud before it. */
  @SerialName("needs_you_order") val needsYouOrderRead: JsonElement? = null,
) {
  /** Needs you's order as tafs cloud sends it: each part by its list and its id there, the ones that don't read left out. */
  val needsYouOrder: List<NeedsYouRef> get() = NeedsYouRef.read(needsYouOrderRead)
}

/**
 * A part of Needs you in tafs cloud's one order (`needs_you_order`): the list it stands in, by Home's field (or `kiff_held` for
 * KIFF's held calls), and its id there. The app draws its rows in this order and sorts nothing itself.
 */
data class NeedsYouRef(val list: String, val id: String) {
  companion object {
    /** Each part read on its own: one with no list or no id is left out, never the order. */
    fun read(e: JsonElement?): List<NeedsYouRef> = (e as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull { part ->
      val o = part as? kotlinx.serialization.json.JsonObject ?: return@mapNotNull null
      val list = (o["list"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content
      val id = (o["id"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content
      if (list.isNullOrBlank() || id.isNullOrBlank()) null else NeedsYouRef(list, id)
    }
  }
}

/** Home's `look`: `mascot_motion` is `simple`, `rich` or `still`, read through [bot.tafs.app.design.MascotMotion.of]. */
@Serializable
data class HomeLook(@SerialName("mascot_motion") val mascotMotion: String? = null)

/**
 * A Coach chat paused on a card its person answers, as tafs cloud lists it: the chat to open and tafs cloud's words for the row
 * ("Coach is waiting for your approval.", "Open Coach"). The app decides nothing about it: tafs cloud says it waits.
 */
@Serializable
data class CoachWaiting(
  val taf: String = "",
  val session: String = "",
  val run: String = "",
  val since: String? = null,
  val words: CoachWaitingWords = CoachWaitingWords(),
)

/** The row's words, tafs cloud's: its line, the way into the chat, and `set_aside`, the swipe's ("Set aside"); none, no swipe. */
@Serializable
data class CoachWaitingWords(val line: String = "", val open: String = "", @SerialName("set_aside") val setAside: String = "")

/** Home's "Set all aside", for two or more waiting Coach chats: the button, and the one ask that names the count. */
@Serializable
data class CoachWaitingClear(val words: CoachWaitingClearWords = CoachWaitingClearWords())

@Serializable
data class CoachWaitingClearWords(val button: String = "", val title: String = "", val text: String = "", val yes: String = "", val no: String = "")

/** What setting Coach chats aside did: the chats it ended, and the connections it withdrew. */
@Serializable
data class SetAside(@SerialName("set_aside") val setAside: List<String> = emptyList(), val withdrawn: Int = 0, val already: Boolean = false, val words: SetAsideWords? = null)

/** What the app says once chats are set aside, tafs cloud's: where to find them ("Set aside. You'll find it in Previous conversations."). */
@Serializable
data class SetAsideWords(val done: String = "")

/**
 * A step a taf may never take itself, handed to its owner, as tafs cloud shows it: KIFF's hand-off id, what to do and why, in
 * tafs cloud's words. [link] comes only when the taf's own connections vouch for its host, with [linkHost] apart, so the app never
 * parses it; with no link or no [YourStepWords.open], the card has no button.
 */
@Serializable
data class YourStep(
  val handoff: String,
  val run: String = "",
  val taf: YourStepTaf? = null,
  val what: String = "",
  val why: String = "",
  val link: String? = null,
  @SerialName("link_host") val linkHost: String? = null,
  val since: String? = null,
  val expires: String? = null,
  val words: YourStepWords = YourStepWords(),
  /** The chat that asked for the step, read leniently as [session]. */
  @SerialName("session") val sessionValue: JsonElement? = null,
) {
  /** The chat the step was asked in (`your_steps[].session`), this person's own with its taf; empty when tafs cloud names none. */
  val session: String get() = AskingChat.text(sessionValue)

  /**
   * The vendor's page, only as tafs cloud vouched for it: an https link, its host apart ([linkHost]) and the button's words. The
   * host must be the link's own, so the line under the button names where it really goes; anything else is no button, only the
   * words. As iOS's `openLink`.
   */
  val open: OpenLink? get() {
    val l = link ?: return null
    val host = linkHost?.takeIf { it.isNotBlank() } ?: return null
    val w = words.open?.takeIf { it.isNotBlank() } ?: return null
    val uri = runCatching { java.net.URI(l) }.getOrNull() ?: return null
    if (!uri.scheme.equals("https", ignoreCase = true) || !uri.host.equals(host, ignoreCase = true)) return null
    return OpenLink(w, l, host)
  }
}

/**
 * The chat that asked for a held call or a step (`chat: {taf, session}`): this person's own chat with that taf, the one an approval
 * made elsewhere goes back to. Coach's chat names `setup` as its taf. Read leniently: missing, empty or of another shape is none.
 */
data class AskingChat(val taf: String, val session: String) {
  companion object {
    /** The chat [value] names, only with both its taf and its session as text. */
    fun of(value: JsonElement?): AskingChat? {
      val o = value as? kotlinx.serialization.json.JsonObject ?: return null
      val taf = text(o["taf"])
      val session = text(o["session"])
      return if (taf.isNotEmpty() && session.isNotEmpty()) AskingChat(taf, session) else null
    }

    /** [value] when it's text, else empty. */
    fun text(value: JsonElement?): String =
      (value as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content?.trim().orEmpty()
  }
}

/** What going on answered: the run's status ("waiting" while KIFF still holds one of its calls), and the chat that asked, when it's this person's own. */
data class HeldContinued(val status: String, val chat: AskingChat?)

/** A step's button: its words, the link it opens, and the host shown under it. */
data class OpenLink(val words: String, val link: String, val host: String)

@Serializable
data class YourStepTaf(val id: String, val name: String = "")

/** The card's words, tafs cloud's in the person's language: "Your step", "Done", "Skip it", "Open in {vendor}", its line. */
@Serializable
data class YourStepWords(val title: String = "", val done: String = "", val skip: String = "", val open: String? = null, val line: String = "")

/** A hand-off as KIFF keeps it: what the phone needs to sign its answer. */
@Serializable
data class Handoff(val id: String, val version: Int, val status: String = "")

/** Needs you, counted once by tafs cloud: held calls, "Did this happen?" calls, currency requests and tafs with a knock. */
@Serializable
data class NeedsYouCount(val count: Int, val words: String)

/** Home's first line, counted by tafs cloud from the tafs it lists (docs/api.md, Home). */
@Serializable
data class HomeHeadline(val words: String = "")

// MARK: tafs cloud's chat

@Serializable
data class WireStep(
  val tool: String,
  /** What the step did, in tafs cloud's words: KIFF's title for the tool, or Coach's. None for a step it has no words for. */
  val words: String? = null,
  val error: Boolean? = null,
  /** It failed, as tafs cloud says it (gap 9); and when the tool said something readable, [why], one line in the owner's words. */
  val failed: Boolean? = null,
  val why: String? = null,
  @SerialName("not_made") val notMade: Boolean? = null,
)

@Serializable
data class WireWork(val ms: Int = 0, val steps: List<WireStep> = emptyList())

/** One line of a taf's thread: the owner's messages and the taf's replies and reports. */
@Serializable
data class WireChatMessage(
  /** tafs cloud's id for the message: a run's first owner message is `<run>.in`, the id its send answered. */
  val id: String? = null,
  @Serializable(with = InstantAsString::class) val at: Instant,
  val from: String,
  val kind: String? = null,
  val text: String,
  val session: String,
  val work: WireWork? = null,
  /** The files the person attached (docs/attachments.md), read apart: one the app can't read is left out. */
  val attachments: JsonElement? = null,
  /** Read apart (as JSON), so a mark the app can't read leaves the message plain instead of the thread unread. */
  val door: JsonElement? = null,
  /** The card this owner's message answered, by id: they wrote while it waited, and their words were its answer. */
  val answers: String? = null,
  /** On a job run's report: where its result went, in tafs cloud's words, one line drawn above the taf's own. */
  val delivered: String? = null,
  /** On a run's last message: what the run did, counted from kiff/agents' record, in tafs cloud's words, drawn under the taf's. */
  val counted: String? = null,
  /** A connection its work asked for that the connection server refused, not connected since: tafs cloud's lines (docs/chat.md). */
  val refused: WireRefused? = null,
  /** Coach's answer from a turn that read a page in the person's Chrome: its links ask before they open (docs/chat.md). */
  @kotlinx.serialization.SerialName("page_turn") val pageTurn: Boolean? = null,
  /** Said in a call (docs/voice.md): the person's words as heard, or the voice's own (`from: "voice"`). Only with `?spoken_turns=1`. */
  val spoken: Boolean? = null,
  /**
   * On a run's last taf message: the items that run read (`list_items`, `read_item`), each served as the items route serves it,
   * read apart so one the app can't read is left out, never the message (docs/chat.md, "The items an answer read").
   */
  @kotlinx.serialization.SerialName("read_items") val readItems: JsonElement? = null,
  /**
   * tafs cloud's own line in the thread, not the taf's words ("Continued after a break: …", the week-one note): drawn as a
   * quiet line, with no bubble and no actions (docs/chat.md).
   */
  val note: Boolean? = null,
)

/** A refused connection's lines, each tafs cloud's words: the step's, the server's reason ("Why: …"), and what to do next. */
@Serializable
data class WireRefused(val words: String = "", val why: String? = null, val next: String = "")

/** The run at work in a session. */
@Serializable
data class WireWorking(val session: String, val run: String? = null)

/** A run that stopped at its cost or turn cap, as tafs cloud reports it. */
@Serializable
data class WireCapped(val run: String, val stop: String)

/** A run that ended without an answer, as the thread says it (`failed`). */
@Serializable
data class WireRunFailed(
  val run: String = "",
  val code: String? = null,
  val words: String = "",
  // Whether tafs cloud says sending the run's message again is safe (nothing it did had an effect), and its words for the button.
  val retry: Boolean = false,
  @SerialName("retry_label") val retryLabel: String? = null,
)

@Serializable
data class WireThread(
  val messages: List<WireChatMessage> = emptyList(),
  val working: WireWorking? = null,
  val capped: WireCapped? = null,
  /**
   * Where the latest run stopped without finishing, any stop tafs cloud names (`turn_cap`, `cost_cap`, `max_token`,
   * `refused`); `capped` carries the two caps alone, for older apps.
   */
  val stopped: WireCapped? = null,
  /**
   * The latest run ended without an answer (`ERROR`, its model unreachable or out of funds, `ai_unavailable`, or uncoded):
   * `{run, code?, words}`, `words` tafs cloud's, in the person's language. Read apart: one the app can't read is no line.
   */
  val failed: JsonElement? = null,
  /** Coach's cards, each read apart: one the app can't read is left out. */
  val components: List<JsonElement>? = null,
  /** News of the tasks Coach handed tafs (kiff/tafs#206), each read apart: one the app can't read is left out. */
  @SerialName("coach_lines") val coachLines: List<JsonElement>? = null,
  /** The thread in tafs cloud's order: the app reads only its drives' ends from it (kiff/tafs#568), each apart. */
  val items: List<JsonElement>? = null,
  /** What tafs cloud holds of the person's words (docs/chat.md): read apart, so one the app can't read leaves the thread as it is. */
  val steering: JsonElement? = null,
  /** Each run's result card (docs/api.md, "A run's result"), each read apart: one the app can't read is left out. */
  val results: List<JsonElement>? = null,
  /** The taf's running list (docs/chat.md, "What I'm handling"), served only while its switch is on: read apart, see [bot.tafs.app.model.Handling]. */
  val handling: JsonElement? = null,
  /** How many more items the running list holds past the served ones. */
  val more: JsonElement? = null,
  /** The running list's line in the chat (`{open, need_you, line}`), only while something is open: read apart, see [bot.tafs.app.model.HandlingPage.Count]. */
  @kotlinx.serialization.SerialName("handling_count") val handlingCount: JsonElement? = null,
  /** A chat run that ended with no answer while a call wasn't sent or its outcome isn't known (`{run, words}`), read apart. */
  val ended: JsonElement? = null,
  /** Whether Talk can be drawn on this taf's chat (`{available, why?}`), read apart: see [TafsCloud.Thread.voice]. */
  val voice: JsonElement? = null,
)

/** What tafs cloud says of a message it took: the chat it went into. */
@Serializable
data class Sent(val session: String, @SerialName("new_session") val newSession: Boolean = false, val message: SentMessage? = null)

/** The message a send made, as the thread will name it: the app matches its send to the thread by [id], never by its words. */
@Serializable
data class SentMessage(val id: String)

/**
 * What came of a message written to a run at work: the run's [status] when it took it; with `hold` (docs/chat.md), [sent] when tafs
 * cloud sent it at once as the person's next message, and [held] for what waits in that chat to go once the taf is done.
 */
@Serializable
data class Steered(val run: String? = null, val status: String = "", val sent: SteerSent? = null, val held: SteerWords? = null)

/** The run a held message went as, and its chat. */
@Serializable
data class SteerSent(val run: String = "", val session: String = "")

/** A person's words tafs cloud holds or didn't send, with when, and why for one not sent (its words, shown as they are). */
@Serializable
data class SteerWords(val text: String = "", val at: String = "", val why: String? = null)

/**
 * The thread's `steering`, as the app shows it: what the run at work hasn't read yet ([untaken], with the run's [status]), what waits
 * for the taf to be done, and what a stopped run never read.
 */
@Serializable
data class WireSteering(
  val run: String? = null,
  val status: String = "",
  val untaken: List<SteerWords> = emptyList(),
  val held: SteerWords? = null,
  @SerialName("not_sent") val notSent: List<SteerWords> = emptyList(),
) {
  /** What the run hasn't read yet and still can: none once it's over (as iOS reads the same statuses). */
  val unread: List<SteerWords> get() = if (status in RUN_OVER) emptyList() else untaken.filter { it.text.isNotBlank() }

  /** The run waits on its person: it reads what's written once it carries on. */
  val paused: Boolean get() = status == "PAUSED"
}

/** A run's statuses once it's over, as tafs cloud says them. */
private val RUN_OVER = setOf("COMPLETED", "ERROR", "CANCELLED")

// MARK: Alerts

/** Where KIFF sends the account's held calls: an id, and the secret it signs them with, shown once. */
@Serializable
data class AlertTarget(val id: String, @SerialName("signing_secret") val signingSecret: String)

/** What tafs cloud says after a phone registers: whether this person's phones are alerted, and whether it holds a KIFF secret for the account. */
@Serializable
data class PushStatus(val answers: Boolean = false, val alerts: Boolean = false)

@Serializable
internal data class AlertsKept(val alerts: Boolean = false)

// MARK: KIFF's held calls

@Serializable
data class Breach(
  val outcome: String,
  val reason: String? = null,
  val limit: Long? = null,
  val quantity: String? = null,
  /** What the summed amount means, when KIFF could say. */
  val unit: String? = null,
  val scale: Int? = null,
  @SerialName("unit_unavailable") val unitUnavailable: Boolean? = null,
  @SerialName("unit_ambiguous") val unitAmbiguous: Boolean? = null,
  /** For a total: what it had used, what this call carries, and its window ("calendar_day"). */
  val used: Long? = null,
  val draw: Long? = null,
  val window: String? = null,
  /** For a total for each item apart: the argument it counts by, and the item this call was on ("invoice_id", "in_42"). */
  val per: String? = null,
  val value: String? = null,
)

/**
 * `POST /v1/tafs/{id}/holds/{exception}/allow` (docs/allow-from-now-on.md): tafs cloud's offer to change the Card so calls like a
 * held one go on their own, or why there's none ([none], with tafs cloud's [words]).
 */
@Serializable
data class AllowAnswer(val offer: AllowOffer? = null, val none: String? = null, val words: String? = null)

/** The offer: the narrowest change, what it would have let go over the last 30 days, and the draft KIFF holds for it. */
@Serializable
data class AllowOffer(
  val changes: List<AllowChange> = emptyList(),
  val would: AllowWould? = null,
  val draft: String = "",
  @SerialName("confirm_key") val confirmKey: String? = null,
  @SerialName("send_held") val sendHeld: Boolean = true,
  /** What rounding would give, named before any tap; absent when rounding changes nothing. The app never rounds. */
  val round: AllowRound? = null,
)

/** One limit the offer changes: on which Card (`mandate_id`), what kind, from what to what, in tafs cloud's words. */
@Serializable
data class AllowChange(
  @SerialName("mandate_id") val mandateId: String,
  val kind: String,
  val before: Long? = null,
  val after: Long? = null,
  val unit: String? = null,
  /** A total's or a count's window, as KIFF's draft writes it: the change moves the total in that window only. */
  val window: String? = null,
  /** A `resource` change: the grant's scope parameter, and the one value added to it. */
  val parameter: String? = null,
  val value: String? = null,
  @SerialName("words_before") val wordsBefore: String = "",
  @SerialName("words_after") val wordsAfter: String = "",
  val rounded: Boolean = false,
)

@Serializable
data class AllowWould(val calls: Int = 0, val words: String = "")

/**
 * The secure connection sheet's words for one key grant (docs/secure-connection.md), from tafs cloud's
 * `GET /v1/connect/grants/{grant}/sheet`, in the screen's language. The phone draws them and fills only `{last4}`, from the key it
 * pasted, and `{vendor}`, `{terms}` and `{privacy}` from this answer.
 */
@Serializable
data class SecureSheet(
  val vendor: SecureVendor = SecureVendor(),
  val title: String = "",
  val lines: List<SecureLine> = emptyList(),
  val paste: SecurePaste = SecurePaste(),
  val details: SecureDetails? = null,
  @SerialName("card_title") val cardTitle: String? = null,
  val legal: SecureLegal? = null,
  val button: String = "",
  val receipt: SecureReceipt? = null,
)

@Serializable
data class SecureVendor(val name: String = "", val logo: String? = null, val host: String? = null)

/** One plain line: `reads_only` or `may_change`, `sealed`, `disconnect`. The phone draws `text`. */
@Serializable
data class SecureLine(val kind: String = "", val text: String = "")

@Serializable
data class SecurePaste(
  val button: String = "",
  val what: String? = null,
  val pasted: String = "",
  val cleared: String? = null,
  /** What to do once the key is pasted ("Key pasted. Tap Connect"); none from a tafs cloud from before it. */
  val next: String? = null,
)

/** What removing a taf takes with it (`GET /v1/tafs/{id}/removal`): its apps that go, those that stay, and tafs cloud's words. */
@Serializable
data class RemovalPreview(val words: String? = null)

@Serializable
data class SecureDetails(val title: String = "", val lines: List<SecureDetail> = emptyList())

@Serializable
data class SecureDetail(val label: String = "", val value: String = "")

@Serializable
data class SecureLegal(val text: String = "", val terms: SecureLink? = null, val privacy: SecureLink? = null)

@Serializable
data class SecureLink(val words: String = "", val url: String = "")

@Serializable
data class SecureReceipt(val text: String = "", val disconnect: String? = null)

@Serializable
data class AllowRound(val after: Long? = null, val words: String = "")

/** A parameter's declared unit and decimal places ("EUR", 2). */
@Serializable
data class ParameterUnit(val unit: String, val scale: Int = 0)

/** A call KIFF holds for the owner's answer. */
@Serializable
data class CardException(
  val id: String,
  val subject: String,
  val action: String,
  @SerialName("entity_id") val entityId: String = "",
  val status: String = "held",
  val breaches: List<Breach> = emptyList(),
  val parameters: Map<String, Long>? = null,
  val reason: String? = null,
  /** KIFF's own words for why it's held, in the amount's unit: "$60 is over the $50 limit for one call". */
  @SerialName("reason_text") val reasonText: String? = null,
  /**
   * KIFF's answer to whether this hold offers "Allow this from now on" (docs/allow-from-now-on.md): held, every breach one a Card
   * change lifts, not a unit count or Coach's install, not one only the phone answers. Absent (a KIFF from before it): no.
   */
  val allowable: Boolean? = null,
  /**
   * KIFF's held words, as sent (held_words.go): what the call is (`summary`), each argument written out in full (`details`, one line
   * each, the recipient among them) and the money (`amount_text`). Read as JSON, so one that doesn't read leaves the call listed but
   * not approvable ([KiffMapping.held]), never unlisted.
   */
  val summary: JsonElement? = null,
  val details: JsonElement? = null,
  val amount: JsonElement? = null,
  @SerialName("amount_text") val amountText: JsonElement? = null,
  /** For a held money call, what it moves as KIFF read it (KIFF's `moves`), read apart ([bot.tafs.app.model.HeldMoves.read]). */
  val moves: JsonElement? = null,
  /** KIFF couldn't read the held gateway call's arguments: nobody can see what it would send. */
  @SerialName("arguments_unavailable") val argumentsUnavailable: JsonElement? = null,
  /** KIFF sent `arguments` that aren't an object, so there are none to write out ([KiffClient.heldCalls] reads it apart). */
  @kotlinx.serialization.Transient val argumentsUnread: Boolean = false,
  /** The units the held action declares for its parameters; absent for a bare number. */
  @SerialName("parameter_units") val parameterUnits: Map<String, ParameterUnit>? = null,
  @SerialName("units_unavailable") val unitsUnavailable: Boolean? = null,
  @SerialName("next_steps") val nextSteps: List<String>? = null,
  @SerialName("created_at") @Serializable(with = InstantAsString::class) val createdAt: Instant,
  @SerialName("expires_at") @Serializable(with = InstantAsString::class) val expiresAt: Instant? = null,
  /** The hold's accounting version: part of what the phone signs, so an answer counts only for the hold as it stood. */
  @SerialName("accounting_version") val accountingVersion: Int? = null,
  /** The held call's tool, as KIFF names it for people. */
  val title: String? = null,
  /** What a held gateway call asks, as KIFF keeps it: each argument as JSON, read as text where it is shown. */
  val arguments: Map<String, JsonElement>? = null,
  /** The proposal KIFF held: what its activity files the call under. */
  @SerialName("proposal_id") val proposalId: String? = null,
  /** KIFF's answer to whether approving once can pass this call (kiff/tafs#138); absent from an older response. */
  @SerialName("can_approve_once") val canApproveOnce: Boolean? = null,
  /** What kind of exception: a held call, or `card_unit`, a currency its Card has no limit for, which tafs cloud draws itself. */
  val kind: String? = null,
  /**
   * The taf's one line on why, kept by KIFF with the held call (its `kiff_reason`): the order as the owner knows it and the customer's
   * reason. The taf's words, from text a customer wrote: never signed, never used to decide, and never in place of KIFF's amount,
   * rule or action.
   */
  @SerialName("taf_reason") @Serializable(with = TafWords::class) val tafReason: String? = null,
  /** What the call is on, in the taf's words (its `kiff_about`): a business reference only, such as "Order 1042". As [tafReason]. */
  @SerialName("taf_about") @Serializable(with = TafWords::class) val tafAbout: String? = null,
  /**
   * A held step in the owner's own Chrome (docs/chrome.md, "The phone approval card"): what planque read of the page the step was
   * built on, masked, kept by KIFF on the hold. Absent for any other hold, and until KIFF carries it: the card is then as any hold.
   */
  @Serializable(with = TolerantBrowser::class) val browser: HeldBrowser? = null,
  /**
   * For a held sealed fill: KIFF's lower-case hex SHA-256 of the RFC 8785 JCS of [browser] as it serves it. Every answer to
   * such a hold signs it as `kiff.answer.v1`'s ninth line, and the card is drawn for Allow only when it's the served block's
   * own hash ([HeldBrowser.servedSha256]).
   */
  @SerialName("browser_sha256") val browserSha256: String? = null,
  /**
   * A held purchase (contracts/purchase.json, `approval.value`; docs/purchases.md): the case's id, version and digest and KIFF's
   * words for it, read by [PurchaseHold.read] so one bad block never hides the account's other held calls. Absent for any other hold.
   */
  val purchase: JsonElement? = null,
  /**
   * A held mail send in its parts, as it will leave (docs/approvals.md, "A held mail send"): KIFF builds it from the call's own
   * arguments, and only when all of it can be drawn. Read by [HeldMail.read], whole or not at all.
   */
  val mail: JsonElement? = null,
)

/** The taf's own words on a hold (`taf_reason`, `taf_about`): text, or none when they aren't text. They count neither way. */
object TafWords : kotlinx.serialization.KSerializer<String?> {
  override val descriptor = JsonElement.serializer().descriptor

  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): String? =
    ((decoder as kotlinx.serialization.json.JsonDecoder).decodeJsonElement() as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content

  override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: String?) {
    (encoder as kotlinx.serialization.json.JsonEncoder).encodeJsonElement(value?.let { kotlinx.serialization.json.JsonPrimitive(it) } ?: kotlinx.serialization.json.JsonNull)
  }
}

/**
 * A held call's `browser` block, read so one bad block never hides the account's other held calls. Whether it asks for a fill
 * ([HeldBrowser.needsRelease]) is read from the block as sent, before anything is drawn: a `release_fields`, `sealed_fill` or
 * `fill` that isn't null, or a block that isn't an object, so a fill is never allowed here on a guess (docs/chrome.md).
 */
object TolerantBrowser : kotlinx.serialization.KSerializer<HeldBrowser?> {
  override val descriptor = JsonElement.serializer().descriptor

  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): HeldBrowser? {
    val e = (decoder as kotlinx.serialization.json.JsonDecoder).decodeJsonElement()
    if (e is kotlinx.serialization.json.JsonNull) return null
    val o = e as? kotlinx.serialization.json.JsonObject ?: return HeldBrowser(needsRelease = true)
    val fill = listOf("release_fields", "sealed_fill", "fill").any { k -> o[k].let { it != null && it !is kotlinx.serialization.json.JsonNull } }
    val read = runCatching { decoder.json.decodeFromJsonElement(HeldBrowser.serializer(), o) }.getOrNull()
    return (read ?: HeldBrowser()).copy(needsRelease = fill, servedSha256 = servedSha256(o))
  }

  /** The block's own hash as KIFF computes it: hex SHA-256 of its RFC 8785 JCS. Null when it can't be put in that form. */
  fun servedSha256(o: kotlinx.serialization.json.JsonObject): String? = runCatching {
    java.security.MessageDigest.getInstance("SHA-256").digest(Jcs.canonical(o).toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
  }.getOrNull()


  override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: HeldBrowser?) {
    val json = (encoder as kotlinx.serialization.json.JsonEncoder).json
    encoder.encodeJsonElement(value?.let { json.encodeToJsonElement(HeldBrowser.serializer(), it) } ?: kotlinx.serialization.json.JsonNull)
  }
}

/** The page a held browser step acts on, in planque's words: the site, the action, an excerpt, a checkout's lines, which Chrome. */
@Serializable
data class HeldBrowser(
  /** The registrable domain, drawn large. */
  val site: String = "",
  /** The full origin, drawn small, as sent (punycode stays punycode). */
  val origin: String = "",
  /** planque's words for the step: the verb and the element's own visible label ("Click “Place order”"). */
  @SerialName("action_words") val actionWords: String = "",
  val context: HeldBrowserContext? = null,
  val checkout: HeldCheckout? = null,
  val chrome: HeldChrome? = null,
  /** It asks for a fill in the person's Chrome, read from the block as sent ([TolerantBrowser]): never allowed from the phone. */
  @kotlinx.serialization.Transient val needsRelease: Boolean = false,
  /** The block's own hash, as it was served ([TolerantBrowser.servedSha256]): what KIFF's `browser_sha256` must equal. */
  @kotlinx.serialization.Transient val servedSha256: String? = null,
)

@Serializable
data class HeldBrowserContext(val title: String? = null, val text: String? = null)

/** A checkout's lines as read at that moment; its total and currency are KIFF's `amount`, drawn as any hold's. */
@Serializable
data class HeldCheckout(val lines: List<HeldCheckoutLine> = emptyList())

@Serializable
data class HeldCheckoutLine(val item: String = "", val quantity: JsonElement? = null, val price: JsonElement? = null)

@Serializable
data class HeldChrome(val id: String = "", val name: String = "")

@Serializable
data class CardExceptions(val exceptions: List<CardException> = emptyList())

/**
 * KIFF's held calls as the phone read them, each on its own: [exceptions] every one that reads, and [unread] how many KIFF listed
 * that couldn't be read. One that can't be read never hides the others or stops the account's read.
 */
data class HeldRead(val exceptions: List<CardException>, val unread: Int = 0)

// MARK: KIFF's activity

/** How the call ended at the tool: done, refused_by_tool, not_sent, sending, unknown or not_recorded. */
@Serializable
data class ToolOutcome(
  val status: String,
  val message: String? = null,
  /** Who refused a call KIFF allowed, as KIFF types it: `connection` for the connection, before anything was sent. */
  @SerialName("refused_by") val refusedBy: String? = null,
  /** The connection's machine code for why; the words come from [ActivityCall.detail]. */
  val code: String? = null,
  /**
   * Whether a Card total kept this call: `false` when none did (the vendor refused, nothing was done, and the Card's limit counts
   * what's done, so the draw was given back). None from an older KIFF: the app keeps today's line.
   */
  val counted: Boolean? = null,
)

/** The money a call moves, as a decimal string and its unit ("150.00", "EUR"). A gateway call's integer amount has no unit. */
@Serializable
data class ActivityAmount(val value: String, val unit: String? = null)

/** One call of the account's, as KIFF's activity records it: what a taf did, newest first, with the tool's title for people. */
@Serializable
data class ActivityCall(
  @SerialName("proposal_id") val proposalId: String,
  @SerialName("action_name") val actionName: String,
  val title: String? = null,
  @SerialName("actor_id") val actorId: String? = null,
  val outcome: String,
  @SerialName("created_at") @Serializable(with = InstantAsString::class) val createdAt: Instant,
  val held: Boolean = false,
  @SerialName("tool_outcome") val toolOutcome: ToolOutcome? = null,
  val amount: ActivityAmount? = null,
  @SerialName("read_only") val readOnly: Boolean? = null,
  @SerialName("entity_id") val entityId: String? = null,
  @SerialName("on_hash") val onHash: String? = null,
  @SerialName("on_arg") val onArg: String? = null,
  val answer: RecordAnswer? = null,
  val receipt: RecordReceipt? = null,
  val reasons: List<String>? = null,
  @SerialName("made_at") @Serializable(with = InstantAsString::class) val madeAt: Instant? = null,
  val reason: String? = null,
  /** KIFF's words for what happened to the call, when it gives them (a connection's refusal). */
  val detail: String? = null,
  /** KIFF: the call's tool moves money (by its owner-approved profile) and the call was sent. Only then did money move. */
  val payment: Boolean? = null,
  /** A purchase's line: the case its signed receipt is read by (`GET /v1/me/purchases/{case_id}/receipt`). */
  @SerialName("case_id") val caseId: String? = null,
)

@Serializable
data class ActivityCalls(val calls: List<ActivityCall> = emptyList())

/**
 * The tafs' scheduled work still to come on a range of dates (`GET /v1/calendar`, kiff/tafs#534). tafs cloud computes every
 * occurrence in the account's zone and gives each its day, time and minute there, so the app places it without converting a zone.
 */
@Serializable
data class CalendarRead(
  @SerialName("time_zone") val timeZone: String = "UTC",
  val from: String = "",
  val to: String = "",
  @SerialName("events") val rawEvents: List<kotlinx.serialization.json.JsonElement> = emptyList(),
  /** The dates with an event, so the app marks them. */
  val days: List<String> = emptyList(),
  /** tafs cloud's line for the range: "3 to come", "Nothing scheduled in these days", "Halted: nothing runs until it's resumed". */
  val words: String = "",
  /** Some events were left out: more than one read answers. */
  val more: Boolean = false,
  /** The account is halted: nothing runs, so nothing is to come. */
  val halted: Boolean = false,
) {
  /** The events this app can read: one it can't is left out, never the read. */
  val events: List<CalendarEvent> by lazy {
    rawEvents.mapNotNull { runCatching { KiffClient.json.decodeFromJsonElement(CalendarEvent.serializer(), it) }.getOrNull() }
  }
}

/** One occurrence: a live schedule's firing, a follow-up the taf set itself, or a run's next try. */
@Serializable
data class CalendarEvent(
  /** The taf it belongs to (tafs cloud's id), its name and its colour. */
  val taf: String,
  val name: String = "",
  val color: Int = 0,
  /** `schedule`, `follow_up` or `retry`. */
  val kind: String = "schedule",
  /** The instant, RFC 3339 in UTC, as tafs cloud wrote it. */
  val at: String,
  /** Its date, time of day and minutes since midnight, in the account's zone. */
  val day: String,
  val time: String,
  val minute: Int,
  /** What it is, in tafs cloud's words. */
  val words: String = "",
  /** How many firings it stands for: tafs cloud folds a day of a dense schedule into one event. */
  @SerialName("count") val rawCount: Int = 1,
) {
  val id: String get() = "$taf|$kind|$at"
  val count: Int get() = rawCount.coerceAtLeast(1)
}


/**
 * `setting_up`, read item by item: an item that isn't one, or has a field of the wrong kind, reads as
 * nameless and is skipped (`KiffMapping.settingUp`), never failing Home's read, as on iPhone and iPad.
 */
object SettingUpList : kotlinx.serialization.KSerializer<List<HomeSettingUp>> {
  private val items = kotlinx.serialization.builtins.ListSerializer(JsonElement.serializer())
  override val descriptor = items.descriptor
  override fun serialize(encoder: kotlinx.serialization.encoding.Encoder, value: List<HomeSettingUp>) =
    kotlinx.serialization.builtins.ListSerializer(HomeSettingUp.serializer()).serialize(encoder, value)
  override fun deserialize(decoder: kotlinx.serialization.encoding.Decoder): List<HomeSettingUp> {
    val json = (decoder as? kotlinx.serialization.json.JsonDecoder)?.json ?: return emptyList()
    return items.deserialize(decoder).map { runCatching { json.decodeFromJsonElement(HomeSettingUp.serializer(), it) }.getOrDefault(HomeSettingUp()) }
  }
}

/** A taf whose setup stopped partway, as `GET /v1/home` lists it: its name, its colour and the Coach chat that finishes it. No state. */
@Serializable
data class HomeSettingUp(
  /** Read leniently: an item with no name is skipped (`KiffMapping.settingUp`), never the whole Home with it. */
  val name: String = "",
  @SerialName("kiff_agent") val kiffAgent: String = "",
  val color: Int = 0,
  val finish: HomeFinish? = null,
  /** For the person who started it only: dropping it, in tafs cloud's words, and the Cards the phone revokes first. */
  val discard: HomeDiscard? = null,
  /** With neither finish nor discard: why there's no way in, in tafs cloud's words ("Someone else is setting this up…"). */
  val note: String? = null,
)

/** Discarding a taf being set up (docs/api.md): the Cards in force on its agent, and every word the button and its question say. */
@Serializable
data class HomeDiscard(val cards: List<String> = emptyList(), val words: HomeDiscardWords = HomeDiscardWords())

@Serializable
data class HomeDiscardWords(val button: String = "", val title: String = "", val text: String = "", val yes: String = "", val no: String = "") {
  /** Every word there: the app has none of its own for this. */
  val usable: Boolean get() = listOf(button, title, text, yes, no).all { it.isNotBlank() }
}

/**
 * A file the account's tafs delivered (`GET /v1/files`, `/v1/files/{id}`, `/download`; docs/api.md, contracts/files-*.json): its taf
 * by id and by the name tafs has for it now (null once the taf is gone), its run and chat, and, for one file, its preview as plain
 * text or a link to its bytes for a minute.
 */
@Serializable
data class WireFile(
  val id: String,
  val taf: String? = null,
  @SerialName("taf_name") val tafName: String? = null,
  val run: String? = null,
  val chat: String? = null,
  val name: String,
  @SerialName("media_type") val mediaType: String,
  val size: Long = 0,
  val created: String,
  val expires: String,
  val preview: String? = null,
  @SerialName("preview_truncated") val previewTruncated: Boolean = false,
  val url: String? = null,
)

/** One page of the account's files, newest first, and the id to read the next page after (`?after=`), none after the last. */
@Serializable
data class WireFiles(val files: List<WireFile> = emptyList(), val next: String? = null)

/** `DELETE /v1/files/{id}`'s answer. */
@Serializable
data class WireFileDeleted(val deleted: Boolean = false)

/**
 * The days the person asked from their watch (`GET /v1/watch/days`; docs/android-app.md, From your watch), newest first, and
 * `today` in the account's zone where tafs cloud gives it. Each day is read on its own ([WireWatchDay]): one that can't be read is
 * left out, never the list.
 */
@Serializable
data class WireWatchDays(val today: String? = null, val days: List<JsonElement> = emptyList())

/** One watch day: `yyyy-mm-dd` in the account's zone, and how many requests. */
@Serializable
data class WireWatchDay(val date: String, val count: Int)

/**
 * One day's turns from the watch (`GET /v1/watch/days/{date}`), oldest first, each read on its own ([WireWatchTurn]): one that
 * can't be read is left out, never the day.
 */
@Serializable
data class WireWatchTurns(val date: String? = null, val turns: List<JsonElement> = emptyList())

/**
 * What was said and when, the taf that took it (none when no taf could), its state, the taf's line where there is one, tafs cloud's
 * words for the state, and the turn it replies to.
 */
@Serializable
data class WireWatchTurn(
  val id: String,
  val said: String,
  @SerialName("said_at") val saidAt: String = "",
  val taf: WatchAskTaf? = null,
  val state: String = "",
  val line: String? = null,
  val words: String = "",
  @SerialName("reply_to") val replyTo: String? = null,
  /** The answer went on past its line (a Coach answer cut at 140): the whole is read on a tap (`GET /v1/watch/asks/{id}?full=1`). */
  val more: Boolean = false,
)
