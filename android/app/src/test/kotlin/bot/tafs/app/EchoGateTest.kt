package bot.tafs.app

import bot.tafs.app.kiff.EchoGate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** With no echo canceller and the voice on the loudspeaker, the mic goes out as silence while the voice plays, and a tail after. */
class EchoGateTest {
  private val rate = 24_000
  private val second = rate * 2

  @Test fun aCutIsNeverLostBetweenThePlayersReadAndWrite() {
    // played runs on the player thread and cut on the relay's flush: both under the gate's one lock.
    val gate = java.io.File("../voice/src/main/kotlin/bot/tafs/app/kiff/EchoGate.kt").readText()
    assertTrue(gate.contains("@Synchronized\n  fun played("))
    assertTrue(gate.contains("@Synchronized\n  fun cut("))
    assertTrue(gate.contains("val playingUntil: Long @Synchronized get()"))
  }

  @Test fun withNoEchoCancellerOnTheLoudspeakerTheMicIsSilencedWhileTheVoicePlaysAndJustAfter() {
    val g = EchoGate(tailMs = 250)
    g.played(now = 1_000, bytes = second, rate = rate)
    assertEquals(2_250, g.playingUntil)
    assertTrue(g.silences(1_500, echoCancelled = false, loudspeaker = true))
    assertTrue(g.silences(2_200, echoCancelled = false, loudspeaker = true))
    assertFalse(g.silences(2_250, echoCancelled = false, loudspeaker = true))
  }

  @Test fun anEchoCancellerOrAHeadsetLetsTheMicThroughSoThePersonCanTalkOverTheVoice() {
    val g = EchoGate()
    g.played(now = 0, bytes = second, rate = rate)
    assertFalse(g.silences(500, echoCancelled = true, loudspeaker = true))
    assertFalse(g.silences(500, echoCancelled = false, loudspeaker = false))
  }

  @Test fun framesQueuedBackToBackPlayOneAfterAnotherWithOneTail() {
    val g = EchoGate(tailMs = 250)
    g.played(now = 0, bytes = second / 10, rate = rate)
    g.played(now = 10, bytes = second / 10, rate = rate)
    assertEquals(450, g.playingUntil)
  }

  @Test fun aFrameThatArrivesInTheTailPlaysFromNowAndKeepsItsOwnTail() {
    val g = EchoGate(tailMs = 250)
    g.played(now = 0, bytes = second / 10, rate = rate)
    g.played(now = 300, bytes = second / 10, rate = rate)
    assertEquals(650, g.playingUntil)
    assertTrue(g.silences(600, echoCancelled = false, loudspeaker = true))
  }

  @Test fun aFlushCutsTheVoiceToTheRoomsTail() {
    val g = EchoGate(tailMs = 250)
    g.played(now = 0, bytes = second * 5, rate = rate)
    g.cut(now = 1_000)
    assertEquals(1_250, g.playingUntil)
    assertFalse(g.silences(1_300, echoCancelled = false, loudspeaker = true))
  }

  @Test fun beforeAnyVoiceNothingIsSilenced() {
    assertFalse(EchoGate().silences(0, echoCancelled = false, loudspeaker = true))
  }
}
