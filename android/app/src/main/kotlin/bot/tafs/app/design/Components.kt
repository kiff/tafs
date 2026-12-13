package bot.tafs.app.design

import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.text.BasicText
import bot.tafs.app.model.Words
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.painterResource
import androidx.compose.foundation.Image
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import bot.tafs.app.R
import bot.tafs.app.model.Taf
import bot.tafs.app.model.TafState

/** The tafs mascot. */
@Composable
fun Mascot(size: Dp = 40.dp, modifier: Modifier = Modifier) {
  Image(painterResource(R.drawable.mascot), contentDescription = null, modifier = modifier.size(size))
}

@Composable
fun TafAvatar(taf: Taf, size: Dp = 40.dp) {
  Box(
    Modifier.size(size),
    contentAlignment = Alignment.Center,
  ) {
    Box(Modifier.size(size).clip(RoundedCornerShape(size * 0.3f)).background(Theme.tafColor(taf.colorIndex)), contentAlignment = Alignment.Center) {
      Text(taf.initial, style = scaled((size.value * 0.5f).toInt(), FontWeight.Bold, Color.White, display = true))
    }
    AvatarDoorRim(taf.avatarRim, Theme.tafColor(taf.colorIndex), Modifier.size(size))
  }
}

/** Test tag on [TafFace]: this prefix and the face's key (`taf-face-working`), so a test can tell a row draws the mascot. */
const val TAF_FACE = "taf-face-"

/**
 * A taf in a list (Home's rows): the mascot's still for its state ([mascotFace]), bare and filling its frame, as the validated
 * "Home, ten tafs" frame draws it: no tile, panel or line behind it, on every app. Its doors' rim, drawn only while a door is
 * open, goes around it as it goes around [TafAvatar]. Never moving: in a list nothing moves.
 */
@Composable
fun TafFace(taf: Taf, size: Dp = 40.dp) {
  val face = mascotFace(taf.state)
  Box(Modifier.size(size).testTag(TAF_FACE + face.key), contentAlignment = Alignment.Center) {
    Mascot(face, frame = size, face = size, motion = MascotMotion.still)
    AvatarDoorRim(taf.avatarRim, Theme.tafColor(taf.colorIndex), Modifier.size(size))
  }
}

@Composable
fun StateChip(state: TafState, onClick: (() -> Unit)? = null) {
  val color = when (state) {
    TafState.working -> Theme.ok
    TafState.waiting -> Theme.amber
    TafState.revoked, TafState.halted -> Theme.no
    TafState.idle, TafState.paused -> Theme.soft
  }
  Text(
    state.label,
    style = scaled(12, FontWeight.Medium, color),
    modifier = Modifier
      .clip(CircleShape)
      .then(if (onClick != null) Modifier.tapping(onClickLabel = Words.Home.openHalt, onClick = onClick) else Modifier)
      .background(color.copy(alpha = 0.15f))
      .padding(horizontal = 8.dp, vertical = 4.dp),
  )
}

@Composable
fun Meter(fraction: Double, color: Color = Theme.ok) {
  val f = fraction.coerceIn(0.0, 1.0).toFloat()
  Box(
    Modifier
      .fillMaxWidth()
      .height(5.dp)
      .clip(CircleShape)
      .background(Theme.ink.copy(alpha = 0.1f)),
  ) {
    Box(Modifier.fillMaxWidth(f).height(5.dp).clip(CircleShape).background(color))
  }
}

@Composable
fun Eyebrow(text: String, color: Color = Theme.dim) {
  Text(eyebrowCase(text, androidx.compose.ui.platform.LocalConfiguration.current.locales[0]), style = eyebrowStyle(text, color))
}

/**
 * An eyebrow's capitals in the app's own language ([locale], the one its words come from): Turkish and Azerbaijani take the
 * dotted İ ("KİM", never "KIM"). Georgian stays as written: its text isn't set in Mtavruli capitals.
 */
fun eyebrowCase(text: String, locale: java.util.Locale?): String =
  if (locale?.language == "ka") text else text.uppercase(locale ?: java.util.Locale.ROOT)

/**
 * A section's small heading: monospaced and tracked, except in Korean, Japanese, Chinese, Arabic and the scripts whose letters
 * join or stack (Devanagari, Bengali, Thai, Lao, Khmer), whose words the monospaced face's wide spaces and the tracking pull apart
 * ("내   TAFS"; the Korean preview), and whose joined letters or stacked marks tracking cuts apart. Those keep the plain face,
 * untracked, as on iOS.
 */
fun eyebrowStyle(text: String, color: Color = Theme.dim): TextStyle =
  if (ideographic(text)) scaled(12, color = color) else scaled(12, color = color, mono = true, tracking = 0.7.sp)

/**
 * Whether a line is written in Hangul, kana, Han or Arabic script, or one whose letters join or stack (Devanagari for Hindi and
 * Nepali, Bengali, Thai, Lao, Khmer), which a monospaced face and letter-spacing only pull apart: Arabic's letters join and
 * Devanagari's and Bengali's share a headstroke, so spacing them breaks the word, and Thai, Lao and Khmer stack their marks over
 * and under a letter (iOS's `Eyebrow.ideographic`).
 */
fun ideographic(text: String): Boolean = text.codePoints().anyMatch { c ->
  c in 0x1100..0x11FF || c in 0x3040..0x30FF || c in 0x3130..0x318F || c in 0x3400..0x4DBF || c in 0x4E00..0x9FFF || c in 0xAC00..0xD7AF ||
    c in 0x0600..0x06FF || c in 0x0750..0x077F || c in 0x08A0..0x08FF || c in 0xFB50..0xFDFF || c in 0xFE70..0xFEFF ||
    c in 0x0900..0x097F || c in 0x0980..0x09FF || c in 0x0E00..0x0E7F || c in 0x0E80..0x0EFF || c in 0x1780..0x17FF || c in 0x19E0..0x19FF
}

/** The screen title: iOS's 34pt rounded bold. */
@Composable
fun ScreenTitle(text: String) {
  Text(text, style = scaled(34, FontWeight.Bold, Theme.ink, display = true))
}

/** How many lines a main button's words may take before they're cut. */
internal const val PRIMARY_BUTTON_LINES = 2

/** The main button: the brand's sweep, white text; a neutral fill while it can't be pressed. */
@Composable
fun PrimaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
  val shape = RoundedCornerShape(16.dp)
  Box(
    modifier
      .fillMaxWidth()
      .heightIn(min = 54.dp)
      .clip(shape)
      .then(if (enabled) Modifier.brandBackground() else Modifier.background(Theme.dim.copy(alpha = 0.22f)))
      // Every button press taps, once, here: each new button gets it (docs/android-app.md, "Haptics").
      .clickable(enabled = enabled, role = androidx.compose.ui.semantics.Role.Button) { Haptics.tap(); onClick() }
      .padding(horizontal = 14.dp, vertical = 8.dp),
    contentAlignment = Alignment.Center,
  ) {
    // Two lines before anything is cut: a long language's main action, as French's "Approuver une fois avec votre empreinte
    // digitale" on a 360 dp phone, reads whole rather than "…digit…" (PrimaryButtonTest).
    Text(
      text,
      style = scaled(16, FontWeight.SemiBold, if (enabled) Theme.onBrand else Theme.soft),
      maxLines = PRIMARY_BUTTON_LINES,
      overflow = TextOverflow.Ellipsis,
      textAlign = TextAlign.Center,
      // The button's whole width, centred: with more than one line and an ellipsis, the words are laid out that wide, so a
      // label measured narrower ("Send") would read as overflowing though nothing is cut.
      modifier = Modifier.fillMaxWidth(),
    )
  }
}

@Composable
fun OutlineButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, color: Color = Theme.ink, enabled: Boolean = true) {
  val shape = RoundedCornerShape(14.dp)
  Box(
    modifier
      .heightIn(min = 48.dp)
      .clip(shape)
      .border(BorderStroke(1.dp, color.copy(alpha = if (enabled) 0.4f else 0.16f)), shape)
      .clickable(enabled = enabled, role = androidx.compose.ui.semantics.Role.Button) { Haptics.tap(); onClick() }
      .padding(horizontal = 8.dp),
    contentAlignment = Alignment.Center,
  ) {
    Text(
      text,
      style = scaled(15, FontWeight.Medium, if (enabled) color else color.copy(alpha = 0.4f)),
      textAlign = TextAlign.Center,
    )
  }
}

@Composable
fun Panel(
  modifier: Modifier = Modifier,
  stroke: Color = Theme.line,
  content: @Composable ColumnScope.() -> Unit,
) {
  val shape = RoundedCornerShape(18.dp)
  Column(
    modifier
      .fillMaxWidth()
      .clip(shape)
      .background(Theme.panel)
      .border(BorderStroke(1.dp, stroke), shape)
      .padding(12.dp),
    verticalArrangement = Arrangement.spacedBy(8.dp),
    content = content,
  )
}

/** A segmented control: the options in a grey track, the chosen one a white pill, as iOS's picker. */
@Composable
fun <T> Segmented(options: List<T>, selected: T, label: (T) -> String, onSelect: (T) -> Unit) {
  Row(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp)).background(Theme.ink.copy(alpha = 0.07f)).padding(2.dp),
    horizontalArrangement = Arrangement.spacedBy(2.dp),
  ) {
    options.forEach { option ->
      val on = option == selected
      Box(
        Modifier
          .weight(1f)
          .heightIn(min = 32.dp)
          .clip(RoundedCornerShape(7.dp))
          .background(if (on) Theme.panel else Color.Transparent)
          // TalkBack hears each as a tab, the chosen one selected ("Chat, tab, selected").
          .selectable(selected = on, role = androidx.compose.ui.semantics.Role.Tab) { if (!on) Haptics.tap(); onSelect(option) },
        contentAlignment = Alignment.Center,
      ) {
        // One line, whatever the language: a long label ("Configuración") shrinks to fit its segment rather than wrap.
        val style = scaled(13, if (on) FontWeight.SemiBold else FontWeight.Medium, Theme.ink)
        BasicText(
          label(option),
          Modifier.padding(horizontal = 4.dp),
          style = style,
          maxLines = 1,
          softWrap = false,
          autoSize = TextAutoSize.StepBased(minFontSize = 8.sp, maxFontSize = style.fontSize, stepSize = 0.5.sp),
        )
      }
    }
  }
}

/** A small filled dot, as the Record's status marks. */
@Composable
fun Dot(color: Color, size: Dp = 9.dp, modifier: Modifier = Modifier) {
  Box(modifier.size(size).clip(CircleShape).background(color))
}
