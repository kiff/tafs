package bot.tafs.app

import bot.tafs.app.kiff.DraftCard
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.ToolKind
import bot.tafs.app.model.ToolKindRow
import bot.tafs.app.model.ToolKinds
import bot.tafs.app.model.Words
import java.io.File
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What this taf may do, by kind (design/coach-tool-kinds.md §2), from KIFF's drafted grants (`tool_class`, `kind`, `kind_floor`,
 * `kind_known`, read leniently), as the iPhone's `ToolKinds`: nothing worked out from a tool's name.
 */
class ToolKindsTest {
  private fun cards(grants: String) = KiffClient.json.decodeFromString<List<DraftCard>>("""[{"grants":[$grants]}]""")

  @Test fun rowsComeFromKiffsClassesInTheCardsOrder() {
    val rows = ToolKinds.rows(cards(
      """{"action":"stripe_list_charges","title":"Look up payments","tool_class":"read","kind_known":true,"kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"gmail_add_label","title":"Add a label","tool_class":"delete","kind_floor":"irreversible","kind_choices":["irreversible","delete"]},""" +
        """{"action":"stripe_api_details","tool_class":"irreversible","kind_floor":"read","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"stripe_create_refund","title":"Refund a payment","tool_class":"money","kind_choices":["money"]},""" +
        """{"action":"no_class_here","title":"Not drawn"}""",
    ))
    assertEquals(listOf("stripe_list_charges", "gmail_add_label", "stripe_api_details", "stripe_create_refund"), rows.map { it.action })
    assertEquals(ToolKindRow.Sureness.known, rows[0].sureness)
    assertEquals(ToolKindRow.Sureness.guessed, rows[1].sureness)
    assertEquals("on a read floor: it only reads, or its class and stricter, never a change", listOf(ToolKind.read, ToolKind.irreversible, ToolKind.delete), rows[2].choices)
    assertEquals("the action names it when KIFF sends no title", "stripe_api_details", rows[2].title)
    assertEquals("money stays money", listOf(ToolKind.money), rows[3].choices)
    assertEquals(ToolKindRow.Sureness.unmarked, rows[3].sureness)
  }

  @Test fun aGrantsOwnKindWinsAndTheGroupsGoReadsFirstMoneyLast() {
    val rows = ToolKinds.rows(cards(
      """{"action":"refund","tool_class":"money","kind_choices":["money"]},{"action":"label","tool_class":"delete","kind":"write","kind_floor":"write","kind_choices":["write","irreversible","delete"]},{"action":"read","tool_class":"read","kind_choices":["read","irreversible","delete"]}""",
    ))
    assertEquals(ToolKind.write, rows.single { it.action == "label" }.kind)
    assertEquals(listOf(ToolKind.read, ToolKind.write, ToolKind.money), ToolKinds.groups(rows).map { it.first })
  }

  /**
   * The Refunds desk's Card signed at 17:37 on 14 Dec, as KIFF serves it now: the refund's grant opened money and asks, the
   * lookups' grants didn't and are closed. Each row says what KIFF serves for it, under its own heading, never "asks" from its kind.
   */
  @Test fun aGatedRowSaysWhatKiffServesForItsCallsNeverAsksFromItsKindAlone() {
    val rows = ToolKinds.rows(cards(
      """{"action":"create_refund","title":"Stripe refund","tool_class":"money","gate":"asks","kind_choices":["money"]},""" +
        """{"action":"list_payments","title":"Look up payments","tool_class":"money","gate":"closed","kind_choices":["money"]},""" +
        """{"action":"get_payment","title":"Read one payment","tool_class":"money","gate":"closed","kind_choices":["money"]}""",
    ))
    val groups = ToolKinds.groups(rows)
    assertEquals(listOf(listOf("create_refund"), listOf("list_payments", "get_payment")), groups.map { g -> g.second.map { it.action } })
    assertEquals(listOf(Words.MayDo.Kind.asksAlways, Words.MayDo.Kind.closed), groups.map { (_, g) -> ToolKinds.rule(g.first()) })
  }

  /**
   * Two deletes headed alike by their other calls, whose access calls ask on one and are closed on the other: two groups, each
   * with its own access line, never the first one's line for both on the card a person signs (24 Dec, found on the Mac's pin).
   */
  @Test fun twoToolsWhoseAccessCallsDifferAreTwoGroupsEachWithItsLine() {
    val rows = ToolKinds.rows(cards(
      """{"action":"delete_file","tool_class":"delete","gate":"asks","gate_why":"access","gate_else":"limits","kind_choices":["delete"]},""" +
        """{"action":"delete_folder","tool_class":"delete","gate":"closed","gate_why":"access","gate_else":"limits","kind_choices":["delete"]}""",
    ))
    val groups = ToolKinds.groups(rows)
    assertEquals(listOf(listOf("delete_file"), listOf("delete_folder")), groups.map { g -> g.second.map { it.action } })
    assertEquals(listOf(listOf(Words.MayDo.Kind.accessAsks), listOf(Words.MayDo.Kind.accessClosed)), groups.map { (_, g) -> ToolKinds.accessLines(g.first()) })
  }

  /**
   * After a pick, the sheet draws the Cards KIFF read for that pick, so each row's gate is that read's too, never the unpicked
   * one's: 14 Dec, a tool KIFF doesn't know, picked "It only reads", showed the picked lines beside the unpicked "closed" while
   * KIFF served `unknown`. The kind, its choices and the signed mark stay as drafted, so the pick can be taken back. Fails when
   * the approval card draws the unpicked gate (plant: withGatesOf returning its rows unchanged).
   */
  @Test fun afterAPickEachRowsGateIsThePickedReadsNeverTheUnpickedOnes() {
    val drafted = ToolKinds.rows(cards(
      """{"action":"api_details","title":"API details","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"gate":"closed","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"list_payments","title":"Look up payments","tool_class":"read","gate":"none","kind_choices":["read","irreversible","delete"]}""",
    ))
    val picked = cards(
      """{"action":"api_details","title":"API details","tool_class":"irreversible","kind":"read","kind_floor":"read","kind_unknown":true,"gate":"unknown","kind_choices":["read","irreversible","delete"]}""",
    )
    val rows = ToolKinds.withGatesOf(drafted, picked)
    val details = rows.first { it.action == "api_details" }
    assertEquals(ToolKindRow.Gate.unknown, details.gate)
    assertEquals(Words.MayDo.Kind.unknown, ToolKinds.rule(details))
    // As drafted: the kind, its choices and the signed mark, so the pick can be changed or taken back.
    assertEquals(drafted.first { it.action == "api_details" }.copy(gate = ToolKindRow.Gate.unknown), details)
    assertFalse(details.saidReads)
    // A row the picked read doesn't carry keeps its own gate.
    assertEquals(ToolKindRow.Gate.none, rows.first { it.action == "list_payments" }.gate)
    // With no read for the picks, the rows are as drafted.
    assertEquals(drafted, ToolKinds.withGatesOf(drafted, null))
    // The approval card draws its rows through it, on both its paths (a re-ask and a draft), with the same read as its lines.
    val views = File("src/main/kotlin/bot/tafs/app/views/CoachViews.kt").readText()
    assertEquals(2, Regex("""ToolKinds\.withGatesOf\(kindRows, picked\?\.cards\)""").findAll(views).count())
  }

  /**
   * Every gate field follows the picked read, each one checked apart: `gate_when`, `gate_why: access` with `gate_else`, and
   * `gate_limit`. Fails when withGatesOf copies `gate` alone, or leaves out any one of them.
   */
  @Test fun afterAPickEveryGateFieldIsThePickedReadsEachApart() {
    val drafted = ToolKinds.rows(cards(
      """{"action":"t","title":"Share","tool_class":"irreversible","gate":"asks","gate_when":"under 10","gate_limit":"guard","kind_choices":["irreversible","delete"]}""",
    ))
    val picked = cards(
      """{"action":"t","title":"Share","tool_class":"irreversible","gate":"closed","gate_why":"access","gate_else":"limits","gate_when":"under 50","kind_choices":["irreversible","delete"]}""",
    )
    val before = drafted.single()
    assertEquals("under 10", before.gateWhen)
    assertTrue(before.guardLimit)
    assertFalse(before.access)
    val row = ToolKinds.withGatesOf(drafted, picked).single()
    assertEquals(ToolKindRow.Gate.closed, row.gate)
    assertEquals("under 50", row.gateWhen)
    assertTrue("gate_why: access, the picked read's", row.access)
    assertEquals(ToolKindRow.Gate.limits, row.gateElse)
    assertFalse("gate_limit, the picked read's (none)", row.guardLimit)
  }

  /**
   * The approval draws a read only for exactly the current picks: one read for picks since changed is none, so the sheet falls back
   * to the drafted Cards. Fails when the current-picks check is dropped from KindPicking.picked.
   */
  @Test fun aReadForPicksSinceChangedIsNoneAndTheSheetDrawsTheDraft() {
    val draft = bot.tafs.app.kiff.AgentDraft(id = "d1", version = "v1", cards = cards("""{"action":"t","tool_class":"irreversible","gate":"closed","kind_choices":["irreversible","delete"]}"""))
    val key = ToolKinds.pickKey(draft)
    val readFor = mapOf("t" to ToolKind.read)
    val previews = mapOf(key to (readFor to draft))
    assertEquals(draft, bot.tafs.app.model.KindPicking(picks = mapOf(key to readFor), previews = previews).picked(key))
    assertEquals(null, bot.tafs.app.model.KindPicking(picks = mapOf(key to mapOf("t" to ToolKind.irreversible)), previews = previews).picked(key))
    assertEquals(null, bot.tafs.app.model.KindPicking(picks = emptyMap(), previews = previews).picked(key))
    // The approval card reads it through that check on both of its paths.
    val views = File("src/main/kotlin/bot/tafs/app/views/CoachViews.kt").readText()
    assertEquals(2, Regex("""\.picked\(kindKey\)""").findAll(views).count())
    assertFalse(views.contains("previews[kindKey]?.takeIf"))
  }

  /** A gate this app doesn't know, or of another shape, reads "not known" as a missing one does: never a softer line. */
  @Test fun aGateOfAnotherShapeOrValueReadsNotKnown() {
    fun row(gate: String) = ToolKinds.rows(cards("""{"action":"m","tool_class":"money"$gate,"kind_choices":["money"]}""")).single()
    for (g in listOf("", ",\"gate\":\"later\"", ",\"gate\":7", ",\"gate\":\"\"")) {
      assertEquals(g, ToolKindRow.Gate.missing, row(g).gate)
      assertEquals(g, Words.MayDo.Kind.unknown, ToolKinds.rule(row(g)))
      assertTrue(g, row(g).gateNotKnown)
    }
    assertEquals("without gate_why, gate_else draws nothing", emptyList<String>(),
      ToolKinds.accessLines(ToolKinds.rows(cards("""{"action":"s","tool_class":"irreversible","gate":"asks","gate_else":"limits","kind_choices":["irreversible","delete"]}""")).single()))
  }

  /**
   * `none` served on a kind stricter than a change (a signed kind below KIFF's floor, drawn at the class) reads "not known" on
   * the row as well as its heading, with the why for a gate not served; on a read or a change `none` is the kind's own rule.
   */
  @Test fun noneOnAStricterKindReadsNotKnownOnTheRowToo() {
    val rows = ToolKinds.rows(cards(
      """{"action":"below","tool_class":"irreversible","kind_floor":"irreversible","kind":"write","gate":"none","kind_choices":["irreversible","delete"]},""" +
        """{"action":"r","tool_class":"read","gate":"none","kind_choices":["read","irreversible","delete"]},{"action":"w","tool_class":"write","gate":"none","kind_choices":["write","irreversible","delete"]}""",
    ))
    val below = rows.single { it.action == "below" }
    assertEquals(ToolKind.irreversible, below.kind)
    assertEquals(Words.MayDo.Kind.unknown, ToolKinds.rule(below))
    assertTrue(below.gateNotKnown)
    assertEquals(Words.MayDo.Kind.unknownWhyGateMissing, ToolKinds.unknownWhy(below, "Stripe"))
    for (a in listOf("r", "w")) {
      val row = rows.single { it.action == a }
      assertFalse(a, row.gateNotKnown)
      assertEquals(a, null, ToolKinds.unknownWhy(row, "Stripe"))
    }
  }

  /**
   * The shared vector (vectors/card-gate.json, one case for each combination KIFF's gate can take at kiff/cloud card_gate.go): the
   * served grant in, the row's rule, the lines under it and the not-known why out, as every app draws them.
   */
  @Test fun everyCaseOfTheSharedGateVectorDrawsAsItSays() {
    val vector = KiffClient.json.parseToJsonElement(File("../../vectors/card-gate.json").readText()).jsonObject
    val cases = vector["cases"]!!.jsonArray
    assertTrue("the vector holds every case", cases.size >= 30)
    fun word(key: String, rule: String? = null): String = when (key) {
      "may_do.kind.read_rule" -> Words.MayDo.Kind.readRule
      "may_do.kind.change_rule" -> Words.MayDo.Kind.changeRule
      "may_do.kind.asks_each" -> Words.MayDo.Kind.asksEach
      "may_do.kind.asks_always" -> Words.MayDo.Kind.asksAlways
      "may_do.kind.closed" -> Words.MayDo.Kind.closed
      "may_do.kind.opened_limits" -> Words.MayDo.Kind.openedLimits
      "may_do.kind.opened_guard_limit" -> Words.MayDo.Kind.openedGuardLimit
      "may_do.kind.opened_no_limit" -> Words.MayDo.Kind.openedNoLimit
      "may_do.kind.unknown" -> Words.MayDo.Kind.unknown
      "may_do.kind.access_asks" -> Words.MayDo.Kind.accessAsks
      "may_do.kind.access_closed" -> Words.MayDo.Kind.accessClosed
      "may_do.kind.access_every" -> Words.MayDo.Kind.accessEvery
      "may_do.kind.access_else" -> Words.MayDo.Kind.accessElse(word(rule!!))
      "may_do.kind.unknown_why" -> Words.MayDo.Kind.unknownWhy("Stripe")
      "may_do.kind.unknown_why_write" -> Words.MayDo.Kind.unknownWhyWrite
      "may_do.kind.unknown_why_closed_write" -> Words.MayDo.Kind.unknownWhyClosedWrite
      "may_do.kind.unknown_why_gate_missing" -> Words.MayDo.Kind.unknownWhyGateMissing
      "may_do.kind.unknown_why_hands_out" -> Words.MayDo.Kind.unknownWhyHandsOut
      else -> throw AssertionError("a key this test doesn't draw: $key")
    }
    for (c in cases) {
      val case = c.jsonObject
      val name = case["name"]!!.jsonPrimitive.content
      val grant = JsonObject(case["grant"]!!.jsonObject + ("action" to JsonPrimitive("t")))
      val row = ToolKinds.rows(cards(grant.toString())).single()
      val rule = word(case["rule"]!!.jsonPrimitive.content)
      val whenWords = grant["gate_when"]?.jsonPrimitive?.content
      val expected = if (case["rule_when"]?.jsonPrimitive?.booleanOrNull == true) Words.MayDo.Kind.ruleWhen(rule = rule, `when` = whenWords!!) else rule
      assertEquals(name, expected, ToolKinds.rule(row))
      val lines = case["lines"]!!.jsonArray.map { l ->
        val o = l.jsonObject
        word(o["key"]!!.jsonPrimitive.content, o["rule"]?.jsonPrimitive?.content)
      }
      assertEquals(name, lines, ToolKinds.accessLines(row))
      val why = case["why"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content?.let { word(it) }
      val drawnWhy = if (row.notKnown || row.gateNotKnown) ToolKinds.unknownWhy(row, "Stripe") else null
      assertEquals(name, why, drawnWhy)
      // Where a case names them: KIFF's said-reads mark, whether "It only reads" is offered, and the kind its heading starts with.
      if (case.containsKey("mark")) {
        val mark = case["mark"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content
        assertEquals(name, mark?.let { if (it == "may_do.kind.you_said_reads") Words.MayDo.Kind.youSaidReads else throw AssertionError("a mark this test doesn't draw: $it") },
          if (row.saidReads) Words.MayDo.Kind.youSaidReads else null)
      }
      case["offers_read"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.booleanOrNull?.let { assertEquals(name, it, row.mayBeSaidToRead) }
      case["group"]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content?.let { group ->
        val kind = ToolKind.entries.single { k -> "may_do.kind." + (if (k == ToolKind.write) "change" else k.wire) == group || (k == ToolKind.money && group == "may_do.category.money") }
        assertEquals(name, kind, ToolKinds.groups(listOf(row)).single().first)
      }
    }
  }

  /** The phone keeps no copy of KIFF's rule: nothing here works out a gate from a grant's openings or the Card's counts. */
  @Test fun theAppDrawsTheServedGateAndKeepsNoRuleOfItsOwn() {
    val src = File("src/main/kotlin/bot/tafs/app/model/ToolKinds.kt").readText()
    assertFalse("no gate() worked out on the phone", src.contains("fun gate("))
    assertFalse("no openings read for a gate", src.contains("opensWhole"))
    assertFalse("no counts read for a gate", src.contains("aggregates"))
    assertTrue(src.contains("ToolKindRow.Gate.of(g.gate)"))
  }

  @Test fun eachActionOnceAndOddShapesAreNone() {
    val rows = ToolKinds.rows(cards(
      """{"action":"a","tool_class":"write","kind_choices":["write","irreversible","delete"]},{"action":"a","tool_class":"delete","kind_choices":["delete"]},""" +
        """{"action":"b","tool_class":7},{"action":"c","tool_class":"write","kind_floor":{"x":1},"kind_known":"true"},{"action":"d","tool_class":"spend"}""",
    ))
    assertEquals(listOf("a", "c"), rows.map { it.action })
    assertEquals(ToolKind.write, rows[0].toolClass)
    assertEquals("a floor of another shape is the class", ToolKindRow.Sureness.unmarked, rows[1].sureness)
    assertFalse("kind_known only as a JSON true", rows[1].sureness == ToolKindRow.Sureness.known)
  }

  /** The kinds a row offers are KIFF's `kind_choices`, in its order: none worked out here from the floor and the class. */
  @Test fun theChoicesAreKiffsListAsServed() {
    assertEquals(listOf(ToolKind.read, ToolKind.irreversible, ToolKind.delete), ToolKinds.choices(listOf("read", "irreversible", "delete")))
    assertEquals(listOf(ToolKind.money), ToolKinds.choices(listOf("money")))
    assertEquals("none served: no change offered", emptyList<ToolKind>(), ToolKinds.choices(null))
    assertEquals("a kind this app doesn't know: none offered", emptyList<ToolKind>(), ToolKinds.choices(listOf("write", "sideways")))
  }

  @Test fun aPickIsOnlyAKindTheRowOffersAndTheDraftedKindTakesItBack() {
    val rows = ToolKinds.rows(cards(
      """{"action":"details","tool_class":"irreversible","kind_floor":"read","kind_choices":["read","irreversible","delete"]},{"action":"label","tool_class":"delete","kind_floor":"irreversible","kind_choices":["irreversible","delete"]},""" +
        """{"action":"refund","tool_class":"money","kind_choices":["money"]},{"action":"known","tool_class":"write","kind_known":true,"kind_choices":["write","irreversible","delete"]}""",
    ))
    var picks = ToolKinds.pick(rows, emptyMap(), "details", ToolKind.read)!!
    assertEquals(mapOf("details" to ToolKind.read), picks)
    assertEquals("no write on a read floor", null, ToolKinds.pick(rows, picks, "details", ToolKind.write))
    assertEquals("never into money", null, ToolKinds.pick(rows, picks, "label", ToolKind.money))
    assertEquals("not below the floor", null, ToolKinds.pick(rows, picks, "label", ToolKind.write))
    assertEquals("money stays money", null, ToolKinds.pick(rows, picks, "refund", ToolKind.read))
    assertEquals("a known write isn't lowered", null, ToolKinds.pick(rows, picks, "known", ToolKind.read))
    assertEquals("no row, no pick", null, ToolKinds.pick(rows, picks, "nothing", ToolKind.read))
    picks = ToolKinds.pick(rows, picks, "label", ToolKind.irreversible)!!
    picks = ToolKinds.pick(rows, picks, "known", ToolKind.irreversible)!!
    assertEquals(setOf("details", "label", "known"), picks.keys)
    // Only the picks below the drafted kind are said and signed as the person's; a stricter one lowers nothing.
    assertEquals(listOf("details" to ToolKind.read, "label" to ToolKind.irreversible), ToolKinds.lowered(rows, picks).map { it.first.action to it.second })
    // Picking the drafted kind again takes the pick back.
    assertEquals(setOf("label", "known"), ToolKinds.pick(rows, picks, "details", ToolKind.irreversible)!!.keys)
  }

  @Test fun coachsApprovalDrawsItUnderTheDraftedCard() {
    val coach = File("src/main/kotlin/bot/tafs/app/views/CoachViews.kt").readText()
    assertTrue(coach.contains("val kindRows = bot.tafs.app.model.ToolKinds.rows(draft.cards.orEmpty())"))
    // The change sheet only while the draft isn't confirmed, with no switch beside it; the picks come from the model.
    assertTrue(coach.contains("onPick = if (draft.confirmed != true)"))
    assertFalse(coach.contains("KindPicking.ON"))
    assertTrue(coach.contains("picks = picking.picks[bot.tafs.app.model.ToolKinds.pickKey(draft)].orEmpty()"))
  }

  @Test fun notKnownIsKiffsWordAndSaysReadOnlyOnlyOnAReadFloor() {
    val rows = ToolKinds.rows(cards(
      """{"action":"details","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"quoted","tool_class":"irreversible","kind_floor":"read","kind_unknown":"true","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"floorOnly","tool_class":"irreversible","kind_floor":"read","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"noFloor","tool_class":"irreversible","kind_unknown":true,"kind_choices":["irreversible","delete"]}""",
    ))
    // "not known" wherever KIFF says it doesn't know the tool, never worked out from the floor.
    assertEquals(listOf("details", "noFloor"), rows.filter { it.notKnown }.map { it.action })
    assertTrue("a quoted true isn't KIFF's word", !rows.single { it.action == "quoted" }.unknown)
    // The "{app} marks it as read-only" line only where the floor is a read; else it just asks each time.
    assertTrue(rows.single { it.action == "details" }.readFloor)
    assertTrue(!rows.single { it.action == "noFloor" }.readFloor)
    val section = java.io.File("src/main/kotlin/bot/tafs/app/views/ToolKindsSection.kt").readText()
    assertTrue(section.contains("drafted.notKnown || drafted.gateNotKnown -> ToolKinds.unknownWhy(drafted, app, offersReads = changeable)"))
    // KIFF serves asks for an unknown tool it asks about: the read floor says "{app} marks it as read-only", else it just asks.
    val asks = ToolKinds.rows(cards(
      """{"action":"details","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"gate":"asks","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"noFloor","tool_class":"irreversible","kind_unknown":true,"gate":"asks","kind_choices":["irreversible","delete"]}""",
    ))
    assertEquals(Words.MayDo.Kind.unknownWhy("Stripe"), ToolKinds.unknownWhy(asks[0], "Stripe"))
    assertEquals(Words.MayDo.Kind.unknownWhyWrite, ToolKinds.unknownWhy(asks[1], "Stripe"))
  }

  /**
   * "It only reads" is offered only where the drafted kind is above a read. A Card that already signs the tool a read (KIFF's
   * access shape, or handing out not read) offers no such pick; headed by its other calls (gate_else), it needs no why.
   */
  @Test fun itOnlyReadsIsOfferedOnlyWhereTheDraftedKindIsAboveARead() {
    val rows = ToolKinds.rows(cards(
      """{"action":"drafted","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"gate":"asks","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"signed","tool_class":"irreversible","kind_floor":"read","kind":"read","kind_from":"person","kind_unknown":true,""" +
        """"gate":"asks","gate_why":"access","gate_else":"limits","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"handsOut","tool_class":"irreversible","kind_floor":"read","kind":"read","kind_from":"person","kind_unknown":true,"gate":"unknown","kind_choices":["read","irreversible","delete"]}""",
    ))
    val (drafted, signed, handsOut) = rows
    assertTrue(drafted.mayBeSaidToRead)
    assertFalse("already signed a read: saying it again changes nothing", signed.mayBeSaidToRead)
    assertFalse(handsOut.mayBeSaidToRead)
    assertTrue("still a read floor: the class's choices stay", signed.readFloor)
    assertEquals(Words.MayDo.Kind.unknownWhy("Stripe"), ToolKinds.unknownWhy(drafted, "Stripe"))
    // Headed by its other calls, within the Card's limits (gate_else), which need no why: the access ask is its one line.
    assertNull("headed by its other calls, so no why, never \"you can say so\"", ToolKinds.unknownWhy(signed, "Stripe"))
    assertEquals(Words.MayDo.Kind.unknownWhyHandsOut, ToolKinds.unknownWhy(handsOut, "Stripe"))
    val section = java.io.File("src/main/kotlin/bot/tafs/app/views/ToolKindsSection.kt").readText()
    assertTrue(section.contains("val label = if (k == ToolKind.read && drafted.mayBeSaidToRead) Words.MayDo.Kind.sayReads else ToolKinds.name(k)"))
    assertTrue(section.contains("it.notKnown && it.mayBeSaidToRead && !it.saidReads"))
    assertFalse("the offer never rests on the floor alone", section.contains("drafted.readFloor) Words.MayDo.Kind.sayReads"))
    // On a card that can't change (a confirmed draft), nothing is on offer: it just asks each time, never "you can say so".
    assertEquals(Words.MayDo.Kind.unknownWhyWrite, ToolKinds.unknownWhy(drafted, "Stripe", offersReads = false))
  }

  /**
   * Never a softer line than KIFF serves. An access gate's calls ask, or are closed, only where KIFF serves `asks` or `closed`: a
   * gate it can't say yet, or one this app doesn't know, says neither, under a heading that reads not known. And a `gate_why` this
   * app doesn't read says the gate covers only some calls in a way not drawn here: the row is not known.
   */
  @Test fun anAccessGateKiffCantSayYetAndAGateWhyNotReadHereNeverReadSofter() {
    val rows = ToolKinds.rows(cards(
      """{"action":"unknownElse","tool_class":"irreversible","gate":"unknown","gate_why":"access","gate_else":"limits","kind_choices":["irreversible","delete"]},""" +
        """{"action":"unknownEvery","tool_class":"irreversible","gate":"unknown","gate_why":"access","kind_choices":["irreversible","delete"]},""" +
        """{"action":"otherValue","tool_class":"irreversible","gate":"wobbly","gate_why":"access","gate_else":"limits","kind_choices":["irreversible","delete"]},""" +
        """{"action":"someCalls","tool_class":"irreversible","gate":"asks","gate_why":"amount","kind_choices":["irreversible","delete"]},""" +
        """{"action":"marked","tool_class":"irreversible","kind_floor":"read","kind":"read","gate":"limits","gate_why":"amount","gate_from":"person_read","kind_choices":["read","irreversible","delete"]}""",
    ))
    val (unknownElse, unknownEvery, otherValue, someCalls, marked) = rows
    assertEquals(Words.MayDo.Kind.unknown, ToolKinds.rule(unknownElse))
    assertEquals("no \"they ask\" under a gate KIFF can't say yet", listOf(Words.MayDo.Kind.accessElse(Words.MayDo.Kind.openedLimits)), ToolKinds.accessLines(unknownElse))
    assertEquals(emptyList<String>(), ToolKinds.accessLines(unknownEvery))
    assertEquals(listOf(Words.MayDo.Kind.accessElse(Words.MayDo.Kind.openedLimits)), ToolKinds.accessLines(otherValue))
    assertEquals("a gate_why not read here: not known", ToolKindRow.Gate.missing, someCalls.gate)
    assertTrue(someCalls.gateNotKnown)
    assertEquals(Words.MayDo.Kind.unknown, ToolKinds.rule(someCalls))
    assertEquals(Words.MayDo.Kind.unknownWhyGateMissing, ToolKinds.unknownWhy(someCalls, "Stripe"))
    assertFalse("no said-reads mark beside a gate_why not read here", marked.saidReads)
  }

  /**
   * KIFF's `gate_from: person_read` beside a limits gate for every call: the row says "you said it only reads", with no why and
   * nothing to pick or take back. Read from that mark alone: none beside another gate, an access gate, or a value this app doesn't know.
   */
  @Test fun kiffsSaidReadsMarkIsDrawnOnlyBesideALimitsGateForEveryCall() {
    val rows = ToolKinds.rows(cards(
      """{"action":"marked","tool_class":"irreversible","kind_floor":"read","kind":"read","kind_from":"person","kind_unknown":true,""" +
        """"gate":"limits","gate_from":"person_read","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"asks","tool_class":"irreversible","kind_floor":"read","kind":"read","kind_from":"person","gate":"asks","gate_from":"person_read","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"access","tool_class":"irreversible","kind_floor":"read","kind":"read","gate":"limits","gate_why":"access","gate_from":"person_read","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"other","tool_class":"irreversible","kind_floor":"read","kind":"read","gate":"limits","gate_from":"person_reads","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"quoted","tool_class":"irreversible","kind_floor":"read","kind":"read","gate":"limits","gate_from":true,"kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"unmarked","tool_class":"irreversible","kind_floor":"read","kind":"read","kind_from":"person","gate":"limits","kind_choices":["read","irreversible","delete"]}""",
    ))
    assertEquals(listOf("marked"), rows.filter { it.saidReads }.map { it.action })
    val marked = rows.first()
    assertEquals("no why on a read KIFF counts", null, ToolKinds.unknownWhy(marked, "Stripe"))
    assertEquals(Words.MayDo.Kind.openedLimits, ToolKinds.rule(marked))
    // Under its class, never under Reads: only the person's word makes it count as a read. An unmarked signed read stays a read.
    assertEquals(ToolKind.irreversible, ToolKinds.groups(listOf(marked)).single().first)
    assertEquals(ToolKind.read, ToolKinds.groups(listOf(rows.last())).single().first)
    val section = java.io.File("src/main/kotlin/bot/tafs/app/views/ToolKindsSection.kt").readText()
    // The mark comes first, in place of "not known"; the row opens to nothing and offers no pick.
    assertTrue(section.contains("drafted.saidReads -> Text(Words.MayDo.Kind.youSaidReads"))
    assertTrue(section.indexOf("drafted.saidReads -> Text(") < section.indexOf("drafted.notKnown || drafted.gateNotKnown -> Text("))
    assertTrue(section.contains("val changeable = onPick != null && drafted.choices.size > 1 && !drafted.saidReads"))
    assertTrue(section.contains("val opens = !drafted.saidReads &&"))
    // From KIFF's mark and gate alone, never from the signed kind: the grant reader doesn't even read kind_from.
    assertTrue(java.io.File("src/main/kotlin/bot/tafs/app/model/ToolKinds.kt").readText()
      .contains("saidReads = g.gateFrom == \"person_read\" && gate == ToolKindRow.Gate.limits && !access)"))
    assertFalse(java.io.File("src/main/kotlin/bot/tafs/app/kiff/Versions.kt").readText().contains("\"kind_from\""))
  }

  @Test fun aSignedKindBelowKiffsFloorIsDrawnAtTheClass() {
    val rows = ToolKinds.rows(cards(
      """{"action":"below","tool_class":"irreversible","kind_floor":"irreversible","kind":"write","kind_choices":["irreversible","delete"]},""" +
        """{"action":"readFloor","tool_class":"irreversible","kind_floor":"read","kind":"read","kind_choices":["read","irreversible","delete"]},""" +
        """{"action":"stricter","tool_class":"write","kind_floor":"write","kind":"delete","kind_choices":["write","irreversible","delete"]}""",
    ))
    // KIFF refuses a kind below its floor, so it's never shown as what the taf may do.
    assertEquals(ToolKind.irreversible, rows.single { it.action == "below" }.kind)
    assertEquals(ToolKind.read, rows.single { it.action == "readFloor" }.kind)
    assertEquals(ToolKind.delete, rows.single { it.action == "stricter" }.kind)
  }

  @Test fun aPickKeepsItsRowWhereKiffPutItAndAChangedCardAsksAgain() {
    val section = java.io.File("src/main/kotlin/bot/tafs/app/views/ToolKindsSection.kt").readText()
    assertTrue(section.contains("ToolKinds.groups(rows).forEach"))
    assertTrue("never grouped by the pick", !section.contains("groups(shown)") && !section.contains("withPicks"))
    assertTrue("no check mark on the person's word", !section.contains("\"✓ \" + Words.MayDo.Kind.youSaidReads"))
    // The count of tools KIFF doesn't know, from the same rule as each row's mark.
    assertTrue(section.contains("rows.count { it.notKnown }.takeIf { it > 0 }?.let { n ->"))
    val v1 = bot.tafs.app.kiff.AgentDraft(id = "d1", version = "3")
    assertEquals("d1@3", ToolKinds.pickKey(v1))
    assertTrue(ToolKinds.pickKey(v1) != ToolKinds.pickKey(v1.copy(version = "4")))
  }
}
