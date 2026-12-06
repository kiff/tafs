package bot.tafs.app.design

import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.input.pointer.pointerInput

import android.content.Context
import android.os.Build
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.HapticFeedbackConstants
import android.view.View

/**
 * The app's taps (docs/android-app.md, "Haptics"), the same rule as on iPhone and iPad: a light tap on every button press, a
 * success tick when an approval or a send goes through, a warning tick when something is refused or fails, and a step tick on a
 * selector's stops. All of it off when Haptics is off in Settings, on this phone.
 */
object Haptics {
  enum class Kind { Tap, Success, Warning, Step }

  private const val FILE = "tafs.display"
  private const val KEY = "haptics"

  /** Haptics in Settings, on this phone: on until turned off. */
  @Volatile var enabled: Boolean = true
    private set

  /** What makes the tap: the activity's window, set when it starts. A test puts its own here. */
  @Volatile var performer: ((Kind) -> Unit)? = null

  fun load(context: Context) {
    enabled = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).getBoolean(KEY, true)
  }

  fun set(context: Context, on: Boolean) {
    enabled = on
    context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putBoolean(KEY, on).apply()
  }

  /** For tests: the switch without a phone's storage. */
  internal fun setEnabledForTest(on: Boolean) { enabled = on }

  fun tap() = fire(Kind.Tap)
  fun success() = fire(Kind.Success)
  fun warning() = fire(Kind.Warning)
  fun step() = fire(Kind.Step)

  private fun fire(kind: Kind) {
    if (!enabled) return
    runCatching { performer?.invoke(kind) }
  }

  /** Whether the phone already said once that it played no feedback: said in the diagnostics once per launch. */
  @Volatile private var saidNone = false

  /** [kind] as a predefined effect marked as touch, on Android 13+: true when the phone has a vibrator and it was asked. */
  private fun touchEffect(context: Context, kind: Kind): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return false
    val vibrator: Vibrator = context.getSystemService(VibratorManager::class.java)?.defaultVibrator ?: return false
    if (!vibrator.hasVibrator()) return false
    val effect = VibrationEffect.createPredefined(
      when (kind) {
        Kind.Tap, Kind.Step -> VibrationEffect.EFFECT_TICK
        Kind.Success -> VibrationEffect.EFFECT_CLICK
        Kind.Warning -> VibrationEffect.EFFECT_DOUBLE_CLICK
      },
    )
    return runCatching { vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH)); true }.getOrDefault(false)
  }

  /**
   * Each kind on Android 13+ as a predefined effect marked as touch (`USAGE_TOUCH`), so the phone's own touch intensity
   * decides, and off there is still off (some phones keep the standard touch feedback switch off and use their own slider:
   * ColorOS); before 13, or with no vibrator, the platform's own feedback on [view] (Android 11+: confirm and reject exist). Nothing played at all is said once in the diagnostics, so a "nothing vibrates" report can be told
   * apart from a tap the app never asked for.
   */
  fun on(view: View): (Kind) -> Unit = { kind ->
    view.post {
      // Android 13+: the touch effect first. performHapticFeedback can't be trusted there: Android 15 answers true once the
      // window manager has the request, even when the phone's standard switch drops it (the owner's ColorOS phone played
      // nothing on 1.27.2). The phone's touch intensity decides the effect, so off there is still off.
      val played = touchEffect(view.context, kind) || view.performHapticFeedback(
        when (kind) {
          Kind.Tap -> HapticFeedbackConstants.VIRTUAL_KEY
          Kind.Success -> HapticFeedbackConstants.CONFIRM
          Kind.Warning -> HapticFeedbackConstants.REJECT
          Kind.Step -> HapticFeedbackConstants.CLOCK_TICK
        },
      )
      if (!played && !saidNone) {
        saidNone = true
        // The only log Coach and a tester can read (docs/drive.md, diagnostics). false also comes from a view not attached
        // yet, or one with feedback off, so the line names both.
        bot.tafs.app.drive.DriveDiagnostics.error("haptics: no feedback played (view or phone setting, ${kind.name})")
      }
    }
  }
}

/**
 * A tappable that plays the touch effect, as the app's buttons do (`Haptics.tap`). TalkBack hears it as a button unless the caller
 * says it's something else (a tab, one of a few choices), so no tappable is left without a role.
 */
fun androidx.compose.ui.Modifier.tapping(
  enabled: Boolean = true,
  onClickLabel: String? = null,
  role: androidx.compose.ui.semantics.Role? = androidx.compose.ui.semantics.Role.Button,
  onClick: () -> Unit,
): androidx.compose.ui.Modifier =
  this.then(androidx.compose.ui.Modifier.clickable(enabled = enabled, onClickLabel = onClickLabel, role = role) { Haptics.tap(); onClick() })

/**
 * A tappable for a row that asks first (a confirm follows, never an act at once): its tap counts even when it lands while the list
 * under it is still settling after a fling. Compose, like UIKit, spends that tap stopping the scroll: the list consumes the down
 * before the row sees it, so a clickable drops it, and scrolling down to the row then tapping it did nothing until a second tap. Here the row is
 * [tapping] as any other (focus, Enter and D-pad, TalkBack, its ripple), and only a down that arrives consumed is taken as well:
 * at rest the clickable takes the tap, during a fling this does, never both. A press that moves past the touch slop is a scroll,
 * and a lift outside the row is nothing. A tap meant to stop the scroll costs a Cancel here, never an act.
 */
fun androidx.compose.ui.Modifier.tappingWhileSettling(onClick: () -> Unit): androidx.compose.ui.Modifier =
  this
    .then(androidx.compose.ui.Modifier.pointerInput(onClick) {
      awaitEachGesture {
        // The Initial pass, consumed or not: the scrolling list above takes the down to stop its fling before the row sees it.
        val down = awaitFirstDown(requireUnconsumed = false, pass = androidx.compose.ui.input.pointer.PointerEventPass.Initial)
        // Unconsumed, the list was at rest: the clickable takes this tap itself.
        if (!down.isConsumed) return@awaitEachGesture
        while (true) {
          val change = awaitPointerEvent(androidx.compose.ui.input.pointer.PointerEventPass.Initial).changes.firstOrNull { it.id == down.id } ?: return@awaitEachGesture
          if ((change.position - down.position).getDistance() > viewConfiguration.touchSlop) return@awaitEachGesture
          if (!change.pressed) {
            if (change.position.x in 0f..size.width.toFloat() && change.position.y in 0f..size.height.toFloat()) { Haptics.tap(); onClick() }
            return@awaitEachGesture
          }
        }
      }
    })
    .tapping(onClick = onClick)
