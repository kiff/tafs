package bot.tafs.app

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The wiring a unit test can't reach from the model: the app's recheck (Check again, and every return to the app) reaches the
 * model's approval-key registration, and Coach's own chat tells the box it's Coach's.
 */
class CoachRunWiringTest {
  private fun source(path: String) = File("src/main/kotlin/bot/tafs/app/$path").readText().replace("\r\n", "\n")

  @Test fun recheckAndResumeReachTheModel() {
    val root = source("MainActivity.kt")
    val recheck = Regex("""val recheck = \{\n(.*\n){0,3}?\s*model\.approvalsRechecked\(\)\n\s*\}""")
    assertTrue("recheck calls model.approvalsRechecked()", recheck.containsMatchIn(root))
    assertTrue("ON_RESUME runs recheck", root.contains("Lifecycle.Event.ON_RESUME) { recheck() }"))
    assertTrue("Check again is given recheck", root.contains("ProvideApprovalReadiness(state.mode, readiness, recheck, offline)"))
  }

  @Test fun coachsChatTellsTheBoxItsCoachs() {
    assertTrue(source("views/TafChatView.kt").contains("coach = tafId == COACH_CHAT,"))
  }
}
