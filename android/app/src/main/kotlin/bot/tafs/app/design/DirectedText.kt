package bot.tafs.app.design

import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.ParagraphStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.TextUnit
import bot.tafs.app.push.directed

/**
 * The app's Text: Material's, with the one right-to-left rule and its side applied where the line is drawn
 * (contracts/flows/rtl-lines.json), and not one character of the line changed, so what's selected and copied is what was sent.
 *  - **Direction, paragraph by paragraph:** on a right-to-left screen a paragraph holding a character of bidi class R or AL reads
 *    right to left ("Card واحدة", "taf بانتظارك"), and one with none is read as written ("Refunds!"), by the same yes or no as a
 *    notification's U+200F ([directed]). On a left-to-right screen each paragraph keeps its own letters' direction.
 *  - **Side:** a line laid out at its start sits on the screen's side, every paragraph of it, whichever way each reads (the flow's
 *    `align`). A centred or justified line is the caller's own; an end-aligned one sits at the screen's end.
 * Every screen imports this one, not Material's. Notifications, which the system draws, keep the U+200F itself ([directed]).
 */
@Composable
fun Text(
  text: String,
  modifier: Modifier = Modifier,
  color: Color = Color.Unspecified,
  fontSize: TextUnit = TextUnit.Unspecified,
  fontStyle: FontStyle? = null,
  fontWeight: FontWeight? = null,
  fontFamily: FontFamily? = null,
  letterSpacing: TextUnit = TextUnit.Unspecified,
  textDecoration: TextDecoration? = null,
  textAlign: TextAlign? = null,
  lineHeight: TextUnit = TextUnit.Unspecified,
  overflow: TextOverflow = TextOverflow.Clip,
  softWrap: Boolean = true,
  maxLines: Int = Int.MAX_VALUE,
  minLines: Int = 1,
  onTextLayout: ((TextLayoutResult) -> Unit)? = null,
  style: TextStyle = androidx.compose.material3.LocalTextStyle.current,
) {
  val screen = LocalLayoutDirection.current
  val align = textAlign ?: style.textAlign
  val drawn = remember(text, screen, align) { directed(AnnotatedString(text), screen, align) }
  androidx.compose.material3.Text(
    text = drawn, modifier = modifier, color = color, fontSize = fontSize, fontStyle = fontStyle, fontWeight = fontWeight,
    fontFamily = fontFamily, letterSpacing = letterSpacing, textDecoration = textDecoration, textAlign = textAlign,
    lineHeight = lineHeight, overflow = overflow, softWrap = softWrap, maxLines = maxLines, minLines = minLines,
    onTextLayout = onTextLayout ?: {}, style = style,
  )
}

/** The same, for styled text: its spans stay as they are, and each paragraph gets its direction and side. */
@Composable
fun Text(
  text: AnnotatedString,
  modifier: Modifier = Modifier,
  color: Color = Color.Unspecified,
  fontSize: TextUnit = TextUnit.Unspecified,
  fontStyle: FontStyle? = null,
  fontWeight: FontWeight? = null,
  fontFamily: FontFamily? = null,
  letterSpacing: TextUnit = TextUnit.Unspecified,
  textDecoration: TextDecoration? = null,
  textAlign: TextAlign? = null,
  lineHeight: TextUnit = TextUnit.Unspecified,
  overflow: TextOverflow = TextOverflow.Clip,
  softWrap: Boolean = true,
  maxLines: Int = Int.MAX_VALUE,
  minLines: Int = 1,
  inlineContent: Map<String, InlineTextContent> = mapOf(),
  onTextLayout: (TextLayoutResult) -> Unit = {},
  style: TextStyle = androidx.compose.material3.LocalTextStyle.current,
) {
  val screen = LocalLayoutDirection.current
  val align = textAlign ?: style.textAlign
  val drawn = remember(text, screen, align) { directed(text, screen, align) }
  androidx.compose.material3.Text(
    text = drawn, modifier = modifier, color = color, fontSize = fontSize, fontStyle = fontStyle, fontWeight = fontWeight,
    fontFamily = fontFamily, letterSpacing = letterSpacing, textDecoration = textDecoration, textAlign = textAlign,
    lineHeight = lineHeight, overflow = overflow, softWrap = softWrap, maxLines = maxLines, minLines = minLines,
    inlineContent = inlineContent, onTextLayout = onTextLayout, style = style,
  )
}

/**
 * [text] with a [ParagraphStyle] over each paragraph (split at bidi class B, as the flow counts them): its direction by the one
 * rule on a [screen] that reads right to left, and the screen's side for a line laid out at its start or end ([align]). The
 * characters, and any span, link or annotation, are left exactly as they are. Text that already sets its own paragraph styles is
 * left to them.
 */
fun directed(text: AnnotatedString, screen: LayoutDirection, align: TextAlign): AnnotatedString {
  if (text.isEmpty() || text.paragraphStyles.isNotEmpty()) return text
  val rtlScreen = screen == LayoutDirection.Rtl
  val side = when (align) {
    TextAlign.Center, TextAlign.Justify, TextAlign.Left, TextAlign.Right -> TextAlign.Unspecified
    TextAlign.End -> if (rtlScreen) TextAlign.Left else TextAlign.Right
    else -> if (rtlScreen) TextAlign.Right else TextAlign.Left
  }
  val plain = text.text
  val styles = mutableListOf<AnnotatedString.Range<ParagraphStyle>>()
  // The yes or no is the notifications' own ([directed] opens a paragraph with U+200F exactly when the rule marks it), asked of
  // the paragraph in a right-to-left language; nothing else decides it.
  val language = if (rtlScreen) "ar" else "en"
  fun paragraph(start: Int, end: Int, body: String) {
    val direction = if (!rtlScreen) TextDirection.Content
    else if (directed(body, language).startsWith(RIGHT_TO_LEFT_MARK)) TextDirection.Rtl else TextDirection.Ltr
    styles += AnnotatedString.Range(ParagraphStyle(textAlign = side, textDirection = direction), start, end)
  }
  var start = 0
  var i = 0
  while (i < plain.length) {
    val cp = plain.codePointAt(i)
    val n = Character.charCount(cp)
    if (Character.getDirectionality(cp) == Character.DIRECTIONALITY_PARAGRAPH_SEPARATOR) {
      paragraph(start, i + n, plain.substring(start, i))
      start = i + n
    }
    i += n
  }
  if (start < plain.length) paragraph(start, plain.length, plain.substring(start))
  // The input stays whole (its spans, links, string and other annotations) and only the paragraph styles are added: a rebuilt
  // string would keep spans alone, and a link in an answer, the welcome's Terms or sign-in would no longer open.
  return AnnotatedString.Builder(text).apply { styles.forEach { addStyle(it.item, it.start, it.end) } }.toAnnotatedString()
}

/** U+200F, as [directed] opens a marked paragraph with it, written as its code so no raw direction character sits in the source. */
private val RIGHT_TO_LEFT_MARK = String(Character.toChars(0x200F))
