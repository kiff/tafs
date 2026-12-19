package bot.tafs.app.kiff

import bot.tafs.app.model.Words
import bot.tafs.app.model.InstantAsString
import java.time.Instant
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

// Coach, the account's Setup agent (docs/coach.md): it runs on tafs cloud like a taf, and its thread carries cards, which the
// phone reads leniently: one it doesn't know is left out, never the thread with it.

@Serializable
data class SetupStep(
  val label: String,
  /** pending, active, done, failed or skipped. */
  val status: String = "pending",
)

@Serializable
data class SetupOption(val value: String, val label: String)

/** One choice of a question: every word is the agent's. */
@Serializable
data class SetupChoice(val value: String, val label: String, val description: String? = null)

/** One of several questions an agent asks at once: the app adds the owner's own answer to each. */
@Serializable
data class SetupQuestion(
  val id: String,
  val text: String,
  val options: List<SetupChoice> = emptyList(),
  /** Several may be picked. */
  val multi: Boolean? = null,
  val note: String? = null,
)

/** The taf a hand-over names: a new one to start, or the next version of one (an improvement). */
@Serializable
data class SetupTaf(
  val agent: String = "",
  val name: String = "",
  val job: String? = null,
  /** The taf's KIFF draft, the one the owner confirmed: its key is claimed from it. For an improvement, the draft revising its Cards, confirmed only at the switch. */
  val draft: String? = null,
  /** The tafs id of the taf this is the next version of: an improvement, never a new taf. */
  val improves: String? = null,
  /** What changed, in the owner's language (an improvement). */
  val note: String? = null,
  /** The task to try the new version with, in the owner's words: its trial shows it. */
  @SerialName("try") val tryWith: String? = null,
  /** The taf's full new instructions from the owner; null keeps them (an improvement). */
  val notes: String? = null,
  /** Its tools can't find its work by themselves: it works from its chat. */
  val unscheduled: Boolean? = null,
)

/** tafs cloud's mark that an approval's connection is done, in its words. */
@Serializable
data class SetupConnection(val done: Boolean = false, val words: String = "")

/**
 * What an approval card's one fingerprint covers, as tafs cloud decides it (`signs`, docs/secure-connection.md): [card] when
 * it signs the Card too; else [words] say the Card comes next ("Its Card: you approve it next"), and its limits aren't drawn.
 * [takes] is "tap" when Approve is a tap inside an open approval window, "fingerprint" when it always takes the fingerprint,
 * and "none" when there's nothing to sign yet (docs/chat.md): only a "tap" card says the window holds.
 */
@Serializable
data class SetupSigns(val card: Boolean = false, val words: String? = null, val takes: String? = null) {
  val tap: Boolean get() = takes == "tap"

  /**
   * Approve signs nothing (`takes: "none"`, docs/chat.md): tafs cloud answers it with no step (already approved, nothing new),
   * or reads the card again when it can't yet tell whether this conversation asked for it. The button never names the
   * fingerprint; one is asked only for a step that signs.
   */
  val nothingToSign: Boolean get() = takes == "none"
}

/**
 * One thing Coach shows in its chat: its plan, a notice, a question, an approval, a vendor sign-in or the hand-over. A card
 * grants nothing: an approval names planque's grant and KIFF's draft, which the owner reads and signs there.
 */
@Serializable
data class SetupComponent(
  /** steps, notice, confirm, questions, approval, sign_in, result, knob or drive (Coach asks to drive the app: docs/drive.md). */
  val type: String,
  val id: String,
  /** Who the run waits on with this card, as kiff/agents marks it (kiff/tafs#568): `owner` or `service`; none when it goes on past it. */
  val waits: String? = null,
  /**
   * A run that read page after page of one list (kiff/agents' `confirm` with id `tafs-loop-N`): `{tool, pages}`. Its words are tafs
   * cloud's ("Still reading", Read on / Stop here); the app only knows it's the card a taf's chat draws.
   */
  val loop: kotlinx.serialization.json.JsonElement? = null,
  val title: String? = null,
  val text: String? = null,
  /**
   * A confirm that agrees to a rules notice names it: its options are drawn only under that notice, drawn with its rules. A rules
   * notice's rules are its `text`, every rule with where it's kept (tafs cloud writes it from its `lines`); `lines` and `rules`
   * are data for tafs cloud's checks, never drawn.
   */
  val agrees: String? = null,
  /**
   * tafs cloud's answer, on a confirm, to whether it takes this confirm's Agree: the same check Agree meets (the notice it
   * agrees to drawn above it, in this conversation, with its rules, and with KIFF's rows where tafs cloud serves them). The app
   * draws it; it never works it out.
   */
  val agreeable: Boolean? = null,
  /** A rules notice's rules, tafs cloud's: only each rule's `title` is read, to head the rows under it ([rowsByRule]). */
  val rules: kotlinx.serialization.json.JsonElement? = null,
  /**
   * A rules notice's rows, where tafs cloud serves them (docs/coach.md, "The notice's rows"): KIFF's preview of the Cards its rules
   * build, each as KIFF words it, under the rule it sits in. Its `text` is then only the lead-in. Whether Agree stands over them
   * is tafs cloud's [agreeable] on the confirm; an Agree sends their [rowsDigest].
   */
  val cards: List<NoticeRowCard>? = null,
  /** KIFF's title for the rows' Cards. */
  @SerialName("card_title") val cardTitle: String? = null,
  /** The digest of the rows drawn: the Agree carries it, and tafs cloud refuses one over other rows (409 `rows_changed`). */
  @SerialName("rows_digest") val rowsDigest: String? = null,
  /** Why a notice served with rows has none to agree to (`money_unbuilt`, `no_grants`…): no rows, and no Agree. */
  @SerialName("lines_error") val linesError: String? = null,
  /** info, success, warning or error. */
  val tone: String? = null,
  val steps: List<SetupStep>? = null,
  val options: List<SetupOption>? = null,
  val questions: List<SetupQuestion>? = null,
  /** planque's grant id. */
  val grant: String? = null,
  /** KIFF's agent draft id: the taf's Cards. */
  val draft: String? = null,
  /** The vendor's host, such as mcp.stripe.com. */
  val service: String? = null,
  /** The hand-over's taf, an object; on a `knob` card, the taf's tafs cloud id, a string. Read as it comes ([taf], [knobTaf]). */
  @SerialName("taf") val tafValue: kotlinx.serialization.json.JsonElement? = null,
  /** A `knob` card's taf, by its tafs cloud id, when it's sent under this name. */
  @SerialName("taf_id") val tafId: String? = null,
  /** A `door` card's draft (Coach's `taf_door_api`), read from tafs cloud by this id with [tafId]: the card carries no words of Coach's. */
  @SerialName("draft_id") val draftId: String? = null,
  /**
   * On a taf with no app's approval (a `draft`, no `grant`): the version of KIFF's draft that tafs cloud read when it gave the card
   * its words (docs/api.md). Approve sends it as `shown_draft`, so a draft changed since is read again, never approved under the
   * old card's words.
   */
  @SerialName("draft_version") val draftVersion: String? = null,
  /** A `knob` card's dial version: the card is drawn from that taf's knob `draft` while it's this version. */
  val version: Int? = null,
  /** When the card stops waiting (an ISO time), as tafs cloud sends it: shown on a card this app can't draw, so its answer-by is known. */
  val expires: String? = null,
  /**
   * An `app_event` card's stop on the live dial (`trg_event_N`, as the knob's `waits_on_owner` names it): the card is drawn from
   * that stop's approval, read from the taf's knob, and carries no words of Coach's.
   */
  val trigger: String? = null,
  val tools: List<String>? = null,
  val yes: String? = null,
  val no: String? = null,
  val note: String? = null,
  /** A plan's one-line form, from tafs cloud: "Step 3 of 6 · Your rules", or "Done · 6 of 6". */
  val line: String? = null,
  /**
   * On an approval whose connection is already connected, tafs cloud's mark (docs/secure-connection.md): the card draws only
   * its words ("Qonto is connected (read only)") and Its Card, never the connection's text again.
   */
  val connection: SetupConnection? = null,
  /** What this card's fingerprint covers, tafs cloud's mark, read leniently: one of another shape is no mark, never a failed card. */
  @SerialName("signs") val signsRead: kotlinx.serialization.json.JsonElement? = null,
  /**
   * tafs cloud's mark that the app's sign-in can't be narrowed to the job (docs/chat.md, `wider: {words}`): its words, in the
   * reader's language, are drawn above the card's buttons. Read leniently: one of another shape is no mark, never a failed card.
   */
  @SerialName("wider") val widerRead: kotlinx.serialization.json.JsonElement? = null,
  /** A `phone_line` card's last four digits, as tafs cloud serves them: never the number. */
  val last4: String? = null,
  /** Where a card opens, as tafs cloud names it (a route in app/routes.json): the app routes there and decides nothing. */
  val route: String? = null,
  /** A `phone_line` card's words, tafs cloud's (`title`, `line`, `open`): read apart ([phoneLine]), so words that aren't whole draw no card. */
  @SerialName("words") val wordsRead: kotlinx.serialization.json.JsonElement? = null,
) {
  /** [widerRead]'s words, when tafs cloud sent some. */
  val wider: String?
    get() = ((widerRead as? kotlinx.serialization.json.JsonObject)?.get("words") as? kotlinx.serialization.json.JsonPrimitive)
      ?.takeIf { it.isString }?.content?.takeIf(KiffMapping::shows)

  /** Whether this card's fingerprint signs the Card ([SetupSigns]); none from a tafs cloud before the mark. */
  val signs: SetupSigns? get() = signsRead?.let { runCatching { bot.tafs.app.kiff.KiffClient.json.decodeFromJsonElement(SetupSigns.serializer(), it) }.getOrNull() }

  /** The hand-over's taf, when [tafValue] is one. */
  val taf: SetupTaf?
    get() = (tafValue as? kotlinx.serialization.json.JsonObject)?.let { runCatching { KiffClient.json.decodeFromJsonElement(SetupTaf.serializer(), it) }.getOrNull() }

  /**
   * A proposed phone line's card (`phone_line`): its title, line and the button's words, every one tafs cloud's and shown without
   * direction characters, and the route it opens while it waits. Null when the type isn't one, or a word is missing: no card
   * then, never one in the app's own words.
   */
  val phoneLine: PhoneLineCard?
    get() {
      if (type != "phone_line") return null
      val w = wordsRead as? kotlinx.serialization.json.JsonObject ?: return null
      fun word(k: String) = (w[k] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content?.let(KiffMapping::visible)?.trim()?.takeIf { it.isNotEmpty() }
      val title = word("title") ?: return null
      val line = word("line") ?: return null
      return PhoneLineCard(title, line, open = word("open"), route = route?.trim()?.takeIf { it.isNotEmpty() })
    }

  /** A `knob` card's taf id, under `taf_id` or `taf`. */
  val knobTaf: String? get() = tafId ?: (tafValue as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content

  /** Where a sign-in goes, as the app shows it: from the card's service, never from Coach's words, so a label can't stand in for the destination. */
  val destination: String get() = service ?: Words.Connect.theVendorsPage

  companion object {
    val KINDS = setOf("steps", "notice", "confirm", "questions", "approval", "sign_in", "result", "knob", "app_event", "drive", "door",
      // A taf's own cards in its chat: a setting it hands to Coach (kiff/tafs#476, gap 15), and its own question for the
      // person its run acts for (docs/chat.md "A taf's question"). A kind left out here never reaches the chat.
      "ask_coach", "ask_owner",
      // A phone line Coach proposed: tafs cloud's own card, which opens the taf's doors step by its route.
      "phone_line")
  }
}

/** A component as the conversation lists it, read apart so one the app can't read is skipped. */
@Serializable
data class WireShown(
  @Serializable(with = InstantAsString::class) val at: Instant,
  val session: String = "",
  val run: String = "",
  val component: JsonElement,
  val answer: JsonElement? = null,
  /** The card's own key in the thread, unique in it, from tafs cloud. */
  val key: String? = null,
)

/** A proposed phone line, as its card draws it: [open] and [route] only while it waits; answered, its words alone. */
data class PhoneLineCard(val title: String, val line: String, val open: String?, val route: String?)

/**
 * A card's answer as kiff/agents recorded it. [by] is "tafs cloud" when tafs cloud answered a result itself, with its [outcome]:
 * the taf it set up, the version it made, or why it didn't.
 */
@Serializable
data class CardAnswer(
  val state: String = "answered",
  val words: String = "",
  /**
   * The answer as tafs cloud stores it, in no language (`approved`, `declined`, `failed: why`, `connected`), beside [words] in the
   * owner's: what the cards read their outcome from. Null from a tafs cloud that doesn't send it yet.
   */
  val answer: String? = null,
  val by: String? = null,
  val outcome: ResultOutcome? = null,
  /** When it was answered, as tafs cloud writes it; null from a tafs cloud that doesn't say. */
  @SerialName("at") val atText: String? = null,
) {
  val at: java.time.Instant? get() = atText?.let { runCatching { java.time.Instant.parse(it) }.getOrNull() }
}

/** A report of an answer, as tafs cloud kept it: `new` is false when this person had reported that answer already. */
@Serializable
data class AnswerReport(val id: String, val at: String? = null, val new: Boolean = true)

@Serializable
data class Reported(val report: AnswerReport)

/** What answering a card gives back: the run that goes on with it. */
@Serializable
data class CardAnswered(val session: String? = null, val run: String? = null, val status: String? = null)

/**
 * tafs cloud's decision on an approval card (kiff/tafs#413). [outcome] is `answered` (Coach heard [answer] from tafs cloud;
 * [note] is the card's line), `read_again` (the card is out of date: [note] says so; nothing was told) or `sign` ([ask]: the
 * one message to sign and the call it goes into).
 */
@Serializable
data class ApprovalDecision(
  val outcome: String,
  val answer: String? = null,
  val note: String? = null,
  val ask: ApprovalAsk? = null,
  val session: String? = null,
  val run: String? = null,
  val status: String? = null,
)

/** One message for the device's key, and the call it goes into: planque's approve body, or KIFF's draft to confirm. */
@Serializable
data class ApprovalAsk(
  val id: String,
  /**
   * `connect`, `cards`, `key_and_cards` (the key and its Card under one `kiff.requests.v1` signature the phone builds), or
   * `tools_and_cards` (a connection's approve and its Card the same way).
   */
  val step: String,
  /** The exact bytes the device's key signs, under the fingerprint. */
  val message: String,
  /** What the prompt says. */
  val reason: String,
  /**
   * Which key the call takes, tafs cloud's hint (kiff/tafs#494): `window`, the device key inside an approval window, a tap;
   * `critical`, the approval key behind the fingerprint. The service the call goes to decides; none reads as `critical`.
   */
  val key: String? = null,
  val planque: PlanqueAsk? = null,
  val kiff: KiffAsk? = null,
  /**
   * For `key_and_cards`: `kiff.requests.v1`, the message the phone builds itself from the two requests (`message` is empty). For
   * `built_cards`: `kiff.request.v1`, over [request] alone.
   */
  val scheme: String? = null,
  /**
   * For `built_cards` (3.2 step 4, docs/secure-connection.md): KIFF's draft route and the Cards tafs cloud built from the brief, which
   * the phone signs with the approval key, as Coach's own start is signed. The phone holds it to KIFF's preview it asks for itself.
   */
  val request: BuiltRequest? = null,
)

/** The one request a `built_cards` step signs: KIFF's `POST /v1/me/agent-drafts`, and the draft tafs cloud built. */
@Serializable
data class BuiltRequest(val id: String, val method: String, val path: String, val body: JsonObject)

/** planque's approve, its body as tafs cloud built it: the phone sends it as it is. */
@Serializable
data class PlanqueAsk(val grant: String, val body: JsonElement)

/** KIFF's draft to confirm, at exactly this version. */
@Serializable
data class KiffAsk(val draft: String, val version: String)

@Serializable
data class ResultOutcome(
  @SerialName("taf_id") val tafId: String? = null,
  val version: Int? = null,
  val failed: String? = null,
  /** The taf is made, and no run started: the account has no plan yet. tafs cloud's words, for the "taf made" card. */
  @SerialName("plan_needed") val planNeeded: PlanNeeded? = null,
)

@Serializable
data class PlanNeeded(val words: String = "")

/** A component as the thread holds it: where it first appeared, its latest version (showing an id again replaces it in place), and its answer. */
data class ShownComponent(
  val firstAt: Instant,
  val session: String,
  val run: String,
  val component: SetupComponent,
  val answer: CardAnswer? = null,
  /** tafs cloud's key for the card, unique in the thread; null from a tafs cloud that doesn't send one. */
  val key: String? = null,
) {
  /** The model's name for the card: what an answer is sent for. Coach can use one again, so it never tells cards apart. */
  val id: String get() = component.id

  /** Which card it is: tafs cloud's key, else its conversation and id. What the phone keys a card by, never [id] alone. */
  val ref: String get() = key ?: bot.tafs.app.model.CoachWords.cardKey(session, component.id)
}

/** The account's Setup, as tafs cloud runs it: its id there. */
@Serializable
data class CloudSetup(
  val id: String,
  val name: String = "Coach",
  /** The KIFF agent Coach acts as: the holder of its Cards. */
  @SerialName("kiff_agent") val kiffAgent: String? = null,
)

@Serializable
internal data class SetupResponse(
  val setup: CloudSetup? = null,
  val tools: CoachTools? = null,
  /** Coach's first start under one fingerprint, read leniently: one the app can't read is none, never the setup with it. */
  val start: JsonElement? = null,
  /** The account's time zone, set from this phone's by tafs cloud for a new account (docs/accounts.md): no question asked. */
  @SerialName("time_zone") val timeZone: String? = null,
)

/**
 * Coach's first start under one fingerprint (docs/coach.md), as tafs cloud builds it before Coach exists (`GET /v1/setup`'s
 * `start`): the tools batch for KIFF's gateway and Coach's agent draft with its Cards, each body exactly as tafs cloud wrote
 * it, with the step's words and KIFF's own words for the Cards. The phone builds neither; it signs both with one fingerprint.
 */
@Serializable
data class CoachStart(
  val state: String = "unknown",
  val scheme: String = "",
  @SerialName("agent_id") val agentId: String = "",
  val requests: List<Request> = emptyList(),
  @SerialName("coach_tools_step") val step: CoachToolsStep? = null,
  val taken: String? = null,
  /** Start's words, tafs cloud's in the person's language: the line before it, its button, and what it does. */
  val words: StartWords? = null,
  /** Coach talks before its own Cards (tafs cloud's `TAFS_COACH_TALKS_FIRST`): its first start is its agent alone. */
  @SerialName("talks_first") val talksFirst: Boolean = false,
) {
  /**
   * Start's words, and the Card step's (docs/coach.md, "Coach's tools step"): its title, four lines (what it allows, what always
   * waits for the person, how it signs, how to stop it), the label of the fold with KIFF's own words, a whole sentence for the
   * button per way of approving, and the line that stands where the message box would be until it's approved.
   */
  @Serializable
  data class StartWords(
    val lead: String = "",
    val start: String = "",
    val does: String = "",
    val title: String = "",
    val lines: Lines = Lines(),
    val exact: String = "",
    val buttons: Buttons = Buttons(),
    val locked: String = "",
  ) {
    @Serializable
    data class Lines(val allows: String = "", val asks: String = "", val sign: String = "", val stop: String = "")

    @Serializable
    data class Buttons(val fingerprint: String = "", val face: String = "", val passkey: String = "")

    /** The button's whole sentence for this phone's way of approving ([biometry], `Biometry.name`); empty for none it has. */
    fun give(biometry: String): String = when (biometry) {
      bot.tafs.app.model.Words.Approval.Biometry.fingerprint -> buttons.fingerprint
      bot.tafs.app.model.Words.Approval.Biometry.face -> buttons.face
      else -> ""
    }.trim()

    /**
     * Every line of the Card step came, this phone's button included: then Start's screen is the Card step. `locked` isn't one
     * of them: without it, the box stays locked under the app's own line (`coach.tools.write_after`).
     */
    fun cardStep(biometry: String): Boolean =
      listOf(title, lines.allows, lines.asks, lines.sign, lines.stop, exact, give(biometry)).all(KiffMapping::shows)
  }

  @Serializable
  data class Request(
    val id: String = "",
    val method: String = "",
    val path: String = "",
    val gateway: Boolean = false,
    val body: kotlinx.serialization.json.JsonObject = kotlinx.serialization.json.JsonObject(emptyMap()),
    val lines: List<String> = emptyList(),
    @SerialName("card_title") val cardTitle: String? = null,
    val cards: List<JsonElement> = emptyList(),
  )

  val connect: Request? get() = requests.firstOrNull { it.id == "connect" }
  val draft: Request? get() = requests.firstOrNull { it.id == "draft" }

  /**
   * tafs cloud's talks-first start, in exactly its shape (docs/coach.md, "Coach talks first"): one request, Coach's draft with no
   * tools (`no_tools: true`) and no Cards, not on the gateway. The phone signs its own `no_tools` draft for it with the device
   * key and asks nothing, since nothing it grants needs the person's approval. Any other shape is no talks-first start.
   */
  val talksFirstAlone: Boolean
    get() {
      if (!talksFirst || state != "to_give" || requests.size != 1) return false
      val d = draft ?: return false
      val noTools = (d.body["no_tools"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { !it.isString }?.content == "true"
      return d.method == "POST" && d.path == DRAFT_PATH && !d.gateway && noTools && "cards" !in d.body && d.cards.isEmpty()
    }

  /** Start's screen is the Card step, for this phone's way of approving ([biometry]): every one of its lines sent. */
  fun cardStep(biometry: String): Boolean = startable && words?.cardStep(biometry) == true

  /**
   * Whether the plain list the Card step shows is exactly what the draft signs ([CardStepCheck]): false, and the Card step
   * asks for no signature.
   */
  val cardStepSigns: Boolean
    get() {
      val d = draft ?: return false
      val s = step ?: return false
      return CardStepCheck.matches(s, d.body, agentId)
    }

  /**
   * Whether the tools batch signed with it (when there is one) connects only the step's tools, as Coach's own control server
   * at this app's tafs cloud ([mcp]) ([CardStepCheck.batchMatches]): false, and nothing is signed.
   */
  fun batchSigns(mcp: String): Boolean {
    val c = connect ?: return true
    val s = step ?: return false
    return CardStepCheck.batchMatches(s, c.body, mcp)
  }

  /** The batch and the draft under one `kiff.requests.v1` signature. */
  val together: Boolean get() = scheme == TOGETHER && connect != null && draft != null

  /**
   * Whether the phone may sign it: only Coach's draft (`POST /v1/me/agent-drafts`, not on the gateway) and, for the pair, the
   * gateway's batch (`POST /v1/connections/batch`). Anything else is no start, and Coach starts as before.
   */
  val startable: Boolean
    get() {
      val d = draft ?: return false
      if (state != "to_give" || d.method != "POST" || d.path != DRAFT_PATH || d.gateway) return false
      // Never Cards the person hasn't read in KIFF's own words: none drawn, one left out, or one that opens a category or is scoped
      // drawn without KIFF's lines ([CoachCardDraft.unworded]). Coach then starts as before, and its tools step refuses the same.
      val preview = CoachCardDraft(d.body, d.cardTitle, d.cards)
      if (preview.words.isEmpty() || preview.unworded) return false
      val c = connect ?: return scheme == ALONE
      return together && c.method == "POST" && c.path == BATCH_PATH && c.gateway
    }

  /** The step that shows it, as Coach's tools: the connections' lines, and the Cards in KIFF's words beside the signed draft. */
  val tools: CoachTools
    get() = CoachTools(
      state = state,
      taken = taken,
      connect = connect?.let { CoachConnect(it.body, it.lines) },
      card = draft?.let { CoachCardDraft(it.body, it.cardTitle, it.cards) },
      step = step,
    )

  companion object {
    const val TOGETHER = "kiff.requests.v1"
    const val ALONE = "kiff.request.v1"
    const val DRAFT_PATH = "/v1/me/agent-drafts"
    const val BATCH_PATH = "/v1/connections/batch"

    /** tafs cloud's `start`, or null: none, or one the app can't read. */
    fun read(element: JsonElement?): CoachStart? = element?.takeIf { it is kotlinx.serialization.json.JsonObject }?.let {
      runCatching { KiffClient.json.decodeFromJsonElement(serializer(), it) }.getOrNull()
    }
  }
}

/**
 * Coach's tools as KIFF has them, from tafs cloud (`GET /v1/setup`'s `tools`), read each time so every phone of the account
 * agrees: `given`, `to_give` with what's left, `taken` (a vendor's tool holds one of Coach's names) or `unknown` (KIFF didn't
 * answer). The phone signs and sends each body exactly as it comes: it builds none of it.
 */
@Serializable
data class CoachTools(
  val state: String = "unknown",
  val taken: String? = null,
  val connect: CoachConnect? = null,
  val card: CoachCardDraft? = null,
  /** The tools step's words, tafs cloud's in the person's language; null from a tafs cloud from before them. */
  @kotlinx.serialization.SerialName("coach_tools_step") val step: CoachToolsStep? = null,
  /** Coach talks before its tools (tafs cloud's `talks_first`, while they're to give): its box stays open until they're given. */
  @kotlinx.serialization.SerialName("talks_first") val talksFirst: Boolean = false,
) {
  val toGive: Boolean get() = state == "to_give"

  /**
   * The tools batch a later Give signs, held to the step as the first start's is ([CardStepCheck.batchMatches]), once tafs
   * cloud marks the step's data (`in_draft`). True with no batch, and from a tafs cloud that doesn't mark it.
   */
  fun batchSigns(mcp: String): Boolean {
    val batch = connect?.body ?: return true
    val s = step?.takeIf { it.marksDraft } ?: return true
    return CardStepCheck.batchMatches(s, batch, mcp)
  }
}

/**
 * Coach's tools step, every word tafs cloud's (docs/coach.md): its title and intro, the tools in a few groups, each tool's own
 * line folded under `details`, the ask, the buttons, and the one-line row once it's put off.
 */
@Serializable
data class CoachToolsStep(
  val title: String = "",
  val intro: String = "",
  val groups: List<Group> = emptyList(),
  val details: String = "",
  val ask: String = "",
  val give: String = "",
  @kotlinx.serialization.SerialName("not_now") val notNow: String = "",
  val row: String = "",
  /** Said when the batch went but tafs cloud still asks for the same one: nothing was connected. Absent until tafs cloud sends it. */
  @kotlinx.serialization.SerialName("not_connected") val notConnected: String = "",
) {
  @Serializable
  data class Group(val name: String = "", val line: String = "", val tools: List<Tool> = emptyList())

  /**
   * One of Coach's tools: its words, and what its Card signs as data (docs/coach.md, "Coach's tools step"): the action
   * ([tool]), its Card's id, the Card's count a day, whether past it the call waits for the person, and whether its Card is
   * in the draft this same answer carries to sign. Each is null from a tafs cloud that doesn't send it.
   */
  @Serializable
  data class Tool(
    val name: String = "",
    val does: String = "",
    val why: String = "",
    val tool: String? = null,
    val card: String? = null,
    val limit: Int? = null,
    val asks: Boolean? = null,
    @kotlinx.serialization.SerialName("in_draft") val inDraft: Boolean? = null,
  )

  /** Whether tafs cloud says which tools a draft carries (`in_draft`): then those are compared with it ([CardStepCheck]). */
  val marksDraft: Boolean get() = groups.any { g -> g.tools.any { it.inDraft != null } }
}

/**
 * The Card step's shown = signed (docs/coach.md, "Coach's tools step"): the plain list a step shows, each tool with its Card,
 * its limit a day and whether past it the call waits for the person, against the Cards' draft the one approval signs, compared
 * on structured fields and failing closed. Each signed Card is read on an allowlist: its id, its subject (the draft's own
 * agent), the gateway domain, `on_exceed` (`owner` or `refuse`, with a hold's expiry only on `owner`), grants that name an
 * action and nothing else, and exactly one aggregate, a count a calendar day with a whole limit. Anything else on a Card, a grant
 * or the aggregate is a mismatch, and so is a tool, a Card or an action on one side only, or a tool listed twice. The iPhone
 * holds the same rule (`TafsCloud.CardStepCheck`).
 */
object CardStepCheck {
  private val cardKeys = setOf("id", "subject", "domain", "on_exceed", "hold_expiry", "grants", "aggregates")
  private val aggregateKeys = setOf("quantity", "limit", "window")

  data class Signed(val card: String, val tool: String, val limit: Int, val asks: Boolean)

  fun matches(step: CoachToolsStep, draft: kotlinx.serialization.json.JsonObject, agent: String): Boolean {
    val shown = shown(step) ?: return false
    val signed = signed(draft, agent) ?: return false
    return shown.isNotEmpty() && shown == signed
  }

  private val connectionKeys = setOf("name", "url", "tool", "mode", "audience", "control", "idempotency_argument", "read_only", "replace")

  /**
   * The account's four item tools (contracts/taf-item.json), as tafs cloud connects them: each under its own name, its upstream
   * tool beside it, and whether it is a read (`read_only: true`, the two reads only). No other name is an item tool.
   */
  internal val ITEM_TOOLS: Map<String, Pair<String, Boolean>> = mapOf(
    "tafs_create_item" to ("create_item" to false),
    "tafs_update_item" to ("update_item" to false),
    "tafs_list_items" to ("list_items" to true),
    "tafs_read_item" to ("read_item" to true),
  )

  /** tafs cloud's items server, beside Coach's own at [mcp] (`…/v1/mcp` → `…/v1/items/mcp`); null when [mcp] isn't that shape. */
  internal fun itemsMcp(mcp: String): String? = mcp.takeIf { it.endsWith("/v1/mcp") }?.let { it.removeSuffix("/v1/mcp") + "/v1/items/mcp" }

  /**
   * The tools batch the same approval signs (`POST /v1/connections/batch`), held to the step: each connection is one of the
   * step's tools. Coach's tools are connected as Coach's own control server at this app's tafs cloud (`name` the tool's,
   * `url` and `audience` both [mcp]). The account's four item tools ([ITEM_TOOLS]) are connected exactly as tafs cloud names
   * them, at its items server beside [mcp] ([itemsMcp]), and nowhere else: an item tool at Coach's server, a Coach tool at
   * the items server, or a fifth item name is a mismatch. Every one is `control: true`, `mode: verify`, with only the keys tafs
   * cloud writes (`replace` only as true; `read_only` as true, and on an item tool exactly when it is a read). Anything else,
   * a tool twice, or an empty batch is a mismatch, and nothing is signed. The iPhone holds the same rule
   * (`TafsCloud.CardStepCheck.batchMatches`).
   */
  fun batchMatches(step: CoachToolsStep, batch: kotlinx.serialization.json.JsonObject, mcp: String): Boolean {
    val tools = step.groups.flatMap { g -> g.tools.mapNotNull { it.tool?.lowercase() } }.toSet()
    if (tools.isEmpty() || mcp.isEmpty() || batch.keys != setOf("connections")) return false
    val connections = batch["connections"] as? kotlinx.serialization.json.JsonArray ?: return false
    if (connections.isEmpty()) return false
    val items = itemsMcp(mcp)
    val seen = mutableSetOf<String>()
    for (entry in connections) {
      val c = entry as? kotlinx.serialization.json.JsonObject ?: return false
      if (!connectionKeys.containsAll(c.keys)) return false
      val tool = str(c["tool"]) ?: return false
      val name = str(c["name"]) ?: return false
      val item = ITEM_TOOLS[name]
      val at = if (item != null) {
        // An item tool: its own upstream tool, read_only exactly on the reads, at the items server only.
        if (tool != item.first || items == null) return false
        if (item.second) { if (flag(c["read_only"]) != true) return false } else if (c.containsKey("read_only")) return false
        items
      } else {
        // A Coach tool: named as its tool, at Coach's own server. Never an item tool's name in another letter case: the step's names
        // and the once-only check ignore case, so `TAFS_CREATE_ITEM` would otherwise reach Coach's server as a Coach tool.
        if (ITEM_TOOLS.keys.any { it.equals(name, ignoreCase = true) }) return false
        if (name != tool) return false
        if (c.containsKey("read_only") && flag(c["read_only"]) != true) return false
        mcp
      }
      if (name.lowercase() !in tools || !seen.add(name.lowercase())) return false
      if (str(c["url"]) != at || str(c["audience"]) != at || str(c["mode"]) != "verify" || flag(c["control"]) != true) return false
      if (str(c["idempotency_argument"]).isNullOrEmpty()) return false
      if (c.containsKey("replace") && flag(c["replace"]) != true) return false
    }
    return true
  }

  private fun str(e: JsonElement?): String? = (e as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content

  /** A JSON boolean as it came, never a string or a number read as one. */
  private fun flag(e: JsonElement?): Boolean? =
    (e as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { !it.isString && (it.content == "true" || it.content == "false") }?.content?.toBooleanStrict()

  /** What the step shows as signed, one entry per tool (those `in_draft`, or every one when unmarked); null when one doesn't say all of it. */
  fun shown(step: CoachToolsStep): Set<Signed>? {
    val out = mutableSetOf<Signed>()
    val tools = mutableSetOf<String>()
    for (group in step.groups) for (t in group.tools) {
      if (t.inDraft == false) continue
      val tool = t.tool?.takeIf { it.isNotEmpty() } ?: return null
      val card = t.card?.takeIf { it.isNotEmpty() } ?: return null
      val limit = t.limit?.takeIf { it >= 0 } ?: return null
      val asks = t.asks ?: return null
      if (!tools.add(tool.lowercase())) return null
      out += Signed(card, tool.lowercase(), limit, asks)
    }
    return out
  }

  /** What the draft signs, one entry per Card and action; null when anything on it is outside the allowlist. */
  fun signed(draft: kotlinx.serialization.json.JsonObject, agent: String): Set<Signed>? {
    fun str(e: JsonElement?): String? = (e as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content
    val cards = draft["cards"] as? kotlinx.serialization.json.JsonArray ?: return null
    if (cards.isEmpty()) return null
    val owner = str(draft["agent_id"]) ?: agent
    if (owner.isEmpty() || (agent.isNotEmpty() && owner != agent)) return null
    val out = mutableSetOf<Signed>()
    val ids = mutableSetOf<String>()
    val actions = mutableSetOf<String>()
    for (item in cards) {
      val card = item as? kotlinx.serialization.json.JsonObject ?: return null
      if (!cardKeys.containsAll(card.keys)) return null
      val id = str(card["id"])?.takeIf { it.isNotEmpty() } ?: return null
      if (!ids.add(id)) return null
      if (str(card["subject"]) != owner || str(card["domain"]) != "gateway") return null
      val onExceed = str(card["on_exceed"]) ?: return null
      if (onExceed != "owner" && onExceed != "refuse") return null
      if (card.containsKey("hold_expiry") && (onExceed != "owner" || str(card["hold_expiry"]) == null)) return null
      val aggregates = card["aggregates"] as? kotlinx.serialization.json.JsonArray ?: return null
      if (aggregates.size != 1) return null
      val aggregate = aggregates[0] as? kotlinx.serialization.json.JsonObject ?: return null
      if (aggregate.keys != aggregateKeys) return null
      if (str(aggregate["quantity"]) != "count" || str(aggregate["window"]) != "calendar_day") return null
      val limitPrimitive = aggregate["limit"] as? kotlinx.serialization.json.JsonPrimitive ?: return null
      if (limitPrimitive.isString) return null
      val limit = limitPrimitive.content.toIntOrNull()?.takeIf { it >= 0 } ?: return null
      val grants = card["grants"] as? kotlinx.serialization.json.JsonArray ?: return null
      if (grants.isEmpty()) return null
      for (g in grants) {
        val grant = g as? kotlinx.serialization.json.JsonObject ?: return null
        if (grant.keys != setOf("action")) return null
        val action = str(grant["action"])?.takeIf { it.isNotEmpty() } ?: return null
        if (!actions.add(action.lowercase())) return null
        out += Signed(id, action.lowercase(), limit, onExceed == "owner")
      }
    }
    return out
  }
}

/** The batch for KIFF's `POST /v1/connections/batch`, and a line per tool for the owner to read before signing. */
@Serializable
data class CoachConnect(val body: kotlinx.serialization.json.JsonObject, val lines: List<String> = emptyList())

/** Coach's Cards' draft for `POST /v1/me/agent-drafts`, with KIFF's own words for it from its preview, unchanged. */
@Serializable
data class CoachCardDraft(
  val body: kotlinx.serialization.json.JsonObject,
  @SerialName("card_title") val cardTitle: String? = null,
  val cards: List<kotlinx.serialization.json.JsonElement> = emptyList(),
) {
  /**
   * Each Card in KIFF's words, its title and lines; one the app can't read is left out. The lines as every signing screen draws
   * them ([KiffMapping.shownLines]): a line that shows nothing (blank, or only characters that draw nothing) is no line, so a Card
   * worded only by U+200B has none and [unworded] holds the step back.
   */
  val words: List<Pair<String, List<String>>>
    get() = cards.mapNotNull { element ->
      val card = element as? kotlinx.serialization.json.JsonObject ?: return@mapNotNull null
      fun text(key: String) = (card[key] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content
      val lines = KiffMapping.shownLines((card["lines"] as? kotlinx.serialization.json.JsonArray).orEmpty()
        .mapNotNull { (it as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { p -> p.isString }?.content })
      val title = text("title") ?: text("card_title") ?: text("label")
      if (title == null && lines.isEmpty()) return@mapNotNull null
      (title ?: "") to lines
    }

  /**
   * The body signs a Card its preview doesn't word. This step is signed from the body as drawn by [words], never read back
   * through [KiffClient.draft], so it's never signed (AppModel.giveCoachTools, [CoachStart.startable]) when:
   * - fewer Cards are drawn with KIFF's lines than the body carries, whatever they grant: a preview drops a Card it can't word,
   *   so its Cards would no longer line up with the body's;
   * - a body Card has a grant that opens a category or is scoped to named values (`opens`, `resources`), and the Card drawn at
   *   its place has no lines (only KIFF's lines word an opening or a scope);
   * - an opening isn't a list, or the body's Cards or a Card's grants aren't a list of objects: not a Card KIFF drafted.
   * The iPhone holds the same rule (`KIFFClient.cardsUnworded`).
   */
  val unworded: Boolean
    get() {
      val raw = body["cards"] ?: return false
      val bodyCards = (raw as? kotlinx.serialization.json.JsonArray)?.map { it as? kotlinx.serialization.json.JsonObject ?: return true } ?: return true
      val drawn = words.map { it.second }
      if (drawn.count { lines -> lines.any { it.isNotBlank() } } < bodyCards.size) return true
      for ((i, card) in bodyCards.withIndex()) {
        // Grants that aren't a list of objects aren't a Card KIFF drafted either: never read as no grants.
        val listed = card["grants"]
        if (listed != null && listed !is kotlinx.serialization.json.JsonNull && listed !is kotlinx.serialization.json.JsonArray) return true
        val grants = (listed as? kotlinx.serialization.json.JsonArray).orEmpty().map { it as? kotlinx.serialization.json.JsonObject ?: return true }
        if (grants.any { g -> g["opens"].let { it != null && it !is kotlinx.serialization.json.JsonNull && it !is kotlinx.serialization.json.JsonArray } }) return true
        val needsWords = grants.any { g ->
          (g["opens"] as? kotlinx.serialization.json.JsonArray)?.isNotEmpty() == true || g["resources"].let { it != null && it !is kotlinx.serialization.json.JsonNull }
        }
        if (needsWords && (i >= drawn.size || drawn[i].all { it.isBlank() })) return true
      }
      return false
    }
}

/**
 * Where a taf's work stands, as tafs cloud says it (`GET /v1/tafs/{id}/work`): its summary line, its next run, and its recent
 * requests and skipped firings, newest first. Every line and time is tafs cloud's, in the account's zone: the app formats none.
 */
@Serializable
data class TafWork(
  val summary: WorkSummary? = null,
  val requests: List<WorkRequest> = emptyList(),
  /** Scheduled runs that didn't happen: busy, missed, too large, waiting for credits, and others, each in tafs cloud's words. */
  val skipped: List<SkippedFiring> = emptyList(),
  /** How the taf is doing, with tafs cloud's reasons and fixes (docs/reliability.md › Its health); absent when it can't be read. */
  val health: TafHealth? = null,
  /** Its oldest waiting case, in tafs cloud's words (docs/reliability.md › Its oldest waiting case); only while a case waits. */
  @SerialName("oldest_waiting") val oldestWaiting: OldestWaiting? = null,
  /** How long a case may wait, as its owner set it; null when none is set. */
  val promise: TafPromise? = null,
)

/** The oldest case a taf has waiting: since when, tafs cloud's line for it ("Oldest case waiting 5 h"), and whether it's past the promise. */
@Serializable
data class OldestWaiting(
  @Serializable(with = bot.tafs.app.model.InstantAsString::class) val since: java.time.Instant? = null,
  val words: String = "",
  val late: Boolean = false,
)

/** The owner's promise for a taf: how many whole hours a case may wait before the phones that answer its holds are told. */
@Serializable
data class TafPromise(val hours: Int)

/**
 * A taf's health as tafs cloud decides it: `healthy`, `at_risk` or `failing`, each reason a line, and a fix for the lines that have
 * one. The app draws them and decides nothing: it never works out a level or a fix itself.
 */
@Serializable
data class TafHealth(
  val level: String = "healthy",
  val lines: List<String> = emptyList(),
  val fixes: List<HealthFix> = emptyList(),
) {
  /** The fix for line [index], if tafs cloud sent one. */
  fun fixFor(index: Int): HealthFix? = fixes.firstOrNull { it.line == index }

  /**
   * Whether a work's line is this health's first reason, as tafs cloud says it on an idle taf's work (docs/reliability.md): the first
   * line is that reason, then what to do ("…, so nothing ran" and "…, so nothing ran. Narrow it with Coach."), so the page says it once.
   */
  fun repeats(workLine: String): Boolean {
    val line = workLine.trim()
    if ((level != "at_risk" && level != "failing") || line.isEmpty()) return false
    return lines.firstOrNull()?.startsWith(line) == true
  }
}

/**
 * A button for one of the health's lines: `coach` opens Coach with [say] in its box; `credits` opens Plan & usage. [words] is the
 * button's text. A kind the app doesn't know draws no button.
 */
@Serializable
data class HealthFix(val line: Int, val kind: String, val words: String = "", val say: String? = null)

@Serializable
data class WorkSummary(
  val status: String = "idle",
  val line: String = "",
  @SerialName("needs_you") val needsYou: Int = 0,
  /** Something went wrong first (a failed check, an unhealthy taf, a run stopped or failed): [line] says what, in place of "Working". */
  val attention: Boolean = false,
)

/** One request: done, working, retrying, needs_you, waiting, stopped or failed, in tafs cloud's words, with where it went. */
@Serializable
data class WorkRequest(
  val id: String,
  @Serializable(with = bot.tafs.app.model.InstantAsString::class) val at: Instant,
  val state: String = "",
  val line: String = "",
  /** What a waiting run waits for, in the connection's words, when it waits for an app's event: not for the owner. */
  @SerialName("waiting_for") val waitingFor: String? = null,
  val deliveries: List<WorkDelivery> = emptyList(),
  /** What the run used, as sent: read through [credits], so a value the phone can't read leaves the run as it is. */
  @SerialName("credits") val creditsSent: kotlinx.serialization.json.JsonElement? = null,
) {
  /** What the run used, from KIFF's usage record, in tafs cloud's words ("34 credits"); none until KIFF has counted it. */
  val credits: RunCredits? get() = creditsSent?.let { runCatching { KiffClient.json.decodeFromJsonElement(RunCredits.serializer(), it) }.getOrNull() }
}

/** A run's credits as tafs cloud reads them from KIFF's usage record: `words` is drawn as it is; the phone counts nothing. */
@Serializable
data class RunCredits(val credits: Long = 0, val counted: Boolean = false, val words: String = "")

/**
 * One request from the dial's rim, step by step (`GET /v1/tafs/{id}/requests/{run}`): what the taf's work gives for it, where it
 * came from, and its steps. Every line and time is tafs cloud's, in the account's zone, drawn as it is.
 */
@Serializable
data class RequestDetail(
  val id: String,
  @Serializable(with = bot.tafs.app.model.InstantAsString::class) val at: Instant,
  val state: String = "",
  val line: String = "",
  /** What it waits for, in the connection's words, while it waits for an app's event (the slow-tools design). */
  @SerialName("waiting_for") val waitingFor: String? = null,
  val deliveries: List<WorkDelivery> = emptyList(),
  /** "By email", "Its schedule", "From its chat", "Run now". */
  val from: String? = null,
  val steps: List<RequestStep> = emptyList(),
)

/** A step: Received, each call by KIFF's title for its tool, a hold, where the reply went, then the end or what comes next. */
@Serializable
data class RequestStep(
  val label: String = "",
  val line: String? = null,
  /** Its time as tafs cloud wrote it, in the account's zone. */
  val at: String? = null,
  /** done, failed, not_made, waiting or next. */
  val state: String = "done",
  /** `app` on a waiting step when the run waits for a connected app's event, not for the owner (the slow-tools design). */
  @SerialName("waits_on") val waitsOn: String? = null,
)

/** Where a request's result went, and whether it can be sent again (a reply given up on after its tries). */
@Serializable
data class WorkDelivery(
  /** `door_reply`, or a place of the taf's own: `action` (an app's action) or `taf` (another taf). */
  val place: String = "door_reply",
  val state: String = "",
  val line: String = "",
  @SerialName("send_again") val sendAgain: Boolean = false,
  /** A place of the taf's own: its key (`<grant>:<action>`), which Send again names, and its name in tafs cloud's words. */
  val key: String? = null,
  val name: String? = null,
  /** Still not delivered: Coach may be asked about it, in tafs cloud's words for what to ask. */
  @SerialName("open_coach") val openCoach: Boolean = false,
  @SerialName("coach_words") val coachWords: String? = null,
) {
  /** What Send again names in its route: the door reply, or the place's own key. */
  val sendPlace: String get() = if (place == "door_reply") place else key ?: place
}

/** A scheduled run that was skipped: when it was due, why (`missed`, `busy`, `too_large`, `credits`, …), and tafs cloud's words for it. */
@Serializable
data class SkippedFiring(
  @Serializable(with = bot.tafs.app.model.InstantAsString::class) val due: Instant,
  val why: String = "",
  val words: String = "",
)

/**
 * Whether this notice's rows are drawn under its lead-in, as KIFF's: only as tafs cloud serves them, over a rules list, with their
 * digest (`rows_digest`, which an Agree names), with no `lines_error` (KIFF couldn't word them: nothing is drawn as worded), and
 * every Card with a line once drawn (shownLines). Anything less draws no rows at all, as on the iPhone and the Mac.
 */
/**
 * A rules notice served as before (no rows of KIFF's): a row of its text that shows something for each of its rules, counting only
 * rows that draw something ([KiffMapping.visible], then not only whitespace and [KiffMapping.isInvisible]). Kept beside tafs cloud's
 * `agreeable` until tafs cloud counts rows with the same hidden set; a row of only U+200B is no row.
 */
fun SetupComponent.rulesRowsShown(): Boolean {
  val count = (rules as? kotlinx.serialization.json.JsonArray)?.size ?: return false
  val rows = text.orEmpty().split("\n").count { row ->
    KiffMapping.visible(row).codePoints().anyMatch { !Character.isWhitespace(it) && !Character.isSpaceChar(it) && !KiffMapping.isInvisible(it) }
  }
  return rows >= maxOf(count, 1)
}

fun SetupComponent.servesRows(): Boolean =
  linesError == null && !rowsDigest.isNullOrBlank() && rules is kotlinx.serialization.json.JsonArray &&
    !cards.isNullOrEmpty() && cards.all { rowLines(it.lines).isNotEmpty() }

/**
 * Served words on a rules notice as drawn (a row, a rule's heading, KIFF's title): direction marks and every character that draws
 * nothing ([KiffMapping.isInvisible]) out, a control a space, trimmed; none when nothing is left. The iPhone's `Handling.shown` and
 * the Mac's `Card.served`.
 */
fun shownRow(text: String?): String? {
  if (text == null) return null
  val out = StringBuilder(text.length)
  KiffMapping.visible(text).codePoints().forEach { if (!KiffMapping.isInvisible(it)) out.appendCodePoint(it) }
  return out.toString().trim().ifEmpty { null }
}

/** KIFF's lines for one Card as drawn ([shownRow]), a line with nothing left dropped. */
fun rowLines(lines: List<String>?): List<String> = lines.orEmpty().mapNotNull(::shownRow)

/**
 * A rules notice's rows as drawn: for each rule, in order, its title and the Cards under it; then the Cards under no rule (or a
 * rule the notice doesn't carry), under the lead-in. Every Card is drawn once, in KIFF's order within each group.
 */
fun SetupComponent.rowsByRule(): List<Pair<String?, List<NoticeRowCard>>> {
  val all = cards.orEmpty()
  val rules = (rules as? kotlinx.serialization.json.JsonArray).orEmpty()
  val titled = rules.indices.mapNotNull { i ->
    val under = all.filter { it.rule == i }
    if (under.isEmpty()) null
    else shownRow(((rules[i] as? kotlinx.serialization.json.JsonObject)?.get("title") as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNullSafe()) to under
  }
  val loose = all.filter { it.rule == null || it.rule !in rules.indices }
  return titled + if (loose.isEmpty()) emptyList() else listOf<Pair<String?, List<NoticeRowCard>>>(null to loose)
}

private fun kotlinx.serialization.json.JsonPrimitive.contentOrNullSafe(): String? = if (isString) content.ifBlank { null } else null

/** One of KIFF's preview Cards on a rules notice: its id, KIFF's lines for it, and the rule it sits under (none: under no rule). */
@Serializable
data class NoticeRowCard(val id: String = "", val lines: List<String> = emptyList(), val rule: Int? = null)

/**
 * The card a confirm agrees to: the newest with its `agrees` id in the same conversation, at or before the confirm (on a tie in
 * time, the later one in the thread: sortedBy keeps thread order for equal times). Its rows' digest goes with an Agree; whether
 * the Agree is offered is tafs cloud's [SetupComponent.agreeable], never this.
 */
fun agreedNotice(confirm: ShownComponent, thread: List<ShownComponent>): ShownComponent? {
  val id = confirm.component.agrees ?: return null
  return thread.filter { it.session == confirm.session && it.component.id == id && !it.firstAt.isAfter(confirm.firstAt) }
    .sortedBy { it.firstAt }.lastOrNull()
}
