package bot.tafs.app

import bot.tafs.app.push.Alert
import bot.tafs.app.push.AlertPayload
import java.io.File
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A hold you can't miss (B10): a held call's notification counts down to KIFF's answer-by time, `expires_at` as tafs cloud sends
 * it, on the locked version too. The phone computes no time: an alert with no `expires_at`, or one that isn't a held call, has no
 * countdown.
 */
class HoldCountdownTest {
  private val now = Instant.parse("2026-12-14T08:00:00Z")
  private val until = "2026-12-14T08:08:42Z"

  private fun shown(data: Map<String, String>): Alert.Show = AlertPayload.parse(data, now) as Alert.Show

  private fun hold(extra: Map<String, String> = emptyMap()) = shown(
    mapOf(
      "kind" to "alert", "open" to "needs-you", "hold_id" to "h_1", "level" to "interrupt",
      "title" to "Orders wants to refund €48.00", "body" to "To Lena M., for order 1042.",
    ) + extra,
  )

  @Test fun aHeldCallCountsDownToItsAnswerByTime() {
    val alert = hold(mapOf("expires_at" to until))
    assertEquals(Instant.parse(until), alert.countsDownTo)
  }

  @Test fun theLockedVersionCountsDownToTheSameTimeAndStillNamesNothing() {
    val locked = hold(mapOf("expires_at" to until)).locked()
    assertEquals(Instant.parse(until), locked.countsDownTo)
    assertEquals("A taf needs you", locked.title)
    assertEquals("", locked.body)
  }

  @Test fun aHeldCallWithNoAnswerByTimeHasNoCountdown() {
    assertNull(hold().countsDownTo)
  }

  @Test fun anAlertThatIsntAHeldCallHasNoCountdownEvenWithATime() {
    val usage = shown(
      mapOf("kind" to "alert", "open" to "usage", "level" to "quiet", "title" to "Usage", "body" to "€38 of €50 used", "expires_at" to until),
    )
    assertNull(usage.countsDownTo)
    val urgent = shown(mapOf("kind" to "alert", "open" to "needs-you", "brief_kind" to "urgent", "title" to "Urgent", "expires_at" to until))
    assertNull("a brief or urgent card isn't a held call", urgent.countsDownTo)
  }

  @Test fun bothTheNotificationAndItsLockedVersionCountDown() {
    // The countdown is Android's own chronometer, so it's checked where the builders set it: the alert's and the locked one.
    val notifier = File("src/main/kotlin/bot/tafs/app/push/AndroidPush.kt").readText().replace("\r\n", "\n")
    val show = notifier.substringAfter("fun show(alert: Alert.Show)").substringBefore("\n  }\n")
    assertTrue(show.contains(".apply { countDown(this, alert.countsDownTo) }"))
    val locked = notifier.substringAfter("private fun lockedVersion(locked: Alert.Show)").substringBefore(".build()")
    assertTrue(locked.contains(".apply { countDown(this, locked.countsDownTo) }"))
    val countDown = notifier.substringAfter("private fun countDown(").substringBefore("\n  }\n")
    for (call in listOf("setWhen(until.toEpochMilli())", "setUsesChronometer(true)", "setChronometerCountDown(true)")) {
      assertTrue(call, countDown.contains(call))
    }
    assertTrue("no time of the phone's own", countDown.contains("until ?: return"))
  }
}
