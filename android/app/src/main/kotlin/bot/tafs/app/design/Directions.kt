package bot.tafs.app.design

/**
 * Where something drawn by hand, or moved by a drag, goes in either direction (docs/android-app.md, "Right to left"). Compose
 * mirrors a layout itself, but not a `drawBehind`'s coordinates, a slide's pixels or a drag's delta: those are always measured
 * from the left. These turn "the start" and "the end" into pixels, so a right-to-left screen gets the mirror of a left-to-right one.
 */
object Directions {
  /** Where a bar [bar] wide starts, to sit on the start edge of something [width] wide: the left, or the right in right to left. */
  fun startEdgeX(width: Float, bar: Float, rtl: Boolean): Float = if (rtl) width - bar else 0f

  /** A point [inset] in from the end edge of something [width] wide: from the right, or from the left in right to left. */
  fun fromEndX(width: Float, inset: Float, rtl: Boolean): Float = if (rtl) inset else width - inset

  /** A horizontal drag's pixels towards the end edge: rightwards left to right, leftwards right to left. */
  fun towardsEnd(dx: Float, rtl: Boolean): Float = if (rtl) -dx else dx

  /** Where something [width] wide starts off screen to slide in from the end edge, or ends to slide out by it. */
  fun offEndX(width: Int, rtl: Boolean): Int = if (rtl) -width else width

  /**
   * A disclosure's arrow before its line: down when open, else pointing along the line, towards its end. A text arrow isn't
   * mirrored by bidi, so a closed one is "▸" left to right and "◂" right to left, as the right-to-left languages' own words
   * write it (`coach.details_closed`).
   */
  fun disclosure(open: Boolean, rtl: Boolean): String = when {
    open -> "▾ "
    rtl -> "◂ "
    else -> "▸ "
  }

  /**
   * The chevron after a row or a line that opens something: it points towards the line's end, "›" left to right and "‹" right
   * to left, written plainly. After words on the same line it's drawn as written. Alone in its own text it would be laid out in
   * the screen's direction and drawn mirrored (177's "‹" on Home's rows showed as "›" on the owner's phone, 7 Dec), so a caret
   * that stands alone goes through [Caret], which lays it out left to right.
   *
   * Seen on the emulator (7 Dec, a probe of each form): a "‹" between left-to-right marks or in an isolate is drawn as "›" after
   * Arabic words, while a plain "‹" there is drawn as "‹". So no marks, only the plain glyph, and [Caret] for one alone.
   */
  fun forward(rtl: Boolean): String = if (rtl) "‹" else "›"

  /** The chevron back towards the line's start: "‹" left to right, "›" right to left. */
  fun back(rtl: Boolean): String = if (rtl) "›" else "‹"

  /**
   * A way back written as text ("‹ Brief"): it points left in every language, as the Back drawable does (`ic_back`), so going back
   * reads as sliding the page away to the left, right to left too (the owner's call, 7 Dec).
   */
  @Suppress("UNUSED_PARAMETER")
  fun goBack(rtl: Boolean): String = "‹"

  /**
   * An arrow from one thing to the next ("→ the new limit", "Settings → Accounts"): "→" left to right, "←" right to left, as the
   * right-to-left languages' own words write it. Arrows aren't mirrored characters, so each direction asks for its own.
   */
  fun arrow(rtl: Boolean): String = if (rtl) "←" else "→"
}

/** [Directions.disclosure] in this screen's direction. */
@androidx.compose.runtime.Composable
fun disclosure(open: Boolean): String =
  Directions.disclosure(open, androidx.compose.ui.platform.LocalLayoutDirection.current == androidx.compose.ui.unit.LayoutDirection.Rtl)

/** [Directions.forward] in this screen's direction. */
@androidx.compose.runtime.Composable
fun forward(): String =
  Directions.forward(androidx.compose.ui.platform.LocalLayoutDirection.current == androidx.compose.ui.unit.LayoutDirection.Rtl)

/** [Directions.goBack] in this screen's direction. */
@androidx.compose.runtime.Composable
fun goBack(): String =
  Directions.goBack(androidx.compose.ui.platform.LocalLayoutDirection.current == androidx.compose.ui.unit.LayoutDirection.Rtl)

/** [Directions.arrow] in this screen's direction. */
@androidx.compose.runtime.Composable
fun arrow(): String =
  Directions.arrow(androidx.compose.ui.platform.LocalLayoutDirection.current == androidx.compose.ui.unit.LayoutDirection.Rtl)

/**
 * A caret that stands alone in its own text ([forward], [back]): laid out left to right, so it's drawn as chosen. In the screen's
 * direction a lone "‹" right to left is drawn mirrored, as "›" (the owner's OPPO on 177, and the emulator, 7 Dec).
 */
@androidx.compose.runtime.Composable
fun Caret(glyph: String, style: androidx.compose.ui.text.TextStyle, modifier: androidx.compose.ui.Modifier = androidx.compose.ui.Modifier) =
  androidx.compose.material3.Text(glyph, modifier, style = style.copy(textDirection = androidx.compose.ui.text.style.TextDirection.Ltr))
