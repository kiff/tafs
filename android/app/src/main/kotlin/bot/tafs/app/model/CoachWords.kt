package bot.tafs.app.model

import bot.tafs.app.kiff.SetupStep
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.SetupQuestion
import bot.tafs.app.kiff.ShownComponent
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/**
 * An owner's answer to a card in the form the app sent before cards were answered as data, "[<type> <id>] <answer>": read only to
 * show older Coach threads in the owner's words, since tafs cloud's thread still holds them as written. Nothing sends it now.
 */
data class CoachAnswer(val type: String, val id: String, val text: String) {
  val failed: Boolean get() = text.startsWith("failed")

  companion object {
    /** Null when the message isn't an answer to a card. */
    fun parse(message: String): CoachAnswer? {
      if (!message.startsWith("[")) return null
      val close = message.indexOf(']')
      if (close < 0) return null
      val head = message.substring(1, close).split(" ", limit = 2)
      if (head.size != 2 || head[0] !in SetupComponent.KINDS) return null
      return CoachAnswer(head[0], head[1], message.substring(close + 1).trim())
    }
  }
}

/**
 * The owner's answers to a questions card, as one message to the agent: `{"<question>": {"value": …} | {"values": […]} |
 * {"own": "…"}}`. Each answer is a choice of the agent's, several (a multi question), or the owner's own words.
 */
object QuestionAnswers {
  sealed interface Answer {
    data class Choice(val value: String) : Answer
    data class Choices(val values: List<String>) : Answer
    data class Own(val text: String) : Answer
  }

  /** The message's answer text: JSON, keys sorted, so the same answers send the same words. */
  fun encode(answers: Map<String, Answer>): String {
    val out = buildJsonObject {
      for (id in answers.keys.sorted()) {
        put(id, buildJsonObject {
          when (val a = answers.getValue(id)) {
            is Answer.Choice -> put("value", a.value)
            is Answer.Choices -> put("values", buildJsonArray { a.values.forEach { add(JsonPrimitive(it)) } })
            is Answer.Own -> put("own", a.text)
          }
        })
      }
    }
    return KiffClient.json.encodeToString(JsonObject.serializer(), out)
  }

  fun decode(text: String): Map<String, Answer>? {
    val obj = runCatching { KiffClient.json.parseToJsonElement(text).jsonObject }.getOrNull() ?: return null
    val out = mutableMapOf<String, Answer>()
    for ((id, a) in obj) {
      val o = (a as? JsonObject) ?: return null
      val value = (o["value"] as? JsonPrimitive)?.takeIf { it.isString }?.content
      val values = (o["values"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
      val own = (o["own"] as? JsonPrimitive)?.takeIf { it.isString }?.content
      when {
        value != null -> out[id] = Answer.Choice(value)
        values != null -> out[id] = Answer.Choices(values)
        own != null -> out[id] = Answer.Own(own)
      }
    }
    return out
  }

  /** The answers in the owner's words, in the card's order: "Test mode · Just one · In your words: “300 on weekdays”". Null when the text isn't answers. */
  fun words(text: String, questions: List<SetupQuestion>): String? {
    val answers = decode(text) ?: return null
    val order = questions.map { it.id } + answers.keys.filter { id -> questions.none { it.id == id } }.sorted()
    val parts = order.mapNotNull { id ->
      val a = answers[id] ?: return@mapNotNull null
      val labels = questions.firstOrNull { it.id == id }?.options.orEmpty()
      fun label(v: String) = labels.firstOrNull { it.value == v }?.label ?: v
      when (a) {
        is Answer.Choice -> label(a.value)
        is Answer.Choices -> a.values.joinToString(", ") { label(it) }
        is Answer.Own -> Words.Coach.Answer.inYourWords(a.text)
      }
    }
    return if (parts.isEmpty()) null else parts.joinToString(" · ")
  }
}

/** What the owner has picked on a questions card so far: a question's answer is one of its choices (several, on a multi question) or their own words, never both. */
data class QuestionSelection(
  val picked: Map<String, Set<String>> = emptyMap(),
  val own: Map<String, String> = emptyMap(),
  val ownOpen: Set<String> = emptySet(),
) {
  /** Opening "Something else…" clears the picks. */
  fun toggleOwn(q: SetupQuestion): QuestionSelection =
    if (q.id in ownOpen) copy(ownOpen = ownOpen - q.id) else copy(ownOpen = ownOpen + q.id, picked = picked + (q.id to emptySet()))

  /** Picking a choice closes the own field. */
  fun pick(q: SetupQuestion, value: String): QuestionSelection {
    val now = picked[q.id].orEmpty()
    val next = if (q.multi == true) (if (value in now) now - value else now + value) else setOf(value)
    return copy(picked = picked + (q.id to next), ownOpen = ownOpen - q.id)
  }

  fun write(q: SetupQuestion, text: String): QuestionSelection = copy(own = own + (q.id to text))

  /** Its box stands: opened by "Something else…", or always, for a question that offers no choice (what only its person can type). */
  fun writes(q: SetupQuestion): Boolean = q.options.isEmpty() || q.id in ownOpen

  /** The question's answer, if it has one. */
  fun answer(q: SetupQuestion): QuestionAnswers.Answer? {
    if (writes(q)) return own[q.id]?.trim()?.takeIf { it.isNotEmpty() }?.let { QuestionAnswers.Answer.Own(it) }
    val picks = picked[q.id].orEmpty()
    if (picks.isEmpty()) return null
    // In the agent's order, not the order they were tapped.
    val ordered = q.options.map { it.value }.filter { it in picks }
    return if (q.multi == true) QuestionAnswers.Answer.Choices(ordered) else QuestionAnswers.Answer.Choice(ordered.first())
  }

  /** Every question answered: only then does the card send. */
  fun complete(questions: List<SetupQuestion>): Boolean = questions.isNotEmpty() && questions.all { answer(it) != null }

  fun message(questions: List<SetupQuestion>): String =
    QuestionAnswers.encode(questions.mapNotNull { q -> answer(q)?.let { q.id to it } }.toMap())
}

/** What Coach's chat says, and how its thread is laid out. */
object CoachWords {
  val NOT_ALLOWED get() = Words.Coach.notAllowed

  /** Where a new conversation can start (kiff/tafs#138), as iOS offers them. */

  /** Ways to start improving a taf (kiff/tafs#107). */
  val IMPROVE_EXAMPLES get() = listOf(Words.Coach.Improve.howIsItGoing, Words.Coach.Improve.whyRefused, Words.Coach.Improve.cantFindWork)

  val ASK_ANYTHING get() = Words.Coach.askAnything

  val TOOLS_UNKNOWN get() = Words.Coach.toolsUnknown

  /** A vendor's tool holds one of Coach's names, as tafs cloud says: Coach's Cards grant by name, so it can't have its tools. */
  fun taken(name: String?) = name?.let { Words.Coach.Taken.named(it) } ?: Words.Coach.Taken.unnamed
  val ASK_ANYTHING_LINE get() = Words.Coach.askAnythingLine

  fun improveLine(name: String) = Words.Coach.improveLine(name)
  val NOT_CONNECTABLE get() = Words.Coach.notConnectable

  /** Starting Coach, planque couldn't check this phone with KIFF: the session still works, so it's never "signed out". */
  val CONNECTING_FAILED get() = Words.Coach.connectingFailed
  val DIGEST_MISMATCH get() = Words.Coach.digestMismatch
  val WAITING_FOR_VENDOR get() = Words.Coach.waitingForVendor

  /** Back from the vendor's page, while planque says whether the connection took. */
  val CHECKING_SIGN_IN get() = Words.Coach.checkingSignIn

  /** The vendor's page came back, but planque doesn't hold the connection as connected. */
  /** A sign-in that didn't connect, never by the connection's status: tafs cloud's words for it (approval_not_connected). */
  fun notConnected(vendor: String) = Words.Coach.notConnected(vendor)

  /** An approval with nothing to sign: the connection is connected and it brings no Card. Nothing is approved. */
  fun nothingToApprove(vendor: String) = Words.Coach.nothingToApprove(vendor)

  /** An approval signed earlier (on another phone, or a tap before this one): connected, its Card confirmed in KIFF. */
  val ALREADY_APPROVED get() = Words.Coach.alreadyApproved

  /** tafs cloud asked this phone to sign a message that isn't this card's: refused, nothing signed. */
  val ASK_NOT_THIS_CARDS get() = Words.Coach.askNotThisCards

  /** An approval tapped while another goes through: one at a time. */
  val ANOTHER_APPROVAL get() = Words.Connect.anotherApproval

  /** Approving needs this phone's key and the connection service, set up at sign-in. */
  val NOT_SET_UP_HERE get() = Words.Connect.notSetUpHereIphone

  val INTRO get() = Words.Coach.intro
  val SIGN_IN_NOTE get() = Words.Coach.signInNote
  val COACH_KNOWS get() = Words.Coach.coachKnows

  /** A hand-over as the card says it, from tafs cloud's answer: set up, why it wasn't, or not answered yet. */
  sealed interface HandOver {
    data object SetUp : HandOver
    data class Failed(val why: String) : HandOver
    data object SettingUp : HandOver
  }

  /** [listed]: the taf is already on the account's list. */
  fun handOver(answer: bot.tafs.app.kiff.CardAnswer?, listed: Boolean): HandOver {
    val outcome = answer?.outcome
    return when {
      outcome?.failed != null -> HandOver.Failed(outcome.failed)
      outcome?.tafId != null || listed -> HandOver.SetUp
      else -> HandOver.SettingUp
    }
  }

  fun settingUp(name: String) = Words.Coach.settingUp(name)
  fun notSetUp(name: String, why: String) = Words.Coach.notSetUp(name, why.trimEnd('.'))

  /** What became of an improvement result, as tafs cloud answered it: the version it made, why it made none, or not yet. */
  sealed interface Improvement {
    data class Made(val version: Int) : Improvement
    data class Failed(val why: String) : Improvement
    data object Preparing : Improvement
  }

  fun improvement(answer: bot.tafs.app.kiff.CardAnswer?): Improvement {
    val outcome = answer?.outcome
    return when {
      outcome?.failed != null -> Improvement.Failed(outcome.failed)
      outcome?.version != null -> Improvement.Made(outcome.version)
      else -> Improvement.Preparing
    }
  }

  fun notImproved(name: String, why: String) = Words.Coach.notImproved(name, why.trimEnd('.'))


  /**
   * A card answered again replaces its own failed answer: a failed approval then "Approved" shows the last one only, never a
   * failure the retry put right. Only a failure is replaced (Coach can use an id again for a new card); other messages stay.
   */
  fun latestAnswers(messages: List<bot.tafs.app.model.ChatMessage>): List<bot.tafs.app.model.ChatMessage> {
    val last = HashMap<Pair<String, String>, Int>()
    messages.forEachIndexed { i, m ->
      // A call's spoken turn is never a card's answer, so it never hides one.
      if (m.from == bot.tafs.app.model.ChatMessage.From.owner && !m.spoken) CoachAnswer.parse(m.text)?.let { last[it.type to it.id] = i }
    }
    return messages.filterIndexed { i, m ->
      val a = if (m.from == bot.tafs.app.model.ChatMessage.From.owner && !m.spoken) CoachAnswer.parse(m.text) else null
      a == null || !a.failed || last[a.type to a.id] == i
    }
  }

  /** An owner's message in their own words: an answer to a card reads as what they chose, never as the contract's form. */
  fun ownerWords(text: String, components: List<ShownComponent>): String {
    val a = CoachAnswer.parse(text) ?: return text
    val component = components.firstOrNull { it.id == a.id }?.component
    return when (a.type) {
      "confirm" -> component?.options?.firstOrNull { it.value == a.text }?.label ?: a.text
      "approval" -> if (a.failed) Words.Coach.Answer.approveFailed else if (a.text == "declined") Words.Coach.Answer.decline else Words.Coach.Answer.approve
      "sign_in" -> if (a.failed) Words.Coach.Answer.signInFailed else if (a.text == "not now") Words.Common.notNow else Words.Coach.Answer.signedIn
      "questions" -> QuestionAnswers.words(a.text, component?.questions.orEmpty()) ?: a.text
      else -> a.text
    }
  }

  /**
   * A card's answer as the thread has it (`answer` on the card), in kiff/agents' own words: what was chosen, that the owner
   * wrote instead, or that it stopped waiting with none. The phone keeps no answer of its own.
   */
  fun answered(a: bot.tafs.app.kiff.CardAnswer): String = when {
    // Taken back by Coach: tafs cloud's words for it, since Coach takes a card back for any reason, never "answered in your own
    // words"; where tafs cloud sends none, the line every app draws for it, true whatever Coach's reason. Never "stopped waiting,
    // with no answer": its person may have answered it in words.
    a.takenBack -> a.words.ifBlank { Words.Coach.setupChangedRequestSeeBelow }
    else -> answeredByState(a)
  }

  private fun answeredByState(a: bot.tafs.app.kiff.CardAnswer): String = when (a.state) {
    "wrote" -> Words.Coach.Answer.wrote
    "no_answer" -> Words.Coach.Answer.noAnswer
    else -> a.words.ifEmpty { Words.Coach.answered }
  }

  /** The tafs a new Coach conversation can start on, to improve one: those tafs cloud runs that this person manages. */
  fun improvable(state: bot.tafs.app.app.AppState): List<bot.tafs.app.model.Taf> =
    state.tafs.filter { it.cloudId != null && state.manages(it.id) }

  /** Coach's conversation has nothing in it yet: new, or with no message, card or one on its way. New conversation keeps it. */
  fun isEmptyChat(state: bot.tafs.app.app.AppState): Boolean =
    state.coachFresh || (state.chatItems(bot.tafs.app.app.COACH_CHAT).isEmpty() && state.chatSent[bot.tafs.app.app.COACH_CHAT].isNullOrEmpty())

  /**
   * Whether New conversation stays where it is: on an empty plain conversation only. An empty one about a taf ("Improve
   * Refunds") gives way to a plain new one, so the pencil always opens a plain chat.
   */
  fun newChatStays(state: bot.tafs.app.app.AppState): Boolean =
    isEmptyChat(state) && state.coachImproving == null && state.coachContext == null

  val ANSWERING get() = Words.Coach.answering

  /**
   * An answered approval, in one line: the answer, then what it was ("Approved · Connect Stripe"). A Card that was signed
   * ([cardSigned], KIFF's draft confirmed) is named first ("Approved · Refunds' Card"), since that's what the fingerprint
   * signed. Otherwise it's Coach's title for the card, else planque's words for the connection, else KIFF's name for the
   * draft's Card, else its service.
   */
  fun answeredApproval(answer: String, c: SetupComponent, grantText: String?, draftLabel: String?, cardSigned: Boolean = false): String {
    val what = draftLabel?.takeIf { cardSigned && it.isNotBlank() }?.let { Words.Coach.cardOf(it) }
      ?: c.title?.takeIf { it.isNotBlank() }
      ?: grantText?.takeIf { it.isNotBlank() }
      ?: draftLabel?.takeIf { it.isNotBlank() }?.let { Words.Coach.cardOf(it) }
      ?: c.service?.let { Words.Coach.connectService(it) }
    return if (what == null) answer else "$answer · $what"
  }

  /**
   * Approve on [c] is a tap inside the approval window this phone holds: only where tafs cloud marks it so (`signs.tap`,
   * docs/chat.md) and KIFF's window words are here. The button says "Approve" then, and "Approve with your fingerprint"
   * otherwise; signing follows the same answer, so what the button says is what happens.
   */
  fun approvesAsTap(c: SetupComponent, windowWords: String?, windowSetup: String?, setup: String?): Boolean =
    // A window covers the next steps of the one setup whose step opened it (one taf): another setup's card asks for the fingerprint.
    windowWords != null && c.signs?.tap == true && windowSetup != null && setup == windowSetup

  /**
   * tafs cloud's stored answer for an approval card it answered before any fingerprint: a connection from an earlier chat or
   * another taf, which Coach asks for again (docs/chat.md). Nothing failed; the card reads as tafs cloud's note alone.
   */
  const val ASKED_AGAIN = "asked again"

  /**
   * tafs cloud's stored answer for an approval Coach checked before the owner agreed to the rules: a step still to come, not a
   * failure. It reads as tafs cloud's line alone, as [ASKED_AGAIN] does.
   */
  const val RULES_FIRST = "rules first"

  /** Stored answers whose card reads as tafs cloud's line alone, never beside the title or planque's grant text. */
  val NOTE_ALONE = setOf(ASKED_AGAIN, RULES_FIRST)

  /** Taken by tafs cloud, before the thread shows it in kiff/agents' words. */
  val TAKEN get() = Words.Coach.answered

  /**
   * Folds components as the conversation lists them, oldest first: the latest version of each card ([ShownComponent.ref], never
   * the bare id: Coach can use one again in another conversation), at the time it first appeared. An earlier answer carries over
   * only to the same card: a new card under an id used before waits for its own answer.
   *
   * A notice shown again with other words is drawn at its new time, not the first one's: Coach shows the rules again under
   * the same id once they change, and the confirm that agrees to them comes right after. Kept at the first time, the new
   * rules were drawn far above, where the person never looked, and the confirm stood alone (30 Nov, run 1's Card: "Do you
   * agree to these rules?" with no rules above it). Likewise a question or a confirm shown again later is a new showing, drawn
   * at its new time with the server's answer for that showing, so "Change something" on the first is never the second's
   * answer and its Agree sits under the rules shown again.
   */
  /** Cards the owner answers once: shown again after an answer, they're asked again. */
  private val ASKED_ONCE = setOf("confirm", "questions")

  fun fold(shown: List<ShownComponent>): List<ShownComponent> {
    val out = mutableListOf<ShownComponent>()
    for (s in shown) {
      val i = out.indexOfFirst { it.ref == s.ref }
      if (i < 0) {
        out += s
        continue
      }
      val changed = out[i].component != s.component
      // A question or a confirm shown again, later: a new showing, whether or not the first was answered (Coach can redraft the
      // rules before the owner taps), with the server's answer for this showing, as the iPhone and the Mac draw it.
      val askedAgain = s.component.type in ASKED_ONCE && s.firstAt.isAfter(out[i].firstAt)
      val moves = (changed && s.component.type == "notice") || askedAgain
      out[i] = out[i].copy(
        component = s.component,
        answer = if (askedAgain) s.answer else s.answer ?: out[i].answer?.takeIf { !changed },
        firstAt = if (moves) s.firstAt else out[i].firstAt,
      )
    }
    return out
  }

  /**
   * A card of Coach's on the phone, by its conversation and its id: Coach can use an id again in another conversation, and a
   * card answered in one is never answered in the other.
   */
  fun cardKey(session: String?, id: String): String = "${session.orEmpty()}#$id"

  /**
   * Whether the run waits on [c], as kiff/agents marks it (`waits`: owner or service, kiff/tafs#568). tafs cloud puts the mark on
   * every card, one from before kiff/agents marked them too, so the app keeps no list of its own.
   */
  fun waits(c: SetupComponent): Boolean = !c.waits.isNullOrBlank()

  /** A plan's one line, as tafs cloud writes it; before it does, the plan's own title. Never counted on the phone. */
  fun planLine(plan: SetupComponent): String = plan.line?.takeIf { it.isNotBlank() } ?: plan.title?.takeIf { it.isNotBlank() } ?: Words.Coach.planTitle

  /**
   * Whether Coach's run handed its taf over and is done: the newest answered `result` card (in [session] when the live answer
   * names one) has Coach's words after its answer in its session, and the owner wrote nothing since. The stream may stay open
   * after that, waiting on what comes next; the chat no longer shows Coach at work for it (kiff/tafs#476).
   */
  fun handedOver(messages: List<ChatMessage>, components: List<bot.tafs.app.kiff.ShownComponent>, session: String?): Boolean {
    val result = components.filter { it.component.type == "result" && it.answer?.at != null && (session == null || it.session == session) }
      .maxByOrNull { it.answer!!.at!! } ?: return false
    val answeredAt = result.answer!!.at!!
    if (messages.none { it.from == ChatMessage.From.taf && it.kind != ChatMessage.Kind.note && it.session == result.session && it.at > answeredAt }) return false
    return messages.none { it.from == ChatMessage.From.owner && !it.spoken && it.at > answeredAt }
  }

  /** The plan, shown pinned above the thread rather than in it. */
  fun plan(components: List<ShownComponent>): ShownComponent? = components.lastOrNull { it.component.type == "steps" }

  /**
   * The thread in order, the plan left out. As it happened, with one exception: a card that waits for the owner to act comes
   * after what Coach wrote with it, so its words lead to the card: Coach's messages in the same session after the card, up to
   * the owner's next message. Once answered, it stays after the words that asked for it, and Coach's words after its answer come below it.
   */
  fun items(messages: List<ChatMessage>, components: List<ShownComponent>, drives: List<bot.tafs.app.drive.DriveRecap> = emptyList()): List<ChatItem> {
    fun placedAt(c: ShownComponent): java.time.Instant = if (!waits(c.component)) c.firstAt else afterItsWords(c, messages)
    val placed = messages.map { ChatItem.Message(it) as ChatItem to it.at } +
      components.filter { it.component.type != "steps" }.map { ChatItem.Card(it, placedAt(it)) as ChatItem to placedAt(it) } +
      // Each drive's end at the time it ended, as tafs cloud keeps it (kiff/tafs#568): Coach's words after it come below.
      drives.map { ChatItem.Drive(it) as ChatItem to ChatItem.Drive(it).at }
    // A message before a card placed at its time.
    return placed.withIndex().sortedWith(compareBy({ it.value.second }, { it.index })).map { it.value.first }
  }

  /**
   * Where a card sits so the words written with it lead to it: after the replies of its session written once it appeared, up to
   * the owner's next message; once answered, up to its answer, so the words written after the answer stay below it. A reply is
   * dated when it was written, after the card it names appeared. An answer with no time (from a tafs cloud before it said), or
   * no such reply: at its own time. Coach's waiting cards ([items]) take the last such reply. A taf's own cards in its chat (its
   * Ask Coach) take the first ([first]): the card belongs under the reply of the run that showed it. A later run in the same
   * session starts with its kickoff, which tafs cloud sends as the owner's message, so it ends the window too, and a card whose
   * run wrote no reply stays at its own time, never under a later run's report.
   */
  fun afterItsWords(c: ShownComponent, messages: List<ChatMessage>, first: Boolean = false): java.time.Instant {
    if (c.answer != null && c.answer.at == null) return c.firstAt
    val nextOwner = messages.firstOrNull { it.from == ChatMessage.From.owner && !it.spoken && it.at > c.firstAt }?.at
    val end = listOfNotNull(nextOwner, c.answer?.at).minOrNull()
    val after = messages.filter { it.from == ChatMessage.From.taf && it.kind != ChatMessage.Kind.note && it.session == c.session && it.at >= c.firstAt && (end == null || it.at < end) }
    return (if (first) after.firstOrNull() else after.lastOrNull())?.at ?: c.firstAt
  }

  /** The step the plan is at: the active one, else the first not yet done, else the last (as iOS's SetupPlan.current). */
  fun currentStep(steps: List<SetupStep>): SetupStep? =
    steps.firstOrNull { it.status == "active" } ?: steps.firstOrNull { it.status == "pending" || it.status == "failed" } ?: steps.lastOrNull()

  /** A step's mark in the plan. */
  fun stepMark(status: String): String = when (status) {
    "done" -> "✓"
    "active" -> "●"
    "failed" -> "✕"
    "skipped" -> "–"
    else -> "○"
  }

  /** While KIFF's words for a connection's profile are read: Approve waits for them. */
  val READING_KIFF_WORDS get() = Words.Coach.readingKiffWords
}
