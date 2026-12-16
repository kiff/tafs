package bot.tafs.app

import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.KiffClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** A draft's lines, as KIFF serves them (design/card-lines.md): read all or nothing, drawn in their groups, labelled by category id. */
class CardLinesTest {
  private fun draft(lines: String) = KiffClient.json.decodeFromString<AgentDraft>(
    """{"id":"d","status":"draft","version":"v1","cards":[{"lines":["Refund a payment: up to €204 each"]}],"lines":$lines}""",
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
    // What the owner reads, folded: the served lines, never the Cards' own once there are lines.
    assertEquals(5, d.readLines.size)
    assertEquals("Can't delete anything or write to anyone else", d.readLines[0])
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
}
