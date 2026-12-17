package bot.tafs.app.views

import bot.tafs.app.design.tapping
import androidx.compose.ui.platform.testTag
import bot.tafs.app.model.Words
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.model.ErrorWords
import android.content.ClipData
import android.content.Intent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.Dot
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.kiff.ReceiptCheck
import bot.tafs.app.kiff.ReceiptSteps
import bot.tafs.app.model.ReceiptWords
import bot.tafs.app.model.RecordEntry
import bot.tafs.app.model.shownDate
import bot.tafs.app.model.zone
import java.time.Instant
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.launch

/** Reads KIFF's receipt for a Record line, by its trace id, as KIFF wrote it; null signed out and in the sample. */
val LocalReceipt = staticCompositionLocalOf<(suspend (String) -> ByteArray)?> { null }

/** Reads and checks KIFF's receipt for a purchase, by its case (docs/purchases.md); null signed out and in the sample. */
val LocalPurchaseReceipt =
  staticCompositionLocalOf<(suspend (String) -> Pair<bot.tafs.app.kiff.PurchaseReceipt, bot.tafs.app.kiff.PurchaseReceipt.Check>?)?> { null }

/**
 * The pictures kept before a Record line's Chrome steps (docs/android-app.md, "The picture before a step"): [list] reads an
 * operation's (its `proposalId`), [load] one step's picture. null signed out and in the sample.
 */
class ChromeShots(val list: suspend (String) -> List<bot.tafs.app.kiff.ChromeShotRef>, val load: suspend (String) -> bot.tafs.app.kiff.ChromeScreenshot?)

val LocalChromeShots = staticCompositionLocalOf<ChromeShots?> { null }

const val RECEIPT_SHOT_OPEN = "receipt-shot-open"
const val RECEIPT_SHOT_CLOUD = "receipt-shot-cloud"

/** Reports a payment (taf id, receipt's trace id): true when tafs cloud took it; null signed out and in the sample. */
val LocalReportPayment = staticCompositionLocalOf<(suspend (String, String) -> Boolean)?> { null }

/**
 * A purchase's receipt, every word KIFF's: its state ("Bought", "Not known yet"), its line, then what was allowed, the card, the
 * order and refunds; under them, the phone's check of KIFF's signature against the keys pinned in the app. A receipt that doesn't
 * check is never shown as checked; one this app can't read says so.
 */
@Composable
private fun PurchaseReceiptPanel(case: String, state: AppState) {
  val load = LocalPurchaseReceipt.current
  var read by remember(case) { mutableStateOf<Pair<bot.tafs.app.kiff.PurchaseReceipt, bot.tafs.app.kiff.PurchaseReceipt.Check>?>(null) }
  var problem by remember(case) { mutableStateOf<String?>(null) }
  var loaded by remember(case) { mutableStateOf(false) }
  LaunchedEffect(case) {
    if (load == null || state.mode != Mode.kiff) return@LaunchedEffect
    try {
      read = load(case)
      if (read == null) problem = Words.Receipt.Check.unreadable
    } catch (e: kotlinx.coroutines.CancellationException) {
      throw e
    } catch (e: Exception) {
      problem = Words.Receipt.notLoaded(ErrorWords.of(e))
    } finally {
      loaded = true
    }
  }
  val r = read
  if (r == null) {
    if (load != null && state.mode == Mode.kiff) {
      Panel(modifier = Modifier.testTag("purchase-receipt")) {
        Text(problem ?: Words.Receipt.checkingOnDevice(bot.tafs.app.model.ThisDevice.word), style = scaled(13, color = Theme.soft))
      }
    }
    return
  }
  val (receipt, check) = r
  val ok = check == bot.tafs.app.kiff.PurchaseReceipt.Check.Verified
  Panel(stroke = if (ok) Theme.ok.copy(alpha = 0.4f) else Theme.line, modifier = Modifier.testTag("purchase-receipt")) {
    when (check) {
      // Checked: KIFF's state as the headline, then its lines, then what the check found.
      bot.tafs.app.kiff.PurchaseReceipt.Check.Verified -> {
        Text(receipt.words.state, style = scaled(15, FontWeight.SemiBold, Theme.ink))
        Text(receipt.words.line, style = scaled(14, color = Theme.ink))
        receipt.words.lines.forEach { Text(it, style = scaled(13, color = Theme.soft)) }
        Text(Words.Receipt.checkedOnDevice(bot.tafs.app.model.ThisDevice.word), style = scaled(13, FontWeight.SemiBold, Theme.ok))
        Text(Words.Receipt.checkedWhy, style = scaled(12, color = Theme.soft))
      }
      // Not checked (a key this app doesn't hold): that first, then KIFF's words, muted, never a headline.
      bot.tafs.app.kiff.PurchaseReceipt.Check.UnknownKey -> {
        Text(Words.Receipt.Check.unknownSignature, style = scaled(13, FontWeight.SemiBold, Theme.soft))
        (listOf(receipt.words.state, receipt.words.line) + receipt.words.lines).forEach { Text(it, style = scaled(13, color = Theme.soft)) }
      }
      // Changed, or another case's: its words can't be relied on, so only what the check found is drawn.
      bot.tafs.app.kiff.PurchaseReceipt.Check.Changed, bot.tafs.app.kiff.PurchaseReceipt.Check.OtherCase -> {
        Text(Words.Receipt.doesntCheckOut, style = scaled(13, FontWeight.SemiBold, Theme.no))
        Text(Words.Receipt.changed, style = scaled(12, color = Theme.soft))
      }
    }
  }
}

private fun seconds(at: Instant): String = DateTimeFormatter.ofPattern("HH:mm:ss", Locale.getDefault()).format(at.atZone(zone))

/**
 * One line of the Record, as a sheet (kiff/tafs#167, as iOS's `ReceiptView`): the facts, what happened, and KIFF's receipt,
 * checked on this phone (`ReceiptCheck`). Nothing opens outside the app.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReceiptSheet(entry: RecordEntry, state: AppState, onClose: () -> Unit) {
  val load = LocalReceipt.current
  val scope = rememberCoroutineScope()
  // KIFF's receipt as it wrote it, and the phone's check of it.
  var raw by remember { mutableStateOf<ByteArray?>(null) }
  var check by remember { mutableStateOf<ReceiptCheck?>(null) }
  var problem by remember { mutableStateOf<String?>(null) }
  val trace = entry.receipt?.traceId

  suspend fun loadReceipt() {
    if (trace == null || load == null) return
    problem = null
    try {
      val data = load(trace)
      raw = data
      check = ReceiptCheck.check(data)
    } catch (e: kotlinx.coroutines.CancellationException) {
      throw e
    } catch (e: Exception) {
      problem = Words.Receipt.notLoaded(ErrorWords.of(e))
    }
  }
  LaunchedEffect(trace) { if (state.mode == Mode.kiff) loadReceipt() }
  val steps = raw?.let(ReceiptSteps::of).orEmpty()
  // The pictures kept before this operation's Chrome steps: a link for each, none while planque keeps none or can't be read.
  val chromeShots = LocalChromeShots.current
  var shots by remember { mutableStateOf<List<bot.tafs.app.kiff.ChromeShotRef>>(emptyList()) }
  var openShot by remember { mutableStateOf<String?>(null) }
  LaunchedEffect(entry.proposalId) {
    val op = entry.proposalId
    if (op != null && chromeShots != null && state.mode == Mode.kiff) {
      shots = try {
        chromeShots.list(op)
      } catch (e: kotlinx.coroutines.CancellationException) {
        throw e
      } catch (_: Exception) {
        emptyList()
      }
    }
  }
  openShot?.let { step -> chromeShots?.let { c -> ChromeShotSheet(load = { c.load(step) }, onClose = { openShot = null }) } }

  DriveSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Theme.background) {
    Column(
      Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Dot(entry.kind.color, 10.dp)
        Text(ReceiptWords.state(entry), style = scaled(14, FontWeight.SemiBold, entry.kind.color), modifier = Modifier.padding(start = 8.dp).weight(1f))
        Text(Words.Common.done, style = scaled(17, FontWeight.SemiBold, Theme.amber), modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = onClose).padding(top = 10.dp))
      }
      Text(entry.titleWithAmount, style = scaled(28, FontWeight.Bold, Theme.ink, display = true))
      entry.purchaseCase?.let { case -> PurchaseReceiptPanel(case, state) }
      ReportPayment(entry, state)
      Panel {
        Fact(Words.Receipt.Fact.taf, state.taf(entry.tafId)?.name ?: "–")
        Fact(Words.Receipt.Fact.at, "${shownDate(entry.at)}, ${seconds(entry.at)}")
        entry.onValue?.let { Fact(Words.Receipt.Fact.on, "${(entry.onArg ?: "").replace("_", " ")} $it".trim()) }
        Fact(Words.Receipt.Fact.outcome, ReceiptWords.outcome(entry), bold = true)
        // KIFF's words, never its codes.
        entry.reason?.let { Fact(Words.Receipt.Fact.why, it) }
        Fact(Words.Receipt.Fact.decidedBy, ReceiptWords.decidedBy(entry, state.mode == Mode.kiff))
      }
      if (steps.isNotEmpty() && ReceiptSteps.showsWhatHappened(check, entry, steps)) {
        Eyebrow(Words.Receipt.whatHappened)
        Column {
          steps.forEach { step ->
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
              Dot(Theme.dim, 8.dp, Modifier.padding(top = 6.dp))
              Column(Modifier.padding(bottom = 10.dp)) {
                Text(step.words.replaceFirstChar { it.uppercase() }, style = scaled(14, color = Theme.ink))
                step.at?.let { Text(seconds(it), style = scaled(12, color = Theme.dim, mono = true)) }
              }
            }
          }
        }
      }
      shots.forEach { shot ->
        Column(Modifier.heightIn(min = 44.dp).tapping(onClick = { openShot = shot.step }).testTag(RECEIPT_SHOT_OPEN)) {
          Text(Words.Chrome.shotOpen, style = scaled(15, FontWeight.SemiBold, Theme.amber))
          // Which browser took it: the cloud browser's says so; the person's own Chrome's has no line.
          shotMark(shot.hosted)?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.testTag(RECEIPT_SHOT_CLOUD)) }
        }
      }
      entry.signature?.let { signature ->
        Panel(stroke = Theme.ok.copy(alpha = 0.4f)) {
          Text(Words.Receipt.signedOnPhone, style = scaled(14, FontWeight.SemiBold, Theme.ok))
          Text(Words.Receipt.signedOnPhoneWhy, style = scaled(13, color = Theme.soft))
          Text(signature, style = scaled(11, color = Theme.dim, mono = true), maxLines = 3)
        }
      }
      if (entry.receipt != null) {
        val mismatch = if (check is ReceiptCheck.Verified) ReceiptSteps.mismatch(entry, steps) else null
        when (val c = check) {
          is ReceiptCheck.Verified -> if (mismatch != null) Failed(mismatch, entry, raw, steps, null) else Panel(stroke = Theme.ok.copy(alpha = 0.4f)) {
            Text(Words.Receipt.checked, style = scaled(14, FontWeight.SemiBold, Theme.ok))
            Text(
              Words.Receipt.checkedWhy,
              style = scaled(13, color = Theme.soft),
            )
            Facts(entry, raw)
            FullReceipt(entry, raw, steps, c.signer)
            ReceiptButtons(raw, share = true)
          }
          ReceiptCheck.NotSignedYet -> Panel {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
              Dot(Theme.amber, 9.dp)
              Text(Words.Receipt.notSignedYet, style = scaled(14, FontWeight.SemiBold, Theme.ink))
            }
            Text(Words.Receipt.signsWithin, style = scaled(13, color = Theme.soft))
            if (java.time.Duration.between(entry.at, Instant.now()).toMinutes() > 10) {
              Text(Words.Receipt.ifItStays, style = scaled(13, color = Theme.soft))
              Text(trace.orEmpty(), style = scaled(11, color = Theme.dim, mono = true))
            }
            OutlineButton(Words.Approval.checkAgain, { scope.launch { loadReceipt() } })
          }
          is ReceiptCheck.Failed -> Failed(Words.Receipt.changed, entry, raw, steps, null)
          null -> Panel {
            val p = problem
            if (p != null) {
              Text(p, style = scaled(13, color = Theme.no))
              OutlineButton(Words.Common.tryAgain, { scope.launch { loadReceipt() } })
            } else if (state.mode == Mode.kiff) {
              Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CircularProgressIndicator(Modifier.size(14.dp), color = Theme.amber, strokeWidth = 2.dp)
                Text(Words.Receipt.checkingOnDevice(bot.tafs.app.model.ThisDevice.word), style = scaled(13, color = Theme.soft))
              }
            }
          }
        }
      }
    }
  }
}

/**
 * "Report this payment" (docs/record.md), only where tafs cloud offers it: the button, then the approved sheet (what was paid and
 * when, and that the taf is halted until the person has looked), then the done line. No signature: it only stops things, and
 * resuming stays behind the phone. A report that didn't go through says so and changes nothing; sending again is safe.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ReportPayment(entry: RecordEntry, state: AppState) {
  // Kept by the entry's id, before reading the offer: the list read again after a report brings the entry back without one, and
  // the done line stays while this sheet is open.
  var done by remember(entry.id) { mutableStateOf(false) }
  val taf = state.taf(entry.tafId)?.name ?: "–"
  if (done) {
    Panel(stroke = Theme.amber.copy(alpha = 0.5f)) { Text(Words.Record.Report.done(taf), style = scaled(14, color = Theme.ink)) }
    return
  }
  val offer = entry.report?.takeIf { entry.reportedAt == null } ?: return
  val send = LocalReportPayment.current ?: return
  val scope = rememberCoroutineScope()
  var asking by remember { mutableStateOf(false) }
  var sending by remember { mutableStateOf(false) }
  var failed by remember { mutableStateOf(false) }
  OutlineButton(Words.Record.Report.button, { failed = false; asking = true }, color = Theme.amberText)
  if (!asking) return
  val made = runCatching { Instant.parse(offer.at) }.getOrNull() ?: entry.madeAt ?: entry.at
  DriveSheet(onDismissRequest = { if (!sending) asking = false }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Theme.background) {
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
      Text(Words.Record.Report.title, style = scaled(24, FontWeight.Bold, Theme.ink, display = true))
      Text(Words.Record.Report.intro(taf, entry.amountText ?: "–", shownDate(made)), style = scaled(15, color = Theme.ink))
      if (failed) Text(Words.Record.Report.failed, style = scaled(13, color = Theme.no))
      OutlineButton(Words.Record.Report.submit(taf), {
        // One report per tap, however quickly it's tapped twice.
        if (sending) return@OutlineButton
        sending = true
        scope.launch {
          val ok = try { send(entry.tafId, offer.traceId) } finally { sending = false }
          if (ok) { asking = false; done = true } else failed = true
        }
      }, color = Theme.amberText, enabled = !sending)
      OutlineButton(Words.Common.cancel, { asking = false }, enabled = !sending)
    }
  }
}

@Composable
private fun Fact(name: String, value: String, bold: Boolean = false) {
  Row(Modifier.fillMaxWidth()) {
    Text(name, style = scaled(13, color = Theme.dim), modifier = Modifier.width(96.dp))
    Text(value, style = scaled(14, if (bold) FontWeight.SemiBold else FontWeight.Normal, Theme.ink), modifier = Modifier.weight(1f))
  }
}

@Composable
private fun Failed(why: String, entry: RecordEntry, raw: ByteArray?, steps: List<bot.tafs.app.kiff.ReceiptStep>, signer: String?) {
  Panel(stroke = Theme.no.copy(alpha = 0.5f)) {
    Text(Words.Receipt.doesntCheckOut, style = scaled(14, FontWeight.SemiBold, Theme.no))
    Text(why, style = scaled(13, color = Theme.soft))
    Facts(entry, raw)
    FullReceipt(entry, raw, steps, signer)
    ReceiptButtons(raw, share = false)
  }
}

/** The decision and when it was issued; the receipt's id and signer are under "Show the full receipt": ids aren't for reading at a glance. */
@Composable
private fun Facts(entry: RecordEntry, raw: ByteArray?) {
  val issued = raw?.let { field(it, "issued_at") }?.let { runCatching { Instant.parse(it) }.getOrNull() }
  val lines = listOfNotNull(ReceiptWords.decision(entry), issued?.let { Words.Receipt.issued("${shownDate(it)}, ${seconds(it)}") })
  Text(lines.joinToString(" · "), style = scaled(11, color = Theme.dim, mono = true))
}

/** Every step KIFF signed, with its hash, folded. */
@Composable
private fun FullReceipt(entry: RecordEntry, raw: ByteArray?, steps: List<bot.tafs.app.kiff.ReceiptStep>, signer: String?) {
  if (steps.isEmpty()) return
  var open by remember { mutableStateOf(false) }
  Text(
    if (open) Words.Receipt.hideFull else Words.Receipt.showFull,
    style = scaled(13, FontWeight.SemiBold, Theme.amberText),
    modifier = Modifier.heightIn(min = 44.dp).tapping { open = !open }.padding(top = 12.dp),
  )
  if (!open) return
  val style = scaled(11, color = Theme.dim, mono = true)
  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    Text(listOfNotNull("receipt ${entry.receipt?.traceId.orEmpty()}", signer?.let { "signer ${it.take(6)}…${it.takeLast(4)}" }).joinToString(" · "), style = style)
    steps.forEachIndexed { i, step ->
      // KIFF's signed message, as it signed it: the full receipt is the receipt, not its words.
      Text("${i + 1}  ${step.message} · ${step.at?.let(::seconds).orEmpty()}\n   hash ${step.hash}", style = style)
    }
    raw?.let { attestation(it, "signature") }?.let { sig ->
      Text("✎  trace ${entry.receipt?.traceId.orEmpty()} · secp256k1 + keccak256\n   sig 0x${sig.take(4)}…${sig.takeLast(4)}", style = style)
    }
  }
}

@Composable
private fun ReceiptButtons(raw: ByteArray?, share: Boolean) {
  val text = raw?.let { String(it) } ?: return
  val clipboard = LocalClipboard.current
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    OutlineButton(Words.Receipt.copy, { scope.launch { clipboard.setClipEntry(ClipEntry(bot.tafs.app.model.Res.clip("KIFF receipt", text))) } }, Modifier.weight(1f))
    if (share) OutlineButton(Words.Receipt.share, {
      val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
      context.startActivity(Intent.createChooser(send, Words.Receipt.kiffReceipt).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }, Modifier.weight(1f))
  }
}

private fun field(raw: ByteArray, key: String): String? = runCatching {
  (bot.tafs.app.kiff.KiffClient.json.parseToJsonElement(String(raw)) as kotlinx.serialization.json.JsonObject)[key]
    ?.let { (it as? kotlinx.serialization.json.JsonPrimitive)?.content }
}.getOrNull()

private fun attestation(raw: ByteArray, key: String): String? = runCatching {
  val r = bot.tafs.app.kiff.KiffClient.json.parseToJsonElement(String(raw)) as kotlinx.serialization.json.JsonObject
  ((r["attestation"] as? kotlinx.serialization.json.JsonObject)?.get(key) as? kotlinx.serialization.json.JsonPrimitive)?.content
}.getOrNull()
