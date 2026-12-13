package bot.tafs.app

import bot.tafs.app.design.MascotMotion
import bot.tafs.app.design.MascotState
import bot.tafs.app.design.MascotTiming
import bot.tafs.app.kiff.Home
import bot.tafs.app.kiff.KiffClient
import java.io.File
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.float
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The mascot's `simple` motion (vectors/mascot-motion.json): every number this app moves it by is the shared file's, each state's
 * still is the one in docs/brand/mascot/, and Home's `look.mascot_motion` reads as tafs cloud says, an unknown value as `simple`.
 */
class MascotMotionTest {
  private val vector = KiffClient.json.parseToJsonElement(File("../../vectors/mascot-motion.json").readText()).jsonObject

  private fun JsonObject.o(key: String) = this[key]!!.jsonObject
  private fun JsonObject.i(key: String) = this[key]!!.jsonPrimitive.int
  private fun JsonObject.f(key: String) = this[key]!!.jsonPrimitive.float
  private fun JsonObject.s(key: String) = this[key]!!.jsonPrimitive.content
  private fun hex(c: androidx.compose.ui.graphics.Color) = "#%06x".format(c.value.toLong().ushr(32).toInt() and 0xFFFFFF)

  @Test fun theTimingIsTheSharedFiles() {
    val all = vector.o("all")
    assertEquals(all.o("float").i("period_ms"), MascotTiming.FLOAT_PERIOD_MS)
    assertEquals(all.o("float").i("idle_settle_loops"), MascotTiming.IDLE_SETTLE_LOOPS)
    assertEquals(all.o("breathe").f("scale"), MascotTiming.BREATHE_SCALE, 0f)
    assertEquals(all.o("breathe").i("period_ms"), MascotTiming.FLOAT_PERIOD_MS)
    val states = vector.o("states")
    val ring = states.o("calling").o("ring_pulse")
    assertEquals(ring.f("from_scale"), MascotTiming.RING_FROM, 0f)
    assertEquals(ring.f("to_scale"), MascotTiming.RING_TO, 0f)
    assertEquals(ring.f("from_opacity"), MascotTiming.RING_OPACITY, 0f)
    assertEquals(0f, ring.f("to_opacity"), 0f)
    assertEquals(ring.i("period_ms"), MascotTiming.RING_PERIOD_MS)
    assertEquals(ring.i("rings"), MascotTiming.RINGS)
    assertEquals(ring.i("stagger_ms"), MascotTiming.RING_STAGGER_MS)
    assertEquals(ring.s("color").lowercase(), hex(MascotTiming.RING_COLOR))
    val dots = states.o("working").o("dots")
    assertEquals(dots.i("count"), MascotTiming.DOTS)
    assertEquals(dots.i("turn_ms"), MascotTiming.DOTS_TURN_MS)
    assertEquals(dots.f("radius_ratio"), MascotTiming.DOTS_RADIUS, 0f)
    assertEquals(dots.f("min_dot_pt"), MascotTiming.DOT_MIN, 0f)
    assertEquals(dots.f("dot_px_at_220"), MascotTiming.dotPx(MascotTiming.CALL_FACE), 0f)
    assertEquals(dots.s("color").lowercase(), hex(MascotTiming.DOT_COLOR))
    val glow = states.o("needs_you").o("glow")
    assertEquals(glow.f("from_opacity"), MascotTiming.GLOW_FROM, 0f)
    assertEquals(glow.f("to_opacity"), MascotTiming.GLOW_TO, 0f)
    assertEquals(glow.i("period_ms"), MascotTiming.GLOW_PERIOD_MS)
    assertEquals(glow.s("color").lowercase(), hex(MascotTiming.GLOW_COLOR))
    val bounce = states.o("success").o("bounce")
    assertEquals(bounce.i("duration_ms"), MascotTiming.BOUNCE_MS)
    assertEquals(1, bounce.i("times"))
    assertEquals(bounce.f("px_at_220"), MascotTiming.bouncePx(MascotTiming.CALL_FACE), 0f)
    assertEquals(ring.f("base_of_d"), MascotTiming.RING_BASE_OF_D, 0f)
    assertEquals(ring.f("stroke_d_divisor"), MascotTiming.RING_STROKE_DIVISOR, 0f)
    assertEquals(ring.f("min_stroke_pt"), MascotTiming.RING_MIN_STROKE, 0f)
    assertEquals(glow.f("diameter_of_d"), MascotTiming.GLOW_DIAMETER_OF_D, 0f)
    assertEquals(glow.f("solid_to_radius"), MascotTiming.GLOW_SOLID_TO_RADIUS, 0f)
    assertEquals(bounce.i("up_ms"), MascotTiming.BOUNCE_UP_MS)
    assertEquals(bounce.i("down_ms"), MascotTiming.BOUNCE_DOWN_MS)
    assertEquals(bounce.i("duration_ms"), MascotTiming.BOUNCE_UP_MS + MascotTiming.BOUNCE_DOWN_MS)
    assertEquals("cubic-bezier(.3,1.6,.5,1)", bounce.s("easing"))
    assertEquals("cubic-bezier(.42,0,1,1)", bounce.s("down_easing"))
    val sizes = vector.o("sizes")
    assertEquals(sizes.f("button_pt"), MascotTiming.BUTTON_FRAME, 0f)
    assertEquals(sizes.f("button_face_pt"), MascotTiming.BUTTON_FACE, 0f)
    assertEquals(sizes.f("call_frame_pt"), MascotTiming.CALL_FRAME, 0f)
    assertEquals(sizes.f("call_drawn_pt"), MascotTiming.CALL_FACE, 0f)
  }

  @Test fun theFloatFollowsTheFilesRuleByDrawnSize() {
    val float = vector.o("all").o("float")
    assertEquals(float.f("px_at_56"), MascotTiming.floatPx(MascotTiming.BUTTON_FACE), 1e-4f)
    assertEquals(float.f("px_at_220"), MascotTiming.floatPx(MascotTiming.CALL_FACE), 1e-4f)
    // px_rule's own examples: 44 gives 2.87 and 120 gives 5.4; above 200 it's in proportion.
    assertEquals(2.87f, MascotTiming.floatPx(44f), 0.005f)
    assertEquals(5.4f, MascotTiming.floatPx(120f), 0.005f)
    assertEquals(12f, MascotTiming.floatPx(300f), 1e-4f)
    // A dot is never under 2 pt: 2 in the 56 button.
    assertEquals(2f, MascotTiming.dotPx(MascotTiming.BUTTON_FACE), 0f)
  }

  @Test fun eachStatesStillIsTheBrandsOwn() {
    assertEquals(vector.o("stills").keys, MascotState.entries.map { it.key }.toSet())
    for (state in MascotState.entries) {
      val brand = File("../../" + vector.o("stills").s(state.key))
      val drawable = File("src/main/res/drawable-nodpi/mascot_${state.key}.png")
      assertArrayEquals(state.key, brand.readBytes(), drawable.readBytes())
    }
  }

  @Test fun homesLookReadsAsServedAndAnUnknownValueIsSimple() {
    assertEquals(vector.s("default"), MascotMotion.simple.name)
    assertEquals(vector["values"]!!.jsonArray.map { it.jsonPrimitive.content }, MascotMotion.entries.map { it.name })
    assertEquals(MascotMotion.still, MascotMotion.of("still"))
    assertEquals(MascotMotion.rich, MascotMotion.of(" Rich "))
    assertEquals(MascotMotion.simple, MascotMotion.of("sparkly"))
    assertEquals(MascotMotion.simple, MascotMotion.of(null))
    // rich isn't built here yet, so it moves as simple; animations off is always the still.
    assertEquals(MascotMotion.simple, MascotMotion.rich.shown(reduceMotion = false))
    assertEquals(MascotMotion.still, MascotMotion.simple.shown(reduceMotion = true))
    assertEquals(MascotMotion.still, MascotMotion.still.shown(reduceMotion = false))
    val home = KiffClient.json.decodeFromString(Home.serializer(), """{"tafs":[],"look":{"mascot_motion":"still"}}""")
    assertEquals("still", home.look?.mascotMotion)
    assertEquals(null, KiffClient.json.decodeFromString(Home.serializer(), """{"tafs":[]}""").look)
  }
}
