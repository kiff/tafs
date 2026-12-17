package bot.tafs.app.views

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.billing.StoreProduct
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.drive.confirms
import bot.tafs.app.kiff.OfferItem
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.kiff.Offering
import bot.tafs.app.model.UsageWords
import bot.tafs.app.model.Words

const val PLAN_CARDS = "plans.cards"
const val PLAN_CARDS_NONE = "plans.none"
const val PLAN_TERMS = "plans.terms"
fun planCardTag(id: String) = "plans.card.$id"
fun planBuyTag(id: String) = "plans.buy.$id"
fun planCurrentTag(id: String) = "plans.current.$id"
fun planPriceTag(id: String) = "plans.price.$id"
fun planUnavailableTag(id: String) = "plans.unavailable.$id"
fun planScheduledTag(id: String) = "plans.scheduled.$id"

/**
 * The plans KIFF sells on Google Play, as one column of full-width cards (a single list, as on the iPhone and iPad):
 * each card its name and who it's for, Play's price for this person and KIFF's period line, one filled Choose (the same on every
 * card, so none looks disabled), then what it adds to the plan above it. Under the cards, once: each plan's
 * subscription terms (how to cancel among them, with Play's own condition) and KIFF's renewal line. No bar, no badge, no outline, no price per credits: every word is KIFF's or the
 * catalog's, every figure KIFF's or Play's, and whether a card may buy is [Offering.buyable], the rule vectors/offering-buy.json
 * pins. Nothing here decides what's on sale.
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
  /** The plans were read before, and the last read failed: Choose waits for Read again, as on iOS (the plans may be stale). */
  stale: Boolean = false,
) {
  val plans = offering.plans
  if (plans.isEmpty()) {
    offering.words.none?.let { Text(it, style = scaled(14, color = Theme.soft), modifier = modifier.testTag(PLAN_CARDS_NONE)) }
    return
  }
  Column(modifier.fillMaxWidth().testTag(PLAN_CARDS), verticalArrangement = Arrangement.spacedBy(16.dp)) {
    plans.forEachIndexed { i, plan -> PlanCard(plan, plans.getOrNull(i - 1), offering, products, buying, onBuy, buys, stale) }
    // The subscription terms, once under the cards: each plan a Choose buys, Play's price and period, its renewal, and how to
    // cancel. Each card keeps its own price beside its button.
    val terms = plans.filter { cardSlot(it, offering, products, buys) == CardSlot.CHOOSE }.mapNotNull { plan ->
      plan.product?.let { products[it] }?.let { p ->
        "${plan.name} · ${UsageWords.soloTerms(p.price, p.period, p.freeTrial)}"
      }
    }
    if (terms.isNotEmpty()) Column(Modifier.testTag(PLAN_TERMS), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      terms.forEach { Text(it, style = scaled(13, color = Theme.soft)) }
    }
    // Play's renewal line, KIFF's words, once under the cards.
    offering.words.renews?.let { Text(it, style = scaled(13, color = Theme.soft)) }
  }
}

/** What a card draws in its button's place (vectors/plan-cards.json's `slot`): one per card, never empty. */
internal enum class CardSlot { CHOOSE, CURRENT, SCHEDULED, BILLED_ELSEWHERE, NOT_PRICED, NOT_AVAILABLE }

/**
 * Play's price for [plan] with its period, or null: a price is never drawn without one. KIFF's `words.per_month` where it sends it
 * (then the price stands alone and KIFF's line goes under it), else Play's own period for the product ("$49.99 a month").
 */
internal fun cardPrice(plan: OfferItem, offering: Offering, products: Map<String, StoreProduct>): Pair<String, String?>? {
  val product = plan.product?.let { products[it] } ?: return null
  val price = product.price.takeIf { it.isNotBlank() } ?: return null
  offering.words.perMonth?.let { return price to it }
  val period = product.period?.takeIf { it.isNotBlank() } ?: return null
  return Words.Billing.pricePer(price, period) to null
}

/**
 * KIFF's `scheduled_line` as drawn ([KiffMapping.visible]: no direction characters), or null where nothing would show: a
 * line of only marks is no line, so the card is drawn as if unmarked (vectors/plan-cards.json).
 */
internal fun scheduledLine(plan: OfferItem): String? = plan.scheduledLine?.let(KiffMapping::visible)?.takeIf { it.isNotBlank() }

/**
 * The card's slot, as vectors/plan-cards.json decides it from vectors/offering-buy.json's draw: Current plan on the account's plan;
 * KIFF's `scheduled_line` on a plan the store has already scheduled for the renewal (KIFF marks it and sends no buy, so a tap
 * would ask the store for the same change again; without a line it's drawn as any other card);
 * Choose where a tap would buy ([Offering.buyable]) and Play priced it with its period, else the app's not-priced line; on any
 * other card KIFF's billed-elsewhere line where another store bills the plan and KIFF sent it, else "Not available here right
 * now". Someone who doesn't manage billing reads the cards with no Choose.
 */
internal fun cardSlot(plan: OfferItem, offering: Offering, products: Map<String, StoreProduct>, buys: Boolean = true): CardSlot = when {
  plan.current -> CardSlot.CURRENT
  plan.scheduled && scheduledLine(plan) != null && !(buys && offering.buyable(plan)) -> CardSlot.SCHEDULED
  buys && offering.buyable(plan) -> if (cardPrice(plan, offering, products) != null) CardSlot.CHOOSE else CardSlot.NOT_PRICED
  offering.billedElsewhere && offering.words.billedElsewhere != null -> CardSlot.BILLED_ELSEWHERE
  else -> CardSlot.NOT_AVAILABLE
}

/**
 * Whether [plan] builds on [before], so its card says "Everything in {before}, plus:": the plan before has lines and a `line`, and
 * at most one of its lines is missing here, and only its credits line (the one that starts with its `line`), which a larger plan
 * replaces. Otherwise the card lists all [plan] includes, with no heading. KIFF's own lines, compared as KIFF wrote them
 * (vectors/plan-cards.json's `everything_in`).
 */
internal fun builds(plan: OfferItem, before: OfferItem): Boolean {
  if (before.included.isEmpty() || before.line.isEmpty()) return false
  val missing = before.included.filter { it !in plan.included }
  return missing.size <= 1 && missing.all { it.startsWith(before.line) }
}

/** The lines a card lists: after "Everything in …, plus:", only those the plan before lacks, in KIFF's order; else all of them. */
internal fun cardLines(plan: OfferItem, before: OfferItem?): List<String> =
  if (before != null && builds(plan, before)) plan.included.filter { it !in before.included } else plan.included

/** One plan, full width: its name and who it's for, Play's price with its period, its slot, then its lines. */
@Composable
internal fun PlanCard(
  plan: OfferItem,
  before: OfferItem?,
  offering: Offering,
  products: Map<String, StoreProduct>,
  buying: String?,
  onBuy: (OfferItem) -> Unit,
  buys: Boolean = true,
  stale: Boolean = false,
) {
  Column(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Theme.panel)
      .border(1.dp, Theme.line, RoundedCornerShape(18.dp))
      .padding(16.dp).testTag(planCardTag(plan.id)),
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    Text(plan.name, style = scaled(20, FontWeight.SemiBold, Theme.ink))
    plan.who?.let { Text(it, style = scaled(14, color = Theme.soft)) }
    cardPrice(plan, offering, products)?.let { (price, period) ->
      // The price on one line, never broken, and its period: KIFF's line under it, or Play's beside it.
      Text(price, style = scaled(26, FontWeight.Bold, Theme.ink), maxLines = 1, softWrap = false, modifier = Modifier.testTag(planPriceTag(plan.id)))
      period?.let { Text(it, style = scaled(13, color = Theme.soft)) }
    }
    val line = scaled(13, color = Theme.soft)
    when (cardSlot(plan, offering, products, buys)) {
      CardSlot.CURRENT -> Text(Words.Plans.current, style = scaled(15, FontWeight.SemiBold, Theme.ok), modifier = Modifier.testTag(planCurrentTag(plan.id)))
      CardSlot.CHOOSE -> {
        PrimaryButton(
          if (buying == plan.product) Words.Usage.buying else Words.Plans.choose(plan.name),
          { onBuy(plan) },
          enabled = buying == null && !stale,
          modifier = Modifier.fillMaxWidth().confirms().testTag(planBuyTag(plan.id)),
        )
        plan.changeNote?.let { Text(it, style = line) }
      }
      // The change the store already holds for the renewal, in KIFF's words, and no Choose: choosing it again would ask for it twice.
      CardSlot.SCHEDULED -> Text(scheduledLine(plan).orEmpty(), style = line, modifier = Modifier.testTag(planScheduledTag(plan.id)))
      CardSlot.BILLED_ELSEWHERE -> Text(offering.words.billedElsewhere.orEmpty(), style = line, modifier = Modifier.testTag(planUnavailableTag(plan.id)))
      // KIFF sells it here, but Play hasn't priced it for this person, or gave no period: never a blank card or a bare price.
      CardSlot.NOT_PRICED -> Text(Words.Billing.playDoesntSellThis, style = line, modifier = Modifier.testTag(planUnavailableTag(plan.id)))
      CardSlot.NOT_AVAILABLE -> Text(Words.Plans.notAvailable, style = line, modifier = Modifier.testTag(planUnavailableTag(plan.id)))
    }
    val lines = cardLines(plan, before)
    if (lines.isNotEmpty()) {
      if (before != null && builds(plan, before)) Text(Words.Plans.everythingIn(before.name), style = scaled(14, FontWeight.SemiBold, Theme.ink))
      lines.forEach { l ->
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          Text("✓", style = scaled(14, color = Theme.ok))
          Text(l, style = scaled(14, color = Theme.ink))
        }
      }
    }
  }
}
