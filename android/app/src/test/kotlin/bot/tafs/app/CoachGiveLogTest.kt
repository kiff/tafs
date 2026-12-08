package bot.tafs.app

import bot.tafs.app.app.CoachGiveLog
import bot.tafs.app.kiff.KiffError
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/** The log line of a give of Coach's tools that failed: the request, KIFF's status and codes, never a detail or a name. */
class CoachGiveLogTest {
  @Test fun aRefusalGivesTheRequestStatusAndCodes() {
    // As KiffClient builds it: KIFF's `error` as the message, its `code` and `reason` beside it.
    val e = KiffError.Server(422, "invalid_batch", reason = "scope", code = "too_many")
    assertEquals("coach tools not given: POST /v1/connections/batch, status 422, error invalid_batch, code too_many, reason scope", CoachGiveLog.line(CoachGiveLog.BATCH, e))
  }

  @Test fun noCodeReadsNone() {
    assertEquals("coach tools not given: POST /v1/me/agent-drafts, status 400, error bad, code none, reason none", CoachGiveLog.line(CoachGiveLog.DRAFT, KiffError.Server(400, "bad")))
  }

  @Test fun theDetailAndAnythingThatIsntACodeStayOut() {
    val line = CoachGiveLog.line(CoachGiveLog.BATCH, KiffError.Server(422, "owner a.b@example.com", reason = "a.b@example.com", code = "not allowed for acct_9"))
    assertEquals("coach tools not given: POST /v1/connections/batch, status 422, error unknown, code unknown, reason unknown", line)
    assertFalse(line.contains("example"))
  }

  @Test fun aCodeOutsideAsciiReadsUnknown() {
    val line = CoachGiveLog.line(CoachGiveLog.BATCH, KiffError.Server(400, "x", code = "caf\u00e9_refus\u00e9"))
    assertEquals("coach tools not given: POST /v1/connections/batch, status 400, error x, code unknown, reason none", line)
  }

  @Test fun anyOtherFailureGivesItsClassOnly() {
    assertEquals("coach tools not given: POST /v1/connections/batch, threw IllegalStateException", CoachGiveLog.line(CoachGiveLog.BATCH, IllegalStateException("key acct_9")))
    assertEquals("coach tools not given: POST /v1/connections/batch, threw IOException", CoachGiveLog.line(CoachGiveLog.BATCH, java.io.IOException("host")))
  }
}
