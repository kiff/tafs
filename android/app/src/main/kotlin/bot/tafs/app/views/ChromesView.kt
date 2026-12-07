package bot.tafs.app.views

import android.app.Activity
import android.view.WindowManager
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.AppModel.ChromePairingInProgress
import bot.tafs.app.app.AppModel.ChromePairingStep
import bot.tafs.app.app.AppState
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.drive.confirms
import bot.tafs.app.kiff.Chrome
import bot.tafs.app.kiff.ChromeOffer
import bot.tafs.app.kiff.ChromePairing
import bot.tafs.app.model.Words
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

const val CHROMES_SHEET = "chromes-sheet"
const val CHROME_CODE = "chrome-code"
const val CHROME_CODE_COPY = "chrome-code-copy"
const val CHROME_PAIR = "chrome-pair"
const val CHROME_CONFIRM = "chrome-confirm"
const val CHROME_REPLACE = "chrome-replace"
const val CHROME_REPLACE_NONE = "chrome-replace-none"
const val CHROME_QR_SCAN = "chrome-qr-scan"
const val CHROME_QR_TYPE = "chrome-qr-type"
const val CHROME_QR_TYPED = "chrome-qr-typed"
const val CHROME_QR_TYPED_GO = "chrome-qr-typed-go"
const val CHROME_QR_MATCH = "chrome-qr-match"
const val CHROME_QR_YES = "chrome-qr-yes"
const val CHROME_QR_NO = "chrome-qr-no"

/** The typed fallback's length with its separators (25 characters in groups of four), with room for stray spaces. */
private const val CHROME_TYPED_MAX = 40

/** How often the sheet reads a pairing while the owner types its code in Chrome. */
private const val PAIRING_READ_MS = 2_000L

/**
 * Account › Chrome, as iOS's `ChromesView` and `PairChromeView` (docs/android-app.md, "Pairing a Chrome"; the contract is
 * docs/chrome.md): the Chromes paired to the account, with Unpair, and Pair a Chrome. The phone shows the code, whose secret it
 * never sends; it shows a Chrome only once that Chrome's proof holds under the secret, and one fingerprint naming it signs the
 * confirmation. Nothing here decides: planque keeps the pairings, and the extension checks this phone's signature itself.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChromesSheet(
  state: AppState,
  refresh: suspend () -> Unit,
  open: suspend () -> ChromePairingInProgress?,
  step: suspend (ChromePairingInProgress) -> ChromePairingStep,
  confirm: suspend (ChromePairingInProgress, ChromeOffer, String, Chrome?, List<ChromePairing.Carried>) -> Boolean,
  moves: (Chrome) -> List<ChromePairing.Carried>,
  remove: suspend (Chrome) -> Unit,
  onClose: () -> Unit,
  // Pairing by QR (docs/chrome.md, "Pairing by QR"): the Chrome shows the code, this phone reads and claims it, and the owner
  // compares the match code on both screens before anything is signed. [scan] is null where no scanner can open.
  claimQr: suspend (String, Boolean) -> AppModel.ChromeQrOutcome = { _, _ -> AppModel.ChromeQrOutcome.NotACode },
  cancelQr: suspend (ChromePairingInProgress) -> Unit = {},
  scan: (suspend () -> String?)? = null,
  // Ends a claimed QR pairing the sheet is closed on, in the model's scope (the sheet's ends with it).
  abandonQr: (ChromePairingInProgress) -> Unit = {},
) {
  val scope = rememberCoroutineScope()
  var pairing by remember { mutableStateOf<ChromePairingInProgress?>(null) }
  var current by remember { mutableStateOf<ChromePairingStep>(ChromePairingStep.Waiting) }
  var line by remember { mutableStateOf<String?>(null) }
  var name by remember { mutableStateOf("") }
  var busy by remember { mutableStateOf(false) }
  var removing by remember { mutableStateOf<Chrome?>(null) }
  // A claimed QR pairing whose match code the owner hasn't answered yet, and the typed fallback while it's open.
  var matching by remember { mutableStateOf<AppModel.ChromeQrClaimed?>(null) }
  var typing by remember { mutableStateOf(false) }
  var typed by remember { mutableStateOf("") }
  LaunchedEffect(Unit) { refresh() }
  // What a scanned or typed code led to: the match question, or the line that says why not. The model decides; this draws.
  suspend fun claim(text: String, wasTyped: Boolean) {
    // A scanned code keeps "Code read" on screen while it's checked; the outcome replaces it.
    if (wasTyped) line = null
    when (val outcome = claimQr(text, wasTyped)) {
      is AppModel.ChromeQrOutcome.Claimed -> { line = null; matching = outcome.claimed; typing = false; typed = "" }
      AppModel.ChromeQrOutcome.NotACode -> line = if (wasTyped) Words.Chrome.pairTypeBody else Words.Chrome.pairProofFailed
      AppModel.ChromeQrOutcome.Gone -> line = Words.Chrome.pairCodeGone
      AppModel.ChromeQrOutcome.ProofFailed -> line = Words.Chrome.pairProofFailed
      is AppModel.ChromeQrOutcome.Failed -> line = Words.Chrome.pairNotStarted(why = outcome.why)
    }
  }
  // While a pairing waits, read it: an offer shows only once its proof holds; an expired or refused one ends it. A QR pairing
  // isn't read here: its offer came with the claim, checked against the Chrome that was read, and the owner said its code matches.
  LaunchedEffect(pairing) {
    val p = pairing ?: return@LaunchedEffect
    if (p.qr) return@LaunchedEffect
    current = ChromePairingStep.Waiting
    while (true) {
      val next = step(p)
      current = next
      when (next) {
        ChromePairingStep.Waiting -> delay(PAIRING_READ_MS)
        is ChromePairingStep.Offered -> return@LaunchedEffect
        ChromePairingStep.Refused -> { line = Words.Chrome.refused; pairing = null; return@LaunchedEffect }
        ChromePairingStep.Expired -> { line = Words.Chrome.expired; pairing = null; return@LaunchedEffect }
      }
    }
  }
  // The code's secret stays off screenshots, the recents screen and a screen shared out.
  val activity = LocalContext.current as? Activity
  // A typed code holds the Chrome's secret too, and the match code is the owner's to compare, not a screenshot's.
  val secret = pairing != null || matching != null || typing
  DisposableEffect(secret) {
    if (secret) activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    onDispose { activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
  }
  // The sheet is its own window: the code's secret is kept off it too, not only off the activity behind.
  // Closing with a QR pairing claimed and not confirmed (at the match question, or after Yes) ends it on planque, rather
  // than leaving its code held there until it expires. Not while a confirm is in flight: it may already have reached planque,
  // and a cancel racing it could undo a pairing the owner just signed. That claim ends on its own if the confirm didn't land.
  val close = {
    if (!busy) (matching?.pairing ?: pairing?.takeIf { it.qr })?.let(abandonQr)
    onClose()
  }
  DriveSheet(onDismissRequest = close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Theme.background, secure = secret) {
    Column(Modifier.fillMaxSize().navigationBarsPadding().testTag(CHROMES_SHEET)) {
      Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(Words.Chrome.title, style = scaled(28, FontWeight.Bold, Theme.ink, display = true))
        Text(Words.Common.done, style = scaled(17, FontWeight.SemiBold, Theme.amber), modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = close).padding(top = 8.dp))
      }
      Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        state.chromesError?.let { Panel { Text(it, style = scaled(14, color = Theme.no)) } }
        line?.let { Panel { Text(it, style = scaled(14, color = Theme.ink)) } }
        val p = pairing
        val offered = current as? ChromePairingStep.Offered
        // The pick: the owner's own choice once they've made one; until then its start, from the Chromes as last read (so a list
        // that arrives after the offer still starts on the same profile). Each is per offer.
        var picked by remember(offered?.offer) { mutableStateOf<String?>(null) }
        var touched by remember(offered?.offer) { mutableStateOf(false) }
        val paired = state.chromes.orEmpty()
        val replacingId = if (touched) picked else offered?.let { ChromePairing.replacedBy(it.offer, paired)?.id }
        // The Chrome as planque lists it now, never a copy kept from when it was picked: its connections are what moves.
        val replacing = paired.firstOrNull { it.id == replacingId }
        // Verified once per change of the Chrome or the connections, not on every redraw; the same list is what's signed.
        val moving = remember(replacing, state.grants) { replacing?.let(moves).orEmpty() }
        val m = matching
        when {
          // The match question: the owner compares the four characters with the side panel's before anything is signed. No
          // ends the pairing on planque; Yes goes on to the name and the fingerprint, as a typed code's offer does.
          m != null && p == null -> Panel {
            Column(Modifier.testTag(CHROME_QR_MATCH), verticalArrangement = Arrangement.spacedBy(8.dp)) {
              Text(Words.Chrome.pairMatchQuestion(code = m.match), style = scaled(17, FontWeight.SemiBold, Theme.ink))
              Text(m.match, style = scaled(32, FontWeight.Bold, Theme.ink).copy(fontFamily = FontFamily.Monospace))
              Text(Words.Chrome.offeredSays(browser = m.offer.browser, system = m.offer.os), style = scaled(14, color = Theme.dim))
              Text(Words.Chrome.pairMatchNotPage, style = scaled(14, FontWeight.SemiBold, Theme.amberText))
              Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Text(
                  Words.Chrome.pairMatchYes,
                  style = scaled(17, FontWeight.SemiBold, Theme.amber),
                  modifier = Modifier.heightIn(min = 48.dp).testTag(CHROME_QR_YES).tapping {
                    current = ChromePairingStep.Offered(m.offer)
                    pairing = m.pairing
                    matching = null
                  }.padding(vertical = 12.dp),
                )
                Text(
                  Words.Chrome.pairMatchNo,
                  style = scaled(17, FontWeight.SemiBold, Theme.no),
                  modifier = Modifier.heightIn(min = 48.dp).testTag(CHROME_QR_NO).tapping {
                    matching = null
                    line = Words.Chrome.pairEnded
                    scope.launch { cancelQr(m.pairing) }
                  }.padding(vertical = 12.dp),
                )
              }
            }
          }
          p != null && offered != null -> Panel {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
              Text(Words.Chrome.offeredTitle, style = scaled(17, FontWeight.SemiBold, Theme.ink))
              Text(Words.Chrome.offeredSays(browser = offered.offer.browser, system = offered.offer.os), style = scaled(14, color = Theme.dim))
              OutlinedTextField(name, bot.tafs.app.drive.driveTyped({ name = it.take(ChromePairing.NAME_MAX) }), label = { Text(Words.Chrome.nameLabel) }, singleLine = true, modifier = Modifier.fillMaxWidth())
              // Re-pairing replaces, never adds ("Your Chrome" 1, docs/chrome.md): the owner picks which paired Chrome this one
              // replaces, starting on the same profile, else the one alike; with none picked it's a new Chrome, as before.
              if (paired.isNotEmpty()) {
                Text(Words.Chrome.replaceTitle, style = scaled(15, FontWeight.SemiBold, Theme.ink), modifier = Modifier.padding(top = 4.dp))
                paired.forEach { c -> ReplaceRow(bot.tafs.app.kiff.KiffMapping.visible(c.name), selected = replacing?.id == c.id, enabled = !busy, tag = "$CHROME_REPLACE-${c.id}") { picked = c.id; touched = true } }
                ReplaceRow(Words.Chrome.replaceNone, selected = replacing == null, enabled = !busy, tag = CHROME_REPLACE_NONE) { picked = null; touched = true }
                replacing?.let { old ->
                  // What moves is what this phone signed for the old Chrome, checked with its own key; the rest ends with it.
                  val sites = moving.flatMap { it.sites }.distinct()
                  if (sites.isNotEmpty()) Text(Words.Chrome.replaceMoves(sites = sites.joinToString(", ")), style = scaled(14, color = Theme.soft))
                  Text(Words.Chrome.replaceUnpairs(name = old.name), style = scaled(14, color = Theme.soft))
                }
              }
              Text(
                Words.Chrome.confirm,
                style = scaled(17, FontWeight.SemiBold, if (busy) Theme.dim else Theme.amber),
                modifier = Modifier.heightIn(min = 48.dp).testTag(CHROME_CONFIRM).confirms().tapping(enabled = !busy) {
                  busy = true
                  scope.launch {
                    val done = confirm(p, offered.offer, name, replacing, moving)
                    busy = false
                    if (done) {
                      line = Words.Chrome.paired(name = ChromePairing.name(name, Words.Chrome.browserOn(browser = offered.offer.browser, system = offered.offer.os)))
                      pairing = null
                      name = ""
                      refresh()
                    }
                  }
                }.padding(vertical = 12.dp),
              )
            }
          }
          p != null -> Panel {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
              Text(Words.Chrome.codeTitle, style = scaled(17, FontWeight.SemiBold, Theme.ink))
              // Selectable, and copied with one tap: the code is typed on another device, so it's carried there on the clipboard
              // (the owner's ask, 22 Nov). As a key is: marked sensitive, and off the clipboard after its minute if still tafs's.
              androidx.compose.foundation.text.selection.SelectionContainer {
                Text(p.code, style = scaled(32, FontWeight.Bold, Theme.ink).copy(fontFamily = FontFamily.Monospace), modifier = Modifier.testTag(CHROME_CODE))
              }
              var copied by remember(p.code) { mutableStateOf(false) }
              val context = LocalContext.current
              Text(
                if (copied) Words.Common.copied else Words.Common.copy,
                style = scaled(15, FontWeight.SemiBold, Theme.amber),
                modifier = Modifier.heightIn(min = 44.dp).testTag(CHROME_CODE_COPY).tapping {
                  copyKeyForAMinute(context, p.code, label = CHROME_CODE_CLIP)
                  copied = true
                }.padding(top = 10.dp),
              )
              Text(Words.Chrome.codeBody, style = scaled(14, color = Theme.dim))
              Text(Words.Chrome.onlyYours, style = scaled(14, FontWeight.SemiBold, Theme.amberText))
              Text(Words.Chrome.profileNote, style = scaled(13, color = Theme.dim))
              Text(Words.Chrome.waiting, style = scaled(14, color = Theme.dim))
            }
          }
          else -> {
            val list = state.chromes.orEmpty()
            if (list.isEmpty()) Text(Words.Chrome.none, style = scaled(14, color = Theme.dim), modifier = Modifier.padding(horizontal = 4.dp))
            list.forEach { chrome ->
              Panel {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(bot.tafs.app.kiff.KiffMapping.visible(chrome.name), style = scaled(15, FontWeight.SemiBold, Theme.ink))
                    if (!chrome.browser.isNullOrBlank()) Text(Words.Chrome.browserOn(browser = chrome.browser, system = chrome.os.orEmpty()), style = scaled(13, color = Theme.dim))
                    // What it's used for ("Your Chrome" 4): the sites of the connections planque lists on it.
                    bot.tafs.app.kiff.chromeSites(chrome.connections).takeIf { it.isNotEmpty() }?.let { Text(Words.Chrome.usedFor(sites = it), style = scaled(13, color = Theme.soft)) }
                  }
                  Text(Words.Chrome.remove, style = scaled(15, FontWeight.SemiBold, Theme.no), modifier = Modifier.heightIn(min = 44.dp).confirms().tapping { removing = chrome }.padding(top = 8.dp))
                }
              }
            }
            // Pairing by QR: the side panel shows the code, this phone scans it, or the owner types the code it shows.
            if (scan != null) {
              Text(
                Words.Chrome.pairScanTitle,
                style = scaled(15, FontWeight.SemiBold, if (busy) Theme.dim else Theme.amber),
                modifier = Modifier.heightIn(min = 44.dp).testTag(CHROME_QR_SCAN).confirms().tapping(enabled = !busy) {
                  busy = true
                  line = null
                  scope.launch {
                    val text = try {
                      scan()
                    } catch (e: kotlinx.coroutines.CancellationException) {
                      throw e
                    } catch (_: Exception) {
                      // No scanner opened (Google's scanner missing or unavailable): the code can still be typed.
                      line = Words.Chrome.pairScannerOff
                      typing = true
                      null
                    }
                    when {
                      text == null -> Unit
                      // The scanner came back with no text: said at once, never a scan that does nothing.
                      text.isEmpty() -> line = Words.Chrome.pairNoCodeRead
                      else -> {
                        // Read: said at once, while the Chrome behind it is checked, then the match question or why not.
                        line = Words.Chrome.pairCodeRead
                        claim(text, wasTyped = false)
                      }
                    }
                    busy = false
                  }
                }.padding(horizontal = 4.dp, vertical = 10.dp),
              )
              Text(Words.Chrome.pairScanBody, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 4.dp))
            }
            if (typing) {
              Panel {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedTextField(
                    typed,
                    bot.tafs.app.drive.driveTyped({ typed = it.take(CHROME_TYPED_MAX) }),
                    label = { Text(Words.Chrome.pairTypeBody) },
                    singleLine = true,
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                      capitalization = androidx.compose.ui.text.input.KeyboardCapitalization.Characters,
                      autoCorrectEnabled = false,
                    ),
                    modifier = Modifier.fillMaxWidth().testTag(CHROME_QR_TYPED),
                  )
                  Text(
                    Words.Common.next,
                    style = scaled(15, FontWeight.SemiBold, if (busy || typed.isBlank()) Theme.dim else Theme.amber),
                    modifier = Modifier.heightIn(min = 44.dp).testTag(CHROME_QR_TYPED_GO).confirms().tapping(enabled = !busy && typed.isNotBlank()) {
                      busy = true
                      scope.launch {
                        claim(typed, wasTyped = true)
                        busy = false
                      }
                    }.padding(vertical = 10.dp),
                  )
                }
              }
            } else {
              Text(
                Words.Chrome.pairTypeInstead,
                style = scaled(15, FontWeight.SemiBold, if (busy) Theme.dim else Theme.amber),
                modifier = Modifier.heightIn(min = 44.dp).testTag(CHROME_QR_TYPE).tapping(enabled = !busy) { typing = true; line = null }
                  .padding(horizontal = 4.dp, vertical = 10.dp),
              )
            }
            Text(
              Words.Chrome.pair,
              style = scaled(15, FontWeight.SemiBold, if (busy) Theme.dim else Theme.amber),
              modifier = Modifier.heightIn(min = 44.dp).testTag(CHROME_PAIR).confirms().tapping(enabled = !busy) {
                busy = true
                line = null
                scope.launch {
                  pairing = open()
                  busy = false
                }
              }.padding(horizontal = 4.dp, vertical = 10.dp),
            )
          }
        }
        Text(Words.Chrome.footer, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 4.dp))
      }
    }
  }
  removing?.let { chrome ->
    bot.tafs.app.drive.DriveAlert(
      onDismissRequest = { removing = null },
      title = { Text(Words.Chrome.removeNamed(name = chrome.name)) },
      // What unpairing ends ("Your Chrome" 3): the connections planque lists on it, which come back only by connecting again.
      text = bot.tafs.app.kiff.chromeSites(chrome.connections).takeIf { it.isNotEmpty() }?.let { ends -> { Text(Words.Chrome.unpairEnds(sites = ends)) } },
      confirmButton = { TextButton(onClick = { removing = null; scope.launch { remove(chrome) } }, modifier = Modifier.confirms()) { Text(Words.Chrome.remove, color = Theme.no) } },
      dismissButton = { TextButton({ removing = null }) { Text(Words.Common.cancel) } },
    )
  }
}

/** One answer to "Replaces": a paired Chrome, or a new one. Amber and ticked when picked. */
@Composable
private fun ReplaceRow(words: String, selected: Boolean, enabled: Boolean, tag: String, onClick: () -> Unit) {
  Row(
    Modifier.fillMaxWidth().heightIn(min = 44.dp).testTag(tag)
      .tapping(enabled = enabled, role = androidx.compose.ui.semantics.Role.RadioButton, onClick = onClick)
      .semantics { this.selected = selected },
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    Text(if (selected) "◉" else "○", style = scaled(17, FontWeight.SemiBold, if (selected) Theme.amber else Theme.dim))
    Text(words, style = scaled(15, if (selected) FontWeight.SemiBold else FontWeight.Normal, Theme.ink), modifier = Modifier.weight(1f))
  }
}
