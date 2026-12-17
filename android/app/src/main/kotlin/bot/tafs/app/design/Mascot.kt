package bot.tafs.app.design

import android.provider.Settings
import androidx.annotation.DrawableRes
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import bot.tafs.app.R
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sin

/** The mascot's states, each its own still (docs/brand/mascot/): what a taf is doing, or the call. */
enum class MascotState(val key: String, @DrawableRes val still: Int) {
  Idle("idle", R.drawable.mascot_idle),
  Calling("calling", R.drawable.mascot_calling),
  Working("working", R.drawable.mascot_working),
  NeedsYou("needs_you", R.drawable.mascot_needs_you),
  Success("success", R.drawable.mascot_success),
}

/**
 * How the app moves the mascot, as tafs cloud serves it on Home (`look.mascot_motion`, docs/api.md): `simple` or `rich`, each
 * the body's own motion ([MascotBody], `vectors/mascot-motion.json` `body.drawn_under`), or `still`. Anything else, or nothing,
 * is `simple`, so a value added later never breaks this build.
 */
enum class MascotMotion {
  simple, rich, still;

  /** What's drawn: `still` when the device's animations are off; otherwise `rich` moves as `simple` does, the body's own motion. */
  fun shown(reduceMotion: Boolean): MascotMotion = if (reduceMotion || this == still) still else simple

  companion object {
    fun of(served: String?): MascotMotion = entries.firstOrNull { it.name == served?.trim()?.lowercase() } ?: simple
  }
}

/**
 * A taf's face, from its state as tafs cloud names it: Working while it runs, Needs you while it waits, else Idle. Home's rows
 * draw it; Talk is always the Calling still (`TalkButton`).
 */
fun mascotFace(state: bot.tafs.app.model.TafState?): MascotState = when (state) {
  bot.tafs.app.model.TafState.working -> MascotState.Working
  bot.tafs.app.model.TafState.waiting -> MascotState.NeedsYou
  else -> MascotState.Idle
}

/** How the mascots on screen move, as tafs cloud last said on Home (`look.mascot_motion`); `simple` until it's read. */
val LocalMascotMotion = androidx.compose.runtime.compositionLocalOf { MascotMotion.simple }

/**
 * The state's own effects and the drawn sizes, the values every app shares, as `vectors/mascot-motion.json` says them
 * (MascotMotionTest reads the file and checks each). The body's own motion is [MascotBody]'s.
 */
object MascotTiming {
  const val RING_FROM = 0.9f
  const val RING_TO = 1.25f
  const val RING_OPACITY = 0.55f
  const val RING_PERIOD_MS = 1600
  const val RINGS = 2
  const val RING_STAGGER_MS = 800
  val RING_COLOR = Color(0xFF41E0FF)
  /** A ring at scale 1 is the drawn mascot's width d across; its stroke is max(1, d / 60). */
  const val RING_BASE_OF_D = 1f
  const val RING_STROKE_DIVISOR = 60f
  const val RING_MIN_STROKE = 1f
  const val DOTS = 6
  const val DOTS_TURN_MS = 2400
  const val DOTS_RADIUS = 0.52f
  const val DOT_MIN = 2f
  val DOT_COLOR = Color(0xFF45D98C)
  const val GLOW_FROM = 0.25f
  const val GLOW_TO = 0.5f
  const val GLOW_PERIOD_MS = 3000
  val GLOW_COLOR = Color(0xFFFFB347)
  /** The glow is 1.1 × d across, a radial gradient (never a blur): solid to 0.55 of its radius, then clear at the edge. */
  const val GLOW_DIAMETER_OF_D = 1.1f
  const val GLOW_SOLID_TO_RADIUS = 0.55f

  /** The drawn face in each frame: 46 in the 56 button, 200 in the 220 call. Every size below is by the drawn face. */
  const val BUTTON_FRAME = 56f
  const val BUTTON_FACE = 46f
  const val CALL_FRAME = 220f
  const val CALL_FACE = 200f


  /** A dot's size: 6 at the call's face, in proportion, never under 2. */
  fun dotPx(drawn: Float): Float = max(DOT_MIN, 6f * drawn / CALL_FACE)
}

/**
 * Whether the device's animations are off (Settings › Accessibility › Remove animations): the mascot is then always its still.
 * Followed live, so turning them off stills a mascot already moving.
 */
@Composable
fun reducedMotion(): Boolean {
  val context = LocalContext.current
  fun read() = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
  var off by remember(context) { mutableStateOf(read()) }
  DisposableEffect(context) {
    val observer = object : android.database.ContentObserver(android.os.Handler(android.os.Looper.getMainLooper())) {
      override fun onChange(selfChange: Boolean) { off = read() }
    }
    context.contentResolver.registerContentObserver(Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE), false, observer)
    onDispose { context.contentResolver.unregisterContentObserver(observer) }
  }
  return off
}

/**
 * One mascot in a state, [frame] wide with its face [face] wide, moved as [motion] says. Under `simple` it draws the state's body
 * still and moves it by [MascotBody.pose] every frame the screen draws, about the body's pivot (`vectors/mascot-motion.json`
 * `body`). It moves only while it's composed and the app is resumed (off screen, in the background or locked it stops), and each
 * stop puts it back at rest. Idle breathes three times after a change, then rests on its still; Success jumps once, only on a
 * change to it, never on appear and never again on a return to the app; then each shows the state's full still, as the iPhone
 * and Linux do. Calling, Working and Needs you move while the state lasts. Under `still` (or with the device's animations off) it's
 * the state's full still, unmoved. The taf list, notifications and
 * widgets draw it with `MascotMotion.still`, so at most one moves at a time. Decorative: screen readers skip it. With [effects]
 * off it draws the moving body alone, never the state's rings, dots or glow (Talk's button).
 */
@Composable
fun Mascot(state: MascotState, modifier: Modifier = Modifier, frame: Dp = MascotTiming.BUTTON_FRAME.dp, face: Dp = MascotTiming.BUTTON_FACE.dp, motion: MascotMotion = MascotMotion.simple, effects: Boolean = true) {
  val shown = motion.shown(reducedMotion())
  val lifecycle = LocalLifecycleOwner.current.lifecycle
  val body = MascotBody.of(state)
  // Seconds since the state's motion began; 0 is the still at rest. The ring, dots or glow run on their own timing as before.
  val seconds = remember { mutableDoubleStateOf(0.0) }
  val effect = remember { Animatable(0f) }
  // Once Idle has breathed and Success has jumped (or Success was there on appear), the state rests on its full still.
  var resting by remember { mutableStateOf(false) }
  var previous by remember { mutableStateOf(state) }
  val jumps = state == MascotState.Success && previous != MascotState.Success
  LaunchedEffect(state, shown) {
    seconds.doubleValue = 0.0; effect.snapTo(0f)
    if (shown != MascotMotion.simple) { previous = state; return@LaunchedEffect }
    previous = state
    // A state that plays a while and rests (Idle's breaths, Success's jump) plays once per change, not again on every resume.
    val plays = MascotBody.plays(state)
    var played = state == MascotState.Success && !jumps
    resting = played
    // A state that plays once is timed from its change, as the iPhone times it: one that began while the app was away, and
    // ended there, isn't played late on the return.
    val began = System.nanoTime()
    lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
      // Each resume starts a looping state from rest, and each pause, lock or trip off screen puts it back there.
      seconds.doubleValue = 0.0; effect.snapTo(0f)
      if (!played && MascotBody.played(state, (System.nanoTime() - began) / 1e9)) { played = true; resting = true }
      try {
        coroutineScope {
          if (!played) launch {
            // A looping state's frames are an infinite animation's, so a test's clock (and any other InfiniteAnimationPolicy)
            // can stop them; a state that plays once and rests runs on the ordinary frame clock and ends.
            val next: suspend () -> Long =
              if (plays == null) ({ withInfiniteAnimationFrameNanos { it } }) else ({ withFrameNanos { it } })
            val start = next()
            while (true) {
              val frame = next()
              val s = if (plays != null) (System.nanoTime() - began) / 1e9 else (frame - start) / 1e9
              if (MascotBody.played(state, s)) { seconds.doubleValue = 0.0; played = true; resting = true; break }
              seconds.doubleValue = s
            }
          }
          when (state) {
            MascotState.Calling -> launch { effect.animateTo(1f, infiniteRepeatable(tween(MascotTiming.RING_PERIOD_MS, easing = LinearEasing), RepeatMode.Restart)) }
            MascotState.Working -> launch { effect.animateTo(1f, infiniteRepeatable(tween(MascotTiming.DOTS_TURN_MS, easing = LinearEasing), RepeatMode.Restart)) }
            MascotState.NeedsYou -> launch { effect.animateTo(1f, infiniteRepeatable(tween(MascotTiming.GLOW_PERIOD_MS / 2, easing = FastOutSlowInEasing), RepeatMode.Reverse)) }
            else -> Unit
          }
        }
      } finally {
        withContext(NonCancellable) { seconds.doubleValue = 0.0; effect.snapTo(0f) }
      }
    }
  }
  Box(modifier.size(frame).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
    if (shown == MascotMotion.simple && effects) MascotEffect(state, face) { effect.value }
    if (shown == MascotMotion.simple && !resting) {
      Image(
        painterResource(body.still), contentDescription = null,
        modifier = Modifier.size(face).graphicsLayer {
          // Read here, while drawing, so each frame redraws the body without composing the screen again.
          val p = MascotBody.pose(state, seconds.doubleValue)
          transformOrigin = TransformOrigin(body.pivotX, body.pivotY)
          translationX = (p[0] * size.width).toFloat()
          translationY = (p[1] * size.width).toFloat()
          scaleX = p[2].toFloat()
          scaleY = p[3].toFloat()
          rotationZ = Math.toDegrees(p[4]).toFloat()
        },
      )
    } else {
      Image(painterResource(state.still), contentDescription = null, modifier = Modifier.size(face))
    }
  }
}

/**
 * The state's own effect behind the still: Calling's two rings, Working's six turning dots, Needs you's glow. [progress] runs
 * 0 → 1 and is read only while drawing, so a frame redraws the effect without composing the screen again.
 */
@Composable
private fun MascotEffect(state: MascotState, face: Dp, progress: () -> Float) {
  if (state != MascotState.Calling && state != MascotState.Working && state != MascotState.NeedsYou) return
  Canvas(Modifier.size(face)) {
    val t = progress()
    val r = size.minDimension / 2
    when (state) {
      MascotState.Calling -> repeat(MascotTiming.RINGS) { i ->
        // Each ring grows and fades over one period, the second half a period behind: d across at scale 1, from 0.9 to 1.25.
        val p = (t + i * MascotTiming.RING_STAGGER_MS.toFloat() / MascotTiming.RING_PERIOD_MS) % 1f
        val scale = MascotTiming.RING_FROM + (MascotTiming.RING_TO - MascotTiming.RING_FROM) * p
        val stroke = max(MascotTiming.RING_MIN_STROKE * density, size.minDimension / MascotTiming.RING_STROKE_DIVISOR)
        drawCircle(MascotTiming.RING_COLOR.copy(alpha = MascotTiming.RING_OPACITY * (1f - p)), radius = r * MascotTiming.RING_BASE_OF_D * scale, style = Stroke(stroke))
      }
      MascotState.Working -> {
        val dot = MascotTiming.dotPx(face.value) * density / 2
        repeat(MascotTiming.DOTS) { i ->
          val a = 2 * PI * (i.toFloat() / MascotTiming.DOTS + t) - PI / 2
          drawCircle(MascotTiming.DOT_COLOR, radius = dot, center = Offset(center.x + (size.width * MascotTiming.DOTS_RADIUS * cos(a)).toFloat(), center.y + (size.width * MascotTiming.DOTS_RADIUS * sin(a)).toFloat()))
        }
      }
      else -> {
        // 1.1 × d across: solid to 0.55 of the radius, then clear at the edge. A gradient, so every platform draws the same.
        val glow = MascotTiming.GLOW_COLOR.copy(alpha = MascotTiming.GLOW_FROM + (MascotTiming.GLOW_TO - MascotTiming.GLOW_FROM) * t)
        val radius = r * MascotTiming.GLOW_DIAMETER_OF_D
        drawCircle(
          Brush.radialGradient(0f to glow, MascotTiming.GLOW_SOLID_TO_RADIUS to glow, 1f to glow.copy(alpha = 0f), center = center, radius = radius),
          radius = radius,
        )
      }
    }
  }
}
