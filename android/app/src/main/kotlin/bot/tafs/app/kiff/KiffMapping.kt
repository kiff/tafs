package bot.tafs.app.kiff

import bot.tafs.app.model.Words
import bot.tafs.app.model.Card
import bot.tafs.app.model.CardRule
import bot.tafs.app.model.CardTotal
import bot.tafs.app.model.HeldCall
import bot.tafs.app.model.BrowserStep
import bot.tafs.app.model.Money
import bot.tafs.app.model.Outside
import bot.tafs.app.model.ProposedAction
import bot.tafs.app.model.RecordEntry
import bot.tafs.app.model.Taf
import bot.tafs.app.model.TafCard
import bot.tafs.app.model.TafState
import bot.tafs.app.model.VersionInstall
import bot.tafs.app.model.Window
import bot.tafs.app.model.shortTime
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Duration
import java.util.Currency
import java.util.UUID
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Turns tafs cloud's list and KIFF's held calls and activity into what the app shows.
 *
 * tafs cloud makes the list from KIFF's Cards (one taf per Card holder); the app reads held calls from
 * KIFF itself, to answer them as KIFF sent them. An amount carries the unit and decimal places KIFF
 * declares for it; where KIFF declares none, or could not read it, the amount is a bare number. The
 * app never guesses a currency or a scale from a parameter's name.
 */
object KiffMapping {
  /** A summed quantity ("sum(amount_cents)") is an amount; "count" is a count. */
  fun isSum(quantity: String): Boolean = quantity.lowercase().startsWith("sum(")

  /** The parameter a summed quantity adds up: "sum(amount_cents)" → "amount_cents". */
  fun summed(quantity: String): String? =
    if (isSum(quantity) && quantity.endsWith(")")) quantity.drop(4).dropLast(1) else null

  /** An amount in the unit KIFF declares for it; a bare number when it declares none. */
  fun money(minor: Long, unit: String?, scale: Int?): Money =
    if (unit.isNullOrEmpty()) Money.bare(minor) else Money.of(minor, unit, scale ?: 0)

  /** A held call's local id, the same on every refresh: derived from KIFF's id, so an answer removes the right row. */
  fun heldId(kiffId: String): String = UUID.nameUUIDFromBytes("tafs.held|$kiffId".toByteArray()).toString()

  /** A record entry's id, from KIFF's call id: the same on every refresh. */
  fun recordId(proposalId: String): String = UUID.nameUUIDFromBytes("tafs.record|$proposalId".toByteArray()).toString()

  /** Whether [value] is what KIFF hashed for what a call acted on: "sha256:" and its hex. */
  fun isOn(value: String, hash: String): Boolean =
    hash == "sha256:" + java.security.MessageDigest.getInstance("SHA-256").digest(value.toByteArray()).joinToString("") { "%02x".format(it) }

  /**
   * The Record's lines with what each acted on, from the tafs' call references by KIFF's key (kiff/tafs#167): only a value
   * whose hash is KIFF's, so a line never names a payment KIFF didn't.
   */
  fun naming(record: List<RecordEntry>, refs: Map<String, String>): List<RecordEntry> = record.map { e ->
    val key = e.entityId
    val hash = e.onHash
    val value = key?.let { refs[it] }
    if (hash != null && value != null && isOn(value, hash)) e.copy(onValue = value) else e
  }

  // MARK: Words

  /**
   * What the owner reads for an action, on a Card, an approval or a held call: its tool's title as KIFF
   * gives it, else the action in words. Never a name made up here.
   */
  fun name(action: String, title: String?): String {
    val t = title.orEmpty().trim()
    return if (t.isEmpty()) toolWords(action) else visible(t)
  }

  /**
   * A held call's name, which the owner approves alone, without the Card's other lines: its title, with
   * its action in words unless the title names the action's last word, the thing it acts on or does.
   */
  fun says(action: String, title: String?): String {
    val name = name(action, title)
    var words = toolWords(action)
    val titleWords = name.lowercase().split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }.toSet()
    var parts = words.lowercase().split(" ").filter { it.isNotEmpty() }
    // planque ends a tool's name with four letters or digits of its grant ("create_refund_repg"): with
    // a title, a last word of four the title doesn't have is that, and never shown (kiff/tafs#236, item 7).
    val last = parts.lastOrNull()
    if (!title.isNullOrEmpty() && parts.size > 1 && last != null && last.length == 4 && last !in titleWords && last.all { it.isLetterOrDigit() }) {
      parts = parts.dropLast(1)
      words = parts.joinToString(" ")
    }
    val end = parts.lastOrNull() ?: return name
    return if (end in titleWords) name else "$name · $words"
  }

  private val grantPrefix = Regex("^(?=[a-z]*[0-9])[a-z0-9]{6,}_")

  /**
   * A tool's name in words, for people (kiff/tafs#138, item 52): past a server's prefix
   * ("stripe.create_refund", "kiff__refund_order") and the grant's own ("bxkwf7vi_list_charges"),
   * separators as spaces. "bxkwf7vi_list_charges" → "list charges".
   */
  fun toolWords(tool: String): String {
    var name = tool.split("__").last().split(".").lastOrNull { it.isNotEmpty() } ?: tool
    grantPrefix.find(name)?.let { if (it.range.last + 1 < name.length) name = name.substring(it.range.last + 1) }
    val words = name.split('_', '-').filter { it.isNotEmpty() }.joinToString(" ")
    return visible(words.ifEmpty { tool })
  }

  // MARK: The list

  internal fun window(raw: String): Window = runCatching { Window.valueOf(raw) }.getOrDefault(Window.day)

  /**
   * A taf as tafs cloud lists it (#91), for the screen: its state in the app's words, its Card's lines
   * and use as tafs cloud read them from KIFF. Nothing is worked out here. Its id is its KIFF agent's: the
   * same on every refresh and every launch.
   */
  /**
   * The tafs whose setup stopped partway: each by its name, with no state. The person whose Coach chat it was gets `finish`:
   * tafs cloud's words in place of a state, and the chat. Anyone else, or a finish with no chat or words, gets the name alone.
   */
  fun settingUp(list: List<HomeSettingUp>, owner: String): List<Taf> = list.filter { it.name.isNotBlank() }.map { s ->
    val finish = s.finish?.takeIf { it.session.isNotBlank() && it.words.isNotBlank() }
    Taf(id = s.kiffAgent.ifBlank { "setting-up:" + s.name }, name = visible(s.name), job = "", tools = emptyList(), colorIndex = s.color, card = Card(emptyList(), owner), now = visible(finish?.words ?: s.note?.takeIf { it.isNotBlank() }.orEmpty()), finish = finish,
      // Discard only with every word, and only for an agent tafs cloud named.
      discard = s.discard?.takeIf { it.words.usable && s.kiffAgent.isNotBlank() }, kiffCardIds = s.discard?.cards.orEmpty())
  }

  fun taf(h: HomeTaf, owner: String): Taf {
    fun amount(a: HomeAmount?): Money? = a?.let { money(it.minor, it.unit, it.scale) }
    fun rule(r: HomeRule) = CardRule(
      action = r.action, label = visible(r.label),
      perAction = amount(r.perAction), perWindow = amount(r.perWindow), countPerWindow = r.countPerWindow,
      window = window(r.window), outside = if (r.outside == "refuse") Outside.refuse else Outside.hold,
      extraRoom = amount(r.extraRoom), baseLimit = amount(r.baseLimit), roomEnds = r.roomWindowEnd,
    )
    val count = h.card.ids.size
    var taf = Taf(
      id = h.kiffAgent,
      name = visible(h.name),
      // Its job in words, as tafs cloud says it (kiff/tafs#167); an agent tafs doesn't run has none, and is described by its Cards.
      job = h.jobSummary?.let(::visible) ?: Words.Taf.worksUnderCards(count = count),
      tools = h.card.tools,
      colorIndex = h.color,
      // Revoked only when it had a Card: one that never had any (tafs cloud's `issued`) isn't (kiff/tafs: a taf with no app).
      card = Card(h.card.rules.map(::rule), owner, h.card.expires, revoked = h.card.issued && !h.card.active, issued = h.card.issued),
    )
    taf = when {
      h.state == "waiting" -> taf.copy(state = TafState.waiting, now = Words.Taf.Now.waitingOnYou)
      h.state == "paused" -> taf.copy(state = TafState.paused, now = Words.Taf.State.paused)
      // Halted, by itself or with the whole account: it reads so everywhere (kiff/tafs#236, item 13).
      h.state == "halted" -> taf.copy(state = TafState.halted, now = Words.Taf.Now.halted)
      // Its run waits for a connected app's event (the slow-tools design): not the owner's, in the connection's words.
      h.work?.status == "waiting_on_app" -> taf.copy(state = TafState.idle, now = visible(h.work.line))
      // Something went wrong first (a failed check, its health, a run stopped or failed): tafs cloud's line, never "Working".
      // While tafs cloud says it needs attention (docs/api.md: an app it uses signed out, a failed check), its line is the taf's
      // status alone: no state chip ("Ready" would read as all's well) and no next run.
      h.work?.attention == true && h.work.line.isNotBlank() -> taf.copy(state = TafState.idle, now = visible(h.work.line), attention = true)
      // A taf with no schedule isn't at work until it's told something (kiff/tafs#138, item 55): tafs cloud's line says where
      // from ("Works from its doors and its chat" for one with an open door), the app's own only where it sends none.
      h.state == "working" && h.unscheduled == true ->
        taf.copy(state = TafState.idle, now = h.work?.line?.takeIf { it.isNotBlank() }?.let(::visible) ?: Words.Taf.Now.worksFromChat)
      // On, with no run open (`state` says the taf is on; its work says whether a run is open): never "Working" then, but tafs
      // cloud's line for what's next ("Next run Thu 19:00"), and the app's own Ready only where it sends none (as the Mac's
      // head). A tafs cloud that sends no work is read as before.
      h.state == "working" && h.work != null && h.work.status != "working" ->
        taf.copy(state = TafState.idle, now = h.work.line.takeIf { it.isNotBlank() }?.let(::visible) ?: Words.Taf.State.ready)
      h.state == "working" -> taf.copy(
        state = TafState.working,
        // tafs cloud's words, with the day when it isn't today; the app's own format only where an older tafs cloud sends none.
        now = h.nextRunWords?.takeIf { it.isNotBlank() }?.let(::visible) ?: h.nextRun?.let { Words.Taf.Now.nextRun(time = shortTime(it)) } ?: Words.Taf.Now.running,
      )
      h.state == "idle" -> taf.copy(state = TafState.idle, now = Words.Taf.Now.actingUnderKiff)
      h.state == "stopped" -> taf.copy(state = TafState.revoked, now = Words.Taf.Now.cardNotActive)
      // A state this app doesn't know yet: tafs cloud's line for its work, never a guess.
      else -> taf.copy(state = TafState.idle, now = visible(h.work?.line.orEmpty()))
    }
    // tafs cloud orders what the row says: its work's line carries health's first reason only while the work is idle (halted,
    // needs you, retrying, working, waiting on an app and paused come first). Then that line shows, tinted by tafs cloud's level.
    val level = h.health?.level?.takeIf { it == "at_risk" || it == "failing" }
    val line = h.work?.takeIf { it.status == "idle" }?.line?.takeIf { it.isNotBlank() }
    if (level != null && line != null) taf = taf.copy(now = visible(line), nowHealth = level)
    // Its setup stopped partway: tafs cloud's words in place of what it's doing, and the chat to finish it in.
    val finish = h.finish?.takeIf { it.session.isNotBlank() && it.words.isNotBlank() }
    if (finish != null) taf = taf.copy(now = visible(finish.words), finish = finish)
    return taf.copy(
      relevantNow = h.relevantNow,
      labels = h.labels.orEmpty().filter { it.isNotBlank() },
      cloudId = h.id,
      // Who may ask it is tafs cloud's word alone: with none, no one is offered to.
      mayAsk = (h.mayAsk as? JsonPrimitive)?.let { !it.isString && it.content == "true" } == true,
      paused = h.status == "paused",
      nextRun = h.nextRun,
      nextRunWords = h.nextRunWords?.takeIf { it.isNotBlank() && !taf.attention }?.let(::visible),
      worksFromChat = h.unscheduled == true,
      workLine = h.work?.line?.takeIf { h.unscheduled == true && it.isNotBlank() }?.let(::visible),
      results = h.results,
      timeZoneWords = h.timeZoneWords,
      scheduleTimeZoneWords = h.scheduleTimeZoneWords,
      avatarRim = h.avatarRim,
      knocks = h.doors.orEmpty().sumOf { it.knocks.coerceAtLeast(0) },
      heldReplies = h.doors.orEmpty().sumOf { it.replies.coerceAtLeast(0) },
      heldReplyLine = h.doors.orEmpty().firstNotNullOfOrNull { d -> d.replyLine?.takeIf { d.replies > 0 && it.isNotBlank() }?.let(::visible) },
      // The same door's reply, set aside from Needs you: its run and tafs cloud's words, both or neither.
      heldReplyRun = h.doors.orEmpty().firstOrNull { d -> d.replies > 0 && !d.replyLine.isNullOrBlank() }
        ?.takeIf { !it.replyRun.isNullOrBlank() && !it.replySetAside.isNullOrBlank() }?.replyRun,
      heldReplySetAside = h.doors.orEmpty().firstOrNull { d -> d.replies > 0 && !d.replyLine.isNullOrBlank() }
        ?.takeIf { !it.replyRun.isNullOrBlank() && !it.replySetAside.isNullOrBlank() }?.replySetAside?.let(::visible),
      kiffCardIds = h.card.ids,
      // Each Card on its own (kiff/tafs#211), as tafs cloud read it from KIFF.
      kiffCards = h.card.cards?.map { c ->
        TafCard(
          id = c.id, title = visible(c.title), environment = c.environment, live = c.live, active = c.active, expires = c.expires,
          rules = c.rules.map(::rule),
          total = c.total?.let { t ->
            amount(t.limit)?.let { limit ->
              CardTotal(limit, amount(t.used), window(t.window), amount(t.extraRoom), amount(t.baseLimit), t.roomWindowEnd, t.pendingText, t.unitWords, amount(t.remaining))
            }
          },
          calls = c.calls?.let { CardTotal(it.limit, it.used, window(it.window), it.extraRoom, it.baseLimit, it.roomWindowEnd, it.pendingText, remaining = it.remaining) },
          counted = c.counted.orEmpty().filter { it.lines.isNotEmpty() },
          eachItem = c.eachItem.orEmpty().filter { it.isNotBlank() },
          // KIFF's own words for a single Card in force, each line with no direction character, as the signing screens draw them.
          // Only when it isn't several Cards shown as one (no `ids`): one block never stands for a group.
          kiffLines = if (c.ids.isNullOrEmpty()) shownLines(c.lines) else emptyList(),
          // Several Cards shown as one: KIFF's lines only when they cover every Card of the view, each with a line left once its
          // direction characters are out, so a Card without them is never drawn as if it had no limits; else the app's own words
          // for all of them.
          kiffCardLines = c.cards.orEmpty().takeIf { cs -> !c.ids.isNullOrEmpty() && c.ids.toSet() == cs.map { it.id }.toSet() }.orEmpty()
            .map { shownLines(it.lines) }.takeIf { blocks -> blocks.none { it.isEmpty() } }.orEmpty(),
        )
      },
      used = h.card.used.mapNotNull { (action, a) -> amount(a)?.let { action to it } }.toMap(),
      usageUnknown = h.card.usageUnknown.toSet(),
    )
  }

  // MARK: The Record

  /** What a write's amount counts on the Card's totals: money when its unit is a currency, some other unit when it isn't, or nothing. */
  enum class Counted { money, amount, nothing }

  fun counted(c: ActivityCall): Counted {
    val amount = c.amount ?: return Counted.nothing
    if (c.readOnly == true) return Counted.nothing
    return if (isCurrency(amount.unit)) Counted.money else Counted.amount
  }

  /** An ISO 4217 code: a gateway's unit can name anything, so only a currency is money. */
  fun isCurrency(unit: String?): Boolean {
    if (unit == null || unit.length != 3) return false
    return Currency.getAvailableCurrencies().any { it.currencyCode == unit.uppercase() }
  }

  /**
   * What a taf did, as KIFF's activity records it (kiff/tafs#102): one entry a call of a holder the app
   * shows, newest first, each with an id the same on every refresh. KIFF's decision and what the tool
   * then did are kept apart (kiff/tafs#115): a call is done only when the tool said so, and no outcome is
   * never read as done. [vendors] names the vendor each connected tool is from, by its name in KIFF.
   */
  fun record(calls: List<ActivityCall>, holders: Set<String>, vendors: Map<String, String> = emptyMap()): List<RecordEntry> =
    calls.mapNotNull { c ->
      val actor = c.actorId ?: return@mapNotNull null
      if (actor !in holders) return@mapNotNull null
      // Approved once only when KIFF says the owner answered this call with an approval (kiff/tafs#2225). A held call that
      // went through some other way (its Card changed, room given) is the Card's, as KIFF's own trail on the receipt shows.
      val approvedOnce = c.held && c.answer != null && c.answer.decision != "refused"
      val (kind, detail) = when (c.outcome) {
        "allowed" -> executed(c.toolOutcome, approved = approvedOnce, vendor = vendors[c.actionName], counts = counted(c))
        "owner_required", "approval_required" -> RecordEntry.Kind.held to Words.Record.waitingForYou
        // KIFF's own words for why, when it has them (kiff/tafs#138).
        else -> RecordEntry.Kind.refused to (c.reason?.let { Words.Record.notSentBecause(reason = visible(it)) } ?: Words.Record.notSent)
      }
      val refusedByTool = c.outcome == "allowed" && c.toolOutcome?.status == "refused_by_tool"
      // Typed by KIFF as the connection's refusal: KIFF's words, or the plain fact, never the tool's raw message.
      val byConnection = refusedByTool && c.toolOutcome.refusedBy == "connection"
      val shown = if (byConnection && c.toolOutcome.code != null) c.detail?.let(::visible) ?: Words.Record.connectionRefusedBeforeSending else detail
      RecordEntry(
        id = recordId(c.proposalId), proposalId = c.proposalId, tafId = actor, kind = kind, title = visible(name(c.actionName, c.title)), detail = shown, at = c.createdAt,
        ownerApproved = if (c.outcome == "allowed" && approvedOnce) true else null,
        readOnly = c.readOnly, amountText = c.amount?.let(::amountText), amountValue = c.amount?.value, amountUnit = c.amount?.unit,
        moneyMoved = if (c.payment == true && (kind == RecordEntry.Kind.done || kind == RecordEntry.Kind.approved)) true else null,
        entityId = c.entityId?.let(::visible), action = c.actionName, onHash = c.onHash, onArg = c.onArg, answer = c.answer, receipt = c.receipt,
        purchaseCase = c.caseId?.takeIf { it.isNotBlank() },
        why = c.reasons?.map(::visible), madeAt = c.madeAt, reason = c.reason?.let(::visible),
        refusedByTool = if (refusedByTool) true else null,
        refusedBy = if (byConnection) Words.Record.theConnection else if (refusedByTool) vendors[c.actionName] else null,
      )
    }

  /** The longest message from the app the Record quotes: a short sentence. */
  const val QUOTABLE_MAX = 160

  /**
   * KIFF's `tool_outcome.message` when it's safe to quote as the app's reason, else null. KIFF passes the app's answer through,
   * and an app's error body can be JSON, long, or carry the connected account's address, a file's name or a request id. The
   * Record, and the "Last failed" line built from it, are seen by everyone who can see the taf, people it's shared with
   * included. So only a short, one-line, plain reason is quoted ("Agent Mail refused it (it answered 403): Forbidden."), and
   * anything else leaves the plain line, which already names the app.
   */
  fun quotable(message: String?): String? {
    val said = message?.trim().orEmpty()
    if (said.isEmpty() || said.length > QUOTABLE_MAX || said.any { it == '\n' || it == '\r' }) return null
    if (said.any { it == '{' || it == '[' || it == '@' }) return null
    return visible(said)
  }

  /**
   * What the tool did with an allowed call: its kind and the words for it. [approved]: the owner approved
   * it, held first. A call the vendor refused still counts against the Card's totals: it says so plainly,
   * naming the vendor as connected. Unless KIFF says no total kept it (`counted: false`, a Card that counts what's done):
   * then it says it doesn't count (the fourth line). Money and amounts keep their own lines whatever KIFF says.
   */
  fun executed(o: ToolOutcome?, approved: Boolean, vendor: String? = null, counts: Counted = Counted.nothing): Pair<RecordEntry.Kind, String> {
    val why = quotable(o?.message)?.let { ": $it" }
    val allowed = if (approved) Words.Record.approvedByYou else Words.Record.allowedByCard
    return when (o?.status) {
      "done" -> if (approved) RecordEntry.Kind.approved to Words.Record.approvedThenDone else RecordEntry.Kind.done to Words.Record.doneWithinCard
      "refused_by_tool" -> {
        val who = vendor ?: Words.Record.theTool
        RecordEntry.Kind.notDone to when (counts) {
          Counted.money -> Words.Record.toolRefusedMoney(who = who)
          Counted.amount -> Words.Record.toolRefusedAmount(who = who)
          Counted.nothing -> if (o.counted == false) {
            why?.let { Words.Record.toolRefusedNotCountedWhy(who = who, why = it) } ?: Words.Record.toolRefusedNotCounted(who = who)
          } else {
            why?.let { Words.Record.toolRefusedCountsWhy(who = who, why = it) } ?: Words.Record.toolRefusedCounts(who = who)
          }
        }
      }
      "not_sent" -> RecordEntry.Kind.notDone to (why?.let { Words.Record.notSentNothingReachedWhy(allowed = allowed, why = it) } ?: Words.Record.notSentNothingReached(allowed = allowed))
      "sending" -> RecordEntry.Kind.sending to Words.Record.sentWaiting(allowed = allowed)
      "unknown" -> RecordEntry.Kind.unknown to Words.Record.answerLost(allowed = allowed)
      // not_recorded, none, or one this app doesn't know yet.
      else -> RecordEntry.Kind.unknown to Words.Record.notRecorded(allowed = allowed)
    }
  }

  /**
   * "€150.00", from KIFF's decimal string and its unit; the unit as written when it isn't a currency.
   * As the app writes money everywhere: "US$80", never "US$80,00" (kiff/tafs#236, item 16).
   */
  fun amountText(amount: ActivityAmount): String? {
    val value = amount.value.toBigDecimalOrNull() ?: return null
    val unit = amount.unit
    if (unit.isNullOrEmpty()) return amount.value
    if (unit.length == 3 && unit == unit.uppercase() && isCurrency(unit)) {
      val scale = amount.value.substringAfter('.', "").length
      val minor = value.movePointRight(scale).setScale(0, RoundingMode.HALF_UP).toLong()
      return Money.of(minor, unit, scale).formatted
    }
    return "${amount.value} $unit"
  }

  // MARK: Held calls

  /**
   * The version a held version_install of Coach's names (kiff/tafs#206), or null. Coach's only: held from [coach], the account's
   * Setup agent, once this phone connected Coach's tools itself, which KIFF names the action after (a name is one connection per
   * account). Anything else is an ordinary held call.
   */
  fun install(e: CardException, coach: String?): VersionInstall? {
    if (!coachInstall(e, coach)) return null
    val taf = (e.arguments?.get("taf") as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotEmpty() } ?: return null
    val n = (e.arguments["n"] as? JsonPrimitive)?.content?.toIntOrNull()?.takeIf { it > 0 } ?: return null
    return VersionInstall(taf, n)
  }

  /**
   * Whether [e] is Coach's held version_install at all, whatever its arguments say ([install]'s first test). One whose taf or
   * version doesn't read is never an ordinary call: Approve once there would tell Coach "approved" for a version that isn't live.
   */
  internal fun coachInstall(e: CardException, coach: String?): Boolean =
    !coach.isNullOrEmpty() && e.subject == coach && e.action == "version_install"

  /** KIFF's held lines (`details`): each a string, or null when the field is missing or any line doesn't read as text. */
  internal fun heldLines(v: JsonElement?): List<String>? =
    (v as? JsonArray)?.map { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content ?: return null }?.map { visible(it) }

  private fun sent(v: JsonElement?): Boolean = v != null && v !is JsonNull
  private fun notText(v: JsonElement?): Boolean = sent(v) && !(v is JsonPrimitive && v.isString)
  private fun whole(v: JsonElement?): Boolean = v is JsonPrimitive && !v.isString && v.content.toLongOrNull() != null

  /** KIFF's amount as it sends it: `minor` and `scale` whole numbers, and a `unit` that is text or absent. */
  private fun amountReads(v: JsonElement?): Boolean =
    (v as? JsonObject)?.let { o -> whole(o["minor"]) && whole(o["scale"]) && (!sent(o["unit"]) || !notText(o["unit"])) } == true

  /**
   * Whether something the person must see before saying yes was sent but can't be read or drawn here: then the call is listed with
   * Refuse only (`needs_you.held_unreadable`), never Approve once, Extra room, Change, a next step or Allow. The same field list on
   * every app: KIFF's line (`summary`), the amount and its text, every argument written out (`details`, where a send's recipient
   * is), the arguments themselves, and the mail. The taf's own words (`taf_about`, `taf_reason`) count neither way.
   */
  internal fun unreadable(e: CardException, kiffDetails: List<String>? = heldLines(e.details)): Boolean {
    val unavailable = e.argumentsUnavailable
    return notText(e.summary) || (sent(e.amount) && !amountReads(e.amount)) || notText(e.amountText) ||
      (sent(e.details) && kiffDetails == null) ||
      (sent(e.mail) && HeldMail.read(e.mail) == null) ||
      (sent(unavailable) && (unavailable !is JsonPrimitive || unavailable.isString || unavailable.content != "false")) ||
      e.argumentsUnread || (kiffDetails?.isNotEmpty() == true && e.arguments == null)
  }

  /** The called-for answer of a held call: what the owner reads, and what they sign. [coach]: see [install]. */
  fun held(e: CardException, coach: String? = null): HeldCall {
    // Coach's install of a version keeps KIFF's title ("Install a version") but isn't drawn as a call: no `n:`/`taf:` Details,
    // and no rule badge, since installing is asked every time by design, never something outside the Card.
    val installs = install(e, coach)
    val breach = reasonBreach(e)
    // A held purchase draws KIFF's words for its case, and signs the case as the answer's last line (docs/purchases.md).
    val purchase = PurchaseHold.read(e.purchase)
    // Why it's held, as every app draws it: KIFF's own words (`reason_text`, in the reader's language), else KIFF's outcome in the
    // shared words (`outcomeText`). Never KIFF's machine reason, and never the app's own wording of a breach's figures.
    // Decided as it's drawn (`visible`): a reason of only direction marks or control characters says nothing, so it's none. Kept as
    // KIFF sent it otherwise: its line breaks are drawn on the card (`visibleLines`), never folded into one line here.
    val kiffWhy = e.reasonText?.takeIf(::shows)
    val reason = kiffWhy ?: outcomeText(breach?.outcome)
    // A gateway call is filed under its tool call's id, which says nothing to the owner: what it's on is in
    // its arguments, as KIFF keeps them (kiff/tafs#102).
    val name = visible(says(e.action, e.title))
    val summary = if (e.arguments == null) "$name ${visible(e.entityId)}" else name
    // KIFF's detail lines (held_words.go): the app draws its own from the call, but a line KIFF sent that doesn't read leaves Refuse only.
    val kiffDetails = heldLines(e.details)
    // Any held version_install that isn't Coach's readable install (its taf or version doesn't read, Coach's agent isn't known
    // yet, or another agent holds it): Refuse only, keyed on the action, so Approve once never stands in for an install.
    // A hold KIFF sent no words for (no `reason_text`, or only blank once drawn) is Refuse only, as on every app: approving a hold
    // whose why the owner can't read is never offered.
    val unread = unreadable(e, kiffDetails) || (installs == null && e.action == "version_install") || kiffWhy == null
    return HeldCall(
      id = heldId(e.id),
      tafId = e.subject,
      proposed = ProposedAction(e.action, summary, amountOf(e)),
      moves = bot.tafs.app.model.HeldMoves.read(e.moves),
      reason = if (installs != null) "" else visible(reason),
      // The same words with KIFF's line breaks kept, for the card only: a per-send ask names each thing that leaves on a line of its own.
      reasonLines = if (installs != null) null else visibleLines(reason).takeIf { '\n' in it },
      heldAt = e.createdAt,
      expiresAt = e.expiresAt ?: e.createdAt.plus(Duration.ofMinutes(10)),
      kiffId = e.id,
      proposalId = e.proposalId,
      approvableOnce = (e.canApproveOnce ?: true) && !unread,
      unreadable = unread,
      // KIFF decides whether a Card change can lift it; the app adds only that it read every field it would show.
      allowable = e.allowable == true && !unread,
      accountingVersion = e.accountingVersion,
      nextSteps = e.nextSteps ?: emptyList(),
      details = if (installs != null) emptyList() else details(e),
      tafSays = tafSays(e.tafReason),
      tafAbout = tafSays(e.tafAbout, TAF_ABOUT_MAX),
      install = installs,
      kind = e.kind,
      breachOutcomes = e.breaches.map { it.outcome },
      // A sealed fill's hold lives 3 minutes by the design: with no `expires_at` it reads as expired, never as 10 minutes.
      browser = e.browser?.let { browserStep(it, e.expiresAt?.toEpochMilli() ?: 0L, e.browserSha256) },
      needsRelease = e.browser?.needsRelease == true,
      browserSha256 = e.browserSha256?.takeIf { it.isNotEmpty() },
      // The badge is the purchase's own reason, else the hold's in KIFF's words (`reason_text`), never the app's, as on the Mac.
      purchase = (purchase as? PurchaseHold.Read.Readable)?.approval?.let { p ->
        if (p.words.reason != null) p else p.copy(words = p.words.copy(reason = kiffWhy?.let(::visible)))
      },
      purchaseLine = when (purchase) {
        is PurchaseHold.Read.Readable -> purchase.approval.line
        is PurchaseHold.Read.Unreadable -> purchase.line
        null -> null
      },
      isPurchase = purchase != null,
      // A held mail send as it will leave, only when KIFF sent all of it and it's no install or purchase.
      mail = if (installs != null || purchase != null) null else HeldMail.read(e.mail),
    )
  }

  /** At most this many of a checkout's lines are drawn, as iOS draws them; the total is KIFF's amount either way. */
  const val BROWSER_BASKET_MAX = 20

  /** The longest page excerpt drawn on a held browser step's card, as planque cuts it. */
  const val BROWSER_EXCERPT_MAX = 600

  /**
   * A held browser step's block as plain text (docs/chrome.md): every piece through [tafSays], so no line can reorder or hide
   * words; a block with no site or no action draws nothing, never half a page.
   */
  fun browserStep(b: HeldBrowser, expiresAt: Long = 0, browserSha256: String? = null): BrowserStep? {
    val site = tafSays(b.site, 120)?.takeIf { it.isNotBlank() } ?: return null
    val action = tafSays(b.actionWords, 200)?.takeIf { it.isNotBlank() } ?: return null
    fun text(e: kotlinx.serialization.json.JsonElement?): String? = (e as? kotlinx.serialization.json.JsonPrimitive)?.content?.let { tafSays(it, 40) }?.takeIf { it.isNotBlank() }
    val lines = b.checkout?.lines.orEmpty().mapNotNull { l ->
      val item = tafSays(l.item, 120)?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
      listOfNotNull(text(l.quantity)?.let { "$it × $item" } ?: item, text(l.price)).joinToString(" · ")
    }.take(BROWSER_BASKET_MAX)
    return BrowserStep(
      site = site,
      origin = tafSays(b.origin, 200).orEmpty(),
      action = action,
      pageTitle = tafSays(b.context?.title, 200)?.takeIf { it.isNotBlank() },
      excerpt = tafSays(b.context?.text, BROWSER_EXCERPT_MAX)?.takeIf { it.isNotBlank() },
      lines = lines,
      chrome = tafSays(b.chrome?.name, 40)?.takeIf { it.isNotBlank() },
    )
  }

  /**
   * The taf's line as the card shows it: plain text on one paragraph, with control characters and line breaks made spaces, and no
   * more than KIFF keeps ([max]: 280 for the reason, 120 for what it's on). It's drawn as text alone, so a link or markup in it is
   * only words. Blank is none.
   */
  /**
   * A line from KIFF, a vendor or a taf as an approval, the record, a notification or the watch draws it: no
   * direction character (U+202A–U+202E, U+2066–U+2069, U+200E, U+200F, U+061C, the set iOS's `FileText.isDirection` names), so a
   * payee name can't reorder how an amount or an IBAN beside it looks; any other control character, and the line and paragraph
   * separators (U+2028, U+2029), become a space. Right-to-left letters themselves stay.
   */
  fun visible(text: String): String {
    val out = StringBuilder(text.length)
    var i = 0
    while (i < text.length) {
      val c = text.codePointAt(i)
      when {
        isDirection(c) -> Unit
        Character.isISOControl(c) || c == 0x2028 || c == 0x2029 -> out.append(' ')
        else -> out.appendCodePoint(c)
      }
      i += Character.charCount(c)
    }
    return out.toString()
  }

  /**
   * As [visible], but a line break stays one: KIFF's ask for a held call can run to several lines (what it sends, to whom, the
   * subject, the message), and the owner reads them as KIFF wrote them. A CR LF, a lone CR, or a line or paragraph separator (U+2028,
   * U+2029) is one line break (table B, vectors/held-shown.json B1f, B1g); every other control, and every direction mark, goes as in [visible].
   */
  fun visibleLines(text: String): String =
    text.replace("\r\n", "\n").replace('\r', '\n').replace('\u2028', '\n').replace('\u2029', '\n').split('\n').joinToString("\n") { visible(it) }

  /**
   * KIFF's lines as drawn: direction characters out, then a line that shows nothing dropped: blank, or only characters that draw
   * nothing ([drawsNothing], table B's B2g to B2i), so a Card whose only line is U+200B or U+3164 has no words and is never drawn
   * blank to sign.
   * The Card in force and every signing screen (a draft's Cards, Coach's Cards, versions to allow) read KIFF's lines through this
   * alone. Such a character inside a line is drawn as sent.
   */
  fun shownLines(lines: List<String>?): List<String> = lines.orEmpty().map(::visible)
    .filter { line -> line.codePoints().anyMatch { !Character.isWhitespace(it) && !Character.isSpaceChar(it) && !drawsNothing(it) } }

  /** The invisible characters that set or override a line's direction. */
  fun isDirection(c: Int): Boolean = c in 0x202A..0x202E || c in 0x2066..0x2069 || c == 0x200E || c == 0x200F || c == 0x061C

  /**
   * A character that draws nothing: zero-width and invisible characters, deprecated format characters and tags (U+00AD, U+180E,
   * U+200B–U+200D, U+2060–U+2064, U+FEFF, U+206A–U+206F, U+E0000–U+E007F), the iPhone's `Handling.hidden`. Inside words it's drawn
   * as sent; words of only these (with spaces, controls or direction marks) say nothing (table B, B2g and B2h).
   */
  fun isInvisible(c: Int): Boolean = c == 0xAD || c == 0x180E || c in 0x200B..0x200D || c in 0x2060..0x2064 || c == 0xFEFF ||
    c in 0x206A..0x206F || c in 0xE0000..0xE007F

  /**
   * The characters that draw nothing as tafs cloud's own check counts them (its `HIDDEN`, table B row B2i), beside [isInvisible]:
   * fillers, the blank braille cell, variation selectors, format and annotation marks. They count only for whether words show
   * ([shows]); inside real words they're drawn as sent (B1h), so an emoji keeps its variation selector.
   */
  fun drawsNothing(c: Int): Boolean = isInvisible(c) || c == 0x34F || c in 0x600..0x605 || c == 0x61C || c == 0x6DD || c == 0x70F ||
    c == 0x890 || c == 0x891 || c == 0x8E2 || c == 0x115F || c == 0x1160 || c == 0x17B4 || c == 0x17B5 || c in 0x180B..0x180D ||
    c == 0x180F || c == 0x2800 || c == 0x3164 || c in 0xFE00..0xFE0F || c == 0xFFA0 || c in 0xFFF9..0xFFFB || c == 0x110BD ||
    c == 0x110CD || c in 0x13430..0x1343F || c in 0x1BCA0..0x1BCA3 || c in 0x1D173..0x1D17A

  /** Whether KIFF's words show anything once drawn ([visible]): not when they're only spaces, controls, direction marks and [drawsNothing] (table B, B2b–B2i). */
  fun shows(text: String): Boolean = visible(text).codePoints().anyMatch { !Character.isWhitespace(it) && !Character.isSpaceChar(it) && !drawsNothing(it) }

  fun tafSays(reason: String?, max: Int = TAF_REASON_MAX): String? {
    if (reason == null) return null
    val plain = StringBuilder()
    var i = 0
    while (i < reason.length) {
      val c = reason.codePointAt(i)
      when {
        // Format characters (Cf: bidi overrides such as U+202E, zero-width marks) are dropped: they could reorder or hide words.
        Character.getType(c) == Character.FORMAT.toInt() -> Unit
        // Controls and line or paragraph separators become a space: one paragraph.
        Character.isISOControl(c) || c == 0x2028 || c == 0x2029 -> plain.append(' ')
        else -> plain.appendCodePoint(c)
      }
      i += Character.charCount(c)
    }
    val text = plain.toString().replace(Regex("\\s+"), " ").trim()
    // Capped by code points, as KIFF caps it, so an emoji is never cut in half.
    val capped = if (text.codePointCount(0, text.length) > max) text.substring(0, text.offsetByCodePoints(0, max)) else text
    return capped.takeIf { it.isNotBlank() }
  }

  const val TAF_REASON_MAX = 280
  const val TAF_ABOUT_MAX = 120

  /**
   * The one breach a held call names (kiff/tafs#236, item 33). A call over both its limit for one call
   * and a total can't be approved once, and the card says it's the total: the reason names that total
   * too, not the first breach KIFF lists.
   */
  fun reasonBreach(e: CardException): Breach? {
    if (e.canApproveOnce == false) e.breaches.firstOrNull { it.outcome != "per_action_exceeded" }?.let { return it }
    return e.breaches.firstOrNull()
  }

  /**
   * What a held gateway call is on, as KIFF keeps its arguments ("payment_intent: pi_…"): one line an argument, and a
   * list or object written out in full below its name, each item on its own line in the order sent, each field in its
   * key's order at every level (a dictionary can't keep the order sent), indented.
   * Nothing the call carries is ever folded to "…": a held browser call's `steps` are what the owner signs, and a step
   * the line hid could click what the taf's words never said (red-team, 27 Nov). Every argument KIFF sends is written but
   * the one the amount line draws above, with its unit ([amountKey]): another KIFF also lists in `parameters`, a percent or
   * a month count, would otherwise show nowhere. The gateway's own arguments are left out too, and an empty string at the
   * top, which says nothing.
   */
  fun details(e: CardException): List<String> {
    val arguments = e.arguments ?: return emptyList()
    val sorted = arguments.keys.sortedWith(CODE_POINT_ORDER)
    // One argument is the amount line's: the one named as the drawn parameter, else the first that differs from it in case
    // alone, and only while it carries exactly the figure drawn, a whole number equal to it. One that carries another figure
    // is what goes to the vendor, so it's written, by either name; another that differs in case only is written too.
    val key = amountKey(e)
    val figure = key?.let { e.parameters?.get(it) }
    val named = key?.let { d -> sorted.firstOrNull { it == d } ?: sorted.firstOrNull { it.lowercase() == d.lowercase() } }
    val drawn = named?.takeIf { figure != null && (arguments[it] as? JsonPrimitive)?.let { v -> !v.isString && v.content.toLongOrNull() == figure } == true }
    return sorted.flatMap { key ->
      val k = key.lowercase()
      // The gateway's own arguments: the operation's id, and the taf's words, which show under "The taf says".
      if (key == drawn || k == "kiff_operation_id" || k == "kiff_reason" || k == "kiff_about") return@flatMap emptyList()
      val value = arguments[key]
      if ((value as? JsonPrimitive)?.let { it.isString && it.content.isEmpty() } == true) return@flatMap emptyList()
      argumentLines(visible(key), value, 0)
    }
  }

  /** [label]'s [value] as lines: a plain value on its label's line; a list's items (1, 2, …) and an object's fields below it, two spaces deeper each level. */
  fun argumentLines(label: String, value: JsonElement?, depth: Int): List<String> {
    val pad = "  ".repeat(depth)
    return when (value) {
      is JsonArray ->
        if (value.isEmpty()) listOf("$pad$label: []")
        else listOf("$pad$label:") + value.flatMapIndexed { i, item -> argumentLines("${i + 1}", item, depth + 1) }
      is JsonObject ->
        if (value.isEmpty()) listOf("$pad$label: {}")
        else listOf("$pad$label:") + value.keys.sortedWith(CODE_POINT_ORDER).flatMap { k -> argumentLines(visible(k), value[k], depth + 1) }
      else -> listOf("$pad$label: ${visible(argumentText(value))}")
    }
  }

  /**
   * One plain argument as text: a string as it is (an empty one as "", so a fill with nothing still shows), a number
   * written out plainly with no trailing zero after its point (an integer past 2^53 exactly), a flag as true or false, a
   * null as null. A number that would take more than [PLAIN_DIGITS_MAX] digits written so (the 0 before a point counted) is
   * written as sent ("1e400"): a taf's 1e999999999 is never a billion zeros on the card (contracts/held-arguments.json,
   * case 7, as KIFF writes `details`).
   */
  fun argumentText(value: JsonElement?): String {
    val p = value as? JsonPrimitive ?: return "null"
    if (p is JsonNull) return "null"
    if (p.isString) return p.content.ifEmpty { "\"\"" }
    p.content.toBooleanStrictOrNull()?.let { return it.toString() }
    // A decimal written out plainly: "0.000015", never "1.5e-05"; "1.5", never "1.50" (the iPhone reads a Double).
    // A zero is one written digit, whatever its exponent, even one too large to read ("0e99999999999999999999" is 0).
    if (ZERO.matches(p.content)) return "0"
    // Dropping the zeros can overflow the scale ("1000e2147483647" throws): then it's written as sent.
    val n = runCatching { p.content.toBigDecimalOrNull()?.stripTrailingZeros() }.getOrNull() ?: return p.content
    // Counted in Long: a scale near Int.MIN_VALUE can't wrap the count round to a small one.
    val precision = n.precision().toLong()
    val scale = n.scale().toLong()
    val written = if (scale <= 0) precision - scale else maxOf(precision, scale + 1)
    return if (written > PLAIN_DIGITS_MAX) p.content else n.toPlainString()
  }

  /** A JSON number whose digits are all zeros, with any exponent. */
  private val ZERO = Regex("-?0+(\\.0*)?([eE][+-]?[0-9]+)?")

  /**
   * Keys in Unicode code point order, as KIFF and every app sort them (contracts/held-arguments.json). A String's own order
   * compares UTF-16 units, which puts a key with an emoji (a surrogate pair, 0xD800 and up) before one with U+E000 to U+FFFF.
   */
  val CODE_POINT_ORDER: Comparator<String> = Comparator { a, b ->
    var i = 0
    var j = 0
    while (i < a.length && j < b.length) {
      val x = a.codePointAt(i)
      val y = b.codePointAt(j)
      if (x != y) return@Comparator x.compareTo(y)
      i += Character.charCount(x)
      j += Character.charCount(y)
    }
    (a.length - i).compareTo(b.length - j)
  }

  /** The most digits a held call's number is written out in; past it, it's written as sent. */
  const val PLAIN_DIGITS_MAX = 100L

  /**
   * The amount to show above the answer: a parameter KIFF declares a unit for, in that unit; otherwise the
   * parameter a breach sums, as a bare number; otherwise none.
   */
  fun amountOf(e: CardException): Money? {
    val key = amountKey(e) ?: return null
    val value = e.parameters?.get(key) ?: return null
    val unit = (e.parameterUnits ?: emptyMap()).entries.firstOrNull { it.key.lowercase() == key.lowercase() }?.value
    return if (unit != null) Money.of(value, unit.unit, unit.scale) else Money.bare(value)
  }

  /** The parameter the amount line draws: the first KIFF declares a unit for, else the one a breach sums; else none. */
  fun amountKey(e: CardException): String? {
    val parameters = e.parameters?.takeIf { it.isNotEmpty() } ?: return null
    val units = (e.parameterUnits ?: emptyMap()).mapKeys { it.key.lowercase() }
    val sorted = parameters.keys.sorted()
    sorted.firstOrNull { units[it.lowercase()] != null }?.let { return it }
    val summedNames = e.breaches.mapNotNull { it.quantity?.let(::summed) }.map { it.lowercase() }
    return sorted.firstOrNull { it.lowercase() in summedNames }
  }

  fun outcomeText(outcome: String?): String = when (outcome) {
    "per_action_exceeded" -> Words.Card.Outcome.overOneAction
    "limit_reached" -> Words.Card.Outcome.overTotal
    "resource_not_on_card" -> Words.Card.Outcome.notAResource
    else -> Words.Card.Outcome.outside
  }
}
