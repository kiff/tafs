package bot.tafs.app.views

import bot.tafs.app.design.forward
import bot.tafs.app.design.tapping
import bot.tafs.app.model.Words
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.AppState
import bot.tafs.app.design.Dot
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.TafAvatar
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.model.OverviewWords
import bot.tafs.app.model.answerByWords
import bot.tafs.app.design.PageWidth
import bot.tafs.app.design.pageColumn

/**
 * Overview, on a tablet (as iOS's `OverviewView`): today across the tafs the person uses or oversees. What needs them, then a
 * line per taf with what it does now, its Card as its page says it, and its last result. Each line opens the taf.
 */
@Composable
fun OverviewView(
  state: AppState,
  loadReport: suspend (String) -> Unit,
  /** The calendar's button by the title; null where the Calendar is the sidebar's own item, as the iPad's whole-app sidebar. */
  onOpenCalendar: (() -> Unit)? = {},
  /** A mission's Log, from its row over the table when it's filtered to the mission's label; null where there's none to open. */
  onMissionLog: ((bot.tafs.app.kiff.HomeLabelMission) -> Unit)? = null,
  /** Needs you, from the line that says how much more waits than the held calls listed; null where there's no such screen. */
  onNeedsYou: (() -> Unit)? = null,
  /** Who each taf the person manages is shared with, under its name (as the iPad's); null, and no such line. */
  people: PeopleActions? = null,
  onOpenTaf: (String) -> Unit,
) {
  // The label the table is filtered to, as Home's list is on a phone (docs/android-app.md, Labels): All each time it opens.
  var labelId by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf<String?>(null) }
  val label = chosenLabel(state.labels, labelId)
  LaunchedEffect(state.tafs.map { it.id }) {
    state.tafs.filter { it.cloudId != null && state.reports[it.id] == null }.forEach { loadReport(it.id) }
  }
  // Who uses each taf the person manages, as KIFF says (the iPad's `usedBy`): read when the tafs or the groups change. A taf
  // whose shares aren't read yet, or that KIFF couldn't say, has no line.
  var shared by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf<Map<String, List<bot.tafs.app.kiff.Share>?>>(emptyMap()) }
  val managed = if (people != null && state.mode == bot.tafs.app.app.Mode.kiff) state.tafs.filter { it.cloudId != null && state.manages(it.id) }.map { it.id } else emptyList()
  LaunchedEffect(managed, state.groups) {
    if (people == null || managed.isEmpty()) return@LaunchedEffect
    if (state.groups.isEmpty() && state.people.isEmpty()) people.refresh()
    managed.forEach { id -> val now = people.shares(id); shared = shared + (id to now) }
  }
  Column(
    Modifier.fillMaxSize().statusBarsPadding().verticalScroll(rememberScrollState()).padding(24.dp).pageColumn(PageWidth.List),
    verticalArrangement = Arrangement.spacedBy(20.dp),
  ) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(Words.Home.Overview.title, style = scaled(30, FontWeight.Bold, Theme.ink, display = true))
        Text(Words.Home.Overview.subtitle, style = scaled(14, color = Theme.dim))
      }
      // The tafs' scheduled work to come (kiff/tafs#534), as iOS's Overview has it.
      if (onOpenCalendar != null) androidx.compose.foundation.layout.Box(
        Modifier.size(44.dp).clip(androidx.compose.foundation.shape.CircleShape).background(Theme.raised).tapping(onClick = onOpenCalendar)
          .semantics { contentDescription = Words.Calendar.heading }.testTag("overview.calendar"),
        contentAlignment = Alignment.Center,
      ) {
        androidx.compose.material3.Icon(androidx.compose.ui.res.painterResource(bot.tafs.app.R.drawable.ic_calendar), contentDescription = null, tint = Theme.ink, modifier = Modifier.size(22.dp))
      }
    }
    // The owner's board 10, under the Overview's title (a tablet's: the phone has no Overview).
    bot.tafs.app.design.Illustrated(height = 200.dp) { bot.tafs.app.design.OverviewArt(it) }
    // Everything Needs you counts, not only the held calls (as the iPad's: a Coach chat or a step still waits).
    val rest = onNeedsYou != null && state.needsYouCount > state.held.size
    if (state.held.isNotEmpty() || rest) {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Eyebrow(Words.NeedsYou.title, color = Theme.amber)
        state.held.forEach { call ->
          val taf = state.taf(call.tafId) ?: return@forEach
          Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Theme.raised).tapping { onOpenTaf(taf.id) }.padding(12.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
          ) {
            Dot(Theme.amber, 8.dp)
            Text("${taf.name} · ${call.proposed.summary}", style = scaled(14, FontWeight.SemiBold, Theme.ink), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(Words.NeedsYou.answerBy(answerByWords(call.expiresAt)), style = scaled(12, color = Theme.soft))
          }
        }
        // What else waits (Coach's chats, steps, "Did this happen?", Card units): tafs cloud's count, in its words, opening Needs
        // you, where each is answered.
        if (rest) Row(
          Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Theme.raised).tapping { onNeedsYou?.invoke() }
            .testTag("overview.needsYou").padding(12.dp),
          horizontalArrangement = Arrangement.spacedBy(10.dp),
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Dot(Theme.amber, 8.dp)
          Text(state.needsYouWords, style = scaled(14, FontWeight.SemiBold, Theme.ink), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
          bot.tafs.app.design.Caret(forward(), scaled(16, FontWeight.SemiBold, Theme.soft))
        }
      }
    }
    // The account's labels over the table, as the iPad's Overview has them: All, then each with its count; none, and no row.
    if (state.mode == bot.tafs.app.app.Mode.kiff && state.listLoaded) {
      LabelRow(state.labels, allWords(state.labelsAll), state.listedTafs.size, label?.id) { labelId = it }
    }
    // Filtered to a mission's label: the mission's row, with its goal and Log (Missions v2.1).
    label?.mission?.takeIf { it.id.isNotBlank() && onMissionLog != null }?.let { mission -> MissionRow(mission) { onMissionLog?.invoke(mission) } }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        listOf(Words.Home.Overview.columnTaf to 1.3f, Words.Home.Overview.columnNow to 1f, Words.Home.Overview.columnCard to 1.2f, Words.Home.Overview.columnLastResult to 1.5f).forEach { (title, weight) ->
          Text(title, style = scaled(11, FontWeight.Bold, Theme.dim), modifier = Modifier.weight(weight))
        }
      }
      if (state.tafs.isEmpty()) Text(Words.Home.noTafs, style = scaled(14, color = Theme.dim))
      onLabel(state.tafs, label?.id).forEach { taf ->
        androidx.compose.foundation.layout.Box(Modifier.fillMaxWidth().height(1.dp).background(Theme.line))
        val card = OverviewWords.cardLine(taf)
        val last = if (taf.cloudId != null) OverviewWords.lastResult(state.reports[taf.id]) else "–"
        Row(
          Modifier.fillMaxWidth().tapping { onOpenTaf(taf.id) }.semantics(mergeDescendants = true) {
            contentDescription = listOfNotNull(taf.name, taf.now, card, last).joinToString(", ")
          },
          horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
          Row(Modifier.weight(1.3f), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            TafAvatar(taf, 30.dp)
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
              Text(taf.name, style = scaled(15, FontWeight.SemiBold, Theme.ink), maxLines = 1, overflow = TextOverflow.Ellipsis)
              // Two lines at most, so a medium window ends on "1 persona", never "1 per…" (`PeopleWords.peopleLine`).
              val who = if (taf.id in managed) bot.tafs.app.model.PeopleWords.usedBy(shared[taf.id], state.groups, state.people) else null
              if (!who.isNullOrEmpty()) Text(who, style = scaled(12, color = Theme.dim), maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.testTag("overview.usedBy"))
            }
          }
          Text(taf.now, style = scaled(13, color = Theme.ink), modifier = Modifier.weight(1f))
          Text(card ?: "–", style = scaled(13, color = Theme.ink), modifier = Modifier.weight(1.2f))
          Text(last, style = scaled(13, color = Theme.soft), maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1.5f))
        }
      }
      Text(Words.Home.Overview.eachLineOpens, style = scaled(12, color = Theme.dim))
    }
  }
}
