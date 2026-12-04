package bot.tafs.app

import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.push.Alert
import bot.tafs.app.push.AlertNotifier
import bot.tafs.app.push.AlertPayload
import bot.tafs.app.push.GoBackKeep
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The launcher activity is exported, so any app on the phone can start it with extras of its choosing. A Go back (install line B)
 * is taken only by the random key this app's own notification kept it under: never built from an intent's extras.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class GoBackIntentTest {
  private val context: Context = ApplicationProvider.getApplicationContext()
  private var now = Instant.parse("2026-12-04T19:00:00Z")
  private val keep = GoBackKeep(context.getSharedPreferences(GoBackKeep.FILE, Context.MODE_PRIVATE)) { now }
  private val back = Alert.GoBack("taf_1", 1, "gb_token_1", Instant.parse("2026-12-05T19:00:00Z"), "Go back", "Coach installed it.")

  private fun intent(open: String? = AlertPayload.goBack("taf_1"), key: String? = null, extras: Map<String, Any> = emptyMap()) =
    Intent(context, MainActivity::class.java).apply {
      open?.let { putExtra(AlertNotifier.EXTRA_OPEN, it) }
      key?.let { putExtra(AlertNotifier.EXTRA_GO_BACK, it) }
      for ((k, v) in extras) when (v) { is String -> putExtra(k, v); is Int -> putExtra(k, v); is Long -> putExtra(k, v) }
    }

  @Test fun theButtonsKeyGivesTheWayBackItKeptOnce() {
    val key = keep.keep(back)
    assertTrue(Regex("^[0-9a-f]{32}$").matches(key))
    assertEquals(back, AlertNotifier.goBackOf(intent(key = key), keep))
    assertNull("taken once", AlertNotifier.goBackOf(intent(key = key), keep))
  }

  /** Another app's intent, with every part of a way back as extras and no key this app made: nothing is kept or drawn. */
  @Test fun aHandMadeIntentGivesNothing() {
    keep.keep(back)
    val forged = mapOf<String, Any>(
      "bot.tafs.app.go_back.from" to 1, "bot.tafs.app.go_back.token" to "chosen", "bot.tafs.app.go_back.until" to Instant.parse("2026-12-05T19:00:00Z").toEpochMilli(),
      "bot.tafs.app.go_back.label" to "Tap here", "bot.tafs.app.go_back.words" to "Words tafs cloud never sent",
    )
    assertNull("extras alone", AlertNotifier.goBackOf(intent(extras = forged), keep))
    assertNull("an unknown key", AlertNotifier.goBackOf(intent(key = "0".repeat(32), extras = forged), keep))
    assertNull("not a key", AlertNotifier.goBackOf(intent(key = "../tafs_secrets", extras = forged), keep))
  }

  @Test fun aKeyForAnotherTafOrAnotherOpenGivesNothing() {
    val key = keep.keep(back)
    assertNull("another taf", AlertNotifier.goBackOf(intent(open = AlertPayload.goBack("taf_2"), key = key), keep))
    val again = keep.keep(back)
    assertNull("a plain tap on the taf", AlertNotifier.goBackOf(intent(open = AlertPayload.taf("taf_1"), key = again), keep))
  }

  @Test fun anEndedWayBackIsGoneAndClearedAtSignOut() {
    val key = keep.keep(back)
    now = back.until
    assertNull("ended", AlertNotifier.goBackOf(intent(key = key), keep))
    now = Instant.parse("2026-12-04T19:00:00Z")
    val other = keep.keep(back)
    keep.clear()
    assertNull("signed out", AlertNotifier.goBackOf(intent(key = other), keep))
  }

  @Test fun keepingDropsWaysBackThatHaveEnded() {
    keep.keep(back.copy(until = now.plusSeconds(60)))
    now = now.plusSeconds(120)
    keep.keep(back.copy(until = now.plusSeconds(3600)))
    assertEquals(1, context.getSharedPreferences(GoBackKeep.FILE, Context.MODE_PRIVATE).all.size)
  }
}
