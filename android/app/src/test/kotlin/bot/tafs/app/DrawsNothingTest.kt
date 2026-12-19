package bot.tafs.app

import bot.tafs.app.kiff.KiffMapping
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Table B row B2i: the characters tafs cloud's own check counts as drawing nothing (its `HIDDEN`) are no words on the phone too,
 * and they count only for whether words show: inside real words they're drawn as sent (B1h).
 */
class DrawsNothingTest {
  /** Each code point B2i names, written as escapes (no raw invisible character in a source file). */
  private val b2i = listOf(
    0x34F, 0x600, 0x605, 0x61C, 0x6DD, 0x70F, 0x890, 0x891, 0x8E2, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x180B, 0x180D, 0x180F,
    0x2800, 0x3164, 0xFE00, 0xFE0F, 0xFFA0, 0xFFF9, 0xFFFB, 0x110BD, 0x110CD, 0x13430, 0x1343F, 0x1BCA0, 0x1BCA3, 0x1D173, 0x1D17A,
  )

  private fun text(vararg cps: Int) = buildString { cps.forEach { appendCodePoint(it) } }

  @Test fun eachB2iCharacterAloneOrWithSpacesIsNoWords() {
    for (c in b2i) {
      assertTrue("U+%04X".format(c), KiffMapping.drawsNothing(c))
      assertFalse("U+%04X".format(c), KiffMapping.shows(text(c)))
      assertFalse("U+%04X with spaces".format(c), KiffMapping.shows(" " + text(c) + " "))
    }
    assertFalse("all of them together", KiffMapping.shows(text(*b2i.toIntArray())))
  }

  @Test fun theOlderSetStillCountsAndRealWordsStillShow() {
    assertFalse(KiffMapping.shows(text(0x200B, 0x2060, 0xFEFF)))
    assertTrue(KiffMapping.shows("Refund"))
    assertTrue(KiffMapping.shows(text(0x3164) + "a"))
  }

  @Test fun aCardLineOfOnlyB2iCharactersIsNoLine() {
    // KIFF's lines as every signing screen reads them (shownLines): a line of only U+3164 or U+2800 is dropped, so a Card worded
    // only by such lines has no words and is never drawn blank to sign. Fails when shownLines counts the older set alone.
    val heart = text(0x2764, 0xFE0F)
    assertEquals(listOf("Refund", heart), KiffMapping.shownLines(listOf(text(0x3164), "Refund", " " + text(0x2800, 0xFE0F) + " ", heart)))
    assertEquals(emptyList<String>(), KiffMapping.shownLines(b2i.map { text(it) }))
  }

  @Test fun insideRealWordsTheyAreDrawnAsSent() {
    // An emoji with its variation selector (U+2764 U+FE0F) shows, and the selector is kept: B2i counts only for whether words show.
    val heart = text(0x2764, 0xFE0F)
    assertTrue(KiffMapping.shows(heart))
    assertEquals(heart, KiffMapping.visible(heart))
  }
}
