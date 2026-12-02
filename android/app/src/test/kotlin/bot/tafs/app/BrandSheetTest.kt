package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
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
import bot.tafs.app.views.BRAND_SIGN_APPROVE
import bot.tafs.app.views.BRAND_SIGN_HOST
import bot.tafs.app.views.BRAND_SIGN_PROMPT
import bot.tafs.app.views.BRAND_UNREAD
import bot.tafs.app.views.BRAND_EDIT_LINE
import bot.tafs.app.views.BrandSheet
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
 * Account › Brand as drawn (docs/android-app.md): the kit in tafs cloud's words with each link's host in ASCII, a kit that isn't
 * what was signed said to be unread, and the sign step drawing tafs cloud's `signed_form` and offering Approve only for a check
 * this phone can sign, with its logo verified from bytes.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h2400dp-port")
class BrandSheetTest {
  @get:Rule val compose = createComposeRule()

  private fun answer(file: String): JsonObject =
    KiffClient.json.parseToJsonElement(File("../../contracts/$file").readText()).jsonObject["answer"]!!.jsonObject

  private fun brand(change: (JsonObject) -> JsonObject = { it }): Brand {
    val a = answer("brand-kit.json")
    return Brand.read(Jcs.canonical(JsonObject(a + ("kit" to change(a["kit"]!!.jsonObject)))).toByteArray())
  }

  private fun draw(brand: Brand, check: BrandCheck? = null, logo: ByteArray? = null, signed: MutableList<BrandCheck> = mutableListOf()) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      TafsTheme {
        BrandSheet(
          brand, canManage = true, load = {}, check = { check }, upload = { UploadedLogo("ab".repeat(32), null, null) },
          logo = { logo }, sign = { signed += it; brand }, onClose = {}, preview = { throw AssertionError("no preview in this test") },
        )
      }
    }
    compose.waitForIdle()
  }

  @Test fun theKitIsDrawnInTafsCloudsWordsWithEachHostInAscii() {
    draw(brand())
    // The sender and the signature, both "Acme support" in the vector.
    compose.onAllNodesWithText("Acme support").assertCountEquals(2)
    compose.onNodeWithText("Signed Dec 1, 2026 · version 1").assertExists()
    compose.onNodeWithText("play.google.com").performScrollTo().assertExists()
    compose.onAllNodesWithText("https://play.google.com/store/apps/details?id=example.acme").assertCountEquals(0)
  }

  @Test fun aKitThatIsntWhatWasSignedIsSaidToBeUnread() {
    draw(brand { JsonObject(it + ("name" to JsonPrimitive("Someone else"))) })
    compose.onNodeWithTag(BRAND_UNREAD).assertExists()
    compose.onAllNodesWithText("Someone else").assertCountEquals(0)
  }

  @Test fun theSignStepDrawsTheSignedFormAndApprovesOnlyWhatItCanSign() {
    val check = BrandCheck.read(Jcs.canonical(answer("brand-kit-check.json")["answer"]!!).toByteArray())!!
    val signed = mutableListOf<BrandCheck>()
    draw(brand(), check, signed = signed)
    compose.onNodeWithTag(BRAND_EDIT).performClick()
    compose.onNodeWithTag(BRAND_CHECK).performScrollTo().performClick()
    compose.waitForIdle()
    // The form as tafs cloud normalised it, never as typed, its hosts in ASCII and its prompt word for word.
    compose.onNodeWithText("#ff9a1a").assertExists()
    compose.onAllNodesWithTag(BRAND_SIGN_HOST).assertCountEquals(2)
    compose.onNodeWithTag(BRAND_SIGN_PROMPT).performScrollTo().assertExists()
    compose.onNodeWithTag(BRAND_SIGN_APPROVE).performScrollTo().assertIsEnabled().performClick()
    compose.waitForIdle()
    assertEquals(listOf(check), signed)
  }

  /** A check whose hosts aren't its form's is never offered: the edit screen says nothing was signed. */
  @Test fun aCheckThePhoneCantSignIsNeverOffered() {
    val sent = answer("brand-kit-check.json")["answer"]!!.jsonObject
    val elsewhere = BrandCheck.read(Jcs.canonical(JsonObject(sent + ("hosts_ascii" to kotlinx.serialization.json.JsonArray(listOf(JsonPrimitive("evil.example"), JsonPrimitive("play.google.com"))))))
      .toByteArray())!!
    draw(brand(), elsewhere)
    compose.onNodeWithTag(BRAND_EDIT).performClick()
    compose.onNodeWithTag(BRAND_CHECK).performScrollTo().performClick()
    compose.waitForIdle()
    compose.onAllNodesWithTag(BRAND_SIGN_APPROVE).assertCountEquals(0)
    compose.onNodeWithTag(BRAND_EDIT_LINE).performScrollTo().assertExists()
    assertTrue(brand().words.checkUnread!!.isNotEmpty())
    compose.onNodeWithText(brand().words.checkUnread!!).assertExists()
  }

  /** A form naming a logo: Approve stays off until bytes that hash to `logo_sha256` are read. */
  @Test fun approveWaitsForTheLogosVerifiedBytes() {
    val sent = answer("brand-kit-check.json")["answer"]!!.jsonObject
    val png = File("../../docs/brand/tafs-icon-transparent-1024.png").readBytes()
    val sha = bot.tafs.app.kiff.PlanqueClient.sha256Hex(png)
    val form = JsonObject(sent["signed_form"]!!.jsonObject + ("logo_sha256" to JsonPrimitive(sha)))
    val withLogo = BrandCheck.read(Jcs.canonical(JsonObject(sent + mapOf("signed_form" to form, "jcs" to JsonPrimitive(Jcs.canonical(form)),
      "kit_sha256" to JsonPrimitive(Brand.sha256(form)!!)))).toByteArray())!!
    // Other bytes than the signed ones: never drawn, and Approve stays off.
    draw(brand(), withLogo, logo = png + 0)
    compose.onNodeWithTag(BRAND_EDIT).performClick()
    compose.onNodeWithTag(BRAND_CHECK).performScrollTo().performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(BRAND_SIGN_APPROVE).performScrollTo().assertIsNotEnabled()
  }

  @Test fun theLogosSignedBytesTurnApproveOn() {
    val sent = answer("brand-kit-check.json")["answer"]!!.jsonObject
    val png = File("../../docs/brand/tafs-icon-transparent-1024.png").readBytes()
    val sha = bot.tafs.app.kiff.PlanqueClient.sha256Hex(png)
    val form = JsonObject(sent["signed_form"]!!.jsonObject + ("logo_sha256" to JsonPrimitive(sha)))
    val withLogo = BrandCheck.read(Jcs.canonical(JsonObject(sent + mapOf("signed_form" to form, "jcs" to JsonPrimitive(Jcs.canonical(form)),
      "kit_sha256" to JsonPrimitive(Brand.sha256(form)!!)))).toByteArray())!!
    draw(brand(), withLogo, logo = png)
    compose.onNodeWithTag(BRAND_EDIT).performClick()
    compose.onNodeWithTag(BRAND_CHECK).performScrollTo().performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(bot.tafs.app.views.BRAND_SIGN_LOGO).assertExists()
    compose.onNodeWithTag(BRAND_SIGN_APPROVE).performScrollTo().assertIsEnabled()
  }
}
