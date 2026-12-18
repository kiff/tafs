package bot.tafs.app

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * An approval's `why` is words the person reads: tafs cloud puts it in the note under a failed approval ("Not connected: …"),
 * in whatever language the person uses. So the app sends it in the app's words for that language, never an English line of its
 * own and never a raw exception's message.
 */
class ApprovalWhyWordsTest {
  private val model = File("src/main/kotlin/bot/tafs/app/app/AppModel.kt").readText()

  /** Each `why = …` argument the app hands to a failed approval's result. */
  private val whys = Regex("""Came\.Of\("failed",\s*why\s*=\s*([^\n]+)""").findAll(model).map { it.groupValues[1].trim() }.toList()

  @Test fun everyFailedApprovalsWhyIsTheAppsWordsNeverAnEnglishLiteral() {
    assertTrue("the scan finds the approvals' failures", whys.size >= 10)
    val literal = whys.filter { it.contains('"') }
    assertEquals("a `why` written in English in the app: $literal", emptyList<String>(), literal)
  }

  @Test fun noFailedApprovalsWhyIsARawExceptionMessage() {
    val raw = whys.filter { "e.message" in it }
    assertEquals("a `why` that passes an exception's own message: $raw", emptyList<String>(), raw)
  }
}
