package bot.tafs.app

import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.KiffClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** A draft's lines, as KIFF serves them (design/card-lines.md): read all or nothing, drawn in their groups, labelled by category id. */
class CardLinesTest {
  private fun draft(lines: String) = KiffClient.json.decodeFromString<AgentDraft>(
    """{"id":"d","status":"draft","version":"v1","cards":[{"lines":["Refund a payment: up to €204 each"]}],"category_lines":$lines}""",
  )

  private val refunds = """[
    {"group":"cant","category":"closed","words":"Can't delete anything or write to anyone else"},
    {"group":"goes_ahead","category":"money","words":"Refunds a payment, up to €204 each and €408 a day"},
    {"group":"asks_first","category":"send","words":"Answers the person who wrote, through its door","door":"door_1"},
    {"group":"goes_ahead","category":"read","words":"Looks up the payments and customers the job needs"},
    {"group":"asks_first","category":"unclear","words":"Anything it can't read clearly asks you first"}]"""

  // The groups in the drawn order, each line in KIFF's order within its group; a group with no line isn't drawn.
  @Test fun aDraftsLinesAreDrawnInTheirGroupsInOrderAndAnEmptyGroupIsLeftOut() {
    val d = draft(refunds)
    assertEquals(listOf("goes_ahead", "asks_first", "cant"), d.linesByGroup.map { it.first })
    assertEquals(
      listOf("Refunds a payment, up to €204 each and €408 a day", "Looks up the payments and customers the job needs"),
      d.linesByGroup[0].second.map { it.words },
    )
    assertEquals(listOf("send", "unclear"), d.linesByGroup[1].second.map { it.category })
    // What the owner reads, folded (and the Setup Card the fingerprint signs): the served lines in their groups' order, each group
    // under its heading, so the Can't line never reads as a permission; never the Cards' own once there are lines.
    val h = { g: String -> bot.tafs.app.kiff.DraftLine.heading(g)!! }
    assertEquals(
      listOf(
        h("goes_ahead"), "Refunds a payment, up to €204 each and €408 a day", "Looks up the payments and customers the job needs",
        h("asks_first"), "Answers the person who wrote, through its door", "Anything it can't read clearly asks you first",
        h("cant"), "Can't delete anything or write to anyone else",
      ),
      d.readLines,
    )
  }

  // Served words can't reorder what the person signs: direction characters are taken out at reading, as every signing screen
  // reads KIFF's lines, and a line left blank by that makes the whole list unread (the Cards are drawn), never a line dropped.
  @Test fun directionCharactersAreTakenOutAndALineOfOnlyThoseIsUnread() {
    val d = draft("""[{"group":"goes_ahead","category":"money","words":"Refunds up to €20 to \u202Emoc.elpmaxe","door":"\u200Fdoor_1"}]""")
    assertEquals("Refunds up to €20 to moc.elpmaxe", d.lines!!.single().words)
    assertEquals("door_1", d.lines!!.single().door)
    assertEquals(false, d.readLines.any { s -> s.any { bot.tafs.app.kiff.KiffMapping.isDirection(it.code) } })
    for (bad in listOf("""[{"group":"cant","category":"closed","words":"\u202E\u200F"}]""", """[{"group":"cant","category":"closed","words":" \u202E "}]""")) {
      val u = draft(bad)
      assertNull(bad, u.lines)
      assertEquals(listOf("Refund a payment: up to €204 each"), u.readLines)
    }
  }

  // An explicit null is no lines: read from the Cards, with the tool kinds asked as before.
  @Test fun anExplicitNullIsNoLines() {
    val d = draft("null")
    assertNull(d.lines)
    assertEquals(listOf("Refund a payment: up to €204 each"), d.readLines)
    assertEquals(true, d.asksToolKinds)
    assertEquals(false, draft(refunds).asksToolKinds)
  }

  // Every place Coach asks the per-tool kinds is gated on the draft's own answer: none under served lines.
  @Test fun everyToolKindsSectionIsGatedOnServedLines() {
    val src = java.io.File("src/main/kotlin/bot/tafs/app/views/CoachViews.kt").readText()
    val calls = Regex("""ToolKindsSection\(""").findAll(src).map { m -> src.substring(maxOf(0, m.range.first - 40), m.range.first) }.toList()
    assertEquals(2, calls.size)
    calls.forEach { before -> assertEquals(before, true, before.trimEnd().endsWith(".asksToolKinds)")) }
  }

  // No lines: the draft reads from its Cards, as before.
  @Test fun aDraftWithNoLinesReadsFromItsCardsAsBefore() {
    val d = KiffClient.json.decodeFromString<AgentDraft>("""{"id":"d","status":"draft","version":"v1","cards":[{"lines":["Refund a payment"]}]}""")
    assertNull(d.lines)
    assertEquals(emptyList<Pair<String, Any>>(), d.linesByGroup)
    assertEquals(listOf("Refund a payment"), d.readLines)
  }

  // All or nothing: a line in a group this build doesn't know, with no words, or not an object makes the whole list unread,
  // so the draft is drawn from its Cards rather than with a line missing.
  @Test fun aLineThatDoesntReadMakesTheWholeListUnread() {
    for (bad in listOf(
      """[{"group":"goes_ahead","category":"read","words":"Reads"},{"group":"maybe","category":"read","words":"Reads more"}]""",
      """[{"group":"goes_ahead","category":"read","words":"  "}]""",
      """[{"group":"goes_ahead","category":"read"}]""",
      """[{"group":"goes_ahead","category":"read","words":"Reads"},"Reads"]""",
      """{"group":"goes_ahead"}""",
      """[]""",
    )) {
      val d = draft(bad)
      assertNull("unread: $bad", d.lines)
      assertEquals("from its Cards: $bad", listOf("Refund a payment: up to €204 each"), d.readLines)
    }
  }

  // A category id this build doesn't know keeps its line, with no label: never a guessed one.
  @Test fun aCategoryThisBuildDoesntKnowKeepsItsLineWithNoLabel() {
    val d = draft("""[{"group":"goes_ahead","category":"teleport","words":"Moves things"}]""")
    assertEquals("Moves things", d.lines!!.single().words)
    assertNull(bot.tafs.app.views.CardLineWords.category("teleport"))
    // Each of KIFF's nine ids has its own label, by id.
    for (id in listOf("read", "search", "change", "send", "identity", "data_out", "money", "closed", "unclear")) {
      val label = bot.tafs.app.views.CardLineWords.category(id)
      assert(!label.isNullOrBlank()) { "no label for $id" }
    }
    assertEquals(
      9,
      listOf("read", "search", "change", "send", "identity", "data_out", "money", "closed", "unclear")
        .map { bot.tafs.app.views.CardLineWords.category(it) }.toSet().size,
    )
  }

  // Each group's heading is the shared word for it.
  @Test fun eachGroupHasItsHeading() {
    assertEquals("Goes ahead", bot.tafs.app.views.CardLineWords.group("goes_ahead"))
    assertEquals("Asks you first", bot.tafs.app.views.CardLineWords.group("asks_first"))
    assertEquals("Hands to you", bot.tafs.app.views.CardLineWords.group("hands_to_you"))
    assertEquals("Can't", bot.tafs.app.views.CardLineWords.group("cant"))
  }

  // The lines go back as KIFF sent them, each field kept.
  @Test fun theLinesRoundTripAsSent() {
    val d = draft(refunds)
    val again = KiffClient.json.decodeFromString<AgentDraft>(KiffClient.json.encodeToString(AgentDraft.serializer(), d))
    assertEquals(d.lines, again.lines)
    assertEquals("door_1", again.lines!![2].door)
  }

  /**
   * KIFF serves a draft's lines by category as `category_lines` (since its draws moved into `cardlines`). Read under that name,
   * and only that name: a top-level `lines` is read as nothing, so the Cards' own lines are drawn. Fails when the reader keeps
   * the old name (plant: `@SerialName("lines")`), which since that change drew every draft's Cards in place of KIFF's groups.
   */
  @Test fun theLinesAreReadUnderKiffsNameCategoryLinesAndTheOldNameReadsNothing() {
    assertEquals(5, draft(refunds).lines?.size)
    val old = KiffClient.json.decodeFromString<AgentDraft>(
      """{"id":"d","status":"draft","version":"v1","cards":[{"lines":["Refund a payment"]}],"lines":$refunds}""",
    )
    assertNull(old.lines)
  }
}
