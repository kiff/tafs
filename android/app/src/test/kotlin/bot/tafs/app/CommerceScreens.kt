package bot.tafs.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.design.Theme
import bot.tafs.app.kiff.CommerceCart
import bot.tafs.app.kiff.CommerceCheckout
import bot.tafs.app.kiff.CommerceEvent
import bot.tafs.app.kiff.CommerceOrder
import bot.tafs.app.kiff.CommerceProduct
import bot.tafs.app.kiff.CommerceRefusal
import bot.tafs.app.kiff.CommerceSearch
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import bot.tafs.app.views.CommerceApprovalView
import bot.tafs.app.views.CommerceCartView
import bot.tafs.app.views.CommerceLateFind
import bot.tafs.app.views.CommerceOrderView
import bot.tafs.app.views.CommerceProductCard
import bot.tafs.app.views.CommerceProductDetail
import bot.tafs.app.views.CommerceRefusalView
import bot.tafs.app.views.CommerceShopLines
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The commerce screens (docs/commerce.md), each drawn from the contract's example data as M1 builds them, on a phone. Drawn into
 * docs/screenshots/android/commerce/ only when asked (`./gradlew :app:testDebugUnitTest --tests '*CommerceScreens*'
 * -PphoneScreenshots`); otherwise each screen is still drawn, and its checks run: Approve only on a signed cart and where this
 * phone may approve, a product off its shop never drawn.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class CommerceScreens {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  @Before fun phone() {
    RuntimeEnvironment.setQualifiers("en-w393dp-h852dp-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  private fun fixture(name: String): JsonObject =
    KiffClient.json.parseToJsonElement(File(repo, "contracts/commerce-v1-fixtures/$name").readText()).jsonObject

  private fun <T> read(s: KSerializer<T>, e: JsonElement?): T = KiffClient.json.decodeFromJsonElement(s, e!!)

  private fun events(o: JsonObject) = read(ListSerializer(CommerceEvent.serializer()), o["events"])

  private fun screen(direction: LayoutDirection = LayoutDirection.Ltr, content: @Composable () -> Unit) = compose.setContent {
    CompositionLocalProvider(LocalLayoutDirection provides direction) {
      TafsTheme {
        Column(
          Modifier.fillMaxSize().background(Theme.background).verticalScroll(rememberScrollState()).padding(16.dp),
          verticalArrangement = Arrangement.spacedBy(12.dp),
        ) { content() }
      }
    }
  }

  private fun shot(name: String) {
    compose.waitForIdle()
    captureScreenRoboImage(File(repo, "docs/screenshots/android/commerce/$name.png").path)
  }

  @Test fun search() {
    val f = fixture("search-shop-lines.json")
    val search = read(CommerceSearch.serializer(), f["search"])
    screen {
      Text(search.ack, color = Theme.ink)
      CommerceShopLines(events(f).mapNotNull { it.shopLine })
    }
    compose.onNodeWithTag("commerce-shop-lines").assertIsDisplayed()
    shot("1-search")
  }

  @Test fun results() {
    val f = fixture("results-cards.json")
    val late = events(fixture("late-lower-price.json")).mapNotNull { it.late }
    screen {
      Text(f["reply"]!!.jsonPrimitive.content, color = Theme.ink)
      bot.tafs.app.views.CommerceResults(events(f).mapNotNull { it.product },
        stillChecking = (f["still_checking"] as JsonArray).map { it.jsonPrimitive.content })
      Text(f["read_line"]!!.jsonPrimitive.content, color = Theme.dim)
      late.forEach { CommerceLateFind(it) }
    }
    compose.onNodeWithTag("commerce-still-checking").assertIsDisplayed()
    shot("2-results")
  }

  @Test fun aProductOffItsShopIsNeverDrawn() {
    val card = events(fixture("results-cards.json")).mapNotNull { it.product }.first()
    screen { CommerceProductCard(card.copy(url = "https://other-shop.example/p/1")) }
    compose.onAllNodesWithTag("commerce-card-${card.id}").assertCountEquals(0)
  }

  @Test fun detail() {
    val p = read(CommerceProduct.serializer(), fixture("product-detail.json")["product"])
    screen { CommerceProductDetail(p) }
    compose.onNodeWithTag("commerce-detail").assertIsDisplayed()
    shot("3-detail")
  }

  /** A shop that doesn't state who sells: said plainly, never blank. */
  @Test fun detailWithNoSellerStated() {
    val p = read(CommerceProduct.serializer(), fixture("product-detail.json")["seller_unstated"])
    screen { CommerceProductDetail(p) }
    compose.onNodeWithTag("commerce-seller-unstated").assertIsDisplayed()
    compose.onNodeWithText(bot.tafs.app.model.Words.Commerce.sellerUnstated).assertExists()
  }

  /** At most eight cards, the rest behind Show more. */
  @Test fun moreThanEightCardsWaitBehindShowMore() {
    val card = events(fixture("results-cards.json")).mapNotNull { it.product }.first()
    val many = (1..11).map { card.copy(id = "prd_$it", rank = it) }
    screen { bot.tafs.app.views.CommerceResults(many) }
    compose.onAllNodesWithTag("commerce-card-prd_9").assertCountEquals(0)
    // Below the eighth card, past the phone's first screen: there, not necessarily in view.
    compose.onNodeWithTag("commerce-show-more").assertExists()
  }

  @Test fun cartWhilePricingHasNoApprove() {
    val cart = read(CommerceCart.serializer(), fixture("cart-estimate.json")["cart"])
    screen { CommerceCartView(cart, approveLabel = "Approve") }
    compose.onAllNodesWithTag("commerce-cart-approve").assertCountEquals(0)
    shot("4-cart-estimate")
  }

  @Test fun aSignedCartOffersApprove() {
    val cart = read(CommerceCart.serializer(), fixture("cart-priced.json")["cart"])
    screen { CommerceCartView(cart, approveLabel = "Approve") }
    compose.onNodeWithTag("commerce-cart-approve").assertIsDisplayed()
    shot("5-cart-priced")
  }

  @Test fun approveOnThisPhone() {
    val f = fixture("approval.json")
    val checkout = read(CommerceCheckout.serializer(), f["checkout"])
    val cannot = f["cannot_sign"]!!.jsonObject["words"]!!.jsonPrimitive.content
    screen { CommerceApprovalView(checkout, cannot, onApprove = {}) }
    compose.onNodeWithTag("commerce-approve").assertIsDisplayed()
    // Every line it would sign is on screen.
    checkout.drawn!!.forEach { (_, text) -> compose.onNodeWithText(text).assertExists() }
    shot("6-approve")
  }

  /** Words that aren't the ones KIFF hashed, or no way to approve here: the shared words, and no button. */
  @Test fun noApproveWhereThisPhoneCantSign() {
    val f = fixture("approval.json")
    val checkout = read(CommerceCheckout.serializer(), f["checkout"])
    val cannot = f["cannot_sign"]!!.jsonObject["words"]!!.jsonPrimitive.content
    val keyOnly = checkout.copy(approval = checkout.approval.copy(approveOn = listOf("security_key")))
    screen { CommerceApprovalView(keyOnly, cannot, onApprove = {}) }
    compose.onAllNodesWithTag("commerce-approve").assertCountEquals(0)
    compose.onNodeWithTag("commerce-cannot-sign").assertIsDisplayed()
    shot("7-approve-elsewhere")
  }

  @Test fun refusals() {
    val refusals = read(ListSerializer(CommerceRefusal.serializer()), fixture("refusals.json")["refusals"])
    screen { refusals.forEach { CommerceRefusalView(it) } }
    shot("8-refusals")
  }

  @Test fun orders() {
    val orders = read(ListSerializer(CommerceOrder.serializer()), fixture("orders.json")["orders"])
    screen { orders.forEach { CommerceOrderView(it) } }
    shot("9-orders")
  }

  @Test fun photoSearch() {
    val f = fixture("photo-search.json")
    val search = read(CommerceSearch.serializer(), f["search"])
    screen {
      Text(search.ack, color = Theme.ink)
      search.photoNote?.let { Text(it, color = Theme.soft) }
      Text(f["unclear"]!!.jsonObject["words"]!!.jsonPrimitive.content, color = Theme.ink)
      bot.tafs.app.views.CommercePhotoAsk(onTake = {}, onChoose = {})
    }
    compose.onNodeWithTag("commerce-photo-ask").assertIsDisplayed()
    shot("10-photo")
  }

  /** The same screens in Japan (yen, no minor digits) and in Arabic, right to left. */
  private fun region(locale: String) {
    val o = (fixture("regions.json")["regions"] as JsonArray).map { it.jsonObject }
      .single { read(CommerceSearch.serializer(), it["search"]).locale == locale }
    val search = read(CommerceSearch.serializer(), o["search"])
    screen(if (locale.startsWith("ar")) LayoutDirection.Rtl else LayoutDirection.Ltr) {
      Text(search.ack, color = Theme.ink)
      CommerceShopLines(events(o).mapNotNull { it.shopLine })
      events(o).mapNotNull { it.product }.forEach { CommerceProductCard(it) }
      CommerceRefusalView(read(CommerceRefusal.serializer(), o["refusal"]))
    }
    shot("11-region-$locale")
  }

  @Test fun japan() = region("ja-JP")

  @Test fun arabic() = region("ar-AE")
}
