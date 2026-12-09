package bot.tafs.app

import bot.tafs.app.app.AnswerLog
import bot.tafs.app.kiff.CloudError
import bot.tafs.app.kiff.KiffError
import bot.tafs.app.kiff.PlanqueError
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/** A Coach answer that didn't reach Setup names the call's kind, status and code in the log, and never the error's words. */
class AnswerLogTest {
  @Test fun eachKindNamesItsStatusAndCode() {
    assertEquals("answer not reached: Server 400 signed_at_out_of_range", AnswerLog.line(KiffError.Server(400, "secret words", code = "signed_at_out_of_range")))
    assertEquals("answer not reached: Server 404 -", AnswerLog.line(PlanqueError.Server(404, "secret words")))
    assertEquals("answer not reached: CloudError 410 gone", AnswerLog.line(CloudError(410, "secret words", code = "gone")))
    assertEquals("answer not reached: IllegalStateException - -", AnswerLog.line(IllegalStateException("secret words")))
  }

  @Test fun theErrorsWordsNeverReachTheLog() {
    for (e in listOf(KiffError.Server(400, "secret words"), PlanqueError.Server(400, "secret words", words = "secret words"), IllegalStateException("secret words"))) {
      assertFalse(AnswerLog.line(e).contains("secret"))
    }
  }
}
