package bot.tafs.app.kiff

import bot.tafs.app.model.InstantAsString
import java.time.Instant
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNames
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

// A taf's doors (docs/doors.md): where work reaches it from outside the app, with the answer going back the same way.
// tafs cloud keeps them; the phone opens, pairs and closes them with the owner's session. Read leniently: a field
// tafs cloud adds later, or one the app can't read, never stops a door being shown.

/**
 * A sender the owner paired with a door; tafs pairs the owner's own sign-in email itself. On a door "From another application"
 * (`api`), an application's key: its id (`key_id` there), name, last four characters and when it was made and last used, never
 * the key itself, which tafs cloud shows once, when it's made (docs/doors.md).
 */
@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class DoorKey(
  @JsonNames("key_id") val id: String,
  val name: String? = null,
  /** Paired by tafs: the owner's own sign-in email. */
  val auto: Boolean = false,
  val last4: String? = null,
  @SerialName("made_at") val madeAt: String? = null,
  @SerialName("last_used_at") val lastUsedAt: String? = null,
)

/** One door: an email address or a WhatsApp number. */
@Serializable
data class Door(
  val id: String,
  val app: String,
  val kind: String,
  val label: String,
  val open: Boolean = false,
  val address: String = "",
  /** "proven": it can tell who wrote, so it holds keys. "none": everything knocks. */
  val proof: String = "none",
  /** How it knows who's writing, in a line. */
  val how: String = "",
  val keys: List<DoorKey> = emptyList(),
  /** Today's messages from the owner and paired senders, and their cap. */
  val today: Int = 0,
  val limit: Int = 0,
  val resting: Boolean = false,
  /** Today's messages from anyone else, and their own cap. */
  @SerialName("others_today") val othersToday: Int? = null,
  @SerialName("others_limit") val othersLimit: Int? = null,
  /**
   * How the door answers (tafs cloud's `replies`): "ask" holds each reply to someone outside for the owner, "auto" sends it on
   * its own. Read as tafs cloud sends it: only "auto" sends by itself, so anything else is drawn as held.
   */
  val replies: String = "ask",
  /** Whether a proven sender who isn't paired starts work, as a key does (`proven_senders`): email doors only. */
  @SerialName("proven_senders") val provenSenders: Boolean = false,
  /** tafs cloud's words for the door, shown as they are: where it stands, what a tap on it does, and where its settings are. */
  val words: DoorText? = null,
  /** A Slack or Telegram door's bot connection, a Slack door's channel, and planque's subscription: removing the door removes that subscription first. */
  val grant: String? = null,
  val channel: String? = null,
  val trigger: String? = null,
  /** A door "From another application" (`api`): today's requests and those waiting. None on any other door. */
  val counts: DoorCounts? = null,
  /** A door "From another application" (`api`): the last request's state and when. None on any other door. */
  @SerialName("last_request") val lastRequest: DoorLastRequest? = null,
  /** A phone door's own greeting, as tafs cloud keeps it: the owner's opening and its language. None: the line's own greeting. */
  val greeting: DoorGreeting? = null,
) {
  val holdsKeys: Boolean get() = proof == "proven"
}

/** What a phone door says first: the owner's [opening], in [language], before tafs cloud's own line (docs/doors.md). */
@Serializable
data class DoorGreeting(val opening: String, val language: String)

/**
 * A phone door's greeting sheet, in tafs cloud's words: its name and line, the field's hint, tafs cloud's own line said after
 * the opening (drawn as it is, never edited), the fingerprint prompt's words, and the languages a greeting can be set in today.
 * Drawn only [whole]: no words callers hear, and no signed change, come from the app's own words.
 */
@Serializable
data class GreetingText(
  val title: String = "",
  val line: String = "",
  val hint: String = "",
  @SerialName("fixed_line") val fixedLine: String = "",
  @SerialName("on_prompt") val onPrompt: String = "",
  /**
   * Why an opening with markup can't be saved, in tafs cloud's words: drawn under the field while the opening holds `<`, `>`,
   * `&`, `{` or `}` (Save is off then, with or without them: tafs cloud refuses them in a greeting).
   */
  val markup: String = "",
  /** Clearing it, back to the line's own greeting: offered only while a greeting is set, and only with these words. */
  val clear: String = "",
  val languages: List<GreetingLanguage> = emptyList(),
) {
  val whole: Boolean get() = title.isNotBlank() && line.isNotBlank() && fixedLine.isNotBlank() && onPrompt.isNotBlank() &&
    languages.isNotEmpty() && languages.all { it.code.isNotBlank() && it.name.isNotBlank() }

  /** tafs cloud's own line as callers would hear it in [language]: that language's, else the sheet's. */
  fun fixedLineIn(language: String): String = languages.firstOrNull { it.code == language }?.fixedLine?.takeIf { it.isNotBlank() } ?: fixedLine

  companion object {
    /** The sheet's words, only when tafs cloud serves them whole; anything else (absent, partial, another shape) draws no sheet. */
    fun read(json: kotlinx.serialization.json.JsonElement?): GreetingText? =
      json?.let { runCatching { KiffClient.json.decodeFromJsonElement(serializer(), it) }.getOrNull() }?.takeIf { it.whole }
  }
}

@Serializable
data class GreetingLanguage(val code: String, val name: String, @SerialName("fixed_line") val fixedLine: String = "")

/** The opening at most, as tafs cloud takes it (doors/greeting.ts): the field stops there. */
const val GREETING_OPENING_MAX = 300

/** An opening tafs cloud refuses: it may not hold `<`, `>`, `&`, `{` or `}` (speech markup, or a fill), so it's never sent. */
fun greetingHasMarkup(opening: String): Boolean = opening.any { it in "<>&{}" }

/** Setting a phone door's greeting: the greeting alone, as tafs cloud requires, in the exact bytes that are signed. */
fun doorGreetingBody(opening: String, language: String): ByteArray =
  KiffClient.json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), kotlinx.serialization.json.buildJsonObject {
    put("greeting", kotlinx.serialization.json.buildJsonObject {
      put("opening", kotlinx.serialization.json.JsonPrimitive(opening))
      put("language", kotlinx.serialization.json.JsonPrimitive(language))
    })
  }).toByteArray()

/** Clearing it: the line's own greeting again. Never signed. */
val GREETING_CLEAR_BODY: ByteArray = """{"greeting":null}""".toByteArray()

@Serializable
data class DoorCounts(val today: Int? = null, val waiting: Int? = null)

/** An `api` door's last request: its state, when, and tafs cloud's word for the state in the reader's language, drawn as given. */
@Serializable
data class DoorLastRequest(val status: String, val at: String, val words: String? = null)

/**
 * An `api` door's screens and its signed calls: drawn wherever tafs cloud sends them. tafs cloud's own switch (`TAFS_API_DOORS`,
 * per account) decides: off for an account, Coach drafts no door, the list carries no `api` door and its routes answer 404, so
 * there is nothing here to draw. The app never decides it.
 */
object ApiDoorFeature {
  const val on = true
}

/**
 * A key an `api` door's New key made: the key itself, in this one answer only (tafs cloud keeps only its hash), held by the app
 * until its screen closes, never stored. Then its id, last four and when it was made, as the list shows it from then on.
 */
@Serializable
data class IssuedKey(val id: String, val key: String, val last4: String, @SerialName("made_at") val madeAt: String)

/** A door's words from tafs cloud (docs/doors.md, "The door's words"). */
@Serializable
data class DoorText(
  val state: String? = null,
  val tap: String? = null,
  val settings: String? = null,
  /** Pairing by hand: the field's hint. */
  @SerialName("pair_hint") val pairHint: String? = null,
  /** Pairing from a sender's own message, when that's the door's way: said on its panel. */
  @SerialName("pair_from_knock") val pairFromKnock: String? = null,
  /** An email door that proves who writes: tafs cloud's lines for "answers anyone proven" and "sends its replies by itself". */
  @SerialName("proven_senders") val provenSenders: DoorSettingText? = null,
  val replies: DoorSettingText? = null,
  /** Pairing's ⓘ sheet, as served: read apart ([pairSheetShown]), so a sheet that isn't whole takes nothing else with it. */
  @SerialName("pair_sheet") val pairSheet: kotlinx.serialization.json.JsonElement? = null,
  /** A phone door's greeting sheet, as served: read apart ([greetingShown]), so words that aren't whole take nothing else with them. */
  val greeting: kotlinx.serialization.json.JsonElement? = null,
) {
  /** Pairing's ⓘ sheet, only when tafs cloud serves it whole. */
  val pairSheetShown: SettingSheet? get() = SettingSheet.read(pairSheet)

  /** The greeting sheet's words, only when tafs cloud serves them whole. */
  val greetingShown: GreetingText? get() = GreetingText.read(greeting)
}

/**
 * One of a door's answer settings, in tafs cloud's words: its name, what turning it on does, and the fingerprint prompt's words
 * when it's turned on. The switch is drawn only with all three: no setting that lets a taf write to strangers is drawn in the
 * app's own words.
 */
@Serializable
data class DoorSettingText(
  val title: String = "",
  val line: String = "",
  @SerialName("on_prompt") val onPrompt: String = "",
  /** Its ⓘ sheet, as served: read apart ([sheetShown]), so a sheet that isn't whole takes nothing else with it. */
  val sheet: kotlinx.serialization.json.JsonElement? = null,
) {
  val whole: Boolean get() = title.isNotBlank() && line.isNotBlank() && onPrompt.isNotBlank()

  /** Its ⓘ sheet, only when tafs cloud serves it whole. */
  val sheetShown: SettingSheet? get() = SettingSheet.read(sheet)
}

/** An app a door can open on here. */
@Serializable
data class DoorApp(
  val id: String,
  val label: String,
  val kind: String,
  val proof: String = "none",
  val how: String = "",
  /** A door that listens through one of the owner's bot connections: planque's provider for it, and the step's words. */
  val bot: DoorBot? = null,
)

/** Which connections a bot door listens through (planque's `provider`), and tafs cloud's words for picking one. */
@Serializable
data class DoorBot(val provider: String, val words: DoorBotWords = DoorBotWords())

/** `none`: no such connection for the taf yet, and how to make one. `pick`: the question over the list. */
@Serializable
data class DoorBotWords(val none: String = "", val pick: String = "")

/** Someone without a key wrote: the owner decides. */
@Serializable
data class Knock(
  val id: String,
  val door: String,
  val app: String,
  val from: String,
  val name: String? = null,
  /** "pass", "fail" (the sender check failed) or "none" (the door can't tell). */
  val proof: String = "none",
  val subject: String? = null,
  val text: String = "",
  val attachments: Int = 0,
  @Serializable(with = InstantAsString::class) val at: Instant,
  val state: String = "open",
  /**
   * Not a message: the line saying the door had its day's messages, from the owner and paired senders ("keys") or from
   * anyone else ("others"), and how many more were dropped.
   */
  val rest: String? = null,
  val dropped: Int = 0,
  /** Its sender was paired from it; the message still waits. */
  val paired: Boolean = false,
  /** The mail thread it's on, while the door keeps cases (`contracts/doors-covered.json`); null from a door that keeps none. */
  val case: String? = null,
) {
  val isLine: Boolean get() = rest != null

  /** Who wrote, as the owner reads it. */
  val who: String get() = name?.let { "$it ($from)" } ?: from
}

/**
 * A taf's doors, the apps they can open on and the knocks waiting, each read on its own: a door, an app or a knock this build
 * can't read (a kind it doesn't know yet, say) is left out, and never hides the others (docs/doors.md).
 */
@Serializable
data class DoorsRead(
  @Serializable(with = EachDoor::class) val doors: List<Door> = emptyList(),
  @Serializable(with = EachDoorApp::class) val apps: List<DoorApp> = emptyList(),
  @Serializable(with = EachKnock::class) val knocks: List<Knock> = emptyList(),
  /** Replies the taf wrote to someone outside, waiting for the owner to send them (docs/doors.md). */
  @Serializable(with = EachHeldReply::class) val replies: List<HeldReply> = emptyList(),
  /** Writers the taf couldn't answer, held for the owner with nothing drafted (docs/doors.md). */
  @Serializable(with = EachUnanswered::class) val unanswered: List<Unanswered> = emptyList(),
  /** The door tools and their Cards still to give, while the taf has an open email door (docs/doors.md, "Connecting them"). */
  @SerialName("send_connect") @Serializable(with = LenientSendConnect::class) val sendConnect: DoorSendConnect? = null,
  /** A phone line Coach proposed for the taf, and the one step it still needs before its claim (docs/doors.md, "A phone line"). */
  @SerialName("phone_connect") @Serializable(with = LenientPhoneConnect::class) val phoneConnect: PhoneConnect? = null,
)

/**
 * A phone line proposed for a taf, and what the person still gives before the taf claims it (`phone_connect`, docs/doors.md,
 * "A line proposed, signed and claimed"), one step at a time: the callers' [notice] to confirm; the account's two relay tools
 * to [connect]; the taf's phone [card] to sign; then [claim]. The number is [line]'s, as tafs cloud proposed it, never read
 * from words. The phone signs a batch or a Card only after [PhoneConnectCheck] holds it to [line].
 */
@Serializable
data class PhoneConnect(
  val words: Words = Words(),
  val line: Line = Line(),
  /** tafs cloud's words for the callers' notice the person confirms before anything is connected or drafted. */
  val notice: String? = null,
  val connect: CoachConnect? = null,
  val card: CoachCardDraft? = null,
  val claim: Boolean = false,
) {
  /** tafs cloud's words: the title and intro, and, when it serves them, the notice's confirm and the claim's start. */
  @Serializable
  data class Words(val title: String = "", val intro: String = "", val confirm: String = "", val claim: String = "")

  @Serializable
  data class Line(val number: String = "", val country: String = "", val type: String = "", val credits: Long = 0, val until: String = "")

  /** The line the batch and the Card are checked against. */
  val checked: PhoneLine get() = PhoneLine(number = line.number, country = line.country, type = line.type, credits = line.credits)

  /** How many of the four steps this read offers: a step is drawn only when it's exactly one. */
  val steps: Int get() = listOf(!notice.isNullOrBlank(), connect != null, card != null, claim).count { it }
}

/** Drawn only with its title, a line and exactly one step: anything else reads as none. */
object LenientPhoneConnect : LenientOne<PhoneConnect>(PhoneConnect.serializer(), {
  it.words.title.isNotBlank() && it.line.number.isNotBlank() && it.line.credits > 0 && it.steps == 1
})

/**
 * A taf's door tools and their Cards for the owner to give (`send_connect`, docs/doors.md): while a tool isn't connected, the
 * batch for KIFF's gateway with a line for each tool; once both are, the Cards' draft with KIFF's words for each. All in tafs
 * cloud's and KIFF's words. The phone signs either only after [DoorSendCheck] holds it to the step's words.
 */
@Serializable
data class DoorSendConnect(val words: SendWords = SendWords(), val connect: CoachConnect? = null, val card: CoachCardDraft? = null) {
  /**
   * [rule], with door_answer: what its Card sets ("Answers to these addresses, up to {count} a day, go without asking; any other
   * send asks you"), drawn in place of [other]. `{count}` is a slot the app fills from the door_answer Card it signs.
   */
  @Serializable
  data class SendWords(val title: String = "", val intro: String = "", val other: String = "", val rule: String = "")

  /**
   * The line under the tools or Cards: tafs cloud's [SendWords.rule] with `{count}` filled from the door_answer Card this step
   * signs ([DoorSendCheck.answerLimit]), so the count said is the one signed. Without a rule, a Card to read the count from or
   * the slot in the rule, tafs cloud's [SendWords.other], as before: the app never says a count it can't read from the Card.
   */
  val anyOtherLine: String
    get() {
      val count = card?.body?.let { DoorSendCheck.answerLimit(it) }
      return if (count != null && RULE_COUNT in words.rule) words.rule.replace(RULE_COUNT, java.text.NumberFormat.getIntegerInstance().format(count)) else words.other
    }

  companion object {
    /** The slot in [SendWords.rule] (tafs cloud's `DOOR_RULE_COUNT`). */
    const val RULE_COUNT = "{count}"
  }
}

/** Drawn only with its title, and either the batch or the Cards, never both: anything else reads as none. */
object LenientSendConnect : LenientOne<DoorSendConnect>(DoorSendConnect.serializer(), { it.words.title.isNotBlank() && (it.connect != null) != (it.card != null) })

/**
 * A reply a door's taf wrote to someone outside, held until the owner sends it: who it goes to, its subject, the exact [text]
 * that would go, and [textSha256], tafs cloud's hash of that text, which Send names so only the text read goes.
 */
@Serializable
data class HeldReply(
  val run: String,
  val door: String,
  val to: String,
  val subject: String? = null,
  val text: String,
  @Serializable(with = InstantAsString::class) val at: Instant,
  @SerialName("text_sha256") val textSha256: String,
  /** tafs cloud's words for it, in the person's language; absent from a tafs cloud before them. */
  val words: HeldReplyWords? = null,
  /**
   * Why it waits, in tafs cloud's words and the person's language (a link to a site the door doesn't allow, a file id, another
   * sender): one line each, absent when it waits only because the door's replies ask first. Read leniently: what isn't a line is
   * left out and marked [HeldConcerns.unread], never the reply.
   */
  @SerialName("concerns") @Serializable(with = HeldConcernsReader::class) val heldConcerns: HeldConcerns = HeldConcerns(),
  /** The mail thread it's on, while the door keeps cases (`contracts/doors-covered.json`); null from a door that keeps none. */
  val case: String? = null,
) {
  /** The reasons as drawn: each with no direction character, blank ones left out. */
  val concerns: List<String> get() = heldConcerns.lines
}

/**
 * A held reply's reasons as read: its lines, and whether tafs cloud sent something this build couldn't read (not a list of lines,
 * or an entry that isn't a line with words), so the card says so and never looks like a reply held only because its door holds
 * every reply. As the iPhone reads them.
 */
data class HeldConcerns(val lines: List<String> = emptyList(), val unread: Boolean = false)

internal object HeldConcernsReader : KSerializer<HeldConcerns> {
  private val list = ListSerializer(String.serializer())
  override val descriptor = list.descriptor

  override fun deserialize(decoder: Decoder): HeldConcerns {
    val json = decoder as? JsonDecoder ?: return HeldConcerns(list.deserialize(decoder))
    val element = json.decodeJsonElement()
    if (element is JsonNull) return HeldConcerns()
    val array = element as? JsonArray ?: return HeldConcerns(unread = true)
    val lines = array.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content }
      .map { KiffMapping.visible(it).trim() }.filter { it.isNotEmpty() }
    return HeldConcerns(lines, unread = lines.size < array.size)
  }

  override fun serialize(encoder: Encoder, value: HeldConcerns) = list.serialize(encoder, value.lines)
}

/** tafs cloud's words for a held reply: its line, the two buttons, the fingerprint's prompt, and what a changed reply says. */
@Serializable
data class HeldReplyWords(
  val line: String = "",
  val send: String = "",
  val discard: String = "",
  val prompt: String = "",
  val changed: String = "",
)

/**
 * A door's writer the taf couldn't answer (docs/doors.md): nothing was drafted to them, so there's no text. [cantDo] is tafs
 * cloud's reason (`no_app`, `other`, `unfinished`); the owner connects an app, answers in their own words, or ignores it.
 */
@Serializable
data class Unanswered(
  val run: String,
  val door: String,
  val to: String,
  val subject: String? = null,
  @Serializable(with = InstantAsString::class) val at: Instant,
  @SerialName("cant_do") val cantDo: String,
  /** tafs cloud's words for it, in the person's language. */
  val words: UnansweredWords? = null,
  /** The mail thread it's on, while the door keeps cases (`contracts/doors-covered.json`); null from a door that keeps none. */
  val case: String? = null,
)

/**
 * tafs cloud's words for a writer the taf couldn't answer: its line, Connect an app (only when an app is missing), Answer them
 * yourself, Ignore, the fingerprint's prompt, and what a changed answer says.
 */
@Serializable
data class UnansweredWords(
  val line: String = "",
  val connect: String? = null,
  val reply: String = "",
  val ignore: String = "",
  val prompt: String = "",
  val changed: String = "",
  /**
   * Add to the setup (only for `needs_setup`), and [setupText], the need written in: it only fills the taf's Improve message box,
   * for the owner to read and send.
   */
  val setup: String? = null,
  @SerialName("setup_text") val setupText: String? = null,
)

/** A JSON list read one item at a time: an item that can't be read is left out, never the list. */
open class EachReadable<T>(private val item: KSerializer<T>) : KSerializer<List<T>> {
  private val list = ListSerializer(item)
  override val descriptor = list.descriptor

  override fun deserialize(decoder: Decoder): List<T> {
    val json = decoder as? JsonDecoder ?: return list.deserialize(decoder)
    val array = json.decodeJsonElement() as? JsonArray ?: return emptyList()
    return array.mapNotNull { runCatching { json.json.decodeFromJsonElement(item, it) }.getOrNull() }
  }

  override fun serialize(encoder: Encoder, value: List<T>) = list.serialize(encoder, value)
}

internal object EachDoor : EachReadable<Door>(Door.serializer())
internal object EachDoorApp : EachReadable<DoorApp>(DoorApp.serializer())
internal object EachKnock : EachReadable<Knock>(Knock.serializer())
internal object EachHeldReply : EachReadable<HeldReply>(HeldReply.serializer())
internal object EachUnanswered : EachReadable<Unanswered>(Unanswered.serializer())

@Serializable
internal data class DoorResponse(val door: Door)

@Serializable
internal data class KnockAnswered(val state: String = "")

/** A held reply set aside, as tafs cloud answers it: its run and "set_aside". */
@kotlinx.serialization.Serializable
data class HeldReplySetAside(val run: String = "", val state: String = "")

/** A door's message or its answer: which door, who wrote and the email's subject; on the answer, whether it went back. */
@Serializable
data class WireDoorMark(
  val app: String,
  val from: String? = null,
  val subject: String? = null,
  /** "sent", "not_sent" or "pending"; null on the message itself. */
  val reply: String? = null,
  val why: String? = null,
)

/**
 * The door Coach drafted for a taf (`GET /v1/tafs/{id}/doors/drafts/{draft}`, `contracts/doors-api-draft.json`), as the owner
 * approves it. What's drawn is read from `body`, the bytes the phone signs and sends, never from the `draft` copy beside it, so
 * the owner approves exactly what they see (as iOS's `DoorDraft`).
 */
class DoorDraft(val id: String, val draft: Draft, val body: ByteArray) {
  /** One field the application sends: its name, its type, a string's most characters, and for a choice its values. */
  @Serializable
  data class Field(val name: String, val type: String = "", val values: List<String>? = null, val max: Long? = null)

  /** The application's name, the fields it sends, what the taf does with them, what it gets back, and whether its own words go back. */
  data class Draft(val name: String, val fields: List<Field>, val job: String, val outcomes: List<String>, val text: Boolean)

  companion object {
    /** The only keys a drafted door's signed `body`, its `draft` and each field may carry (vectors/door-draft-keys.json). */
    val BODY_KEYS = setOf("kind", "draft_id", "draft")
    val DRAFT_KEYS = setOf("name", "fields", "job", "outcomes", "text")
    val FIELD_KEYS = setOf("name", "type", "max", "values")
    val FIELD_TYPES = setOf("string", "number", "boolean", "enum")

    /**
     * Read from tafs cloud's answer, from `body` alone. The whole body is signed, so every key of it is drawn or nothing is:
     * null (no card, no Approve) for a body, draft or field with a key the card doesn't draw (null counts as a value), a field
     * it can't read (no name, an unknown type, `max` off a string or not a positive whole number, `values` off an enum or not
     * text, an enum without values), `fields` or `outcomes` that aren't lists of what they hold, `text` that isn't true or false,
     * a body that names another draft, one that isn't an `api` door's, or a draft with no name or job. Also null for a name, a
     * job, a field's name, an enum's value or an outcome holding a hidden character ([drawable]), since what's drawn could then
     * read otherwise than what's signed.
     */
    fun read(json: String): DoorDraft? {
      val answer = runCatching { KiffClient.json.parseToJsonElement(json) }.getOrNull() as? JsonObject ?: return null
      val id = text(answer["draft_id"]) ?: return null
      val body = answer["body"] as? JsonObject ?: return null
      if (!BODY_KEYS.containsAll(body.keys) || text(body["kind"]) != "api") return null
      if ("draft_id" in body && text(body["draft_id"]) != id) return null
      val drawn = body["draft"] as? JsonObject ?: return null
      if (!DRAFT_KEYS.containsAll(drawn.keys)) return null
      if (!drawable(text(drawn["name"])) || !drawable(text(drawn["job"]))) return null
      val name = text(drawn["name"])?.trim().orEmpty()
      val job = text(drawn["job"])?.trim().orEmpty()
      // Each must draw as something: a name of only a variation selector, a combining mark or the joiners draws blank.
      if (!draws(name) || !draws(job)) return null
      val fields = listOf(drawn, "fields") { field(it) } ?: return null
      val outcomes = listOf(drawn, "outcomes") { text(it)?.takeIf(::drawable) } ?: return null
      val said = drawn["text"]
      val words = if (said == null) false else ((said as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull ?: return null)
      // RFC 8785: what's signed, and the same bytes sent.
      val canonical = Jcs.canonical(body).toByteArray(Charsets.UTF_8)
      return DoorDraft(id, Draft(name, fields, job, outcomes, words), canonical)
    }

    private fun text(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString }?.content

    /**
     * Whether text can be drawn as it's signed (vectors/door-draft-keys.json, as iOS's `drawable`): no control character (Cc, a
     * line feed included), no format character (Cf, a tag one too) but the zero-width joiner and non-joiner that emoji and
     * scripts such as Persian need (U+200D, U+200C), no line or paragraph separator (Zl, Zp), no lone surrogate (Cs), no
     * private-use character (Co), which draws as whatever a font puts there, and no code point this device's Unicode doesn't
     * assign (Cn, a noncharacter included): an older Android, whose tables assign fewer, refuses more, never less. Nor the
     * letters that draw as blank space, wherever they stand ([BLANK]), so a name of only them isn't a name. Read before any
     * trim, so a trailing line feed counts. Text that isn't there passes: whether it must be is decided apart.
     */
    internal fun drawable(text: String?): Boolean = text == null || text.codePoints().noneMatch { cp ->
      cp in BLANK || when (Character.getType(cp).toByte()) {
        Character.CONTROL, Character.LINE_SEPARATOR, Character.PARAGRAPH_SEPARATOR, Character.SURROGATE, Character.PRIVATE_USE,
        Character.UNASSIGNED -> true
        Character.FORMAT -> cp != 0x200C && cp != 0x200D
        else -> false
      }
    }

    /**
     * Whether text has a character that draws as something: a letter, a digit, a symbol or punctuation (Unicode L, N, S, P),
     * as tafs cloud's `DRAWS`. Empty text has none.
     */
    internal fun draws(text: String): Boolean = text.codePoints().anyMatch { cp ->
      when (Character.getType(cp).toByte()) {
        Character.UPPERCASE_LETTER, Character.LOWERCASE_LETTER, Character.TITLECASE_LETTER, Character.MODIFIER_LETTER, Character.OTHER_LETTER,
        Character.DECIMAL_DIGIT_NUMBER, Character.LETTER_NUMBER, Character.OTHER_NUMBER,
        Character.MATH_SYMBOL, Character.CURRENCY_SYMBOL, Character.MODIFIER_SYMBOL, Character.OTHER_SYMBOL,
        Character.CONNECTOR_PUNCTUATION, Character.DASH_PUNCTUATION, Character.START_PUNCTUATION, Character.END_PUNCTUATION,
        Character.INITIAL_QUOTE_PUNCTUATION, Character.FINAL_QUOTE_PUNCTUATION, Character.OTHER_PUNCTUATION -> true
        else -> false
      }
    }

    /**
     * Text as it draws beside other text: without the joiners and the variation selectors (U+200C, U+200D, U+180B–U+180F,
     * U+FE00–U+FE0F, U+E0100–U+E01EF), trimmed, as tafs cloud's `UNSEEN`.
     */
    internal fun seen(text: String): String = java.text.Normalizer.normalize(buildString {
      text.codePoints().forEach { cp ->
        if (cp != 0x200C && cp != 0x200D && cp !in 0x180B..0x180F && cp !in 0xFE00..0xFE0F && cp !in 0xE0100..0xE01EF) appendCodePoint(cp)
      }
    }, java.text.Normalizer.Form.NFKC).trim()

    /**
     * Letters that draw as blank space: the Hangul fillers (U+115F, U+1160, U+3164, U+FFA0), the Khmer invisible vowels
     * (U+17B4, U+17B5), the braille blank (U+2800) and the
     * combining grapheme joiner (U+034F), as tafs cloud's `HIDDEN` refuses them.
     */
    private val BLANK = setOf(0x034F, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x2800, 0x3164, 0xFFA0)

    /** A key that may be left out, else a list each of whose items [each] reads: one it can't is no list at all. */
    private fun <T> listOf(o: JsonObject, key: String, each: (JsonElement) -> T?): List<T>? {
      val e = o[key] ?: return emptyList()
      return (e as? JsonArray)?.map { each(it) ?: return null }
    }

    private fun field(e: JsonElement): Field? {
      val o = e as? JsonObject ?: return null
      if (!FIELD_KEYS.containsAll(o.keys)) return null
      if (!drawable(text(o["name"]))) return null
      val name = text(o["name"])?.trim()?.takeIf { it.isNotEmpty() } ?: return null
      val type = text(o["type"])?.takeIf { it in FIELD_TYPES } ?: return null
      val max = o["max"]?.let { m ->
        if (type != "string") return null
        (m as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toLongOrNull()?.takeIf { it > 0 } ?: return null
      }
      // Each value draws as something, and no two draw the same once what draws nothing is left out.
      val values = o["values"]?.let { v -> if (type != "enum") return null; listOf(o, "values") { text(it)?.takeIf { s -> drawable(s) && draws(s) } } ?: return null }
      if (type == "enum" && values.isNullOrEmpty()) return null
      if (values != null && values.map(::seen).toSet().size != values.size) return null
      return Field(name, type, values, max)
    }
  }
}

/** The door an approved draft opened, and its first key, shown in this one answer only. */
@Serializable
data class AddedApiDoor(val door: Door, val key: IssuedKey)

/** The door's answer settings, as sent to tafs cloud's `PATCH …/doors/{door}`: only the fields that change. */
fun doorAnswersBody(replies: String? = null, provenSenders: Boolean? = null): ByteArray {
  val fields = buildList {
    replies?.let { add("\"replies\":\"$it\"") }
    provenSenders?.let { add("\"proven_senders\":$it") }
  }
  return fields.joinToString(",", "{", "}").toByteArray()
}

/** Turning either setting on lets the taf answer someone outside with no one reading first: the fingerprint signs it. */
fun doorAnswersWidens(replies: String?, provenSenders: Boolean?): Boolean = replies == "auto" || provenSenders == true

