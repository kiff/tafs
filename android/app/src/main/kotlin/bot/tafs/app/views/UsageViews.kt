package bot.tafs.app.views

import bot.tafs.app.design.forward
import bot.tafs.app.design.tapping
import bot.tafs.app.model.Words
import bot.tafs.app.drive.confirms
import bot.tafs.app.drive.DriveSheet
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import bot.tafs.app.design.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalUriHandler
import bot.tafs.app.billing.Purchases
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.LocalBiometry
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.AppState
import bot.tafs.app.app.PurchaseNote
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import bot.tafs.app.app.Mode
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.Meter
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.kiff.BalanceNow
import bot.tafs.app.kiff.Usage
import bot.tafs.app.model.UsageWords
import bot.tafs.app.model.shortTime

const val USAGE_PLAN_ROW = "usage.plan-row"

const val PLANS_UNREAD = "plans.unread"
const val PLANS_READ_AGAIN = "plans.read-again"

/** The row's label: Change plan where the account is on one of KIFF's plans, Choose a plan where it's on none (or before a read). */
internal fun planRowLabel(offering: bot.tafs.app.kiff.Offering?): String =
  if (offering?.plans?.any { it.current } == true) Words.Usage.changePlan else Words.Usage.choosePlan

/**
 * Whether Plan & usage draws the plans row, from the usage answer as iOS has it: KIFF's balance offers a plan (`solo`) or a change
 * of plan (`tiers`) and the store is read; for whoever manages billing. The offering's own read decides only what the plans
 * screen draws (its cards, or why they aren't there).
 */
internal fun plansRow(state: AppState): Boolean =
  state.mode == Mode.kiff && state.managesBilling && state.usage?.store != null &&
    state.balance?.balance?.let { it.offers("solo") || it.offers("tiers") } == true

/**
 * Plan & usage, from Settings (docs/accounts.md#in-the-apps): one job, your plan and what it used. The balance in tafs cloud's
 * words (it names the plan), with Raise the limit where it's offered; one Change plan or Choose a plan row, which opens the plans
 * on their own screen ([PlansScreen], the only place the cards are drawn); packs through Google Play where the balance offers
 * them (AppState.offersPurchases); who bills the plan; then the credits the runs used. [startOnPlans] opens the plans straight
 * away (a "Choose a plan" from Coach or a taf's chat); their back returns here.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UsageSheet(
  state: AppState,
  actions: AccountActions,
  planAndReady: bot.tafs.app.app.PlanAndReady = bot.tafs.app.app.PlanAndReady(),
  /** The sheet after a plan bought in Choose a plan, while it shows ([PurchaseConfirmSheet]). */
  confirm: bot.tafs.app.app.PurchaseConfirm? = null,
  startOnPlans: Boolean = false,
  /** Where a credits warning's button opened it: `packs` brings the packs into view; `limit`'s Raise the limit is at the top. */
  at: String? = null,
  onClose: () -> Unit,
) {
  // Read on this screen: an earlier read isn't shown as now.
  var read by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) { actions.refreshUsage(); read = true }
  val packsInView = remember { androidx.compose.foundation.relocation.BringIntoViewRequester() }
  LaunchedEffect(read, at) { if (read && at == "packs") runCatching { packsInView.bringIntoView() } }
  // KIFF's offering (app 1.2), for whoever manages billing: the plan list is theirs on every app, and anyone else reads Plan &
  // usage's own lines (who bills, Ask an admin) and never a card. A KIFF without it, or with no plan listed, keeps the plan rows.
  val kiffPlans = planAndReady.offering?.takeIf { state.mode == Mode.kiff && it.plans.isNotEmpty() }
  val row = plansRow(state)
  var plansOpen by remember { mutableStateOf(startOnPlans) }
  // A plan bought: Choose a plan closes, and the confirmation sheet sits over Plan & usage (design/purchase-confirm-mockup). Closing
  // Plan & usage closes the sheet too, so one opened later straight on Choose a plan never meets an old one.
  LaunchedEffect(confirm != null) { if (confirm != null) plansOpen = false }
  confirm?.let { PurchaseConfirmSheet(it, planAndReady.offering, actions) }
  if (plansOpen && row && confirm == null) {
    PlansScreen(state, actions, planAndReady, onClose = { plansOpen = false })
    return
  }

  UsageFrame(UsageWords.TITLE, onClose) {
    if (!read) {
      Loading(UsageWords.TITLE)
      return@UsageFrame
    }
    BalancePanel(state, actions)
    val usage = state.usage
    if (row) Panel {
      Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).tapping { plansOpen = true }.testTag(USAGE_PLAN_ROW),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Text(planRowLabel(planAndReady.offering), style = scaled(16, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.weight(1f))
        bot.tafs.app.design.Caret(forward(), scaled(20, color = Theme.dim))
      }
    } else if (state.mode == Mode.kiff && (kiffPlans == null || !state.managesBilling)) usage?.let { PlansPanel(it, state.managesBilling, state, actions) }
    // Only whoever manages billing buys here: KIFF credits a Google purchase only for them (anyone else's would be charged by
    // Google and refused by KIFF), so the app doesn't rest on the balance's offer alone. Where KIFF lists plans, Solo is bought
    // from the cards and never from the old Start Solo button.
    if (usage != null && state.offersPurchases && state.managesBilling) {
      Column(Modifier.bringIntoViewRequester(packsInView).testTag(USAGE_PACKS)) {
        BuyPanel(usage, state, actions, soloInCards = row || kiffPlans != null)
      }
    }
    if (state.mode == Mode.kiff) usage?.let { UsageWords.billingLine(it) }?.let { line ->
      Panel {
        Text(line, style = scaled(15, color = Theme.ink))
        // Billed by Google Play: Play's own page to manage or cancel it. The app never points anywhere else to buy.
        if (usage.billing?.source == "google") {
          val uri = LocalUriHandler.current
          Text(Words.Usage.manage, style = scaled(15, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.tapping { uri.openUri(Purchases.MANAGE_SUBSCRIPTIONS) }.padding(vertical = 6.dp))
        }
      }
    }
    // Members ask an admin; an admin answers their requests (as iOS's Usage).
    if (state.mode == Mode.kiff && usage != null) UsageWords.asks(usage)?.let { kind -> TaskRequests(usage, kind, state, actions) }
    CreditsPanel(state, actions)
    // KIFF's usage read failed: buying and requests wait on it, said once. The balance and credits are tafs cloud's.
    state.usageError?.let { Panel { Text(it, style = scaled(14, color = Theme.no)) } }
  }
}

/**
 * The balance (docs/accounts.md#the-balance-read), every line in tafs cloud's words: the balance and its second line, a bar where
 * something bounds it, the warning, and Raise the limit for the person it's offered to. After a raise whose read failed, Read it
 * again in its place, which signs nothing. Nothing from a tafs cloud from before the balance.
 */
@Composable
internal fun BalancePanel(state: AppState, actions: AccountActions) {
  val b = state.balance?.balance
  val why = state.balanceError
  if (b == null && why == null) return
  val scope = rememberCoroutineScope()
  Panel {
    Eyebrow(UsageWords.BALANCE)
    b?.let { now ->
      Text(now.words, style = scaled(20, FontWeight.Bold, Theme.ink, display = true))
      now.detail?.let { Text(it, style = scaled(14, color = Theme.soft)) }
      now.meterPct?.let { pct -> Meter(pct.coerceIn(0, 100) / 100.0, when (now.state) { BalanceNow.WAITING -> Theme.no; BalanceNow.WARNING -> Theme.amber; else -> Theme.ok }) }
      now.warning?.let { Text(it, style = scaled(15, color = Theme.ink)) }
    }
    why?.let { Text(it, style = scaled(14, color = Theme.no)) }
    if (state.balanceStale) {
      // It went through; what's above is from before. Reading signs nothing, and no raise until it's read.
      Text(UsageWords.RAISED_UNREAD, style = scaled(15, color = Theme.ink))
      OutlineButton(if (state.readingBalance) Words.Usage.reading else Words.Usage.readAgain, { scope.launch { actions.readBalance() } }, Modifier.fillMaxWidth(), enabled = !state.readingBalance)
    } else b?.raise?.let { raise ->
      // The limit now, before the tap, formatted by the app from tafs cloud's figure and currency. Without both there's no figure
      // to show, so no Raise either: what's signed names the limit it raises from, and the person sees it first.
      val now = raise.limitNow
      if (now == null) {
        Text(Words.Card.limitCanNotRaisedRight, style = scaled(14, color = Theme.soft), modifier = Modifier.testTag(USAGE_RAISE_UNDRAWN))
      } else {
        Text(Words.Usage.RaiseLimit.from(now.figure), style = scaled(13, color = Theme.dim))
        // Raising lets the tafs spend more, so it waits on the phone being able to approve, as Go on did. KIFF takes it signed by
        // the device key, once the person confirms.
        ApprovalGate {
          PrimaryButton(if (state.raising) Words.Usage.raising else raise.words, { scope.launch { actions.raiseLimit() } }, enabled = !state.raising)
        }
      }
      state.raiseError?.let { Text(it, style = scaled(13, color = Theme.no)) }
    }
  }
}

/** The line drawn in Raise's place when tafs cloud's raise has no figure the app can show. */
const val USAGE_RAISE_UNDRAWN = "usage.raise-undrawn"
const val USAGE_PLANS = "usage.plans"
const val CREDITS_PERIOD = "usage.credits-period"
const val USAGE_PLANS_MANAGE = "usage.plans-manage"
const val USAGE_PLANS_ELSEWHERE = "usage.plans-billed-elsewhere"
const val USAGE_PLANS_LEGAL = "usage.plans-legal"

/** Whether this phone changes the plan: someone who manages billing, on a plan Google Play bills, through Play's own page. */
internal fun changesPlanHere(usage: Usage, managesBilling: Boolean): Boolean = managesBilling && usage.billing?.source == "google"

/** A plan's change note, drawn only beside a plan other than the current one, and only where this phone changes the plan. */
internal fun planChangeNote(plan: bot.tafs.app.kiff.StorePlan, changesHere: Boolean): String? = plan.changeNote.takeIf { changesHere && !plan.current }

/**
 * The Solo plans, once KIFF's tiers are on ([bot.tafs.app.kiff.UsageStore.tiers]): each in KIFF's name and line, the one the account
 * is on marked as KIFF marks it, then KIFF's no-rollover line. Nothing is bought here. On a plan Google Play bills, whoever manages
 * billing gets Manage, Play's own subscriptions page, where a change between plans is made, and KIFF's note beside each other plan;
 * a plan another store bills shows KIFF's line saying where, and no control. KIFF sends that line for every store-billed plan,
 * whichever app reads it, so on a plan Google Play bills it's never drawn here: it would tell someone who can't change the plan to
 * change it in the app they're in. As the iPhone's (#2567, #2576) and the Mac's plan lines.
 */
@Composable
internal fun PlansPanel(usage: Usage, managesBilling: Boolean, state: AppState? = null, actions: AccountActions? = null) {
  val store = usage.store ?: return
  val offersTiers = state?.balance?.balance?.offers("tiers") == true
  // The account's plans, one marked; or, with no plan and the tiers offered to whoever manages billing, the plans to choose from.
  val tiers = store.tiers.ifEmpty { if (offersTiers && managesBilling) store.choices else emptyList() }
  if (tiers.isEmpty()) return
  val changesHere = changesPlanHere(usage, managesBilling)
  val uri = LocalUriHandler.current
  val scope = rememberCoroutineScope()
  val listed = state?.storeProducts?.keys ?: emptySet()
  Panel(Modifier.testTag(USAGE_PLANS)) {
    tiers.forEach { plan ->
      val buyable = state != null && actions != null && bot.tafs.app.kiff.planBuyable(plan, usage, managesBilling, offersTiers, listed)
      val product = plan.googleProduct
      // A row that buys is the button, with Play's price, as the packs' rows are; the others only read.
      Row(
        Modifier.fillMaxWidth().testTag("usage.plan.${plan.id}")
          .then(if (buyable) Modifier.heightIn(min = 48.dp).confirms().tapping(enabled = state?.buying == null) { scope.launch { actions?.buyPlan?.invoke(plan.id) } } else Modifier),
        verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(10.dp),
      ) {
        Text(if (plan.current) "●" else "○", style = scaled(15, color = if (plan.current) Theme.ok else Theme.dim))
        Column(Modifier.weight(1f)) {
          Text(plan.name, style = scaled(15, if (plan.current) FontWeight.SemiBold else FontWeight.Normal, Theme.ink))
          Text(plan.line, style = scaled(14, color = Theme.soft))
          planChangeNote(plan, changesHere)?.let { Text(it, style = scaled(13, color = Theme.dim)) }
          // Play's terms, as under Solo's button: Play's price and period, and a trial only where Play lists one.
          if (buyable && product != null) state?.storeProducts?.get(product)?.let { p ->
            Text(UsageWords.soloTerms(p.price, p.period, p.freeTrial), style = scaled(13, color = Theme.soft), modifier = Modifier.testTag("usage.plan-terms.${plan.id}"))
          }
        }
        if (buyable && product != null) Text(
          if (state?.buying == product) Words.Usage.buying else state?.storeProducts?.get(product)?.price.orEmpty(),
          style = scaled(15, FontWeight.SemiBold, if (state?.buying == null) Theme.amberText else Theme.dim),
          modifier = Modifier.padding(start = 8.dp).testTag("usage.plan-buy.${plan.id}"),
        )
      }
      if (state != null && actions != null && product != null) PurchaseNoteLine(state, product, actions)
    }
    // A plan bought here: the Terms of Use and Privacy Policy beside its terms, as under Solo's button.
    if (state != null && actions != null && tiers.any { bot.tafs.app.kiff.planBuyable(it, usage, managesBilling, offersTiers, listed) }) {
      Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.testTag(USAGE_PLANS_LEGAL)) {
        Text(bot.tafs.app.model.Legal.label(Words.Settings.terms), style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.tapping { uri.openUri(bot.tafs.app.model.Legal.terms()) }.padding(vertical = 6.dp))
        Text(bot.tafs.app.model.Legal.label(Words.Settings.privacyPolicy), style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.tapping { uri.openUri(bot.tafs.app.model.Legal.privacy()) }.padding(vertical = 6.dp))
      }
    }
    store.noRollover?.let { Text(it, style = scaled(13, color = Theme.soft)) }
    if (changesHere) {
      Text(Words.Usage.manage, style = scaled(15, FontWeight.SemiBold, Theme.amberText),
        modifier = Modifier.testTag(USAGE_PLANS_MANAGE).tapping { uri.openUri(Purchases.MANAGE_SUBSCRIPTIONS) }.padding(vertical = 6.dp))
    } else if (usage.billing?.source != "google") store.billedElsewhere?.let { Text(it, style = scaled(13, color = Theme.soft), modifier = Modifier.testTag(USAGE_PLANS_ELSEWHERE)) }
  }
}

/** Test tag for a pack's row, which is its button. */
internal fun packRowTag(product: String) = "pack-row-$product"

/** Test tag for Solo's one line of what it gives. */
internal const val SOLO_GIVES = "solo-gives"

/**
 * The line above the packs: what they're for (when a month's credits run out) and that they never expire, as iOS's Add credits
 * says. Only while packs are offered and Play lists at least one of them, so it never stands over an empty list.
 */
internal fun packsExplainer(packsOffered: Boolean, store: bot.tafs.app.kiff.UsageStore, listed: Set<String>): String? =
  Words.Billing.packAddsCreditsOnceNever.takeIf { packsOffered && store.repeatPacks.any { it.googleProduct in listed } }

/**
 * Buying through Google Play, as the balance offers it to this person (`buy`): Solo, with every term, and packs of credits, which
 * never expire, each at Play's price. Each purchase goes to KIFF before Play is told it's done; Restore sends what wasn't.
 */
@Composable
private fun BuyPanel(usage: Usage, state: AppState, actions: AccountActions, soloInCards: Boolean = false) {
  val scope = rememberCoroutineScope()
  val uri = LocalUriHandler.current
  val store = usage.store ?: return
  val offer = state.balance?.balance ?: return
  Panel {
    // The plan while Solo is offered; credits once it runs.
    // With KIFF's plan cards above, Solo is chosen there: this panel keeps the packs.
    val soloHere = offer.offers("solo") && !soloInCards
    Eyebrow(if (soloHere) UsageWords.CHOOSE_PLAN else UsageWords.BUY)
    // "Solo is on", once KIFF reads it so after the purchase (gap 1).
    PurchaseNoteLine(state, bot.tafs.app.app.PurchaseNote.SOLO_ON, actions)
    if (soloHere) {
      store.googleSoloProduct?.let { id ->
        state.storeProducts[id]?.let { solo ->
          Text(Words.Usage.solo, style = scaled(16, FontWeight.SemiBold, Theme.ink))
          // What Solo gives, in one line, as iOS's Solo row says it (the owner's item): who it's for, the month's credits, Coach.
          Text(Words.Billing.tafsKiffOnePersonEvery, style = scaled(14, color = Theme.ink), modifier = Modifier.testTag(SOLO_GIVES))
          Text(UsageWords.soloTerms(solo.price, solo.period, solo.freeTrial), style = scaled(13, color = Theme.soft))
          // What Coach's help includes, in tafs cloud's words: the same sentence kiff.dev says.
          offer.coachIncluded?.let { Text(it, style = scaled(13, color = Theme.soft)) }
          Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(bot.tafs.app.model.Legal.label(Words.Settings.terms), style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.tapping { uri.openUri(bot.tafs.app.model.Legal.terms()) }.padding(vertical = 6.dp))
            Text(bot.tafs.app.model.Legal.label(Words.Settings.privacyPolicy), style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.tapping { uri.openUri(bot.tafs.app.model.Legal.privacy()) }.padding(vertical = 6.dp))
          }
          PrimaryButton(if (state.buying == id) Words.Usage.buying else Words.Usage.startSolo, { scope.launch { actions.buy(id) } }, enabled = state.buying == null, modifier = Modifier.confirms())
          PurchaseNoteLine(state, id, actions)
        }
      }
    }
    // The First month pack, first among the packs, once per account, only while it can be bought: never alone, greyed, waiting on Solo.
    offer.firstMonth?.takeIf { it.ready }?.let { first ->
      val pack = store.firstMonthPack ?: return@let
      val id = pack.googleProduct ?: return@let
      val product = state.storeProducts[id] ?: return@let
      // The whole row is the button, not only its price (the owner's gap 2), read as one by TalkBack.
      Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).confirms().tapping(enabled = state.buying == null) { scope.launch { actions.buy(id) } }
          .testTag(packRowTag(id)),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Column(Modifier.weight(1f)) {
          Text(pack.line.ifEmpty { pack.name }, style = scaled(15, FontWeight.SemiBold, Theme.ink))
          first.words?.let { Text(it, style = scaled(12, color = Theme.dim)) }
        }
        Text(
          if (state.buying == id) Words.Usage.buying else product.price,
          style = scaled(15, FontWeight.SemiBold, if (state.buying == null) Theme.amberText else Theme.dim),
          modifier = Modifier.padding(8.dp),
        )
      }
      PurchaseNoteLine(state, id, actions)
    }
    // What packs are for, above them, as on iOS: only once a month's credits run out, and they never expire (the owner's item).
    packsExplainer(offer.offers("packs"), store, state.storeProducts.keys)?.let {
      // What credits buy, then what packs are for (the owner's gap 3), as iOS's Add credits says them.
      Text(Words.Billing.creditsBuy, style = scaled(13, color = Theme.ink))
      Text(it, style = scaled(13, color = Theme.soft))
    }
    if (offer.offers("packs")) store.repeatPacks.forEach { pack ->
      val id = pack.googleProduct ?: return@forEach
      val product = state.storeProducts[id] ?: return@forEach
      // The whole row is the button, not only its price (the owner's gap 2), read as one by TalkBack.
      Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).confirms().tapping(enabled = state.buying == null) { scope.launch { actions.buy(id) } }
          .testTag(packRowTag(id)),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Column(Modifier.weight(1f)) {
          Text(pack.line.ifEmpty { pack.name }, style = scaled(15, FontWeight.SemiBold, Theme.ink))
          Text(UsageWords.PACKS_KEEP, style = scaled(12, color = Theme.dim))
        }
        Text(
          if (state.buying == id) Words.Usage.buying else product.price,
          style = scaled(15, FontWeight.SemiBold, if (state.buying == null) Theme.amberText else Theme.dim),
          modifier = Modifier.padding(8.dp),
        )
      }
      PurchaseNoteLine(state, id, actions)
    }
    // Play lists none of what's offered: said, rather than an empty panel (Play billing off for this app on this phone, or unreachable).
    val offered = buildList {
      if (offer.offers("solo")) store.googleSoloProduct?.let { add(it) }
      if (offer.firstMonth?.ready == true) store.firstMonthPack?.googleProduct?.let { add(it) }
      if (offer.offers("packs")) store.repeatPacks.forEach { p -> p.googleProduct?.let { add(it) } }
    }
    bot.tafs.app.billing.Purchases.buyNote(offered, state.storeProducts.keys, state.storeLoaded, state.storeFailed)?.let {
      Text(it, style = scaled(13, color = Theme.soft))
    }
    // Only while there's something to send again: an account that bought nothing has no Restore.
    if (state.restoreShown || state.buying == PurchaseNote.RESTORE) Text(
      if (state.buying == PurchaseNote.RESTORE) Words.Usage.restoring else Words.Usage.restorePurchases,
      style = scaled(14, FontWeight.SemiBold, Theme.amberText),
      modifier = Modifier.tapping(enabled = state.buying == null) { scope.launch { actions.restorePurchases() } }.padding(vertical = 6.dp),
    )
    PurchaseNoteLine(state, PurchaseNote.RESTORE, actions)
    state.tasksMessage?.let { Text(it, style = scaled(14, color = Theme.ink)) }
  }
}

/**
 * How a purchase or restore went, under what was tapped, read out by TalkBack as it appears. Bought but not recorded by KIFF
 * yet: Restore purchases, right there.
 */
@Composable
private fun PurchaseNoteLine(state: AppState, at: String, actions: AccountActions) {
  val note = state.purchaseNote?.takeIf { it.at == at } ?: return
  val scope = rememberCoroutineScope()
  Text(note.words, style = scaled(14, color = Theme.ink), modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
  if (note.offersRestore && at != PurchaseNote.RESTORE) {
    Text(
      Words.Usage.restorePurchases,
      style = scaled(14, FontWeight.SemiBold, Theme.amberText),
      modifier = Modifier.heightIn(min = 44.dp).tapping(enabled = state.buying == null) { scope.launch { actions.restorePurchases() } }.padding(vertical = 10.dp),
    )
  }
}

/**
 * The credits the runs used (docs/accounts.md#credits), every line in tafs cloud's words as they are: the period, each taf's row,
 * which opens its runs, Coach's past its fair use, what wasn't counted, and the note. Nothing from a tafs cloud from before credits.
 */
@Composable
private fun CreditsPanel(state: AppState, actions: AccountActions) {
  val credits = state.credits
  val why = state.creditsError
  if (state.mode == Mode.signedOut || (credits == null && why == null)) return
  // tafs cloud's word: no plan and no run lately, nothing to show.
  if (state.balance?.balance?.creditsPanel == false) return
  val scope = rememberCoroutineScope()
  Panel {
    Eyebrow(UsageWords.CREDITS)
    // The other period: the one before, or back to this one. It heads the panel, as the iPhone's period picker does, so it never
    // reads as one more Export row: those are periods too.
    val previous = state.creditsPrevious
    Text(
      if (previous) UsageWords.THIS_PERIOD else UsageWords.LAST_PERIOD,
      style = scaled(15, FontWeight.SemiBold, if (state.readingCredits) Theme.dim else Theme.amberText),
      modifier = Modifier.heightIn(min = 44.dp).tapping(enabled = !state.readingCredits) { scope.launch { actions.showCreditsPeriod(!previous) } }.padding(vertical = 10.dp).testTag(CREDITS_PERIOD),
    )
    credits?.let { c ->
      Text(c.words, style = scaled(17, FontWeight.SemiBold, Theme.ink))
      c.tafs.forEach { row ->
        // The row for tafs removed since has no taf, and doesn't open.
        val taf = row.taf?.takeIf { state.mode == Mode.kiff }
        Row(
          Modifier.fillMaxWidth().heightIn(min = 44.dp).then(if (taf != null) Modifier.tapping { scope.launch { actions.openTafCredits(taf) } } else Modifier),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Text(row.words, style = scaled(15, color = Theme.ink), modifier = Modifier.weight(1f))
          if (taf != null) bot.tafs.app.design.Caret(forward(), scaled(20, color = Theme.dim))
        }
      }
      c.coach?.let { Text(it.words, style = scaled(15, color = Theme.ink)) }
      c.notCounted?.let { n ->
        Text(n.words, style = scaled(14, FontWeight.SemiBold, Theme.soft))
        n.lines.forEach { Text(it.words, style = scaled(14, color = Theme.soft)) }
      }
      c.note?.let { Text(it, style = scaled(13, color = Theme.soft)) }
    }
    why?.let { Text(it, style = scaled(14, color = Theme.no)) }
    // The export, for whoever tafs cloud offers it to (billing.manage), in its words: a row per period, each shared as a file.
    if (state.mode == Mode.kiff) credits?.export?.let { ExportRows(it, actions) }
  }
}

/** One taf's runs and their credits, newest first, from its Credits row: each opens its request while tafs cloud says it can. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreditsRunsSheet(open: bot.tafs.app.kiff.TafCredits, state: AppState, actions: AccountActions, onClose: () -> Unit) {
  val scope = rememberCoroutineScope()
  UsageFrame(state.tafs.firstOrNull { it.cloudId == open.taf }?.name ?: UsageWords.CREDITS, onClose) {
    Panel { Text(open.words, style = scaled(17, FontWeight.SemiBold, Theme.ink)) }
    if (open.items.isNotEmpty()) Panel {
      open.items.forEach { run ->
        Row(
          Modifier.fillMaxWidth().heightIn(min = 48.dp).then(if (run.opens) Modifier.tapping { scope.launch { actions.openCreditsRun(open.taf, run.run) } } else Modifier),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(run.words, style = scaled(15, color = if (run.counted) Theme.ink else Theme.soft))
            Text(shortTime(run.at), style = scaled(12, color = Theme.dim))
          }
          if (run.opens) bot.tafs.app.design.Caret(forward(), scaled(20, color = Theme.dim))
        }
      }
    }
    if (open.next != null) {
      OutlineButton(if (state.readingCredits) Words.Usage.reading else UsageWords.MORE_RUNS, { scope.launch { actions.moreTafCredits() } }, Modifier.fillMaxWidth(), enabled = !state.readingCredits)
    }
    state.tafCreditsError?.let { Text(it, style = scaled(14, color = Theme.no)) }
    state.requestError?.let { Text(it, style = scaled(14, color = Theme.no)) }
  }
}

/** The row on a taf's page that opens its credits this period: its runs. */
@Composable
fun UsageRow(onClick: () -> Unit) {
  Panel(Modifier.tapping(onClick = onClick)) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      Text(Words.Usage.label, style = scaled(15, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.weight(1f))
      bot.tafs.app.design.Caret(forward(), scaled(20, color = Theme.dim))
    }
  }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun UsageFrame(title: String, onClose: () -> Unit, content: @Composable () -> Unit) {
  DriveSheet(
    onDismissRequest = onClose,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    // Its height is fixed: what loads in doesn't resize a sheet that was measured while it was empty.
    Column(Modifier.fillMaxWidth().fillMaxHeight(0.92f).navigationBarsPadding()) {
      Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = scaled(28, FontWeight.Bold, Theme.ink, display = true), modifier = Modifier.weight(1f))
        if (!bot.tafs.app.drive.LocalDrawnBeside.current) Text(Words.Common.done, style = scaled(17, FontWeight.SemiBold, Theme.amber), modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = onClose).padding(start = 8.dp, top = 8.dp))
      }
      Column(
        Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
      ) { content() }
    }
  }
}

const val PLANS_RESTORE = "plans.restore"

/**
 * The plans, on their own screen (one job per view): only the plans and their buy. KIFF's offering as the single list
 * of cards ([PlanCards]), each purchase's note under the cards, then once: KIFF's no-rollover line, Restore purchases where there's
 * something to send again, and the Terms of Use and Privacy Policy. Opened from Plan & usage's row, or straight from a "Choose a
 * plan" elsewhere; its back returns to Plan & usage.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PlansScreen(state: AppState, actions: AccountActions, planAndReady: bot.tafs.app.app.PlanAndReady, onClose: () -> Unit) {
  val scope = rememberCoroutineScope()
  val uri = LocalUriHandler.current
  val offering = planAndReady.offering
  UsageFrame(Words.Usage.choosePlan, onClose) {
    if (offering == null || offering.plans.isEmpty()) {
      PlansUnread(planAndReady, actions)
    } else {
      // A refresh that failed keeps these plans, and says so above them, with Read again.
      if (planAndReady.offeringError != null) PlansUnread(planAndReady, actions)
      PlanCards(
        offering, state.storeProducts, state.buying, buys = state.managesBilling && state.offersPurchases,
        stale = planAndReady.offeringError != null, onBuy = { scope.launch { actions.buyOffered(it.id) } },
      )
      offering.plans.mapNotNull { it.product }.forEach { PurchaseNoteLine(state, it, actions) }
    }
    state.usage?.store?.noRollover?.let { Text(it, style = scaled(13, color = Theme.soft)) }
    if (state.restoreShown || state.buying == PurchaseNote.RESTORE) Text(
      if (state.buying == PurchaseNote.RESTORE) Words.Usage.restoring else Words.Usage.restorePurchases,
      style = scaled(14, FontWeight.SemiBold, Theme.amberText),
      modifier = Modifier.tapping(enabled = state.buying == null) { scope.launch { actions.restorePurchases() } }.padding(vertical = 6.dp).testTag(PLANS_RESTORE),
    )
    PurchaseNoteLine(state, PurchaseNote.RESTORE, actions)
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      Text(bot.tafs.app.model.Legal.label(Words.Settings.terms), style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.tapping { uri.openUri(bot.tafs.app.model.Legal.terms()) }.padding(vertical = 6.dp))
      Text(bot.tafs.app.model.Legal.label(Words.Settings.privacyPolicy), style = scaled(13, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.tapping { uri.openUri(bot.tafs.app.model.Legal.privacy()) }.padding(vertical = 6.dp))
    }
  }
}

/**
 * In the plan cards' place when there are none to draw, as iOS's PlansUnread: KIFF's own line when its offering lists no plan here
 * (`words.none`); why the read failed, with Read again; or, before the first read ends, a spinner. Never an older plan page.
 */
@Composable
internal fun PlansUnread(planAndReady: bot.tafs.app.app.PlanAndReady, actions: AccountActions) {
  val scope = rememberCoroutineScope()
  var reading by remember { mutableStateOf(false) }
  val offering = planAndReady.offering
  val why = planAndReady.offeringError
  Panel(Modifier.testTag(PLANS_UNREAD)) {
    when {
      offering != null && offering.plans.isEmpty() && why == null ->
        offering.words.none?.let { Text(it, style = scaled(14, color = Theme.soft), modifier = Modifier.testTag(PLAN_CARDS_NONE)) }
      why != null -> {
        Text(why, style = scaled(14, color = Theme.no))
        Text(
          Words.Usage.readAgain,
          style = scaled(14, FontWeight.SemiBold, Theme.amberText),
          modifier = Modifier.tapping(enabled = !reading) { reading = true; scope.launch { try { actions.refreshUsage() } finally { reading = false } } }
            .padding(vertical = 6.dp).testTag(PLANS_READ_AGAIN),
        )
      }
      else -> CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Theme.dim)
    }
  }
}

/** The plan line's colour by tafs cloud's tone: waiting in red, a warning in amber text, otherwise [calm]. A tone this app doesn't know is calm. */
fun planColor(tone: String, calm: androidx.compose.ui.graphics.Color): androidx.compose.ui.graphics.Color = when (tone) {
  BalanceNow.WAITING -> Theme.no
  BalanceNow.WARNING -> Theme.amberText
  else -> calm
}

/** Loading draws the screen at its full width, never a narrow strip. */
@Composable
private fun Loading(whose: String) {
  Panel {
    Eyebrow(whose)
    CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = Theme.dim)
  }
}

/** Plan & usage's packs, which a credits warning's Add a pack brings into view. */
internal const val USAGE_PACKS = "usage-packs"

/** An export row: tagged by its period (`usage-export-current`, `usage-export-previous`). */
internal fun usageExportTag(period: String) = "usage-export-$period"

/**
 * Plan & usage's export (tafs#2793, `GET /v1/usage/credits.csv`): tafs cloud's heading and a row per period, only as it sends
 * them, so a person it wouldn't answer never sees a button. A tap asks tafs cloud for the file and offers it through the
 * share sheet; why it didn't come shows under the rows, in tafs cloud's words when it sends some.
 */
@Composable
private fun ExportRows(export: bot.tafs.app.kiff.CreditsExport, actions: AccountActions) {
  val scope = rememberCoroutineScope()
  val context = androidx.compose.ui.platform.LocalContext.current
  var working by remember { mutableStateOf<String?>(null) }
  var why by remember { mutableStateOf<String?>(null) }
  Text(export.label, style = scaled(15, FontWeight.SemiBold, Theme.ink), modifier = Modifier.padding(top = 8.dp))
  export.periods.forEach { p ->
    Text(
      p.label,
      style = scaled(15, FontWeight.SemiBold, if (working != null) Theme.dim else Theme.amberText),
      modifier = Modifier.heightIn(min = 44.dp).testTag(usageExportTag(p.period)).tapping(enabled = working == null) {
        scope.launch {
          working = p.period; why = null
          try {
            when (val got = actions.exportCredits(p.period)) {
              is bot.tafs.app.kiff.CreditsFileResult.File -> actions.shareCreditsFile(context, got)
              is bot.tafs.app.kiff.CreditsFileResult.Refused -> why = got.words
            }
          } finally { working = null }
        }
      }.padding(vertical = 10.dp),
    )
  }
  why?.let { Text(it, style = scaled(14, color = Theme.no), modifier = Modifier.testTag(USAGE_EXPORT_ERROR)) }
}

/** Why the export didn't come, under its rows. */
internal const val USAGE_EXPORT_ERROR = "usage-export-error"

/**
 * Writes tafs cloud's file to the app's own cache, under the name it was checked to have, and offers it through the share
 * sheet. It's replaced at each export and never leaves the cache any other way.
 */
fun shareCreditsFile(context: android.content.Context, file: bot.tafs.app.kiff.CreditsFileResult.File) {
  val dir = java.io.File(context.cacheDir, "exports").apply { mkdirs() }
  val out = java.io.File(dir, file.name).apply { writeBytes(file.bytes) }
  val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.files", out)
  val send = android.content.Intent(android.content.Intent.ACTION_SEND)
    .setType("text/csv")
    .putExtra(android.content.Intent.EXTRA_STREAM, uri)
    .addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
  send.clipData = android.content.ClipData.newRawUri(file.name, uri)
  context.startActivity(android.content.Intent.createChooser(send, file.name).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
}
