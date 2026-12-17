package bot.tafs.app.views

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.Meter
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.kiff.Ready
import bot.tafs.app.kiff.ReadyStep
import bot.tafs.app.model.Words

const val READY_CHECKLIST = "ready.checklist"
const val READY_HIDE = "ready.hide"
const val READY_OPTIONAL_TOGGLE = "ready.optional-toggle"
fun readyStepTag(id: String) = "ready.step.$id"
fun readyGoTag(id: String) = "ready.go.$id"
fun readyWorkingTag(id: String) = "ready.working.$id"

/** A step's words: its title, why it matters (the five required only) and its one button's label, all from the catalog. */
internal data class ReadyStepWords(val title: String, val why: String?, val go: String?)

internal fun readyStepWords(id: String): ReadyStepWords? = when (id) {
  "plan" -> ReadyStepWords(Words.Usage.choosePlan, Words.Ready.planWhy, Words.Common.choose)
  "alerts" -> ReadyStepWords(Words.NeedsYou.turnAlerts, Words.Ready.alertsWhy, Words.Settings.AlertsOff.turnOn)
  "app" -> ReadyStepWords(Words.Ready.app, Words.Ready.appWhy, Words.Connect.Apps.connect)
  "job" -> ReadyStepWords(Words.Ready.job, Words.Ready.jobWhy, Words.Coach.start)
  "card" -> ReadyStepWords(Words.Ready.card, Words.Ready.cardWhy, Words.Ready.review)
  "chrome" -> ReadyStepWords(Words.Chrome.pair, null, null)
  "computer" -> ReadyStepWords(Words.Ready.computer, null, null)
  "watch" -> ReadyStepWords(Words.Ready.watch, null, null)
  else -> null
}

/** Whether Home draws the checklist: tafs cloud sent steps this app knows, not every required one is done, and this phone didn't hide it. */
internal fun showsReady(ready: Ready?, hidden: Boolean): Boolean = ready != null && !hidden && ready.required.isNotEmpty() && !ready.complete

/**
 * Whether Home, shown again after a step's own screen, reads tafs cloud's steps again: only after Home was left, and only while
 * the checklist isn't hidden on this phone and isn't complete. Steps not read yet (`null`: the first read failed, or tafs cloud
 * sent none) are read again too, so a failed read is tried again on the way back.
 */
internal fun readsReadyOnReturn(left: Boolean, ready: Ready?, hidden: Boolean): Boolean = left && !hidden && (ready == null || !ready.complete)

/**
 * "Get tafs ready", at the top of Home (app 1.2, the owner's approved mockup): "N of 5 done" with a bar, then each required step
 * with why and one button, and the optional ones (Chrome, the computer, the watch) behind Show. Every tick is tafs cloud's state
 * (`GET /v1/ready`): a step is done only when tafs cloud says `done`, so it agrees on every device, and one it couldn't read is to
 * do. Hide puts it away on this phone; it also leaves once every required step is done. [working] is the step whose button is
 * running now (alerts turning on, then its steps read again): a spinner in place of its button, so the tap shows at once.
 */
@Composable
internal fun ReadyChecklist(ready: Ready, onStep: (String) -> Unit, onHide: () -> Unit, modifier: Modifier = Modifier, working: String? = null) {
  var optionalOpen by rememberSaveable { mutableStateOf(false) }
  val required = ready.required
  val optional = ready.shown.filter { it.optional }
  Panel(modifier.testTag(READY_CHECKLIST)) {
    Row(verticalAlignment = Alignment.CenterVertically) {
      Text(Words.Ready.title, style = scaled(18, FontWeight.SemiBold, Theme.ink), modifier = Modifier.weight(1f))
      Text(Words.Record.hide, style = scaled(14, FontWeight.SemiBold, Theme.amberText),
        modifier = Modifier.tapping { onHide() }.padding(vertical = 6.dp).testTag(READY_HIDE))
    }
    Text(Words.Ready.progress(ready.done.toString(), required.size.toString()), style = scaled(13, color = Theme.soft))
    Meter(if (required.isEmpty()) 0.0 else ready.done.toDouble() / required.size, Theme.amber)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 4.dp)) {
      required.forEach { step -> ReadyRow(step, onStep, working == step.id) }
    }
    if (optional.isNotEmpty()) {
      Row(
        Modifier.fillMaxWidth().heightIn(min = 40.dp).tapping { optionalOpen = !optionalOpen }.testTag(READY_OPTIONAL_TOGGLE),
        verticalAlignment = Alignment.CenterVertically,
      ) {
        Text(Words.Ready.optional, style = scaled(13, color = Theme.soft), modifier = Modifier.weight(1f))
        Text(if (optionalOpen) Words.Record.hide else Words.Record.show, style = scaled(13, FontWeight.SemiBold, Theme.amberText))
      }
      if (optionalOpen) Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { optional.forEach { step -> ReadyRow(step, onStep, working == step.id) } }
    }
    Text(Words.Ready.leaves, style = scaled(12, color = Theme.dim))
  }
}

/** One step: a tick once tafs cloud says it's done, else its title, why and its button (an optional step's whole row is its button). */
@Composable
private fun ReadyRow(step: ReadyStep, onStep: (String) -> Unit, working: Boolean = false) {
  val words = readyStepWords(step.id) ?: return
  Row(
    Modifier.fillMaxWidth().testTag(readyStepTag(step.id))
      .then(if (!step.done && !working && words.go == null) Modifier.heightIn(min = 40.dp).tapping { onStep(step.id) } else Modifier),
    verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    Text(if (step.done) "✓" else "○", style = scaled(15, FontWeight.SemiBold, if (step.done) Theme.ok else Theme.dim))
    Column(Modifier.weight(1f)) {
      Text(words.title, style = scaled(15, if (step.done) FontWeight.Normal else FontWeight.SemiBold, if (step.done) Theme.soft else Theme.ink))
      if (!step.done) words.why?.let { Text(it, style = scaled(13, color = Theme.soft)) }
    }
    if (!step.done && working) {
      CircularProgressIndicator(
        Modifier.padding(vertical = 10.dp).size(20.dp).testTag(readyWorkingTag(step.id)), color = Theme.amber, strokeWidth = 2.dp,
      )
    } else if (!step.done) words.go?.let {
      Text(it, style = scaled(14, FontWeight.SemiBold, Theme.amberText),
        modifier = Modifier.heightIn(min = 40.dp).tapping { onStep(step.id) }.padding(vertical = 8.dp).testTag(readyGoTag(step.id)))
    }
  }
}
