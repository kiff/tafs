package bot.tafs.app.views

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.billing.PlanPrice
import bot.tafs.app.billing.StoreProduct
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.Meter
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.drive.confirms
import bot.tafs.app.kiff.OfferItem
import bot.tafs.app.kiff.Offering
import bot.tafs.app.model.Words
import kotlinx.coroutines.launch

const val PLAN_CARDS = "plans.cards"
const val PLAN_CARDS_NONE = "plans.none"
fun planSwitchTag(id: String) = "plans.switch.$id"
fun planCardTag(id: String) = "plans.card.$id"
fun planBuyTag(id: String) = "plans.buy.$id"
fun planTermsTag(id: String) = "plans.terms.$id"

/**
 * Choose a plan on a phone (app 1.2, the owner's approved mockup): one card at a time. A switch at the top names each plan KIFF
 * lists, swiping the card changes it too, and dots under it say which is open. It opens on the plan KIFF features, else the first
 * one listed ([Offering.opening]). Every word is KIFF's or the app's catalog; every figure is Play's price for this person or KIFF's
 * credits; nothing on sale, no change and no Buy is decided here. A card draws a Buy only where KIFF says [OfferItem.buy] and Play
 * lists the product with a price.
 */
@Composable
internal fun PlanCards(
  offering: Offering,
  products: Map<String, StoreProduct>,
  buying: String?,
  onBuy: (OfferItem) -> Unit,
  modifier: Modifier = Modifier,
  /** Whoever manages billing, where Play sells in this build: anyone else reads the cards with no Choose. */
  buys: Boolean = true,
) {
  val plans = offering.plans
  if (plans.isEmpty()) {
    offering.words.none?.let { Text(it, style = scaled(14, color = Theme.soft), modifier = modifier.testTag(PLAN_CARDS_NONE)) }
    return
  }
  val start = plans.indexOf(offering.opening).coerceAtLeast(0)
  val pager = rememberPagerState(initialPage = start) { plans.size }
  val scope = rememberCoroutineScope()
  Column(modifier.fillMaxWidth().testTag(PLAN_CARDS), verticalArrangement = Arrangement.spacedBy(12.dp)) {
    // The switch: one segment per plan, the open one filled.
    Row(
      Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Theme.raised).padding(3.dp),
      horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
      plans.forEachIndexed { i, plan ->
        val open = pager.currentPage == i
        Box(
          Modifier.weight(1f).heightIn(min = 40.dp).clip(RoundedCornerShape(8.dp))
            .background(if (open) Theme.panel else Theme.raised)
            .semantics { role = Role.Tab; selected = open }
            .tapping { scope.launch { pager.animateScrollToPage(i) } }
            .testTag(planSwitchTag(plan.id)),
          contentAlignment = Alignment.Center,
        ) {
          Text(plan.name, style = scaled(14, if (open) FontWeight.SemiBold else FontWeight.Normal, if (open) Theme.ink else Theme.soft), maxLines = 1)
        }
      }
    }
    HorizontalPager(pager, pageSpacing = 12.dp, verticalAlignment = Alignment.Top) { page ->
      PlanCard(plans[page], offering, products, buying, onBuy, buys)
    }
    // The dots: which card is open.
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
      plans.indices.forEach { i ->
        Box(Modifier.padding(horizontal = 4.dp).size(7.dp).clip(CircleShape).background(if (pager.currentPage == i) Theme.amber else Theme.line))
      }
    }
    // Play's renewal line, KIFF's words, once under the cards.
    offering.words.renews?.let { Text(it, style = scaled(13, color = Theme.soft)) }
  }
}

/** One plan, as the mockup draws it: name and badge, who it's for, Play's price, the credits and their bar, what's included, Choose. */
@Composable
internal fun PlanCard(plan: OfferItem, offering: Offering, products: Map<String, StoreProduct>, buying: String?, onBuy: (OfferItem) -> Unit, buys: Boolean = true) {
  val product = plan.product?.let { products[it] }
  val price = product?.price?.takeIf { it.isNotBlank() }
  Column(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Theme.panel)
      .border(1.dp, if (plan.featured) Theme.amber else Theme.line, RoundedCornerShape(14.dp))
      .padding(16.dp).testTag(planCardTag(plan.id)),
    verticalArrangement = Arrangement.spacedBy(8.dp),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      Text(plan.name, style = scaled(20, FontWeight.SemiBold, Theme.ink), modifier = Modifier.weight(1f, fill = false))
      plan.badge?.let {
        Text(it, style = scaled(12, FontWeight.SemiBold, Theme.amberText),
          modifier = Modifier.clip(RoundedCornerShape(6.dp)).border(1.dp, Theme.amber, RoundedCornerShape(6.dp)).padding(horizontal = 6.dp, vertical = 2.dp))
      }
    }
    plan.who?.let { Text(it, style = scaled(14, color = Theme.soft)) }
    // Play's price for this person, with KIFF's "a month" or "a month, VAT included" beside it.
    if (price != null) Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
      Text(price, style = scaled(26, FontWeight.Bold, Theme.ink))
      offering.words.perMonth?.let { Text(it, style = scaled(13, color = Theme.soft), modifier = Modifier.padding(bottom = 4.dp)) }
    }
    if (plan.line.isNotBlank()) Text(plan.line, style = scaled(14, FontWeight.SemiBold, Theme.ink))
    plan.barPct?.let { Meter(it / 100.0, Theme.amber) }
    product?.let { PlanPrice.perThousand(it, plan.credits) }?.let {
      Text(Words.Plans.perThousand(it, PlanPrice.thousand()), style = scaled(13, color = Theme.soft))
    }
    if (plan.included.isNotEmpty()) {
      Eyebrow(Words.Plans.whatYouGet)
      plan.included.forEach { line ->
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          Text("✓", style = scaled(14, color = Theme.ok))
          Text(line, style = scaled(14, color = Theme.ink))
        }
      }
    }
    when {
      plan.current -> Text(Words.Plans.current, style = scaled(15, FontWeight.SemiBold, Theme.ok), modifier = Modifier.testTag(planBuyTag(plan.id)))
      offering.billedElsewhere -> offering.words.billedElsewhere?.let { Text(it, style = scaled(13, color = Theme.soft)) }
      // Choose only where tapping it would buy: KIFF's yes, and where it replaces a plan, what to replace (Offering.buyable).
      buys && offering.buyable(plan) && price != null -> {
        // The subscription's terms beside the button, as the plan page always said them: the renewal and where to cancel, and a
        // free trial where Play lists one for this person.
        Text(bot.tafs.app.model.UsageWords.soloTerms(price, product?.period, product?.freeTrial), style = scaled(13, color = Theme.soft),
          modifier = Modifier.testTag(planTermsTag(plan.id)))
        PrimaryButton(
          if (buying == plan.product) Words.Usage.buying else Words.Plans.choosePrice(plan.name, price),
          { onBuy(plan) },
          enabled = buying == null,
          modifier = Modifier.fillMaxWidth().confirms().testTag(planBuyTag(plan.id)),
        )
        plan.changeNote?.let { Text(it, style = scaled(13, color = Theme.soft)) }
      }
    }
  }
}
