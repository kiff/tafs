package bot.tafs.app.views

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import bot.tafs.app.R
import bot.tafs.app.app.PurchaseConfirm
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.Text
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.kiff.Offering
import bot.tafs.app.model.Words

internal const val PURCHASE_CONFIRMED = "purchase-confirmed"
internal const val PURCHASE_WAITING = "purchase-waiting"
internal const val PURCHASE_DONE = "purchase-done"
internal const val PURCHASE_TRY_AGAIN = "purchase-try-again"

/**
 * After a plan bought in Choose a plan (design/purchase-confirm-mockup, frames 2 and 3). It confirms the purchase and nothing else:
 * Done closes it on Plan & usage and opens no other step: the confirmation is its own step.
 * - **Frame 2**, once KIFF's offering marks the bought plan as the account's: a tick, "You're on {plan}" with KIFF's name for it,
 *   KIFF's credits line for it, "They start today." and Done. Never more than was bought, and no price.
 * - **Frame 3**, until then: "Almost there" and Google Play's line, while the sheet reads KIFF's plan again
 *   ([AccountActions.awaitPurchaseConfirmed]); it turns into frame 2 in place. A purchase Play still holds, or a change at the
 *   renewal, says so in its own words instead and isn't read again. When the reads run out and KIFF still doesn't read the plan
 *   as the account's, it says so, with Try again, which reads again from the start.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PurchaseConfirmSheet(confirm: PurchaseConfirm, offering: Offering?, actions: AccountActions) {
  LaunchedEffect(confirm.item, confirm.waiting, confirm.notAdded) {
    if (confirm.waiting && confirm.words == null && !confirm.notAdded) actions.awaitPurchaseConfirmed()
  }
  DriveSheet(
    onDismissRequest = actions.dismissPurchaseConfirm,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    PurchaseConfirmContent(confirm, offering, onTryAgain = actions.checkPurchaseAgain, onDone = actions.dismissPurchaseConfirm)
  }
}

/** The sheet's words and Done ([PurchaseConfirmSheet]): frame 2 once [confirm] is confirmed and KIFF lists the plan, else frame 3. */
@Composable
internal fun PurchaseConfirmContent(confirm: PurchaseConfirm, offering: Offering?, onTryAgain: () -> Unit = {}, onDone: () -> Unit) {
  val plan = offering?.items?.firstOrNull { it.id == confirm.item }
  val confirmed = !confirm.waiting && confirm.words == null && plan != null
  Column(
    Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 20.dp, vertical = 12.dp)
      .testTag(if (confirmed) PURCHASE_CONFIRMED else PURCHASE_WAITING),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    if (confirmed) {
      Box(Modifier.size(56.dp).background(Theme.ok, CircleShape), contentAlignment = Alignment.Center) {
        Icon(painterResource(R.drawable.ic_tick), contentDescription = null, tint = Color.White, modifier = Modifier.size(28.dp))
      }
      Text(Words.Billing.confirmedTitle(KiffMapping.visible(plan!!.name)), style = scaled(22, FontWeight.Bold, Theme.ink), textAlign = TextAlign.Center)
      plan.line.takeIf { it.isNotBlank() }?.let { Text(KiffMapping.visible(it), style = scaled(15, color = Theme.soft), textAlign = TextAlign.Center) }
      Text(Words.Billing.confirmedStart, style = scaled(15, color = Theme.soft), textAlign = TextAlign.Center)
      PrimaryButton(Words.Common.done, onDone, Modifier.fillMaxWidth().testTag(PURCHASE_DONE))
    } else {
      if (confirm.words == null && !confirm.notAdded) CircularProgressIndicator(Modifier.size(40.dp), color = Theme.amber, trackColor = Theme.amber.copy(alpha = 0.15f))
      Text(Words.Billing.almostTitle, style = scaled(22, FontWeight.Bold, Theme.ink), textAlign = TextAlign.Center)
      val line = confirm.words ?: if (confirm.notAdded) Words.Billing.notAddedPlay else Words.Billing.almostPlay
      Text(KiffMapping.visible(line), style = scaled(15, color = Theme.soft), textAlign = TextAlign.Center)
      if (confirm.notAdded) PrimaryButton(Words.Common.tryAgain, onTryAgain, Modifier.fillMaxWidth().testTag(PURCHASE_TRY_AGAIN))
      OutlineButton(Words.Common.done, onDone, Modifier.fillMaxWidth().testTag(PURCHASE_DONE))
    }
  }
}
