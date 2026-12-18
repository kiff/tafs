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
 * The mascot's `simple` effects and sizes (vectors/mascot-motion.json; the body's motion is MascotBodyTest's): every number is the
 * shared file's, each state's still is the one in docs/brand/mascot/, and Home's `look.mascot_motion` reads as tafs cloud says, an unknown value as `simple`.
 */
class MascotMotionTest {
  private val vector = KiffClient.json.parseToJsonElement(File("../../vectors/mascot-motion.json").readText()).jsonObject

  private fun JsonObject.o(key: String) = this[key]!!.jsonObject
  private fun JsonObject.i(key: String) = this[key]!!.jsonPrimitive.int
  private fun JsonObject.f(key: String) = this[key]!!.jsonPrimitive.float
  private fun JsonObject.s(key: String) = this[key]!!.jsonPrimitive.content
  private fun hex(c: androidx.compose.ui.graphics.Color) = "#%06x".format(c.value.toLong().ushr(32).toInt() and 0xFFFFFF)

  @Test fun theTimingIsTheSharedFiles() {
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
    assertEquals(ring.f("base_of_d"), MascotTiming.RING_BASE_OF_D, 0f)
    assertEquals(ring.f("stroke_d_divisor"), MascotTiming.RING_STROKE_DIVISOR, 0f)
    assertEquals(ring.f("min_stroke_pt"), MascotTiming.RING_MIN_STROKE, 0f)
    assertEquals(glow.f("diameter_of_d"), MascotTiming.GLOW_DIAMETER_OF_D, 0f)
    assertEquals(glow.f("solid_to_radius"), MascotTiming.GLOW_SOLID_TO_RADIUS, 0f)
    val sizes = vector.o("sizes")
    assertEquals(sizes.f("button_pt"), MascotTiming.BUTTON_FRAME, 0f)
    assertEquals(sizes.f("button_face_pt"), MascotTiming.BUTTON_FACE, 0f)
    assertEquals(sizes.f("call_frame_pt"), MascotTiming.CALL_FRAME, 0f)
    assertEquals(sizes.f("call_drawn_pt"), MascotTiming.CALL_FACE, 0f)
  }

  @Test fun aDotIsNeverUnderTwo() {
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
    // rich moves the body as simple does (the vector's body.drawn_under); animations off is always the still.
    assertEquals(MascotMotion.simple, MascotMotion.rich.shown(reduceMotion = false))
    assertEquals(listOf("simple", "rich"), vector["body"]!!.jsonObject["drawn_under"]!!.jsonArray.map { it.jsonPrimitive.content })
    assertEquals(MascotMotion.still, MascotMotion.simple.shown(reduceMotion = true))
    assertEquals(MascotMotion.still, MascotMotion.still.shown(reduceMotion = false))
    val home = KiffClient.json.decodeFromString(Home.serializer(), """{"tafs":[],"look":{"mascot_motion":"still"}}""")
    assertEquals("still", home.look?.mascotMotion)
    assertEquals(null, KiffClient.json.decodeFromString(Home.serializer(), """{"tafs":[]}""").look)
  }
}
