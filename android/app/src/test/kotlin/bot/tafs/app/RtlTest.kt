package bot.tafs.app

import bot.tafs.app.design.Directions
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Right to left (docs/android-app.md): every drawable that points a way (a chevron, next, previous) mirrors itself, so it
 * points the way the reader reads, except Back (`ic_back`), which points left in every language (the owner's call, 7 Dec); and
 * no view draws a Material arrow that doesn't (`Icons.AutoMirrored` is the one that does). A `›` written as text is mirrored by
 * Unicode itself (Bidi_Mirrored): a caret alone in its own text goes through `Caret`, laid out left to right, so it shows as chosen.
 */
class RtlTest {
  private val res = File("src/main/res")
  private val sources = File("src/main/kotlin")

  @Test fun everyDirectionalDrawableMirrors() {
    val directional = res.walkTopDown().filter { it.isFile && it.extension == "xml" && it.parentFile.name.startsWith("drawable") &&
      Regex("(^|_)(left|right|back|forward|next|previous|prev)(_|$)", RegexOption.IGNORE_CASE).containsMatchIn(it.nameWithoutExtension) }.toList()
    assertTrue("the chevrons are found", directional.any { it.name == "ic_chevron_left.xml" } && directional.any { it.name == "ic_chevron_right.xml" })
    val fixed = directional.filter { "android:autoMirrored=\"true\"" !in it.readText() }.map { it.name }
    // Back points left in every language: going back slides the page away to the left, right to left too.
    assertEquals("only Back keeps its way in right to left", listOf("ic_back.xml"), fixed)
  }

  @Test fun whatIsDrawnOrDraggedByHandMirrors() {
    // A job's colour edge on the start side: the left, or the right of a 300-wide row in right to left.
    assertEquals(0f, Directions.startEdgeX(300f, 4f, rtl = false))
    assertEquals(296f, Directions.startEdgeX(300f, 4f, rtl = true))
    // The Card's ring at the top end corner.
    assertEquals(270f, Directions.fromEndX(300f, 30f, rtl = false))
    assertEquals(30f, Directions.fromEndX(300f, 30f, rtl = true))
    // Coach's panel, on the end edge: dragging its handle towards the start widens it, whichever way that is on screen.
    assertEquals(-12f, Directions.towardsEnd(-12f, rtl = false))
    assertEquals(-12f, Directions.towardsEnd(12f, rtl = true))
    // And it slides in from off the end edge: from the right, or from the left in right to left.
    assertEquals(800, Directions.offEndX(800, rtl = false))
    assertEquals(-800, Directions.offEndX(800, rtl = true))
  }

  /** A closed disclosure's text arrow points along the line, towards its end: bidi doesn't mirror "▸", so right to left is "◂". */
  @Test fun aClosedDisclosurePointsAlongTheLine() {
    assertEquals("▸ ", bot.tafs.app.design.Directions.disclosure(open = false, rtl = false))
    assertEquals("◂ ", bot.tafs.app.design.Directions.disclosure(open = false, rtl = true))
    assertEquals("▾ ", bot.tafs.app.design.Directions.disclosure(open = true, rtl = true))
    // No view writes the arrow itself any more: each goes through disclosure().
    val found = java.io.File("src/main/kotlin").walk().filter { it.extension == "kt" && it.name != "Directions.kt" }
      .filter { "\"▸ \"" in it.readText() }.map { it.name }.toList()
    assertTrue("Use disclosure() for these: $found", found.isEmpty())
  }

  /** A row's chevron points towards the line's end too: "›" left to right, "‹" right to left, and no view writes one itself. */
  @Test fun aChevronPointsTowardsTheLinesEnd() {
    assertEquals("›", bot.tafs.app.design.Directions.forward(rtl = false))
    assertEquals("‹", bot.tafs.app.design.Directions.forward(rtl = true))
    assertEquals("›", bot.tafs.app.design.Directions.back(rtl = true))
    assertEquals("‹", bot.tafs.app.design.Directions.back(rtl = false))
    // Any caret or arrow inside a string a view writes, wherever it sits in the string ("‹ Brief", "→ the new limit").
    val written = Regex(""""[^"
]*[›‹→←][^"
]*"""")
    val found = java.io.File("src/main/kotlin").walk().filter { it.extension == "kt" && it.name != "Directions.kt" }
      .flatMap { f -> f.readLines().mapIndexedNotNull { i, line -> if (!line.trimStart().startsWith("*") && !line.trimStart().startsWith("/") && written.containsMatchIn(line)) "${f.name}:${i + 1}" else null } }
      .toList()
    assertTrue("Use forward(), goBack(), arrow() or Directions for these: $found", found.isEmpty())
    // A way back points left in every language; an arrow to the next thing points the way the line reads.
    assertEquals("‹", bot.tafs.app.design.Directions.goBack(rtl = false))
    assertEquals("‹", bot.tafs.app.design.Directions.goBack(rtl = true))
    assertEquals("→", bot.tafs.app.design.Directions.arrow(rtl = false))
    assertEquals("←", bot.tafs.app.design.Directions.arrow(rtl = true))
  }

  /**
   * The words' own carets in a right-to-left language all point left, set apart: a breadcrumb's "›", a way back's "‹ Back" (the
   * owner's call, 7 Dec), and a translator's own "‹" (Urdu's view-only line). Left to right they stay as written.
   */
  @Test fun theWordsChevronsPointTowardsTheLinesEndInARightToLeftLanguage() {
    assertEquals("3 tafs ‹", bot.tafs.app.model.Res.chevrons("3 tafs ›", "ar"))
    assertEquals("الحساب ‹ الأجهزة", bot.tafs.app.model.Res.chevrons("الحساب › الأجهزة", "ar"))
    assertEquals("‹", bot.tafs.app.model.Res.chevrons("‹", "he"))
    assertEquals("‹ رجوع", bot.tafs.app.model.Res.chevrons("‹ رجوع", "ar"))
    assertEquals("اکاؤنٹ ‹ آلات", bot.tafs.app.model.Res.chevrons("اکاؤنٹ ‹ آلات", "ur"))
    assertEquals("‹ Back", bot.tafs.app.model.Res.chevrons("‹ Back", "en"))
    assertEquals("Account › Devices", bot.tafs.app.model.Res.chevrons("Account › Devices", "en"))
    assertEquals("no chevron", bot.tafs.app.model.Res.chevrons("no chevron", "ur"))
  }

  /**
   * The 177 chevrons on the owner's OPPO: a "‹" alone in its own text, laid out in the screen's direction, was drawn mirrored as
   * "›" (Home's rows). Every caret that stands alone goes through `Caret`, which lays it out left to right; none is a bare Text.
   */
  @Test fun aCaretAloneInItsTextIsLaidOutLeftToRight() {
    val bare = Regex("""\bText\(\s*(forward\(\)|bot\.tafs\.app\.design\.forward\(\)|bot\.tafs\.app\.design\.Directions\.(forward|back)\(|Directions\.(forward|back)\()""")
    val found = java.io.File("src/main/kotlin").walk().filter { it.extension == "kt" }
      .flatMap { f -> f.readLines().mapIndexedNotNull { i, line -> if (bare.containsMatchIn(line)) "${f.name}:${i + 1}" else null } }
      .toList()
    assertTrue("A lone caret goes through Caret: $found", found.isEmpty())
    val caret = java.io.File("src/main/kotlin/bot/tafs/app/design/Directions.kt").readText()
    assertTrue("Caret lays it out left to right", Regex("""fun Caret\([^\n]*\n[^\n]*TextDirection\.Ltr""").containsMatchIn(caret))
  }

  /** A slide's or a drag's pixels don't mirror, so each goes through [Directions]: a bare `{ it }` slides in from the right always. */

  @Test fun noSlideOrDragFixedToTheRight() {
    val fixed = Regex("""slide(In|Out)Horizontally(\([^)]*\))?\s*\{\s*(it|-it)\s*\}|\{\s*_,\s*amount\s*->\s*drag\s*\+=\s*amount\s*\}""")
    val found = sources.walkTopDown().filter { it.isFile && it.extension == "kt" }.flatMap { f ->
      f.readLines().mapIndexedNotNull { i, line -> if (fixed.containsMatchIn(line)) "${f.name}:${i + 1}" else null }
    }.toList()
    assertTrue("Use Directions.offEndX / towardsEnd for these: $found", found.isEmpty())
  }

  @Test fun noFixedMaterialArrow() {
    val arrow = Regex("""Icons\.(Filled|Outlined|Rounded|Sharp|TwoTone|Default)\.(KeyboardArrow(Left|Right)|Arrow(Back|Forward)(Ios)?|Chevron(Left|Right)|Navigate(Next|Before)|Send|Reply|Undo|Redo|Logout|Login|OpenInNew|List)\b""")
    val found = sources.walkTopDown().filter { it.isFile && it.extension == "kt" }.flatMap { f ->
      f.readLines().mapIndexedNotNull { i, line -> if (arrow.containsMatchIn(line)) "${f.name}:${i + 1}" else null }
    }.toList()
    assertTrue("Use Icons.AutoMirrored for these: $found", found.isEmpty())
  }
}
