package bot.tafs.app.kiff

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

/**
 * A door's mail threads, one case each, as tafs cloud serves them (docs/doors.md#cases, `GET /v1/tafs/{id}/cases`). Everything
 * here is tafs cloud's: the status, the proposal, the taf's reason and the actions. The app draws them and decides nothing: its
 * buttons come only from [CaseRow.actions], never from the status or the reason.
 */
@Serializable
data class CaseList(val cases: List<CaseRow> = emptyList())

/** A case as Activity lists it: who wrote, the subject, where it stands, and what can be done now. */
@Serializable
data class CaseRow(
  val id: String,
  val door: String,
  val app: String = "",
  /** The door's app by name ("Email"), tafs cloud's. */
  val label: String = "",
  val from: String,
  val name: String? = null,
  val subject: String? = null,
  /** `waiting_on_you`, `working`, `handled`, `waiting_on_them` or `closed`: tafs cloud's, shown as it says. */
  val status: String,
  /** `draft` or `needs_you`, when the taf proposes something. */
  val proposal: String? = null,
  val closed: CaseClosed? = null,
  val at: String,
  /** How many messages the thread holds. */
  val messages: Int = 0,
  val actions: List<CaseAction> = emptyList(),
  /**
   * Where it stands in the person's words, in an item's own shapes (frame 2 of the typed-items mockup): `state` as an item's
   * (code, label, tone), else `status_line` alone; `preview` (the writer's words, quoted) and `facts` (those marked `card`
   * drawn on the card). Kept as served and read leniently ([TafItem.stateOf], [TafItem.previewOf], [TafItem.factsOf]): one that
   * doesn't read is left out, never the list.
   */
  @SerialName("state") val stateServed: JsonElement? = null,
  @SerialName("status_line") val statusLine: String? = null,
  @SerialName("preview") val previewServed: JsonElement? = null,
  @SerialName("facts") val factsServed: JsonElement? = null,
  /** Why it waits, in the person's language, for the app to show as it is: a reply given up on (`unsent_line`), its knock gone. */
  @SerialName("unsent_line") val unsentLine: String? = null,
  @SerialName("knock_gone_line") val knockGoneLine: String? = null,
) {
  /** The writer as shown: their name, else their address. */
  val who: String get() = name?.takeIf { it.isNotBlank() } ?: from
  val waitsOnYou: Boolean get() = status == "waiting_on_you"
  /** The pill: tafs cloud's state in an item's shape, else its `status_line` in a neutral tone; none when it serves neither. */
  val pill: TafItem.State?
    get() = TafItem.stateOf(stateServed)?.takeIf { !it.label.isNullOrBlank() }
      ?: statusLine?.trim()?.takeIf { it.isNotEmpty() }?.let { TafItem.State(status, it, "neutral") }
  val preview: TafItem.Preview? get() = TafItem.previewOf(previewServed)
  val cardFacts: List<TafItem.Value> get() = TafItem.factsOf(factsServed).filter { it.card }
  /** tafs cloud's lines saying why it waits, shown under the title so a "Needs you" with only Archive says why. */
  val whyLines: List<String> get() = listOfNotNull(unsentLine, knockGoneLine).map { it.trim() }.filter { it.isNotEmpty() }
}

/** One case's thread: its messages, the taf's proposal, and the actions allowed now (`GET …/cases/{case}`). */
@Serializable
data class CaseView(
  val id: String,
  val door: String,
  val app: String = "",
  val label: String = "",
  val from: String,
  val name: String? = null,
  val subject: String? = null,
  val status: String,
  val closed: CaseClosed? = null,
  val at: String,
  val messages: List<CaseMessage> = emptyList(),
  val proposal: CaseProposal? = null,
  val actions: List<CaseAction> = emptyList(),
) {
  val who: String get() = name?.takeIf { it.isNotBlank() } ?: from
}

/** One message on the thread: in from the writer, or out (the taf's reply, or the owner's own). */
@Serializable
data class CaseMessage(
  val dir: String,
  val from: String = "",
  val name: String? = null,
  val to: String = "",
  val subject: String? = null,
  /** The text, plain: of a message in as tafs cloud kept it, of a reply as sent. Absent while cases keep no text. */
  val text: String? = null,
  val attachments: Int = 0,
  @SerialName("attachment_names") val attachmentNames: List<String> = emptyList(),
  /** Incoming: whether the door proved who wrote it (`pass`, `fail`, `none`). */
  val proof: String? = null,
  /** Outgoing: whose mail it is, the taf's sent on its own or the owner's. */
  val by: String? = null,
  val at: String = "",
) {
  val incoming: Boolean get() = dir == "in"
}

/** How a case was closed, and until when an archived one can be brought back. */
@Serializable
data class CaseClosed(val at: String = "", val how: String = "", @SerialName("undo_until") val undoUntil: String? = null)

/** The taf's proposal: a draft held for the owner (`draft`), what it needs from them (`needs_you`), or nothing to answer (`archive`). */
@Serializable
data class CaseProposal(
  val kind: String,
  val reason: CaseReason? = null,
  val draft: CaseDraft? = null,
  @SerialName("cant_do") val cantDo: String? = null,
  /**
   * Why a held draft was held, in tafs cloud's words and the person's language, read as a held reply's are
   * (`contracts/door-case-concerns.json`): drawn above Send, which is never drawn without them; what isn't a line is marked unread.
   */
  @SerialName("concerns") @Serializable(with = HeldConcernsReader::class) val heldConcerns: HeldConcerns = HeldConcerns(),
)

/**
 * The taf's own one-line reason, labelled as its words ("Note from Refunds"). tafs cloud has made it plain text on one line; the
 * app shows it as the taf's, never in its own voice, and never reads it to decide anything.
 */
@Serializable
data class CaseReason(val by: String = "", val label: String = "", val text: String = "")

/** The taf's held reply: to the thread's sender only, with the hash of the exact text drawn, which Send signs. */
@Serializable
data class CaseDraft(
  val to: String,
  val name: String? = null,
  val subject: String = "",
  val text: String,
  @SerialName("text_sha256") val textSha256: String,
)

/**
 * A button tafs cloud offers now: its id and its label in the person's language. [signed] marks one the route takes the approval
 * key's signature for (Send, Reply myself), and [prompt] is the fingerprint prompt's words for it, as a held reply's card has.
 */
@Serializable
data class CaseAction(val id: String, val label: String, val signed: Boolean = false, val prompt: String? = null) {
  /** Signed when tafs cloud marks it so, or when it's one this build always signs: never sent unsigned by a missing flag. */
  val signs: Boolean get() = signed || id in DoorCases.SIGNED
}

/** What tafs cloud answered an action: Archive says until when Undo is offered. */
@Serializable
data class CaseActed(
  val case: String = "",
  val action: String = "",
  @SerialName("undo_until") val undoUntil: String? = null,
)

object DoorCases {
  /** The actions this build can take: anything else tafs cloud offers later isn't drawn, never guessed at. */
  val KNOWN = setOf("send", "edit", "reply_myself", "close", "archive", "keep", "undo", "pair", "do_it", "connect_app")

  /** Signed with the approval key (the fingerprint) and bound to the text's hash: an outside mail goes. */
  val SIGNED = setOf("send", "reply_myself")

  /**
   * The buttons to draw: tafs cloud's, in its order, each this build can take and with a label. `edit` opens the app's editor and
   * `connect_app` Coach's add-app flow; the rest go to tafs cloud as they are.
   */
  fun drawn(actions: List<CaseAction>): List<CaseAction> = actions.filter { it.id in KNOWN && KiffMapping.shows(it.label) }

  /**
   * The buttons one case draws: [drawn], less a signed action tafs cloud sent no prompt words for (nothing is signed under words of
   * the app's own), and less Edit when Send isn't drawn, since Edit only leads to Send.
   */
  fun drawn(view: CaseView): List<CaseAction> {
    // Words that show nothing once drawn (blank, or only characters that draw nothing) are no words: nothing is signed under them.
    val shown = drawn(view.actions).filter { !it.signs || it.prompt?.let(KiffMapping::shows) == true }
    return shown.filter { it.id != "edit" || shown.any { a -> a.id == "send" } }
  }

  /**
   * The actions a case's card in Activity offers right there (frame 2 of the typed-items mockup): those that need nothing the thread
   * holds and no fingerprint. Send, Edit and Reply myself need the draft and its hash, and Connect an app opens its own flow, so
   * they stay on the thread, a tap away; a signed action is never taken from the card.
   */
  val ON_CARD = setOf("do_it", "close", "archive", "keep", "undo", "pair")

  /** A case row's buttons on its card: [drawn], each in [ON_CARD] and unsigned, in tafs cloud's order. */
  fun onCard(row: CaseRow): List<CaseAction> = drawn(row.actions).filter { it.id in ON_CARD && !it.signs }

  /** The reason to show: only one tafs cloud marks as the taf's, with both its label and its text. */
  fun reasonShown(p: CaseProposal?): CaseReason? = p?.reason?.takeIf { it.by == "taf" && it.label.isNotBlank() && it.text.isNotBlank() }

  /** The hash Send binds: SHA-256 of the exact UTF-8 bytes of the text, lower-case hex, as tafs cloud's `textSHA256`. */
  fun textSha256(text: String): String = PlanqueClient.sha256Hex(text.toByteArray(Charsets.UTF_8))

  /** Whether the draft this phone drew is the one tafs cloud hashed: if not, nothing is signed, and the case is read again. */
  fun drawnAsServed(d: CaseDraft): Boolean = textSha256(d.text) == d.textSha256

  /**
   * An action's body, the exact bytes sent (and, for [SIGNED] ones, signed): `{action}`, with `text` and its `text_sha256` for
   * Send of an edited draft or Reply myself, `text_sha256` alone for Send of the draft as drawn, and `say` for Do it.
   */
  fun body(action: String, text: String? = null, textSha256: String? = null, say: String? = null): ByteArray =
    KiffClient.json.encodeToString(JsonObject.serializer(), buildJsonObject {
      put("action", JsonPrimitive(action))
      if (text != null) put("text", JsonPrimitive(text))
      if (textSha256 != null) put("text_sha256", JsonPrimitive(textSha256))
      if (!say.isNullOrEmpty()) put("say", JsonPrimitive(say))
    }).toByteArray(Charsets.UTF_8)

  /**
   * Send's body: the draft as drawn (only the hash this phone made of the text it showed), or the owner's edit of it (the text
   * and its hash). Check [drawnAsServed] first: if this phone's hash isn't tafs cloud's, nothing is signed.
   */
  fun sendBody(draft: CaseDraft, edited: String?): ByteArray =
    if (edited == null || edited == draft.text) body("send", textSha256 = textSha256(draft.text)) else body("send", text = edited, textSha256 = textSha256(edited))
}
