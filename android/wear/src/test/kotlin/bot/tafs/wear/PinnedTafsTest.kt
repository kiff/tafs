package bot.tafs.wear

import bot.tafs.watchlink.TafLine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Talk first on the watch (design/watch-talk-mockup, frames 0 to 0e): the pinned tafs, or the ones called lately. */
class PinnedTafsTest {
  private fun taf(id: String, halted: Boolean = false) = TafLine(tafId = id, name = "Taf $id", state = "Ready", halted = halted)

  @Test fun aPinIsAddedLastOnceAndAFifthIsRefused() {
    var l = emptyList<String>()
    for (id in listOf("a", "b", "a", "c", "d", "e")) l = PinnedTafs.pinning(l, id)
    assertEquals(listOf("a", "b", "c", "d"), l)
  }

  @Test fun aCallMovesItsTafToTheFrontAndKeepsTheLastTwo() {
    var l = emptyList<String>()
    for (id in listOf("a", "b", "c", "b")) l = PinnedTafs.calling(l, id)
    assertEquals(listOf("b", "c"), l)
  }

  @Test fun thePinnedComeFirstInTheirOrderAndAGoneOrHaltedOneIsNotDrawn() {
    val rows = PinnedTafs.rows(listOf("b", "gone", "h", "a"), listOf("c"), listOf(taf("a"), taf("b"), taf("c"), taf("h", halted = true)))
    assertEquals(listOf("b", "a"), rows.tafs.map { it.tafId })
    assertFalse(rows.lately)
  }

  @Test fun withNothingPinnedTheOnesCalledLatelyShowWithTheLineOnHowToPin() {
    val rows = PinnedTafs.rows(emptyList(), listOf("c", "a"), listOf(taf("a"), taf("c")))
    assertEquals(listOf("c", "a"), rows.tafs.map { it.tafId })
    assertTrue(rows.lately)
  }

  @Test fun withNothingPinnedAndNoCallYetThereIsNoTalkRow() {
    assertTrue(PinnedTafs.rows(emptyList(), emptyList(), listOf(taf("a"))).tafs.isEmpty())
  }
}
