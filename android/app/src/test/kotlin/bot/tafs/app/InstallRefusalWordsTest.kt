package bot.tafs.app

import bot.tafs.app.kiff.CloudError
import bot.tafs.app.model.ErrorWords
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * A version's install that tafs cloud refuses says tafs cloud's own reason (its `error`, for these codes), so the person reads why
 * (the signature it needs, or a view-only session), never the plain line every 403 had. A 403 with no such code keeps that line.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class InstallRefusalWordsTest {
  private val reasons = mapOf(
    "signature_required" to "This needs your fingerprint or face on this phone. Nothing was changed.",
    "critical_key_required" to "This needs the key behind your screen lock. Nothing was changed.",
    "view_only" to "A tap is the approving device's own act, never a viewer's.",
  )

  @Test fun eachInstallRefusalSaysTafsCloudsReason() {
    for ((code, reason) in reasons) {
      assertEquals(code, reason, ErrorWords.of(CloudError(403, reason, code = code)))
    }
  }

  @Test fun anotherForbiddenKeepsThePlainLine() {
    val plain = ErrorWords.of(CloudError(403, "forbidden", code = "something_else"))
    assertNotEquals("forbidden", plain)
    assertEquals(ErrorWords.of(CloudError(403, "anything")), plain)
  }
}
