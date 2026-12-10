package bot.tafs.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.billing.StoreProduct
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.design.Theme
import bot.tafs.app.kiff.ConnectApps
import bot.tafs.app.kiff.HomeSettingUp
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.kiff.Offering
import bot.tafs.app.model.Res
import bot.tafs.app.views.BrowsersSection
import bot.tafs.app.views.HomeView
import bot.tafs.app.views.PlanCards
import bot.tafs.app.views.planScheduledTag
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The three screens Android 1.84 changes, each in light, dark and Arabic (right to left), for reading beside their frames:
 * Connect apps' Browsers (design/connect-apps-mockup, phone-4-sites and phone-5-cloud-sites), a taf being set up with tafs
 * cloud's note (docs/tafs.md), and a plan the store already scheduled (vectors/plan-cards.json). Written to
 * android/app/build/outputs/roborazzi/ only when asked (`./gradlew :app:testDebugUnitTest -PphoneScreenshots --tests
 * '*Android184Screenshot*'`, or the Android workflow's `screens` dispatch); otherwise each is still drawn and checked, so a
 * screen that no longer draws fails here. One test per screen and look: a compose rule takes one setContent.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class Android184Screenshot {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")
  private var direction: LayoutDirection? = null

  private enum class Look(val qualifiers: String, val rtl: Boolean) {
    light("en-w384dp-h900dp-port-notnight-xxhdpi", false),
    dark("en-w384dp-h900dp-port-night-xxhdpi", false),
    ar("ar-w384dp-h900dp-port-night-xxhdpi", true),
  }

  /**
   * The screen in [look], on the app's own ground, laid out right to left for Arabic as RtlScreenshots does it. A screen that
   * scrolls itself (Home's list) is drawn as it is ([scrolls]): inside another vertical scroll Compose refuses to measure it.
   */
  private fun shoot(name: String, look: Look, scrolls: Boolean = false, content: @Composable () -> Unit) {
    RuntimeEnvironment.setQualifiers(look.qualifiers)
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      CompositionLocalProvider(LocalLayoutDirection provides if (look.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr) {
        direction = LocalLayoutDirection.current
        TafsTheme {
          if (scrolls) {
            Column(Modifier.fillMaxSize().background(Theme.background)) { content() }
          } else {
            Column(
              Modifier.fillMaxSize().background(Theme.background).verticalScroll(rememberScrollState()).padding(16.dp),
              verticalArrangement = Arrangement.spacedBy(12.dp),
            ) { content() }
          }
        }
      }
    }
    compose.waitForIdle()
    assertEquals(if (look.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr, direction)
    captureScreenRoboImage(File(repo, "android/app/build/outputs/roborazzi/android-184-$name-${look.name}.png").path)
  }

  // Browsers: both ways in tafs cloud's words, and two saved sign-ins under the cloud browser (one needing the person soon).
  private val browsers = KiffClient.json.decodeFromString<ConnectApps>(
    """{"apps":[],"ways":[""" +
      """{"way":"cloud","words":{"title":"Cloud browser","line":"Works while your computer is off."}},""" +
      """{"way":"chrome","words":{"title":"Chrome extension","line":"Works in your Chrome, where you're signed in."}}],""" +
      """"saved_sign_ins":[""" +
      """{"grant":"g_9","site":"books.example","used_by":["Month end"],"health":{"state":"signed_in","words":{"line":"Signed in"}}},""" +
      """{"grant":"g_8","site":"tax-office.example","used_by":["VAT return"],"health":{"state":"needs_you_soon","words":{"line":"Needs you before 12 Dec"}}}]}""",
  )

  private fun browsers(look: Look) {
    shoot("browsers", look) { BrowsersSection(browsers, null, null) }
    compose.onNodeWithTag("saved-sign-ins").assertExists()
  }

  @Test fun browsersLight() = browsers(Look.light)
  @Test fun browsersDark() = browsers(Look.dark)
  @Test fun browsersArabic() = browsers(Look.ar)

  // A taf being set up that this person can't finish or discard: tafs cloud's note under its name.
  private val note = "Someone else is setting this up. Only they can finish or discard it."

  private fun settingUp(look: Look) {
    val state = AppState(mode = Mode.kiff, ready = true, listLoaded = true,
      kiffAccount = bot.tafs.app.kiff.Account("t_01", "acme", capabilities = listOf("members.manage")),
      settingUp = KiffMapping.settingUp(listOf(HomeSettingUp(name = "Day summary", kiffAgent = "balance-x", color = 1, note = note)), "You"))
    shoot("setting-up", look, scrolls = true) { HomeView(state, onNeedsYou = {}, onPlayNext = {}, onOpenTaf = {}, onHaltAll = {}, onFinishSetup = {}) }
    compose.onNodeWithText(note).assertExists()
  }

  @Test fun settingUpLight() = settingUp(Look.light)
  @Test fun settingUpDark() = settingUp(Look.dark)
  @Test fun settingUpArabic() = settingUp(Look.ar)

  // On Solo Plus, with the move down to Solo already held by the store for the renewal: KIFF's line where Choose would be.
  private val line = "You'll move to Solo at your next renewal, on 9 January 2027."

  private fun scheduled(look: Look) {
    val full = KiffClient.json.decodeFromJsonElement(
      Offering.serializer(), KiffClient.json.parseToJsonElement(File(repo, "contracts/kiff-offering-google.json").readText()).jsonObject["answer"]!!,
    )
    val o = full.copy(items = full.items.map {
      when (it.id) {
        "solo" -> it.copy(current = false, scheduled = true, scheduledLine = line, buy = false, change = null, googleReplacement = null)
        "solo_plus" -> it.copy(current = true, buy = false, change = null, googleReplacement = null)
        else -> it
      }
    })
    val products = mapOf(
      "bot.tafs.solo.monthly" to StoreProduct("bot.tafs.solo.monthly", "Solo", "€12.99", micros = 12_990_000, currency = "EUR"),
      "bot.tafs.soloplus.monthly" to StoreProduct("bot.tafs.soloplus.monthly", "Solo Plus", "€49.99", micros = 49_990_000, currency = "EUR"),
      "bot.tafs.solomax.monthly" to StoreProduct("bot.tafs.solomax.monthly", "Solo Max", "€149.99", micros = 149_990_000, currency = "EUR"),
    )
    shoot("scheduled", look) { PlanCards(o, products, buying = null, onBuy = {}) }
    compose.onNodeWithTag(planScheduledTag("solo")).assertExists()
  }

  @Test fun scheduledLight() = scheduled(Look.light)
  @Test fun scheduledDark() = scheduled(Look.dark)
  @Test fun scheduledArabic() = scheduled(Look.ar)
}
