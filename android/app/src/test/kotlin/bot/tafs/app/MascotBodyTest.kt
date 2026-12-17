package bot.tafs.app

import bot.tafs.app.design.MascotBody
import bot.tafs.app.design.MascotState
import bot.tafs.app.kiff.KiffClient
import java.io.File
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test

/**
 * The mascot's body motion (vectors/mascot-motion.json `body`, from scripts/mascot_body.py): every state's pose at every sample
 * the file pins, its loop and pivot, Idle ending at rest and Success playing once, and each body still byte for byte the brand's.
 */
class MascotBodyTest {
  private val body = KiffClient.json.parseToJsonElement(File("../../vectors/mascot-motion.json").readText()).jsonObject["body"]!!.jsonObject
  private val states = body["states"]!!.jsonObject

  @Test fun everyStateIsInTheFile() {
    assertEquals(states.keys, MascotState.entries.map { it.key }.toSet())
  }

  @Test fun eachPoseIsTheFilesAtEverySample() {
    for (state in MascotState.entries) {
      val samples = states[state.key]!!.jsonObject["samples"]!!.jsonArray
      assertEquals(state.key, 17, samples.size)
      for (row in samples) {
        val v = row.jsonArray.map { it.jsonPrimitive.double }
        val pose = MascotBody.pose(state, v[0] / 1000)
        for (i in 0 until 5) assertEquals("${state.key} at ${v[0]} ms, value $i", v[i + 1], pose[i], 2e-6)
      }
    }
  }

  @Test fun eachLoopAndPivotIsTheFiles() {
    for (state in MascotState.entries) {
      val s = states[state.key]!!.jsonObject
      val b = MascotBody.of(state)
      assertEquals(state.key, s["loop_ms"]!!.jsonPrimitive.int, b.loopMs)
      val pivot = s["pivot"]!!.jsonArray.map { it.jsonPrimitive.double }
      assertEquals(state.key, pivot[0], b.pivotX.toDouble(), 1e-6)
      assertEquals(state.key, pivot[1], b.pivotY.toDouble(), 1e-6)
    }
  }

  @Test fun idleRestsAfterItsBreathsAndSuccessAfterOneJump() {
    // Idle's three 3.2 s breaths end exactly on the still: no jump when it stops.
    val idle = MascotBody.plays(MascotState.Idle)!!
    assertEquals(9.6, idle, 1e-9)
    val end = MascotBody.pose(MascotState.Idle, idle)
    assertArrayEquals(doubleArrayOf(0.0, 0.0, 1.0, 1.0, 0.0), end, 1e-9)
    assertEquals(2.0, MascotBody.plays(MascotState.Success)!!, 1e-9)
    for (state in listOf(MascotState.Calling, MascotState.Working, MascotState.NeedsYou)) assertEquals(state.key, null, MascotBody.plays(state))
    // At 0 every state is its still at rest.
    for (state in MascotState.entries) assertArrayEquals(state.key, doubleArrayOf(0.0, 0.0, 1.0, 1.0, 0.0), MascotBody.pose(state, 0.0), 1e-9)
  }

  /**
   * A state that plays once is timed from its change, as the iPhone's `MascotBody.moves`: one that changed while the app was
   * away and ended there shows its still on the return, not a late jump. Looping states never end.
   */
  @Test fun aStateThatPlaysOnceEndsByTheTimeSinceItsChange() {
    assertFalse(MascotBody.played(MascotState.Success, 1.99))
    assertTrue("Success changed 2 s ago: its still, no late jump", MascotBody.played(MascotState.Success, 2.0))
    assertTrue(MascotBody.played(MascotState.Success, 60.0))
    assertFalse(MascotBody.played(MascotState.Idle, 9.5))
    assertTrue(MascotBody.played(MascotState.Idle, 9.61))
    for (state in listOf(MascotState.Calling, MascotState.Working, MascotState.NeedsYou)) assertFalse(state.key, MascotBody.played(state, 3600.0))
  }

  @Test fun eachBodyStillIsTheBrandsOwn() {
    val stills = body["stills"]!!.jsonObject
    for (state in MascotState.entries) {
      val brand = File("../../" + stills[state.key]!!.jsonPrimitive.content)
      val drawable = File("src/main/res/drawable-nodpi/mascot_body_${state.key}.png")
      assertArrayEquals(state.key, brand.readBytes(), drawable.readBytes())
    }
  }
}
