package bot.tafs.app

import bot.tafs.app.kiff.DraftAggregate
import bot.tafs.app.kiff.DraftCard
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.ToolKind
import bot.tafs.app.model.ToolKindRow
import bot.tafs.app.model.ToolKinds
import bot.tafs.app.model.Words
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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
      """{"action":"stripe_list_charges","title":"Look up payments","tool_class":"read","kind_known":true},""" +
        """{"action":"gmail_add_label","title":"Add a label","tool_class":"delete","kind_floor":"irreversible"},""" +
        """{"action":"stripe_api_details","tool_class":"irreversible","kind_floor":"read"},""" +
        """{"action":"stripe_create_refund","title":"Refund a payment","tool_class":"money"},""" +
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
      """{"action":"refund","tool_class":"money"},{"action":"label","tool_class":"delete","kind":"write","kind_floor":"write"},{"action":"read","tool_class":"read"}""",
    ))
    assertEquals(ToolKind.write, rows.single { it.action == "label" }.kind)
    assertEquals(listOf(ToolKind.read, ToolKind.write, ToolKind.money), ToolKinds.groups(rows).map { it.first })
  }

  /**
   * The Refunds desk's Card signed at 17:37 on 14 Dec: the refund's grant opened money, the four lookups' grants didn't, and all five
   * were drawn under one "Money · asks you every time". KIFF refused the first lookup as closed (mandate_category_closed). A gated
   * row's line comes from its own grant now: the refund asks, the lookups are closed, under two headings.
   */
  @Test fun aGatedRowSaysWhatKiffDoesWithItsCallsNeverAsksFromItsKindAlone() {
    val desk = KiffClient.json.decodeFromString<List<DraftCard>>(
      """[{"grants":[""" +
        """{"action":"create_refund","title":"Stripe refund","tool_class":"money","opens":[{"class":"money"}]},""" +
        """{"action":"list_payments","title":"Look up payments","tool_class":"money"},""" +
        """{"action":"get_payment","title":"Read one payment","tool_class":"money"},""" +
        """{"action":"get_charge","title":"Look up a charge","tool_class":"money"},""" +
        """{"action":"list_refunds","title":"List a charge's refunds","tool_class":"money","opens":[{"class":"money","argument":"livemode","value":false}]}""" +
        """],"aggregates":[{"quantity":"sum(amount)","limit":40800,"window":"calendar_day"}],"on_exceed":"refuse"}]""",
    )
    val rows = ToolKinds.rows(desk)
    assertEquals(ToolKindRow.Gate.asks, rows.single { it.action == "create_refund" }.gate)
    assertEquals("an opening for one argument's value leaves the rest closed", listOf(ToolKindRow.Gate.closed),
      rows.filter { it.action != "create_refund" }.map { it.gate }.distinct())
    val groups = ToolKinds.groups(rows)
    assertEquals(listOf(listOf("create_refund"), listOf("list_payments", "get_payment", "get_charge", "list_refunds")), groups.map { g -> g.second.map { it.action } })
    assertEquals(listOf(Words.MayDo.Kind.asksAlways, Words.MayDo.Kind.closed), groups.map { (k, g) -> ToolKinds.rule(k, g.first().gate) })
    assertEquals("a money call asks every time once opened, whatever the Card counts", ToolKindRow.Gate.asks,
      ToolKinds.gate(desk.map { it.copy(aggregates = listOf(DraftAggregate("count", 100, "calendar_day"))) }, "create_refund", ToolKind.money, reviewed = true))
  }

  @Test fun everyCardThatCoversAnActionMustOpenIt() {
    val two = KiffClient.json.decodeFromString<List<DraftCard>>(
      """[{"grants":[{"action":"pay","tool_class":"money","opens":[{"class":"money"}]}]},{"grants":[{"action":"pay","tool_class":"money"}]}]""",
    )
    assertEquals(ToolKindRow.Gate.closed, ToolKinds.gate(two, "pay", ToolKind.money, reviewed = true))
    assertEquals("an opening of another class opens nothing here", ToolKindRow.Gate.closed,
      ToolKinds.gate(KiffClient.json.decodeFromString("""[{"grants":[{"action":"pay","opens":[{"class":"irreversible"}]}]}]"""), "pay", ToolKind.money, reviewed = true))
  }

  @Test fun anOpenedIrreversibleCallAsksUnlessEveryCardCountsItAndAnOpenedDeleteRunsWithinTheLimits() {
    fun card(action: String, cls: String, aggregates: String) = """{"grants":[{"action":"$action","opens":[{"class":"$cls"}]}],"aggregates":[$aggregates]}"""
    val counted = """{"quantity":"count","limit":20,"window":"calendar_day"}"""
    val perInvoice = """{"quantity":"count","limit":1,"window":"week","per":"invoice"}"""
    val askEach = """{"quantity":"count","limit":0,"window":"calendar_day"}"""
    fun gate(json: String, action: String, kind: ToolKind, reviewed: Boolean = true) = ToolKinds.gate(KiffClient.json.decodeFromString("[$json]"), action, kind, reviewed)
    assertEquals(ToolKindRow.Gate.limits, gate(card("send", "irreversible", counted), "send", ToolKind.irreversible))
    assertEquals("an irreversible tool no review classed asks each call, whatever the Cards count", ToolKindRow.Gate.asks,
      gate(card("send", "irreversible", counted), "send", ToolKind.irreversible, reviewed = false))
    assertEquals(ToolKindRow.Gate.asks, gate(card("send", "irreversible", askEach), "send", ToolKind.irreversible))
    assertEquals("a count per value bounds each value, not the calls", ToolKindRow.Gate.asks, gate(card("send", "irreversible", perInvoice), "send", ToolKind.irreversible))
    assertEquals("every covering Card counts it, or it asks", ToolKindRow.Gate.asks,
      gate(card("send", "irreversible", counted) + "," + card("send", "irreversible", ""), "send", ToolKind.irreversible))
    assertEquals(ToolKindRow.Gate.limits, gate(card("drop", "delete", ""), "drop", ToolKind.delete))
    assertEquals(ToolKindRow.Gate.closed, gate("""{"grants":[{"action":"drop"}]}""", "drop", ToolKind.delete))
    assertEquals(Words.MayDo.Kind.openedLimits, ToolKinds.rule(ToolKind.delete, ToolKindRow.Gate.limits))
    assertEquals(Words.MayDo.Kind.asksEach, ToolKinds.rule(ToolKind.irreversible, ToolKindRow.Gate.asks))
    assertEquals(Words.MayDo.Kind.closed, ToolKinds.rule(ToolKind.irreversible, ToolKindRow.Gate.closed))
    assertEquals("reads and changes aren't gated", ToolKindRow.Gate.none, gate("""{"grants":[{"action":"r"}]}""", "r", ToolKind.read))
    val drawn = ToolKinds.rows(KiffClient.json.decodeFromString("""[{"grants":[""" +
      """{"action":"sent","tool_class":"irreversible","kind_known":true,"opens":[{"class":"irreversible"}]},""" +
      """{"action":"unsure","tool_class":"irreversible","opens":[{"class":"irreversible"}]}""" +
      """],"aggregates":[$counted]}]"""))
    assertEquals("a reviewed row runs within the count", ToolKindRow.Gate.limits, drawn.single { it.action == "sent" }.gate)
    assertEquals("a row KIFF's review doesn't cover asks", ToolKindRow.Gate.asks, drawn.single { it.action == "unsure" }.gate)
  }

  @Test fun eachActionOnceAndOddShapesAreNone() {
    val rows = ToolKinds.rows(cards(
      """{"action":"a","tool_class":"write"},{"action":"a","tool_class":"delete"},""" +
        """{"action":"b","tool_class":7},{"action":"c","tool_class":"write","kind_floor":{"x":1},"kind_known":"true"},{"action":"d","tool_class":"spend"}""",
    ))
    assertEquals(listOf("a", "c"), rows.map { it.action })
    assertEquals(ToolKind.write, rows[0].toolClass)
    assertEquals("a floor of another shape is the class", ToolKindRow.Sureness.unmarked, rows[1].sureness)
    assertFalse("kind_known only as a JSON true", rows[1].sureness == ToolKindRow.Sureness.known)
  }

  @Test fun theChoicesRunFromTheFloorUpNeverIntoMoney() {
    assertEquals(listOf(ToolKind.irreversible, ToolKind.delete), ToolKinds.choices(ToolKind.irreversible, ToolKind.delete))
    assertEquals(listOf(ToolKind.money), ToolKinds.choices(ToolKind.read, ToolKind.money))
    assertTrue(ToolKinds.choices(ToolKind.read, ToolKind.irreversible).none { it == ToolKind.money })
    assertTrue("no write on a read floor (KIFF refuses it)", ToolKinds.choices(ToolKind.read, ToolKind.irreversible).none { it == ToolKind.write })
    assertEquals("a tool that is a read stays a read", listOf(ToolKind.read, ToolKind.write, ToolKind.irreversible, ToolKind.delete), ToolKinds.choices(ToolKind.read, ToolKind.read))
  }

  @Test fun aPickIsOnlyAKindTheRowOffersAndTheDraftedKindTakesItBack() {
    val rows = ToolKinds.rows(cards(
      """{"action":"details","tool_class":"irreversible","kind_floor":"read"},{"action":"label","tool_class":"delete","kind_floor":"irreversible"},""" +
        """{"action":"refund","tool_class":"money"},{"action":"known","tool_class":"write","kind_known":true}""",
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
    assertEquals(ToolKind.read, ToolKinds.withPicks(rows, picks).single { it.action == "details" }.kind)
    // Picking the drafted kind again takes the pick back.
    assertEquals(setOf("label", "known"), ToolKinds.pick(rows, picks, "details", ToolKind.irreversible)!!.keys)
  }

  @Test fun coachsApprovalDrawsItUnderTheDraftedCard() {
    val coach = File("src/main/kotlin/bot/tafs/app/views/CoachViews.kt").readText()
    assertTrue(coach.contains("val kindRows = bot.tafs.app.model.ToolKinds.rows(draft.cards.orEmpty())"))
    // The change sheet only while its switch is on and the draft isn't confirmed; the picks come from the model.
    assertTrue(coach.contains("onPick = if (bot.tafs.app.model.KindPicking.ON && draft.confirmed != true)"))
    assertTrue(coach.contains("picks = picking.picks[bot.tafs.app.model.ToolKinds.pickKey(draft)].orEmpty()"))
  }

  @Test fun notKnownIsKiffsWordAndSaysReadOnlyOnlyOnAReadFloor() {
    val rows = ToolKinds.rows(cards(
      """{"action":"details","tool_class":"irreversible","kind_floor":"read","kind_unknown":true},""" +
        """{"action":"quoted","tool_class":"irreversible","kind_floor":"read","kind_unknown":"true"},""" +
        """{"action":"floorOnly","tool_class":"irreversible","kind_floor":"read"},""" +
        """{"action":"noFloor","tool_class":"irreversible","kind_unknown":true}""",
    ))
    // "not known" wherever KIFF says it doesn't know the tool, never worked out from the floor.
    assertEquals(listOf("details", "noFloor"), rows.filter { it.notKnown }.map { it.action })
    assertTrue("a quoted true isn't KIFF's word", !rows.single { it.action == "quoted" }.unknown)
    // The "{app} marks it as read-only" line only where the floor is a read; else it just asks each time.
    assertTrue(rows.single { it.action == "details" }.readFloor)
    assertTrue(!rows.single { it.action == "noFloor" }.readFloor)
    val section = java.io.File("src/main/kotlin/bot/tafs/app/views/ToolKindsSection.kt").readText()
    assertTrue(section.contains("drafted.notKnown && drafted.readFloor -> Words.MayDo.Kind.unknownWhy(app)"))
    assertTrue(section.contains("drafted.notKnown -> Words.MayDo.Kind.unknownWhyWrite"))
  }

  @Test fun aSignedKindBelowKiffsFloorIsDrawnAtTheClass() {
    val rows = ToolKinds.rows(cards(
      """{"action":"below","tool_class":"irreversible","kind_floor":"irreversible","kind":"write"},""" +
        """{"action":"readFloor","tool_class":"irreversible","kind_floor":"read","kind":"read"},""" +
        """{"action":"stricter","tool_class":"write","kind_floor":"write","kind":"delete"}""",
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

  @Test fun theSheetIsOnNowThatTheConfirmSignsThePicks() {
    // design/coach-tool-kinds.md §4: a pick reaches the Card only through the setup confirm's signed picks, which KIFF takes since its
    // confirm route holds them to the floor, the words and the lines read; the confirm still refuses a pick with no preview read.
    assertTrue(bot.tafs.app.model.KindPicking.ON)
  }
}
