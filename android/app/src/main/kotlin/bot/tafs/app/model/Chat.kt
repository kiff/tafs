package bot.tafs.app.model

import java.time.Instant

/** One tool a taf called while it worked on a message. */
data class WorkStep(
  val tool: String,
  val error: Boolean = false,
  /** Refused back unmade, an act sent beside a read: not a failure. */
  val notMade: Boolean = false,
  /** What it did, in tafs cloud's words; null for a step it has none for, which is never named by its tool. */
  val words: String? = null,
  /** Why it failed, in tafs cloud's words: one line from what the tool answered; none when it said nothing readable. */
  val why: String? = null,
)

/** A step as the thread lists it: tafs cloud's words, whether it failed and why, or that it was refused back unmade. */
data class StepLine(val words: String, val failed: Boolean = false, val why: String? = null, val notMade: Boolean = false)

/** How long a taf worked on a message, and the tools it called, in order, by name. */
data class Work(val ms: Int, val steps: List<WorkStep>)

/**
 * A connection the message's work asked for and the connection server refused (docs/chat.md): the step's words, the server's
 * reason as a line ("Why: …", when it said something readable), and what to do next. All tafs cloud's, drawn as they are.
 */
data class Refused(val words: String, val why: String? = null, val next: String) {
  /** Its lines, in order, the blank ones left out. */
  val lines: List<String> get() = listOfNotNull(words, why, next).map(String::trim).filter(String::isNotEmpty)
}

/** One tool call of an answer as it streams: its call's id, the tool, what it's doing in words, and how it ended. */
data class LiveStep(val call: String?, val tool: String, val words: String, val status: Status = Status.running) {
  enum class Status {
    running, done, error, held,
    /** Refused back unmade: an act sent beside a read, so nothing reached KIFF or the tool. Not a failure. */
    notMade;

    companion object {
      /** A `step` event's status: "done", "error" or "not_made". */
      fun of(stream: String): Status = when (stream) {
        "error" -> error
        "not_made" -> notMade
        else -> done
      }
    }
  }
}

/**
 * The answer a taf is writing now, as its run streams (docs/chat.md): the chat and run it's in, for Stop and steering; the words
 * so far, what it's thinking, the step in progress and the steps done.
 */
data class LiveAnswer(
  val started: java.time.Instant,
  val session: String? = null,
  val run: String? = null,
  val text: String = "",
  val thinking: String = "",
  val activity: String? = null,
  val steps: List<LiveStep> = emptyList(),
  /** tafs cloud's live line, once its stream sends one: the only line shown while it works. */
  val state: LiveState? = null,
) {
  /** A step begins. One the stream sends again (a run picked back up replays its steps) keeps the status it has. */
  fun began(tool: String, words: String, call: String?): LiveAnswer {
    val activity = words.ifEmpty { null }
    return if (call != null && steps.any { it.call == call }) copy(activity = activity)
    else copy(activity = activity, steps = steps + LiveStep(call, tool, words))
  }

  /** A call ended: the step it began, or the latest still running when the stream didn't say which (a held call). */
  fun ended(call: String?, status: LiveStep.Status): LiveAnswer {
    val i = call?.let { c -> steps.indexOfLast { it.call == c } }?.takeIf { it >= 0 } ?: steps.indexOfLast { it.status == LiveStep.Status.running }
    if (i < 0) return this
    return copy(steps = steps.toMutableList().also { it[i] = it[i].copy(status = status) })
  }

  /** It went on after the owner answered a held call: what it did before is the thread's, with its own work. */
  fun newPart(): LiveAnswer = copy(text = "", thinking = "", activity = null, steps = emptyList(), state = null)
}

/** tafs cloud's live line: `thinking`, `working` with the step's words, `waiting_for_you` or `done`. */
data class LiveState(val state: String, val words: String? = null)

/** How the latest run of a chat ended, when the chat says so under it. */
sealed interface ChatEnd {
  /**
   * It stopped part-way: Retry sends [retry] again; [done] is what went through before it stopped, from the run's own record.
   * [words]: why, in tafs cloud's words, when it sends them. [run]: the run that stopped, when the stream named it. [retryable]:
   * whether Retry is offered at all, as tafs cloud says for a live end (`end.retry`): never while an AI limit holds.
   */
  data class Failed(
    val retry: String,
    val done: List<bot.tafs.app.kiff.DoneCall>,
    val words: String? = null,
    val run: String? = null,
    val retryable: Boolean = true,
  ) : ChatEnd
  /** The owner stopped it. */
  data object Stopped : ChatEnd
  /** It stopped at its cost or turn cap (`cost_cap`, `turn_cap`), and wrote nothing for it. */
  data class Capped(val stop: String) : ChatEnd
}

/**
 * A door's message or its answer (docs/doors.md): which door, who wrote and the email's subject; on the answer, whether it
 * went back ("sent", "not_sent" or "pending").
 */
data class DoorMark(
  val app: String,
  val from: String? = null,
  val subject: String? = null,
  val reply: String? = null,
  val why: String? = null,
)

/** One line of a taf's thread: the owner's messages, the taf's replies, and in a call's turns the voice's own lines. */
data class ChatMessage(
  val at: Instant,
  val from: From,
  val text: String,
  /** "pending" while it is on its way; "sample" for the sample's own. */
  val session: String,
  /**
   * A run's kickoff shows as a small note, not a bubble. A [Kind.note] is tafs cloud's own line in the thread (`note: true`:
   * the week-one note, "Continued after a break: …"), drawn quiet and whole, and never read as the taf's answer.
   */
  val kind: Kind = Kind.message,
  /** What the taf did before writing it: how long it worked, and the tools it called. Null for a message written without any. */
  val work: Work? = null,
  /** It came through one of the taf's doors, or answers one that did. */
  val door: DoorMark? = null,
  /** The files the owner attached to it (docs/attachments.md). */
  val attachments: List<AttachmentRef> = emptyList(),
  /** tafs cloud's id for it: from the thread, or, on one being sent, the id its send answered. Null from an older tafs cloud, and on a steer. */
  val serverId: String? = null,
  /** The card this owner's message answered: they wrote while it waited. */
  val answers: String? = null,
  /** On a job run's report: where its result went, tafs cloud's line, shown above the taf's words. */
  val delivered: String? = null,
  /**
   * On a run's last message: what the run did, counted from the record ("From the record: 5 done · 1 refused"), tafs cloud's
   * line, shown under the taf's words. The phone counts nothing itself: with none, no line.
   */
  val counted: String? = null,
  /** A connection its work asked for that was refused and not connected since: tafs cloud's lines, under the taf's words, never folded. */
  val refused: Refused? = null,
  /**
   * Coach's answer from a turn that read a page in the person's Chrome (tafs cloud's `page_turn`): a link in it may be the page's
   * own doing, so it asks before it opens, with the whole address shown.
   */
  val pageTurn: Boolean = false,
  /** On a run's last answer: the items that run read, drawn as rows under it, each opening the whole item (docs/chat.md). */
  val readItems: List<bot.tafs.app.kiff.TafItem> = emptyList(),
  /**
   * Said in a call, not typed (tafs cloud's `spoken: true`, docs/voice.md "A call's turns in the chat"): the person's own words as
   * heard, or the voice's line ([From.voice]). Drawn with "Said in a call", never as a run's start or an answer to a card.
   */
  val spoken: Boolean = false,
) {
  /** [voice] is the call's voice (`from: "voice"`): drawn as the voice's line, never as the taf's answer, and never counted as one. */
  enum class From { owner, taf, voice }
  enum class Kind { kickoff, message, note }

  /**
   * A taf's message is the same message while its text grows, so its id leaves its words out. An owner's is tafs cloud's id
   * for it where there is one, so two with the same words at the same moment stay two; else it keeps its words.
   */
  val id: String
    get() = when {
      from == From.taf -> "$session|${at.toEpochMilli()}|taf|${kind.name}"
      from == From.voice -> "$session|voice|" + (serverId ?: "${at.toEpochMilli()}|${text.hashCode()}")
      serverId != null -> "$session|owner|$serverId"
      else -> "$session|${at.toEpochMilli()}|owner|${text.hashCode()}"
    }
}

/**
 * An owner's message that wasn't sent, kept in the thread as written with why (kiff/tafs#476): marked "Not sent", with
 * Retry, which sends it once, and Edit, which puts it back in the box. Nothing the owner wrote is lost on a refused send.
 */
data class Unsent(
  val message: ChatMessage,
  val why: String,
  /** The files it went with, uploaded already: Retry sends them again, and Edit puts them back in the tray. */
  val files: List<PendingFile> = emptyList(),
  /** For one of tafs cloud's `not_sent` (docs/chat.md): its key, remembered once Retry or Edit takes it, so it never comes back. */
  val notSentKey: String? = null,
  /** Refused because the account (`account`) or its taf (`taf`) is halted: tafs cloud's `halted`, so the row can offer Resume. */
  val halted: String? = null,
  /** The message's one id (`client_message_id`): Retry sends it again under it, so one that reached tafs cloud isn't run twice. */
  val messageId: String? = null,
) {
  companion object {
    /** The session an unsent message carries, so the thread shows it as one. */
    const val SESSION = "unsent"

    /**
     * Whether a message that wasn't sent keeps its id for its Retry (docs/api.md, "One message, sent once"): after no answer (a
     * dropped connection, a timeout) or tafs cloud's 5xx or 408, nothing was taken or it isn't known, and the same id gets back
     * the run a first send that landed started. After any other refusal (a 4xx: `dedup_key_conflict`, too many messages) the id
     * is given up, and Retry is a new message: the same id would only be refused again.
     */
    fun keepsId(failure: Throwable): Boolean =
      (failure as? bot.tafs.app.kiff.CloudError)?.let { it.status >= 500 || it.status == 408 } ?: true

    /** tafs cloud's `halted` on a halt refusal: the whole account, or this chat's taf. */
    const val HALTED_ACCOUNT = "account"
    const val HALTED_TAF = "taf"
  }
}

/**
 * What the owner sent that tafs cloud's thread doesn't have yet (kiff/tafs#82): a reload while the answer is on
 * its way must never take the owner's message off the screen. A sent message goes once the thread has it (the same
 * words, written about when it was sent), or after [KEPT]. One copy takes the place of one sent message, oldest
 * first: two "Sí" sent close together stay two until the thread has both.
 */
object SentMessages {
  val KEPT: java.time.Duration = java.time.Duration.ofSeconds(120)

  /**
   * The thread's messages with the sent ones it doesn't have yet, and those still waiting. [steered] is the words of the thread's own
   * `steering`: a message written to a run at work can come back there (not read yet, held, or not sent) and not among the messages.
   * The chat draws it there, so it's had too, one copy for each, and never shown twice (as iOS's `SentMessages`).
   */
  fun merge(messages: List<ChatMessage>, sent: List<ChatMessage>, now: Instant, steered: List<String> = emptyList()): Pair<List<ChatMessage>, List<ChatMessage>> {
    val taken = mutableSetOf<Int>()
    val drawnThere = steered.toMutableList()
    val waiting = sent.filter { s ->
      if (java.time.Duration.between(s.at, now) > KEPT) return@filter false
      if (drawnThere.remove(s.text)) return@filter false
      val copy = messages.indices.firstOrNull { i ->
        val m = messages[i]
        // By tafs cloud's id where the send has one; by its words only where it hasn't (a steer, or an older tafs cloud).
        // A call's spoken turn is never a typed message's copy, even with the same words.
        i !in taken && m.from == ChatMessage.From.owner && !m.spoken &&
          if (s.serverId != null) m.serverId == s.serverId else m.text == s.text && m.at >= s.at.minus(KEPT)
      } ?: return@filter true
      taken += copy
      false
    }
    return (messages + waiting) to waiting
  }
}

/**
 * One thing in a taf's chat, in the order it happened: a message, a call held for the owner, or
 * what became of a call the owner answered.
 */
sealed interface ChatItem {
  val id: String
  val at: Instant

  data class Message(val message: ChatMessage) : ChatItem {
    override val id get() = "m|" + message.id
    override val at get() = message.at
  }

  data class Held(val call: HeldCall) : ChatItem {
    override val id get() = "k|" + call.id
    override val at get() = call.heldAt
  }

  data class Outcome(val entry: RecordEntry) : ChatItem {
    override val id get() = "k|" + entry.id
    override val at get() = entry.at
  }

  /** One of Coach's cards, where it sits in the thread. */
  data class Card(val shown: bot.tafs.app.kiff.ShownComponent, override val at: Instant) : ChatItem {
    override val id get() = "c|" + shown.ref
  }

  /** A drive's end in Coach's chat, at the time it ended: what Coach did (kiff/tafs#568). */
  data class Drive(val recap: bot.tafs.app.drive.DriveRecap) : ChatItem {
    override val id get() = "d|" + recap.id
    override val at: Instant get() = Instant.parse(recap.at)
  }

  /** A run's result card in the taf's chat, at its time, replaced in place by its id as the run goes on (docs/chat.md). */
  data class Result(val result: bot.tafs.app.kiff.RunResult) : ChatItem {
    override val id get() = "r|" + result.id
    override val at: Instant get() = Instant.parse(result.at)
  }
}

object Chat {
  /** What a message may be at most, as tafs cloud takes it. */
  const val LIMIT = 2000

  /** Under an owner's message that answered a card they wrote it while (`answers`). */
  val ANSWERED_CARD get() = Words.Chat.answeredCardAbove

  /**
   * [now] in the order the screen already shows ([shown], by id), so nothing moves while the person watches: a turn that streams,
   * a card that comes with it, and the thread read again when the turn ends all leave what's on screen where it is. Something
   * new to the screen goes in at its own time: after the last shown item that isn't later than it, so before everything shown
   * when it's older than all of it (an earlier page). It never goes just above an owner's message still on its way (the phone
   * dated it), even the first one: what comes while Coach answers goes after it. Anything no longer in [now]
   * goes. With nothing shown yet, it's [now] as read: the thread in order, a card after what Coach wrote with it
   * (`CoachWords.items`). The owner saw a card jump twice while Coach answered on Android 110 (16 Nov). On Android 181 (8 Dec),
   * every line new to the screen went to its end, so lines from 10:35 and 11:42 were drawn under one from 11:46.
   */
  fun steady(shown: List<ChatItem>, now: List<ChatItem>): List<ChatItem> {
    if (shown.isEmpty()) return now
    val byId = now.associateBy { it.id }
    val shownIds = shown.mapTo(HashSet()) { it.id }
    // What's new to the screen, each taken once.
    val fresh = now.filterNot { it.id in shownIds }.toMutableList()
    val kept = shown.mapNotNull { s ->
      byId[s.id] ?: s.ownerWords()?.let { words ->
        // The owner's message as sent comes back as tafs cloud's copy, under tafs cloud's id: it takes the sent one's place.
        fresh.firstOrNull { it.ownerWords() == words }?.also { fresh.remove(it) }
      }
    }
    if (kept.isEmpty()) return now
    val out = kept.toMutableList()
    // Each in the order it arrived, so two new ones at the same time keep it. Its time is set against the others' times, never
    // against a message on its way (the phone dated it); one on its way, just where it would go, stays above it, even when it's
    // the first thing shown. A message that wasn't sent is placed by its own time, so an earlier page still goes above it.
    for (item in fresh) {
      var at = out.indexOfLast { !it.onItsWay() && it.at <= item.at } + 1
      while (at < out.size && out[at].onItsWay()) at++
      out.add(at, item)
    }
    return out
  }

  private fun ChatItem.ownerWords(): String? = (this as? ChatItem.Message)?.message?.takeIf { it.from == ChatMessage.From.owner && !it.spoken }?.text

  /** The owner's message on its way ("pending"): the phone dated it, and what comes while Coach answers it belongs after it. */
  private fun ChatItem.onItsWay(): Boolean =
    (this as? ChatItem.Message)?.message?.let { it.from == ChatMessage.From.owner && it.session == "pending" } == true

  /** What a chat screen last showed, for [steady]: one per open chat, and forgotten when the chat closes. */
  class Shown {
    private var items: List<ChatItem> = emptyList()

    /** [now] in the order already shown, and the order it shows from here. */
    fun order(now: List<ChatItem>): List<ChatItem> = steady(items, now).also { items = it }
  }

  /** A row of a taf's work: a request, or a scheduled run that was skipped. */
  sealed interface WorkRow {
    val at: java.time.Instant
    data class Request(val request: bot.tafs.app.kiff.WorkRequest) : WorkRow { override val at get() = request.at }
    data class Skipped(val firing: bot.tafs.app.kiff.SkippedFiring) : WorkRow { override val at get() = firing.due }
  }

  /** A taf's requests and skipped firings, each in its own place by time, newest first. */
  fun workRows(work: bot.tafs.app.kiff.TafWork): List<WorkRow> =
    (work.requests.map { WorkRow.Request(it) } + work.skipped.map { WorkRow.Skipped(it) }).sortedByDescending { it.at }

  /** A page of the runs a taf kept, with the firings that started no run (on the first page) in their place by time, newest first. */
  fun runRows(page: bot.tafs.app.kiff.TafRunsPage): List<WorkRow> =
    (page.requests.map { WorkRow.Request(it) } + page.skipped.map { WorkRow.Skipped(it) }).sortedByDescending { it.at }

  /** One row of a chat: a thread item (by its index), or a door's knock waiting on the owner. */
  sealed interface Row {
    val key: String
    data class Item(val index: Int, override val key: String) : Row
    data class Knock(val knock: bot.tafs.app.kiff.Knock) : Row {
      override val key: String get() = "knock-" + knock.id
    }
  }

  /**
   * The thread's items with the door's open knocks, each at its own time: a knock goes before the first item that came after it,
   * so the newest of all is last. Knocks at the same time keep their order.
   */
  fun withKnocks(items: List<ChatItem>, knocks: List<bot.tafs.app.kiff.Knock>): List<Row> {
    val out = mutableListOf<Row>()
    val waiting = knocks.sortedBy { it.at }.toMutableList()
    val keys = rowKeys(items)
    items.forEachIndexed { i, item ->
      while (waiting.isNotEmpty() && waiting.first().at < item.at) out += Row.Knock(waiting.removeAt(0))
      out += Row.Item(i, keys[i])
    }
    waiting.forEach { out += Row.Knock(it) }
    return out
  }

  /**
   * Each item's key in the list, the same from its first frame to its last, so a row is updated in place, never taken out and
   * put back (the thread jumped when one was). An owner's message is keyed by tafs cloud's id once it has one, which the stream
   * gives as soon as the run starts (`<run>.in`), whatever its session says meanwhile. A taf's message `<run>.<seq>` is keyed by
   * its run and its place among that run's messages: the key the live answer had while it was written ([liveKey]), so the answer
   * lands in the live answer's row. Anything else keeps its id. A key that would repeat gets its place appended.
   */
  fun rowKeys(items: List<ChatItem>): List<String> {
    val perRun = mutableMapOf<String, Int>()
    val seen = mutableSetOf<String>()
    return items.mapIndexed { i, item ->
      val m = (item as? ChatItem.Message)?.message
      val server = m?.serverId
      val key = when {
        server == null -> item.id
        m.from == ChatMessage.From.owner -> "o|$server"
        m.from == ChatMessage.From.voice -> "v|$server"
        else -> runOf(server)?.let { run -> "t|$run|${perRun.merge(run, 1, Int::plus)!! - 1}" } ?: item.id
      }
      if (seen.add(key)) key else "$key#$i".also { seen.add(it) }
    }
  }

  /**
   * Whether something new waits below the part of the thread on screen, for the dot on the way to the end (as on the iPad): set
   * when something [arrived] (a row, or the answer's words) while the thread wasn't following it, cleared once the end is in
   * view. Otherwise it stays as it [was].
   */
  fun newBelow(was: Boolean, atBottom: Boolean, following: Boolean, arrived: Boolean): Boolean = when {
    atBottom -> false
    arrived && !following -> true
    else -> was
  }

  /**
   * Whether the way to the end would sit over a card that waits for the owner's answer (a held call, or Coach's or a taf's card
   * with its buttons): any of [cards], each as the top and height of its row on screen, that reaches into the [zone] at the
   * bottom of the list, which ends at [viewportEnd]. The way down then waits until the card is out of the way, so it never covers
   * Approve (the OPPO on 166: the arrow over "Approve with your fingerprint").
   */
  fun overCard(cards: List<Pair<Int, Int>>, viewportEnd: Int, zone: Int): Boolean =
    cards.any { (top, height) -> top < viewportEnd && top + height > viewportEnd - zone }

  /**
   * The live answer's key: the key its words will have once they're in the thread, the run's next message; [fallback] until the
   * stream names the run.
   */
  /**
   * Each chat's last answer from the taf, by session: where that chat's files go. The taf's own answers only: tafs cloud's
   * note lines (`note`) aren't the taf's, so files never sit under one.
   */
  fun lastAnswers(items: List<ChatItem>): Map<String, Int> =
    items.withIndex().filter { (it.value as? ChatItem.Message)?.message?.let { m -> m.from == ChatMessage.From.taf && m.kind != ChatMessage.Kind.note } == true }
      .associate { (it.value as ChatItem.Message).message.session to it.index }

  fun liveKey(items: List<ChatItem>, live: LiveAnswer?, fallback: String): String {
    val run = live?.run ?: return fallback
    val written = items.count { (it as? ChatItem.Message)?.message?.let { m -> m.from == ChatMessage.From.taf && m.kind != ChatMessage.Kind.note && m.serverId?.let(::runOf) == run } == true }
    return "t|$run|$written"
  }

  /** The run a thread message's id `<run>.<seq>` names, or null for an id of another shape. */
  private fun runOf(serverId: String): String? = serverId.substringBeforeLast('.', "").takeIf { it.isNotEmpty() }

  /**
   * The live line to show now, or none: tafs cloud's while its stream sends one (none at `done`); before that, the step at work,
   * else "Thinking…" until the words start.
   */
  fun liveLine(live: LiveAnswer): String? = when {
    live.state != null -> stateLine(live.state)
    live.activity != null -> live.activity
    live.text.isBlank() -> Words.Chat.thinking
    else -> null
  }

  /**
   * tafs cloud's live line in words: the step's own while working, else what the state is. Null at `done`, where the line folds
   * into the message's "Worked …". A state the app doesn't know shows as thinking.
   */
  fun stateLine(s: LiveState): String? = when (s.state) {
    "done" -> null
    "working" -> s.words?.let { Words.Chat.workingOn(it) } ?: Words.Chat.working
    "waiting_for_you" -> Words.Chat.waitingForYou
    else -> Words.Chat.thinking
  }

  /** How long the answer has been at work, in whole seconds, then minutes and seconds: "12 s", "1 min 05 s". */
  fun elapsed(ms: Long): String {
    val total = (ms.coerceAtLeast(0) / 1000).toInt()
    return if (total < 60) Words.Work.Duration.seconds(total.toString())
    else Words.Work.Duration.minutes((total / 60).toString(), "%02d".format(java.util.Locale.ROOT, total % 60))
  }

  /** How long a taf worked and how many steps it took, with those that failed. Which steps, only in tafs cloud's words ([steps]). */
  fun workLine(work: Work): String {
    val seconds = work.ms / 1000.0
    val took = Words.Work.Duration.seconds(if (seconds < 10) "%.1f".format(java.util.Locale.ROOT, seconds) else "${Math.round(seconds)}")
    val n = work.steps.size
    if (n == 0) return Words.Chat.worked(took)
    val failed = work.steps.count { it.error }
    return if (failed > 0) Words.Chat.workedStepsFailed(count = n, took = took, failed = failed.toString()) else Words.Chat.workedSteps(count = n, took = took)
  }

  /**
   * The steps tafs cloud has words for, in order, each with how it ended; a step without words is left out, never shown by its tool.
   * A failed one carries tafs cloud's reason when it sent one (gap 9); the app adds no word of its own for a failure.
   */
  fun steps(work: Work): List<StepLine> = work.steps.mapNotNull { step ->
    step.words?.let { StepLine(it, failed = step.error, why = step.why?.trim()?.ifEmpty { null }, notMade = step.notMade) }
  }

  /**
   * The steps an answer streaming now has finished, in order, as [steps] lists a finished run's (docs/chat.md, "The work block"):
   * tafs cloud's words for each, without the "…" its live step carries, so the list reads the same once the run folds into
   * "Worked … · N steps". A step still running or held for the owner isn't done yet, and the live line says it; a step tafs cloud
   * has no words for is left out, never shown by its tool.
   */
  fun liveSteps(live: LiveAnswer): List<StepLine> = live.steps.mapNotNull { step ->
    if (step.status == LiveStep.Status.running || step.status == LiveStep.Status.held) return@mapNotNull null
    val words = step.words.trim().trimEnd('…').trimEnd().ifEmpty { return@mapNotNull null }
    StepLine(words, failed = step.status == LiveStep.Status.error, notMade = step.status == LiveStep.Status.notMade)
  }

  /**
   * When a message being sent is stamped: now, but never before the thread's latest, so a phone
   * clock a little behind doesn't place it above the answer it follows.
   */
  fun stamp(latest: Instant?, now: Instant): Instant =
    if (latest == null) now else maxOf(now, latest.plusMillis(1))

  /** The sample taf's first words. */
  fun hello(taf: Taf): String =
    Words.Sample.hello(taf.name, taf.now)

  /** What a held call's outcome says in the chat. */
  fun outcomeText(entry: RecordEntry): String = when (entry.kind) {
    // Why, as the Record says it: a vendor's refusal still counts (kiff/tafs#206 6.13).
    RecordEntry.Kind.notDone -> Words.Chat.Outcome.notDone(entry.title, entry.detail)
    RecordEntry.Kind.sending -> Words.Chat.Outcome.sending(entry.title)
    RecordEntry.Kind.unknown -> Words.Chat.Outcome.unknown(entry.title)
    // KIFF's own record of a held call, after a restart: what was decided. The phone's own line (`byYou`) is shown as it
    // is; KIFF's, titled by the action, gets the outcome.
    RecordEntry.Kind.refused -> if (entry.byYou != true) Words.Chat.Outcome.refused(entry.title) else entry.title
    // "By you" only when KIFF says the reader answered it (`answer.you`); anyone else's, or one KIFF doesn't say, reads as
    // approved.
    RecordEntry.Kind.approved -> when {
      entry.byYou == true -> entry.title
      entry.answer?.you == true -> Words.Chat.Outcome.approved(entry.title)
      else -> Words.Chat.Outcome.approvedDone(entry.title)
    }
    else -> entry.title
  }
}
