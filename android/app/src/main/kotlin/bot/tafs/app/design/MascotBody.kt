package bot.tafs.app.design

import androidx.annotation.DrawableRes
import bot.tafs.app.R
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * The mascot's body motion (`vectors/mascot-motion.json` `body`, from `scripts/mascot_body.py`): each state's body still, the
 * drawing without its floating pieces, moved at the screen's own rate. [pose] is the reference's functions as they are, and
 * MascotBodyTest checks every sample the file pins. Under `simple` motion the app draws these stills and applies only this:
 * never the old float, breathing or Success bounce, and never a size rule (every move is a fraction of the drawn width).
 */
object MascotBody {
  /** The drawings' own width, in which the amplitudes were set. */
  private const val U = 1024.0

  /** Idle's breaths after a change (`idle_settle_loops`): 3 of 3.2 s, ending exactly at rest. */
  const val IDLE_SETTLE_LOOPS = 3

  /** One state's still, its loop and its pivot (the body's bottom centre, as fractions of the still's width and height). */
  class Body(@DrawableRes val still: Int, val loopMs: Int, val pivotX: Float, val pivotY: Float)

  fun of(state: MascotState): Body = when (state) {
    MascotState.Idle -> Body(R.drawable.mascot_body_idle, 6400, (478 / U).toFloat(), (857 / U).toFloat())
    MascotState.Calling -> Body(R.drawable.mascot_body_calling, 2400, (461 / U).toFloat(), (857 / U).toFloat())
    MascotState.Working -> Body(R.drawable.mascot_body_working, 700, (461 / U).toFloat(), (858 / U).toFloat())
    MascotState.NeedsYou -> Body(R.drawable.mascot_body_needs_you, 1600, (511 / U).toFloat(), (857 / U).toFloat())
    MascotState.Success -> Body(R.drawable.mascot_body_success, 2000, (511 / U).toFloat(), (933 / U).toFloat())
  }

  /**
   * How long the state plays before it rests on its still, in seconds, or null while the state lasts: Idle's three breaths
   * (9.6 s) and Success's one loop (2 s); Calling, Working and Needs you loop.
   */
  /**
   * Whether a state that plays once (Idle's breaths, Success's jump) has played [s] seconds after it began: then the state's
   * still shows. Timed from the change, as the iPhone's `MascotBody.moves` is, so one that began while the app was away isn't
   * played late on its return. A state that loops never has.
   */
  fun played(state: MascotState, s: Double): Boolean = plays(state)?.let { s >= it } ?: false

  fun plays(state: MascotState): Double? = when (state) {
    MascotState.Idle -> IDLE_SETTLE_LOOPS * 3.2
    MascotState.Success -> 2.0
    else -> null
  }

  private fun bump(q: Double) = sin(q * PI)

  /**
   * [dx, dy, sx, sy, rot] at [s] seconds since the state began: dx and dy as fractions of the drawn still's width (y down, so up
   * is negative), sx and sy scaling about the pivot, rot in radians, clockwise, about the pivot. At 0 it's the still at rest.
   */
  fun pose(state: MascotState, s: Double): DoubleArray = when (state) {
    MascotState.Idle -> {
      val b = sin(s * 2 * PI / 3.2)
      doubleArrayOf(0.0, -8 * (1 - cos(s * 2 * PI / 3.2)) / U, 1 + 0.015 * b, 1 - 0.015 * b, 0.02 * sin(s * 2 * PI / 6.4))
    }
    MascotState.Calling -> {
      val h = bump((s % 1.2) / 1.2)
      doubleArrayOf(0.0, -26 * h / U, 1 - 0.03 * h, 1 + 0.03 * h, 0.05 * sin(s * 2 * PI / 2.4))
    }
    MascotState.Working -> {
      val w = sin(s * 2 * PI / 0.7)
      doubleArrayOf(8 * w / U, 0.0, 1.0, 1.0, 0.07 * w)
    }
    MascotState.NeedsYou -> {
      val p = (s % 1.6) / 1.6
      when {
        p < 0.12 -> bump(p / 0.12).let { k -> doubleArrayOf(0.0, 0.0, 1 + 0.06 * k, 1 - 0.06 * k, 0.0) } // crouch
        p < 0.5 -> bump((p - 0.12) / 0.38).let { k -> doubleArrayOf(0.0, -60 * k / U, 1 - 0.03 * k, 1 + 0.03 * k, 0.0) } // hop
        p < 0.6 -> bump((p - 0.5) / 0.1).let { k -> doubleArrayOf(0.0, 0.0, 1 + 0.05 * k, 1 - 0.05 * k, 0.0) } // land
        else -> doubleArrayOf(0.0, 0.0, 1.0, 1.0, 0.0)
      }
    }
    MascotState.Success -> {
      val p = (s % 2) / 2
      when {
        p < 0.1 -> bump(p / 0.1).let { k -> doubleArrayOf(0.0, 0.0, 1 + 0.08 * k, 1 - 0.08 * k, 0.0) } // crouch
        p < 0.55 -> { // jump, with a twist each way
          val q = (p - 0.1) / 0.45
          val k = bump(q)
          doubleArrayOf(0.0, -120 * k / U, 1 - 0.05 * k, 1 + 0.05 * k, 0.12 * sin(q * 2 * PI))
        }
        p < 0.68 -> bump((p - 0.55) / 0.13).let { k -> doubleArrayOf(0.0, 0.0, 1 + 0.1 * k, 1 - 0.1 * k, 0.0) } // squish on landing
        else -> doubleArrayOf(0.0, 0.0, 1.0, 1.0, 0.0)
      }
    }
  }
}
