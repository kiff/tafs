package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Brand
import bot.tafs.app.kiff.BrandCheck
import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.UploadedLogo
import bot.tafs.app.model.Res
import bot.tafs.app.views.BRAND_CHECK
import bot.tafs.app.views.BRAND_EDIT
import bot.tafs.app.views.BRAND_PICKER
import bot.tafs.app.views.BRAND_SWATCH
import bot.tafs.app.views.BrandSheet
import bot.tafs.app.views.hexOf
import bot.tafs.app.views.hsvOf
import java.io.File
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Account › Brand's colour picker (docs/android-app.md): a swatch beside each hex field opens hue, saturation and brightness,
 * and picking writes `#rrggbb`, lowercase, into the same field, so what tafs cloud checks and the owner signs is the hex drawn.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h2400dp-port")
class BrandPickerTest {
  @get:Rule val compose = createComposeRule()

  /** The kit's own colours, and the primaries, come back from the picker exactly as they went in. */
  @Test fun aHexGoesThroughThePickerUnchanged() {
    for (hex in listOf("#ff9a1a", "#11141b", "#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#808080", "#6f8cf5")) {
      val (h, s, v) = hsvOf(hex).let { Triple(it[0], it[1], it[2]) }
      assertEquals(hex, hexOf(h, s, v))
    }
    assertEquals("an upper-case hex is written back lower case", "#ff9a1a", hsvOf("#FF9A1A").let { hexOf(it[0], it[1], it[2]) })
    assertEquals("any other shape opens at a mid grey", "#808080", hsvOf("orange").let { hexOf(it[0], it[1], it[2]) })
    assertTrue("a hue past 360 wraps", hexOf(360f, 1f, 1f) == "#ff0000")
    assertTrue("out-of-range saturation and value are clamped", hexOf(0f, 2f, -1f) == "#000000")
  }

  /** Picking writes the hex into the field, and that's what the check is sent. */
  @Test fun aPickedColourIsTheHexSentToTheCheck() {
    val a = KiffClient.json.parseToJsonElement(File("../../contracts/brand-kit.json").readText()).jsonObject["answer"]!!.jsonObject
    val brand = Brand.read(Jcs.canonical(a).toByteArray())
    var sent: JsonObject? = null
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      TafsTheme {
        BrandSheet(brand, canManage = true, load = {}, check = { sent = it; null as BrandCheck? },
          upload = { UploadedLogo("ab".repeat(32), null, null) }, logo = { null }, sign = { brand }, onClose = {}, preview = { throw AssertionError("no preview in this test") })
      }
    }
    compose.onNodeWithTag(BRAND_EDIT).performClick()
    compose.onNodeWithTag("$BRAND_SWATCH.accent").performScrollTo().performClick()
    compose.onNodeWithTag(BRAND_PICKER).assertExists()
    compose.onNodeWithTag("$BRAND_PICKER.done").performClick()
    compose.onNodeWithTag(BRAND_CHECK).performScrollTo().performClick()
    compose.waitForIdle()
    val colours = sent!!["colours"]!!.jsonObject
    assertEquals("the signed kit's accent, picked unchanged", JsonPrimitive("#ff9a1a"), colours["accent"])
    assertEquals(JsonPrimitive("#111318"), colours["ink"])
  }
}
