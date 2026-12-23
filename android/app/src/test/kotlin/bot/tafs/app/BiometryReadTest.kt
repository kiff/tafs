package bot.tafs.app

import android.content.Context
import android.content.pm.PackageManager
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.signing.Biometry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * What the phone says it will ask for names only a method it can know (kiff/tafs#87). Which strong biometric is set up can't be
 * asked: with a fingerprint sensor it's unknown, never an assumed "no fingerprint", which read "face unlock" on a phone with a
 * fingerprint set up and a face sensor (seen on the test phone, 22 Dec).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class BiometryReadTest {
  private val context: Context = ApplicationProvider.getApplicationContext()

  private fun sensors(fingerprint: Boolean, face: Boolean) {
    shadowOf(context.packageManager).setSystemFeature(PackageManager.FEATURE_FINGERPRINT, fingerprint)
    shadowOf(context.packageManager).setSystemFeature(PackageManager.FEATURE_FACE, face)
  }

  @Test fun aFingerprintSensorLeavesTheMethodUnknown() {
    sensors(fingerprint = true, face = true)
    assertNull(Biometry.fingerprintEnrolled(context))
    val name = Biometry.name(strongEnrolled = true, face = true, fingerprintEnrolled = Biometry.fingerprintEnrolled(context))
    // Never face unlock: the fingerprint may be what's set up.
    assertEquals("your face or fingerprint", name)
    assertNull(Biometry.approvingMethod(name))
  }

  @Test fun noFingerprintSensorAndAFaceSensorIsFaceUnlock() {
    sensors(fingerprint = false, face = true)
    assertEquals(false, Biometry.fingerprintEnrolled(context))
    assertEquals("face unlock", Biometry.name(strongEnrolled = true, face = true, fingerprintEnrolled = Biometry.fingerprintEnrolled(context)))
  }
}
