package bot.tafs.app.views

import bot.tafs.app.design.tapping
import androidx.compose.runtime.collectAsState
import bot.tafs.app.model.Words
import bot.tafs.app.drive.driveTyped
import bot.tafs.app.drive.DriveMenu
import bot.tafs.app.drive.confirms
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import bot.tafs.app.design.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import android.content.ClipData
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import bot.tafs.app.R
import bot.tafs.app.app.AppState
import bot.tafs.app.app.COACH_CHAT
import bot.tafs.app.app.Mode
import bot.tafs.app.app.isTrialChat
import bot.tafs.app.design.LocalBiometry
import bot.tafs.app.design.ChatLinks
import bot.tafs.app.design.MarkdownText
import bot.tafs.app.design.Mascot
import bot.tafs.app.design.TafAvatar
import bot.tafs.app.design.Theme
import bot.tafs.app.design.OutlineButton
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Eyebrow
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.brandBackground
import bot.tafs.app.design.scaled
import bot.tafs.app.app.AppModel
import androidx.compose.material3.TextButton
import bot.tafs.app.model.Chat
import bot.tafs.app.model.ChatEnd
import bot.tafs.app.model.ChatWords
import bot.tafs.app.model.ReportResult
import bot.tafs.app.model.ChatItem
import bot.tafs.app.model.LiveAnswer
import bot.tafs.app.model.StepLine
import bot.tafs.app.model.ChatMessage
import bot.tafs.app.model.Refused
import bot.tafs.app.model.Work
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.RecordEntry
import bot.tafs.app.model.Taf
import bot.tafs.app.model.chatDay
import bot.tafs.app.model.localDate
import bot.tafs.app.model.messageTime
import bot.tafs.app.model.shortTime
import java.time.Duration
import java.time.LocalDate
import kotlin.math.PI
import kotlin.math.max
import kotlin.math.sin
import kotlinx.coroutines.launch

/** The chat's widest column: about 75 characters of text. */
private val Readable = bot.tafs.app.design.PageWidth.Reading

/** Each chat's latest run that said nothing while a call wasn't sent or its outcome isn't known, as tafs cloud served it. */
val LocalRunEnded = androidx.compose.runtime.compositionLocalOf { emptyMap<String, bot.tafs.app.kiff.TafsCloud.RunEnded>() }

/** The row a run at work is drawn in: the dots, then its answer as it's written. */
private const val WORKING = "working"

/** The room under a sent message at the top, so even a short one gets there (docs/chat.md, "The sent message stays on top"). */
private const val ROOM = "room"

/** The thread's rows are this far apart: the room's size counts it. */
private val RowGap = 8.dp

/** A spoken turn's mark, and the voice's own line, for the tests. */
const val SAID_IN_CALL = "chat-said-in-call"
const val VOICE_TURN = "chat-voice-turn"

/** The room under the chat's last row while Talk floats over it: Talk's frame, its word under it, and its margin from the edge. */
internal val TalkRoom = (bot.tafs.app.design.MascotTiming.BUTTON_FRAME + 36).dp

/**
 * A taf's thread: what it reports and asks, and what the owner tells it. A message steers the
 * taf within its job; it can't widen its Card, and every action it takes is still checked.
 */
@Composable
fun TafChatView(tafId: String, state: AppState, actions: TafActions, modifier: Modifier = Modifier) {
  // One "Open this link?" for the whole chat, so it stays up when the answer it was asked from finishes and is drawn anew.
  LinkConfirm(taf = tafId != COACH_CHAT) { TafChatScreen(tafId, state, actions, modifier) }
}

/** Coach's box locked (docs/coach.md, "Coach's tools step"): the line that stands in its place, and what tapping it opens. */
data class ComposerLock(val words: String, val open: (() -> Unit)? = null)

/** Set by Coach's screen while its tools aren't approved yet; null everywhere else, where the box is drawn as ever. */
val LocalComposerLock = androidx.compose.runtime.compositionLocalOf<ComposerLock?> { null }

/** The locked box's line, for the screen tests. */
const val COMPOSER_LOCKED = "composer_locked"

/** How often an open chat looks again by itself: within a minute, which the computers' five at most stays inside. */
internal const val OPEN_CHAT_LOOK_MS = 60_000L

@Composable
private fun TafChatScreen(tafId: String, state: AppState, actions: TafActions, modifier: Modifier) {
  val taf = state.taf(tafId)
  val ranOut = actions.ranOut?.collectAsState()?.value.orEmpty()
  // No internet, and what waits for it in this conversation, as it was written (design/no-internet-mockup).
  val offline = actions.offline?.collectAsState()?.value == true
  val waitingHere = actions.waiting?.collectAsState()?.value.orEmpty().filter { it.key == state.chatKey(tafId) }
  val ranOutErrors = actions.ranOutErrors?.collectAsState()?.value.orEmpty()
  LaunchedEffect(tafId) { actions.loadChat(tafId) }
  // A phone with no push address, or whose person said no to alerts, hears no live update: the open chat looks again by itself,
  // so a line written elsewhere shows within a minute, as on the computers (docs/approvals.md).
  LaunchedEffect(tafId) {
    while (true) {
      kotlinx.coroutines.delay(OPEN_CHAT_LOOK_MS)
      actions.lookAgain(tafId)
    }
  }
  // Talking to the taf (docs/voice.md): never Coach, and only on tafs cloud's word that calls are on.
  val voice = actions.voice?.takeIf { tafId != COACH_CHAT && state.mode == Mode.kiff }
  val voiceUi = voice?.ui?.collectAsState()?.value
  LaunchedEffect(tafId, voice) { voice?.load() }
  val voiceScope = androidx.compose.runtime.rememberCoroutineScope()
  val askMic = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { granted ->
    if (granted) voice?.talk(tafId) else voice?.refuseMic(tafId, Words.Voice.Call.micRefused)
  }
  val micContext = androidx.compose.ui.platform.LocalContext.current
  // No call runs unseen (docs/voice.md): the app leaving the screen ends an open call, and a start still on its way opens nothing.
  // A turned phone or another theme recreates the activity, which stops it too; that one isn't leaving, so the call goes on.
  androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_STOP) {
    val activity = generateSequence(micContext) { (it as? android.content.ContextWrapper)?.baseContext }.filterIsInstance<android.app.Activity>().firstOrNull()
    if (activity?.isChangingConfigurations != true) voice?.onScreen(false)
  }
  androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_START) { voice?.onScreen(true) }
  // Leaving the chat inside the app (Back to Home, another screen) is leaving too: only this chat draws the call, so a start still
  // on its way opens nothing, and an open call ends. A turned phone recomposes the chat and isn't leaving.
  androidx.compose.runtime.DisposableEffect(tafId, voice) {
    voice?.onScreen(true)
    onDispose {
      val activity = generateSequence(micContext) { (it as? android.content.ContextWrapper)?.baseContext }.filterIsInstance<android.app.Activity>().firstOrNull()
      if (activity?.isChangingConfigurations != true) voice?.onScreen(false)
    }
  }
  // Consent A comes first (docs/voice.md): without the yes, Talk only opens the consent sheet, and Android's microphone prompt
  // comes after Allow, before the call. A phone that already has the permission goes straight on.
  val talk: () -> Unit = {
    if (voice?.ui?.value?.read?.given != true) voice?.talk(tafId)
    else if (androidx.core.content.ContextCompat.checkSelfPermission(micContext, android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED) voice?.talk(tafId)
    else askMic.launch(android.Manifest.permission.RECORD_AUDIO)
  }
  if (voice != null && voiceUi != null) {
    voiceUi.read?.takeIf { voiceUi.asking == tafId }?.let { read ->
      VoiceConsentSheet(read, voiceUi.busy, voiceUi.error, onAllow = { voiceScope.launch { if (voice.allow(call = false)) talk() } }, onNotNow = voice::notNow)
    }
    if (voiceUi.tafId == tafId) {
      // End call ends the call and lands in this chat, where its results are (the design's one button); the chevron and Back
      // make it small, a bar over this chat (VoiceCallBar).
      VoiceCallScreen(voiceUi, taf?.name, onStop = { voice.stop() }, onEnd = voice::leave, onClose = voice::close, onSmall = { voice.small(true) }, onMute = voice::mute, onReadOutputs = voice::readOutputs, onOutput = voice::useOutput, onKeepGoing = voice::keepGoing, onRemindersOff = voice::remindersOff, now = voice.now)
    }
  }
  // What the owner wrote and hasn't sent, kept by the app, not the screen: leaving the chat and coming back keeps it, as iOS does.
  // Coach's is kept for each conversation (AppState.chatKey): another conversation opens with its own box.
  val draft = state.draft(tafId)
  // The state as it is now, for what runs later (a send's "not sent"): the one this composition read is gone by then.
  val now by rememberUpdatedState(state)
  val setDraft = { text: String -> actions.setDraft(tafId, text) }
  // Dictation into the box, recognised on the phone; it stops when the chat closes.
  val appContext = androidx.compose.ui.platform.LocalContext.current.applicationContext
  val dictation = remember(tafId) { bot.tafs.app.voice.Dictation(bot.tafs.app.voice.DeviceSpeech(appContext), bot.tafs.app.voice.SavedLanguage(appContext)) }
  androidx.compose.runtime.DisposableEffect(dictation) { onDispose { dictation.stop() } }
  // A call holds the microphone: dictation stops when one starts, never listening beside it (the box's mic is off for the call).
  val callHere = voiceUi?.call != null && voiceUi.tafId == tafId
  androidx.compose.runtime.LaunchedEffect(callHere) { if (callHere) dictation.stop() }
  // Whether the thread follows what arrives: it stops when the owner reads back, and starts again
  // at the bottom.
  var following by remember { mutableStateOf(true) }
  // The sent message stays on top (docs/chat.md), as on the iPad: sending puts it at the top of the chat with room under it,
  // and the taf's work and answer grow below it without moving it. `pinned` is its row's key; `pinText` its words until its row
  // is in the thread; `pinnedWords` its words after, so tafs cloud's copy taking the row's place takes the pin with it.
  var pinned by remember(tafId) { mutableStateOf<String?>(null) }
  var pinText by remember(tafId) { mutableStateOf<String?>(null) }
  var pinnedWords by remember(tafId) { mutableStateOf<String?>(null) }
  // The rows there when it was sent: the pin goes only to a new one, never an older message with the same words.
  var sentBefore by remember(tafId) { mutableStateOf(emptySet<String>()) }
  // The owner has scrolled since: the pin isn't put back over what they're reading.
  var touched by remember(tafId) { mutableStateOf(false) }
  // The room under the pinned message's turn, in pixels: the screen less the turn, so the answer grows into it and nothing moves.
  var room by remember(tafId) { mutableIntStateOf(0) }
  var pinning by remember(tafId) { mutableStateOf(false) }
  val listState = rememberLazyListState()
  // In the order already on screen: nothing moves while a turn streams or the thread is read again (Chat.steady).
  val shown = remember(tafId) { Chat.Shown() }
  // A run's result cards (docs/chat.md, "A run's result") at their times among the messages, each replaced in place by its id.
  val results = LocalChatResults.current[tafId].orEmpty().filterNot { it.empty }
  val read = state.chatItems(tafId).let { items ->
    if (results.isEmpty()) items else (items + results.map { ChatItem.Result(it) }).sortedBy { it.at }
  }
  val items = remember(read) { shown.order(read) }
  // Files, behind its switch: a chat's files go under its last answer, by the chat's session.
  val filesOn = LocalFiles.current != null
  val lastAnswer = remember(items, filesOn) {
    if (!filesOn) emptyMap() else Chat.lastAnswers(items)
  }
  val thinking = state.thinking(tafId)
  val runEnded = LocalRunEnded.current[tafId]
  // Someone without a key wrote through a door (docs/doors.md): the owner decides here.
  val showKnocks = state.mode == Mode.kiff && state.doorsOffered.isNotEmpty() && !isTrialChat(tafId) && tafId != COACH_CHAT && taf?.cloudId != null
  val knocks = if (showKnocks) state.doors[tafId]?.openKnocks.orEmpty() else emptyList()
  // Each knock at its time among the messages, so the thread's newest is last, whoever wrote it.
  val rows = remember(items, knocks) { Chat.withKnocks(items, knocks) }
  val live = state.chatLive[tafId]
  // Coach's lines and a drive's "What I did" card sit under the thread: rows too, so the thread's end is after them.
  val extras = if (tafId == COACH_CHAT && state.coachLines.isNotEmpty()) 1 else 0
  val total = rows.size + extras + (if (thinking || live != null) 1 else 0)
  // Read again when the thread changes.
  LaunchedEffect(items.size, showKnocks) { if (showKnocks) actions.doors.load(tafId) }
  val atBottom by remember { derivedStateOf { !listState.canScrollForward } }
  // The rows that wait for the owner's answer, with buttons the way to the end mustn't cover: held calls and cards.
  val cardKeys = remember(items, rows) {
    rows.mapNotNull { row -> (row as? Chat.Row.Item)?.takeIf { items.getOrNull(it.index) is ChatItem.Held || items.getOrNull(it.index) is ChatItem.Card }?.key }.toSet()
  }
  // The way to the end and the space under it: 8dp under the 38dp circle, and 10dp over it.
  val arrowZone = with(LocalDensity.current) { 56.dp.roundToPx() }
  val arrowOverCard by remember(cardKeys, arrowZone) {
    derivedStateOf {
      val info = listState.layoutInfo
      Chat.overCard(info.visibleItemsInfo.filter { it.key in cardKeys }.map { it.offset to it.size }, info.viewportEndOffset, arrowZone)
    }
  }
  // Something new arrived below what's on screen while the thread wasn't following it: the way to the end says so, with a dot.
  var newBelow by remember(tafId) { mutableStateOf(false) }
  val scope = rememberCoroutineScope()
  // The list's rows by key, in its order, so a pinned row is found by its index even when it's off the screen.
  val steering = state.chatSteering[tafId]
  val heldWords = steering?.held?.text
  // Written to the run at work and not read yet (docs/chat.md): each stands as the person's own, with when it's read under it.
  val unread = steering?.unread.orEmpty()
  val ended = !thinking && state.chatEnded[tafId] != null
  val keys = buildList {
    if (items.isEmpty()) add("empty")
    rows.forEach { add(it.key) }
    if (extras == 1) add("coach-lines")
    if (live != null || thinking) add(Chat.liveKey(items, live, WORKING))
    unread.indices.forEach { add(steerKey(it)) }
    if (heldWords != null) add("held")
    if (ended) add("ended")
  }

  // The thread's own scrolling to its end isn't the owner reading back: only the owner's stops it following. Counted, not a
  // flag: a new item and the answer growing can both scroll at once, and the first to end mustn't make the other the owner's.
  var autoScrolls by remember { mutableIntStateOf(0) }
  LaunchedEffect(listState) {
    snapshotFlow { listState.isScrollInProgress to listState.canScrollForward }.collect { (scrolling, more) ->
      if (scrolling && autoScrolls == 0) touched = true
      if (scrolling && more && autoScrolls == 0) following = false
      // A pinned message stays at the top: seeing the end under it doesn't make the thread follow what arrives.
      if (!more && pinned == null && pinText == null) following = true
    }
  }
  // It opens at its newest, the end of the thread, once the thread is there: not at the top of whatever is last.
  var opened by remember(tafId) { mutableStateOf(false) }
  // The end of the last item, not its top: a tall one shows its last lines.
  suspend fun toEnd(animated: Boolean) {
    if (total == 0 || !(following || !opened) || (opened && (pinned != null || pinText != null))) return
    val last = listState.layoutInfo.totalItemsCount.coerceAtLeast(total) - 1
    autoScrolls += 1
    try {
      if (animated && opened) listState.animateScrollToItem(last, Int.MAX_VALUE) else listState.scrollToItem(last, Int.MAX_VALUE)
    } finally {
      autoScrolls -= 1
    }
    opened = true
  }
  // A new item at the end: the thread glides to it.
  LaunchedEffect(total, rows.lastOrNull()?.key) { toEnd(animated = true) }
  // A drive that just ended: its end comes into view in the thread, whatever was read back before (docs/drive.md).
  val lastDrive = if (tafId == COACH_CHAT) state.coachDrives.lastOrNull()?.id else null
  LaunchedEffect(lastDrive) { if (lastDrive != null && opened) { pinned = null; pinText = null; room = 0; following = true; toEnd(animated = true) } }
  // A call that just closed: the chat comes back at its newest, where the call's sent words and the taf's answer are, as "the rest
  // is in the chat" says (docs/voice.md). Whatever was read back before the call, the thread follows again.
  val inCall = voiceUi?.tafId == tafId
  var wasInCall by remember(tafId) { mutableStateOf(false) }
  LaunchedEffect(inCall) {
    if (inCall) wasInCall = true
    else if (wasInCall) { wasInCall = false; pinned = null; pinText = null; room = 0; following = true; toEnd(animated = false) }
  }
  // The answer growing in its own row, a few words at a time: kept at its end without an animation. An animation started on
  // every word was cut off by the next before it finished, and the thread jumped about while Coach wrote.
  LaunchedEffect(thinking, live?.text?.length, live?.steps?.size, live?.state) { toEnd(animated = false) }
  // And when the last row's height changes after it's drawn (its words laid out again, a card opening), at once, while it follows.
  // This effect lives as long as the list: it calls the latest frame's toEnd, never the first's, whose thread may not have loaded.
  val toEndNow by rememberUpdatedState<suspend () -> Unit> { toEnd(animated = false) }
  LaunchedEffect(listState) {
    snapshotFlow { listState.layoutInfo.visibleItemsInfo.lastOrNull()?.let { it.key to it.size } }
      .collect { if (opened && following) toEndNow() }
  }

  // The pin: the sent message's row at the top of the list, glided to the first time, put back at once after (unless the owner
  // has scrolled since). Run in the screen's scope, so a change to the thread doesn't cut the glide short.
  fun pinTo(key: String, animated: Boolean) {
    val index = keys.indexOf(key)
    if (index < 0 || (!animated && (touched || pinning))) return
    scope.launch {
      autoScrolls += 1
      if (animated) pinning = true
      try {
        if (animated) listState.animateScrollToItem(index) else listState.scrollToItem(index)
      } finally {
        autoScrolls -= 1
        if (animated) pinning = false
      }
    }
  }
  fun unpin() {
    pinned = null
    pinText = null
    pinnedWords = null
    room = 0
  }
  // Sending: the message goes to the top once its row is in the thread. Until the turn is measured, its room is a whole screen.
  fun pinOnSend(text: String) {
    pinText = text.trim()
    pinned = null
    touched = false
    following = false
    sentBefore = keys.toSet()
    room = listState.layoutInfo.viewportEndOffset.coerceAtLeast(0)
  }
  // The owner's message with these words, as the thread keeps them (with files, its words come after them), in a row [allowed].
  fun ownerRow(words: String, allowed: (String) -> Boolean): String? = rows.lastOrNull { row ->
    val m = ((row as? Chat.Row.Item)?.let { items[it.index] } as? ChatItem.Message)?.message
    m != null && m.from == ChatMessage.From.owner && sentWords(m.text.trim(), words) && allowed(row.key)
  }?.key
  LaunchedEffect(keys) {
    pinned?.let { key ->
      if (key in keys) return@let
      // tafs cloud's copy took its row's place, or the run took the words held for it: the pin goes with them, nothing moves.
      val copy = pinnedWords?.let { words -> ownerRow(words) { true } }
      if (copy != null) pinned = copy
      else {
        // The pinned message is gone and nothing took its place: the chat goes to its end rather than stay past it, blank.
        unpin()
        following = true
        toEnd(animated = true)
        return@LaunchedEffect
      }
    }
    pinText?.let { text ->
      // The message just sent, matched by its words among the rows new since: its own row, or the words held for the run at work.
      val sent = ownerRow(text) { it !in sentBefore }
        ?: unread.indices.firstOrNull { i ->
          steerKey(i).let { it in keys && it !in sentBefore } && sentWords(unread[i].text.trim(), text)
        }?.let(::steerKey)
        ?: "held".takeIf { "held" in keys && "held" !in sentBefore && heldWords?.let { sentWords(it.trim(), text) } == true }
      if (sent != null) {
        pinText = null
        pinnedWords = text
        pinned = sent
        following = false
        touched = false
        pinTo(sent, animated = true)
        return@LaunchedEffect
      }
    }
    // The thread changed under it (the answer landed, a row came or went above it): it's put back at the top.
    pinned?.let { pinTo(it, animated = false) }
  }
  // Coach's card just answered takes the pin, as on iOS (docs/chat.md): its answer starts Coach's next answer, so the card goes to
  // the top with the work and the answer under it, as a sent message does.
  // Only when it changes, as iOS's `.onChange`: the chat drawn afresh (back in Coach, the phone turned) opens at its newest, never
  // at a card answered before. `pinnedCard` is the one already pinned, or there when the view was drawn.
  val answeredCard = if (tafId == COACH_CHAT) state.coachAnsweredCard?.let { "c|$it" } else null
  var pinnedCard by remember(tafId) { mutableStateOf(answeredCard) }
  LaunchedEffect(answeredCard, answeredCard in keys) {
    if (answeredCard == pinnedCard) return@LaunchedEffect
    val key = answeredCard?.takeIf { it in keys } ?: return@LaunchedEffect
    pinnedCard = key
    pinText = null
    pinnedWords = null
    pinned = key
    following = false
    touched = false
    room = listState.layoutInfo.viewportEndOffset.coerceAtLeast(0)
    pinTo(key, animated = true)
  }
  // The screen grows as the keyboard goes down on sending: the pinned message is put back at the top once it has.
  val repin by rememberUpdatedState({ pinned?.let { pinTo(it, animated = false) }; Unit })
  LaunchedEffect(listState) {
    snapshotFlow { listState.layoutInfo.viewportSize.height }.collect { repin() }
  }
  // The room is the screen less the turn (from the pinned message to the thread's last row): as the answer grows, the room shrinks
  // by as much, and nothing moves. Measured while both are on screen; a turn taller than the screen leaves no room.
  val gap = with(LocalDensity.current) { RowGap.roundToPx() }
  LaunchedEffect(listState) {
    snapshotFlow {
      val key = pinned ?: return@snapshotFlow null
      val info = listState.layoutInfo
      val top = info.visibleItemsInfo.firstOrNull { it.key == key } ?: return@snapshotFlow null
      val under = info.visibleItemsInfo.firstOrNull { it.key == ROOM }
        ?: return@snapshotFlow if (top.offset <= 0) 0 else null
      val last = info.visibleItemsInfo.firstOrNull { it.index == under.index - 1 } ?: return@snapshotFlow null
      max(0, info.viewportEndOffset - info.afterContentPadding - (last.offset + last.size - top.offset) - gap)
    }.collect { measured -> if (measured != null) room = measured }
  }

  // Talk floats over the chat at its bottom end (the left in a right-to-left language), never in a band of its own, and is hidden
  // while a call is on (`design/voice-f-mockup`: Talk floats over the chat). The list ends with room as tall
  // as Talk, so at its newest the last message ends above it, and scrolled up the chat passes under it.
  val talkShown = voice != null && voiceUi?.talkableOn(tafId) == true && voiceUi.call == null
  Column(modifier.fillMaxSize()) {
    // The call made small: its bar over this chat, under the taf's name; a tap opens the call screen again.
    if (voice != null && voiceUi?.tafId == tafId) {
      VoiceCallBar(voiceUi, taf?.name, onOpen = { voice.small(false) }, onMute = voice::mute, onEnd = voice::leave, now = voice.now)
    }
    // The taf's running list, above the thread so it stays in view: drawn only when tafs cloud serves it.
    if (tafId != COACH_CHAT) HandlingBlock(tafId, Modifier.align(Alignment.CenterHorizontally))
    Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
      LazyColumn(
        Modifier.widthIn(max = Readable).fillMaxSize().testTag("chat-thread"),
        state = listState,
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = if (talkShown) TalkRoom else 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
      ) {
        if (items.isEmpty() && tafId == COACH_CHAT && !thinking && coachChatUnread(state)) {
          // A conversation of Coach's that isn't read yet is never drawn as an empty one: its start page would stand over the
          // messages still on their way, and what's typed goes into that conversation. A read that failed says so by the box.
          if (COACH_CHAT !in state.chatErrors) item(key = "reading") {
            Text(Words.Common.loading, style = scaled(14, color = Theme.dim), textAlign = TextAlign.Center,
              modifier = Modifier.fillMaxWidth().padding(vertical = 30.dp).testTag(COACH_READING))
          }
        } else if (items.isEmpty() && tafId == COACH_CHAT && !thinking) {
          // Coach's empty chat: what it's about, and ways to start (kiff/tafs#138, #107).
          item(key = "empty") { CoachStarts(state, actions.coach.improve, fill = setDraft) { example -> pinOnSend(example); actions.sendChat(example, tafId, false) { unpin(); following = true } } }
        } else if (items.isEmpty()) {
          item(key = "empty") {
            Text(
              // A trial's chat never says the live taf's line: with no Card of its own, KIFF refuses all it tries; with one, what its
              // Card allows really happens, and a step that would ask first isn't done (a trial never waits on the owner).
              when (if (isTrialChat(tafId)) state.openTrials[bot.tafs.app.app.tafOfTrialChat(tafId)]?.cardless else null) {
                true -> Words.Chat.emptyCardless(taf?.name.orEmpty())
                false -> Words.Chat.emptyTrial(taf?.name.orEmpty())
                null -> taf?.name?.let { Words.Chat.emptyNamed(it) } ?: Words.Chat.emptyUnnamed
              },
              style = scaled(14, color = Theme.dim),
              textAlign = TextAlign.Center,
              modifier = Modifier.fillMaxWidth().padding(vertical = 30.dp),
            )
          }
        }
        rows.forEachIndexed { r, row ->
          if (row is Chat.Row.Knock) {
            item(key = row.key) { ChatKnock(tafId, taf?.name, row.knock, state, actions.doors) }
            return@forEachIndexed
          }
          val i = (row as Chat.Row.Item).index
          val item = items[i]
          item(key = row.key) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
              // A header where a day starts (row 44, C): Today, Yesterday, then the date; each message has its time under it.
              if (bot.tafs.watchlink.ChatTime.startsDay(if (i == 0) null else localDate(items[i - 1].at), localDate(item.at))) {
                Text(
                  chatDay(localDate(item.at)),
                  style = scaled(12, FontWeight.Medium, Theme.dim),
                  textAlign = TextAlign.Center,
                  modifier = Modifier.fillMaxWidth().padding(top = 6.dp).testTag(DAY_HEADER),
                )
              }
              when (item) {
                is ChatItem.Message -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                  MessageRow(
                    item.message,
                    tafId = tafId,
                    files = actions.files,
                    onEdit = { text -> setDraft(text) },
                    onResend = { text -> pinOnSend(text); actions.sendChat(text, tafId, false) { unpin(); following = true } },
                    // An answer of Coach's or the taf's, reported by tafs cloud's id for it; none in the sample.
                    onReport = if (state.mode == Mode.kiff) ({ reason, note -> actions.report(tafId, item.message, reason, note) }) else null,
                  )
                  if (lastAnswer[item.message.session] == i) ChatFiles(item.message.session)
                  // A failed run's line: Try again, only when tafs cloud says it's safe (its `retry`), in its words. Once.
                  state.failedRetry(tafId)?.takeIf { bot.tafs.app.app.FAILED_LINE + it.run == item.message.serverId }?.let { again ->
                    Text(
                      again.label ?: Words.Chat.retry,
                      style = scaled(14, FontWeight.SemiBold, Theme.amberText),
                      modifier = Modifier.testTag(FAILED_RETRY).tapping {
                        pinOnSend(again.text)
                        actions.retryFailed(tafId) { text -> unpin(); following = true; setDraft(text) }
                      }.padding(vertical = 6.dp),
                    )
                  }
                  // Not sent: why, and Retry or Edit, under the words as written (kiff/tafs#476).
                  state.chatUnsent[state.chatKey(tafId)]?.firstOrNull { it.message == item.message }?.let { unsent ->
                    // Refused for a halt that still holds: Resume, behind the owner's confirmation, in Retry's place.
                    val halted = state.unsentWaitsOnHalt(tafId, unsent)
                    NotSentLine(
                      unsent.why,
                      canRetry = !state.holdsRetry(tafId, unsent),
                      onRetry = { unpin(); following = true; actions.retryUnsent(tafId, unsent.message) },
                      onEdit = { actions.editUnsent(tafId, unsent.message)?.let(setDraft) },
                      onDelete = { actions.deleteUnsent(tafId, unsent.message) },
                      resume = if (halted) ({ actions.resumeHalt(if (unsent.halted == bot.tafs.app.model.Unsent.HALTED_TAF) tafId else null) }) else null,
                      resumeError = if (halted) state.haltError else null,
                    )
                  }
                }
                // Answered here, the chat follows to what the taf says next, as after a send: the reply that a yes lets it give
                // lands at the end, never below the fold under a still screen.
                is ChatItem.Held -> HeldCallCard(item.call, state) { call, answer -> actions.answer(call, answer); unpin(); following = true }
                is ChatItem.Outcome -> OutcomeLine(Chat.outcomeText(item.entry), outcomeTone(item.entry.kind), outcomeMark(item.entry.kind))
                is ChatItem.Card -> if (item.shown.component.type == bot.tafs.app.app.ASK_COACH && tafId != COACH_CHAT) {
                  AskCoachCard(item.shown.component.text.orEmpty(), if (state.manages(tafId) && state.mayUseCoach) ({ words -> actions.askCoachAbout(tafId, words) }) else null)
                } else if (tafId != COACH_CHAT) {
                  // The loop card (Read on / Stop here), in tafs cloud's words: answered for this taf's run, never Coach's.
                  CoachCard(item.shown, state, CoachActions(answer = { type, id, answer -> actions.answerCard(tafId, type, id, answer) }, approve = { _, _, _ -> }, cancelSignIn = {}))
                } else CoachCard(item.shown, state, actions.coach)
                is ChatItem.Drive -> DriveRecapCard(item.recap)
                is ChatItem.Result -> ResultCard(item.result)
              }
            }
          }
        }
        // News of the tasks Coach handed tafs, until Coach reads it: what came while the owner was away, together.
        if (tafId == COACH_CHAT && state.coachLines.isNotEmpty()) item(key = "coach-lines") { CoachLines(state.coachLines) }
        // The answer as it's written, under the work that led to it (docs/chat.md, the work block); the dots until it begins.
        // One row with one key: when the answer takes the dots' place, the list keeps it where it is rather than dropping one
        // row and adding another at its end, which moved the thread back.
        // At least as tall as the dots and the live line, so neither taking the other's place shortens the thread's end.
        if (live != null || thinking) item(key = Chat.liveKey(items, live, WORKING)) {
          Box(Modifier.fillMaxWidth().heightIn(min = 28.dp), contentAlignment = Alignment.CenterStart) {
            if (live != null) LiveWork(live) else TypingDots()
          }
        }
        // What the run at work hasn't read yet (docs/chat.md), and when it reads it, as tafs cloud says the run is.
        steering?.let { st ->
          unread.forEachIndexed { i, m ->
            item(key = steerKey(i)) { SteeredWords(m.text, steerLine(st.paused, coach = tafId == COACH_CHAT, name = taf?.name)) }
          }
        }
        // Questions of this taf's that ran out (docs/api.md › A question that ran out): a week in its chat, counted nowhere.
        if (tafId != COACH_CHAT) ranOut.filter { it.taf?.id == taf?.cloudId && taf?.cloudId != null }.forEach { r ->
          item(key = RAN_OUT + r.id) { RanOutCard(r, ranOutErrors[r.id], actions.pressRanOut) }
        }
        // What tafs cloud holds of the owner's in this chat (docs/chat.md): it goes by itself once the taf is done.
        state.chatSteering[tafId]?.held?.let { held -> item(key = "held") { SteeredWords(held.text, ChatWords.HELD) } }
        // What waits for the internet: in the chat, plainly not sent yet, last, in the order it was written. Don't send puts
        // its words back in the box.
        waitingHere.forEach { w -> item(key = WAITING_ROW + w.messageId) { WaitingWords(w) { actions.dontSend(w) } } }
        // How the latest run ended, when it says so here: stopped part-way (with Retry), stopped by the owner, or at a cap.
        if (!thinking) state.chatEnded[tafId]?.let { end ->
          item(key = "ended") { EndedLine(end, taf?.name ?: Words.Chat.itFallback, state, onRetry = { text -> pinOnSend(text); actions.sendChat(text, tafId, false) { unpin(); following = true } }) }
        }
        // A run that said nothing while a call wasn't sent or its outcome isn't known: tafs cloud's words for how it ended, as
        // Activity says them, so the person's message never sits with nothing under it. Only while no failed run, no ended line of
        // the live run, and nothing at work says otherwise.
        if (!thinking && state.chatFailed[tafId] == null && state.chatEnded[tafId] == null) runEnded?.let { e ->
          item(key = "run-ended." + e.run) {
            Text(e.words, style = scaled(13, color = Theme.dim), modifier = Modifier.fillMaxWidth().testTag("chat.runEnded"))
          }
        }
        // Room under a sent message at the top, so a short one reaches the top at once; it stays once the run ends, until the next.
        if (pinned != null || pinText != null) item(key = ROOM) {
          Box(Modifier.fillMaxWidth().height(with(LocalDensity.current) { room.toDp() }))
        }
      }

      if (talkShown) {
        Box(Modifier.widthIn(max = Readable).fillMaxSize(), contentAlignment = Alignment.BottomEnd) {
          TalkButton(taf?.name, enabled = voiceUi?.busy != true, onTalk = talk, modifier = Modifier.padding(end = 16.dp, bottom = 8.dp))
        }
      }
      // The way back down, when the thread isn't at its end and no waiting card is under it.
      val arrowShown = !atBottom && !following && !arrowOverCard
      // The held call waiting for the owner, when it's out of view: above Talk, never over it, since it's as wide as its words, and
      // above the way back down while that shows (its 38dp, 8dp under it and 6dp between).
      Column(Modifier.align(Alignment.BottomCenter).padding(bottom = maxOf(if (talkShown) TalkRoom else 8.dp, if (arrowShown) 52.dp else 8.dp)), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        val waiting = items.lastOrNull { it is ChatItem.Held }
        if (waiting is ChatItem.Held) {
          val index = items.indexOf(waiting)
          val visible = listState.layoutInfo.visibleItemsInfo.any { it.key == waiting.id }
          if (!visible) {
            NeedsYouPill(Words.NeedsYou.title + " · " + waiting.call.proposed.summary) {
              following = false
              scope.launch { listState.animateScrollToItem(index) }
            }
          }
        }
        LaunchedEffect(total, rows.lastOrNull()?.key, live?.text?.length) {
          newBelow = Chat.newBelow(newBelow, atBottom, following, arrived = true)
        }
        LaunchedEffect(atBottom) { newBelow = Chat.newBelow(newBelow, atBottom, following, arrived = false) }
      }
      // The way back down sits just above the message box, centred: Talk floats at the end, so the two never meet (as on the
      // iPhone, 10 pt over the box), and [arrowZone] measures the 8dp under it.
      Box(Modifier.align(Alignment.BottomCenter).padding(bottom = 8.dp)) {
        // Never over a card that waits for the owner: the way down comes back once the card has scrolled out from under it.
        if (arrowShown) {
          Box(
            Modifier
              .size(38.dp)
              .shadow(6.dp, CircleShape, ambientColor = Theme.ink.copy(alpha = 0.12f))
              .clip(CircleShape)
              .background(Theme.panel)
              .border(BorderStroke(1.dp, Theme.line), CircleShape)
              .tapping {
                // The way to the end lets the pinned message go: the thread follows what arrives again.
                unpin()
                following = true
                newBelow = false
                scope.launch { toEnd(animated = true) }
              }
              .semantics { contentDescription = if (newBelow) Words.Chat.jumpLatestSomethingNew else Words.Chat.jumpToLatest }
              .testTag(JUMP_TO_LATEST),
            contentAlignment = Alignment.Center,
          ) {
            Icon(painterResource(R.drawable.ic_arrow_down), contentDescription = null, tint = Theme.ink, modifier = Modifier.size(16.dp))
            // Something new below: an amber dot on the way to the end, as on the iPad.
            if (newBelow) Box(Modifier.align(Alignment.TopEnd).padding(5.dp).size(8.dp).clip(CircleShape).background(Theme.amber).testTag(NEW_BELOW))
          }
        }
      }
    }

    // Refused for no plan: tafs cloud's words stay as a prompt, with Plan & usage one tap away, until the person taps either
    // button or sends again (kiff/tafs#2190). Choose a plan puts it away too, so it's gone when they come back with a plan.
    // Coach's goes there from Coach's own sheet, which closes on the way.
    val planPrompt = state.planPrompt(tafId)
    if (planPrompt != null) {
      val openPlan = if (tafId == COACH_CHAT) actions.coach.openPlan else actions.openPlan
      PlanPrompt(planPrompt, onPlan = { actions.dismissPlanPrompt(tafId); openPlan() }, onDismiss = { actions.dismissPlanPrompt(tafId) })
    } else state.chatErrors[tafId]?.let { error ->
      Text(error, style = scaled(13, color = Theme.no), modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp).padding(bottom = 4.dp))
    }
    // No internet: one quiet line just above the box, which goes by itself once it's back. What was read stays on screen.
    if (offline) OfflineLine(if (waitingHere.isNotEmpty()) Words.Chat.Offline.waiting else Words.Chat.Offline.line)
    // Coach takes no typing until its tools are approved (docs/coach.md, "Coach's tools step"): the box gives way to one line
    // in tafs cloud's words, which opens the step where there is one to open.
    // A lock never opens the box: with no words, it says the app's own line.
    val lock = LocalComposerLock.current?.takeIf { tafId == COACH_CHAT }
    if (lock != null) {
      val words = lock.words.ifBlank { Words.Coach.Tools.writeAfter }
      Text(
        words,
        style = scaled(14, color = if (lock.open != null) Theme.amberText else Theme.soft),
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
          .let { m -> lock.open?.let { open -> m.tapping(onClickLabel = words, onClick = open) } ?: m }
          .padding(horizontal = 16.dp, vertical = 12.dp).testTag(COMPOSER_LOCKED),
      )
      return@Column
    }
    val canAttach = state.canAttach(tafId)
    if (canAttach) FileTray(tafId, state, actions.files)
    // A call that couldn't start: tafs cloud's words for its refusal, or why the microphone can't be used. Only on the chat of
    // the taf that tried the call, never on another taf's.
    voiceUi?.error?.takeIf { voiceUi.errorFor == tafId && voiceUi.asking == null && voiceUi.call == null }?.let {
      Text(it, style = scaled(13, color = Theme.no), modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp))
    }
    Composer(
      name = taf?.name,
      coach = tafId == COACH_CHAT,
      draft = draft,
      onDraft = { setDraft(it) },
      // A message is on its way: one at a time. While the taf works, what's written goes to its run.
      sending = tafId in state.chatSending,
      thinking = thinking,
      // Files ready to go make a message of their own, words or not; Send waits while one is going up, or while the taf works.
      hasFiles = canAttach && state.files(tafId).any { it.ref != null },
      holdsSend = canAttach && state.holdsSend(tafId),
      attach = if (canAttach) ({ AttachButton(tafId, state, actions.files) }) else null,
      dictation = dictation,
      callOn = voiceUi?.call != null && voiceUi.tafId == tafId,
      // Stop, in Send's place, while a run is at work in this chat (as iOS): in a taf's chat for whoever manages Cards; in
      // Coach's, for whoever is talking to it.
      onStop = (live?.session ?: state.chatWorking[tafId]?.session)
        ?.takeIf { thinking && state.mode == Mode.kiff && (state.canManageCards || tafId == COACH_CHAT) }
        ?.let { { scope.launch { actions.stopChat(tafId) } } },
    ) {
      val text = draft
      // The conversation it was written in, for words that come back: the first message can start the chat, and change its key.
      val key = state.chatKey(tafId)
      setDraft("")
      // It goes to the top and stays while the taf works and answers below it (docs/chat.md, "The sent message stays on top").
      pinOnSend(text)
      // As sent: if it didn't go (too long), it comes back to the box, and the chat follows its end again.
      actions.sendChat(text, tafId, true) { notSent ->
        unpin()
        following = true
        // The box as it is now, never as it was at the tap (it still held these words then): empty, they come back; newer words stay.
        if (now.draft(key).isEmpty()) actions.setDraft(key, notSent)
      }
    }
  }
}

@Composable
private fun Composer(
  name: String?,
  /** Coach's own chat: its box asks for anything about the tafs, as on iPhone and iPad. */
  coach: Boolean = false,
  draft: String,
  onDraft: (String) -> Unit,
  sending: Boolean,
  thinking: Boolean,
  hasFiles: Boolean = false,
  holdsSend: Boolean = false,
  /** The paperclip, where the chat takes files. */
  attach: (@Composable () -> Unit)? = null,
  /** Dictation into the box, on the phone only (docs/chat.md); sending stops it. */
  dictation: bot.tafs.app.voice.Dictation? = null,
  /** A call holds the microphone: the box's mic is off and dimmed. */
  callOn: Boolean = false,
  onStop: (() -> Unit)?,
  onSend: () -> Unit,
) {
  val empty = draft.isBlank() && !hasFiles
  val focus = LocalFocusManager.current
  Box(
    Modifier
      .fillMaxWidth()
      .shadow(6.dp, ambientColor = Theme.ink.copy(alpha = 0.06f), spotColor = Theme.ink.copy(alpha = 0.06f))
      .background(Theme.background),
    contentAlignment = Alignment.TopCenter,
  ) {
    Column(
      Modifier.widthIn(max = Readable).fillMaxWidth().padding(8.dp)
        .clip(RoundedCornerShape(20.dp)).background(Theme.panel)
        .border(BorderStroke(1.dp, Theme.line), RoundedCornerShape(20.dp)).padding(8.dp),
    ) {
      BasicTextField(
        value = draft,
        onValueChange = driveTyped(onDraft),
        textStyle = scaled(16, color = Theme.ink),
        cursorBrush = SolidColor(Theme.amber),
        maxLines = 6,
        modifier = Modifier.fillMaxWidth(),
        decorationBox = { field ->
          Box(Modifier.padding(horizontal = 10.dp, vertical = 8.dp).heightIn(min = 20.dp)) {
            if (draft.isEmpty()) Text(boxHint(thinking, coach, name), style = scaled(16, color = Theme.dim))
            field()
          }
        },
      )
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      attach?.invoke()
      androidx.compose.foundation.layout.Spacer(Modifier.weight(1f))
      dictation?.let { MicButton(it, draft, enabled = !callOn, onText = onDraft) }
      if (onStop != null && empty) {
        // While the taf works and the box is empty, Send is Stop: its run is cancelled.
        Box(
          Modifier.requiredSize(40.dp).clip(CircleShape).background(Theme.ink).tapping(onClick = onStop).semantics { contentDescription = Words.Chat.stop },
          contentAlignment = Alignment.Center,
        ) {
          Box(Modifier.size(12.dp).clip(RoundedCornerShape(2.dp)).background(Theme.background))
        }
      } else Box(
        Modifier
          .requiredSize(40.dp)
          // The whole button dims while it can't send, as iOS's does: circle and arrow together, in one layer.
          .alpha(if (empty || sending || holdsSend) 0.4f else 1f)
          .clip(CircleShape)
          .brandBackground()
          .tapping(enabled = !empty && !sending && !holdsSend) {
            dictation?.stop()
            focus.clearFocus()
            onSend()
          }
          .semantics { contentDescription = Words.Common.send },
        contentAlignment = Alignment.Center,
      ) {
        Icon(painterResource(R.drawable.ic_arrow_up), contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
      }
      }
    }
  }
}

/**
 * One message. The taf's goes full width with no bubble, as Claude and ChatGPT write; the owner's
 * on the right in the mascot's colours.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageRow(
  message: ChatMessage,
  tafId: String,
  files: FileActions,
  onEdit: (String) -> Unit,
  onResend: (String) -> Unit,
  onReport: (suspend (String, String?) -> ReportResult)? = null,
) {
  // Where a job run's result went, tafs cloud's one line, above the taf's own words (docs/chat.md).
  message.delivered?.takeIf { message.from == ChatMessage.From.taf }?.let { line ->
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
      Text(line, style = scaled(13, color = Theme.soft))
      MessageRow(message.copy(delivered = null), tafId, files, onEdit, onResend, onReport)
    }
    return
  }
  // A connection its work asked for that was refused: tafs cloud's lines, under the taf's own words and never folded, so the
  // person sees why and what to do next without opening the steps (docs/chat.md). The step's words in the failure colour.
  message.refused?.takeIf { message.from == ChatMessage.From.taf }?.let { refused ->
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
      MessageRow(message.copy(refused = null), tafId, files, onEdit, onResend, onReport)
      RefusedLines(refused)
    }
    return
  }
  // What the run did, counted from the record: tafs cloud's one line, under the taf's own words (docs/chat.md).
  message.counted?.takeIf { message.from == ChatMessage.From.taf }?.let { line ->
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
      MessageRow(message.copy(counted = null), tafId, files, onEdit, onResend, onReport)
      Text(line, style = scaled(13, color = Theme.soft))
    }
    return
  }
  // The items the answer read, as rows right under its words; each opens the whole item (design/typed-items-mockup, frame 4).
  if (message.readItems.isNotEmpty() && message.from == ChatMessage.From.taf) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      MessageRow(message.copy(readItems = emptyList()), tafId, files, onEdit, onResend, onReport)
      message.readItems.forEach { bot.tafs.app.views.ItemReadRow(bot.tafs.app.kiff.TafItemCard.of(it)) }
    }
    return
  }
  val door = message.door
  if (door != null && message.kind != ChatMessage.Kind.kickoff) {
    // A door's message, or its answer: marked with where it came from and how it went back.
    Column(Modifier.fillMaxWidth(), horizontalAlignment = if (message.from == ChatMessage.From.owner) Alignment.End else Alignment.Start, verticalArrangement = Arrangement.spacedBy(4.dp)) {
      if (message.from == ChatMessage.From.owner) DoorStamp(door, fromOwner = true)
      MessageBody(message, tafId, files, onEdit, onResend, onReport)
      if (message.from == ChatMessage.From.taf) DoorStamp(door, fromOwner = false)
    }
  } else {
    MessageBody(message, tafId, files, onEdit, onResend, onReport)
  }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageBody(
  message: ChatMessage,
  tafId: String,
  files: FileActions,
  onEdit: (String) -> Unit,
  onResend: (String) -> Unit,
  onReport: (suspend (String, String?) -> ReportResult)?,
) {
  if (message.from == ChatMessage.From.owner) {
    var menu by remember { mutableStateOf(false) }
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxWidth().padding(start = 48.dp), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) {
      // Said in a call, not typed (`spoken`): marked over the bubble, as the voice F mockup draws "After the call".
      if (message.spoken) Text(Words.Voice.Turn.saidInCall, style = scaled(12, FontWeight.SemiBold, Theme.dim), modifier = Modifier.testTag(SAID_IN_CALL))
      // A message may be files alone: then there are no words to show, send again or copy.
      if (message.text.isNotBlank()) Box {
        Text(
          message.text,
          style = scaled(15, color = Color.White),
          modifier = Modifier
            .alpha(if (message.session == "pending") 0.7f else 1f)
            .clip(RoundedCornerShape(18.dp))
            .brandBackground()
            // Its menu on a long press, and TalkBack's long press (double-tap and hold) too. A tap does nothing, so none is offered:
            // TalkBack would announce a button that does nothing.
            .pointerInput(Unit) { detectTapGestures(onLongPress = { menu = true }) }
            .semantics { onLongClick { menu = true; true } }
            .padding(horizontal = 10.dp, vertical = 8.dp),
        )
        // A sent message's menu (kiff/tafs#285): send it again (its words only), change it first, or copy it.
        DriveMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Theme.panel) {
          DropdownMenuItem(text = { Text(Words.Chat.sendAgain) }, onClick = { menu = false; onResend(message.text) })
          DropdownMenuItem(text = { Text(Words.Chat.editAndSend) }, onClick = { menu = false; onEdit(message.text) })
          DropdownMenuItem(text = { Text(Words.Common.copy) }, onClick = {
            menu = false
            scope.launch { clipboard.setClipEntry(ClipEntry(bot.tafs.app.model.Res.clip("message", message.text))) }
          })
        }
      }
      // The files sent with it, each opened full size.
      if (message.attachments.isNotEmpty()) {
        val is24 = android.text.format.DateFormat.is24HourFormat(androidx.compose.ui.platform.LocalContext.current)
        MessageFiles(message.attachments, tafId, files, sentAt = bot.tafs.app.model.messageTime(message.at, is24))
      }
      // Written while a card waited: these words were the card's answer (`answers`).
      if (message.answers != null) Text(Chat.ANSWERED_CARD, style = scaled(12, color = Theme.dim))
      MessageTime(message)
    }
  } else if (message.from == ChatMessage.From.voice) {
    // The call's voice (`from: "voice"`): full width where a taf's answer stands, under "The voice · Said in a call", never the taf's
    // name. Plain text, as said: no link, no menu, no report. It answers no card and starts no run.
    Column(Modifier.fillMaxWidth().testTag(VOICE_TURN), verticalArrangement = Arrangement.spacedBy(4.dp)) {
      Text(Words.Voice.Turn.voice + " · " + Words.Voice.Turn.saidInCall, style = scaled(12, FontWeight.SemiBold, Theme.dim))
      Text(message.text, style = scaled(15, color = Theme.ink))
      MessageTime(message)
    }
  } else if (message.kind == ChatMessage.Kind.note) {
    // tafs cloud's own line in the thread (`note`): quiet, centred and whole, with no bubble and no actions, as sent.
    Text(
      message.text,
      style = scaled(12, color = Theme.dim),
      textAlign = TextAlign.Center,
      modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp).testTag("chat-note"),
    )
  } else if (message.kind == ChatMessage.Kind.kickoff) {
    // A run's kickoff shows as a small note, not a bubble.
    Text(
      Words.Chat.runStarted(shortTime(message.at)) + " · ${message.text}",
      style = scaled(12, color = Theme.dim),
      textAlign = TextAlign.Center,
      maxLines = 2,
      overflow = TextOverflow.Ellipsis,
      modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
    )
  } else {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      // What it did before writing it, folded (kiff/tafs#285).
      message.work?.let { WorkSummary(it) }
      // Full width, with no bubble, as the taf writes (#58). Copy under it; Report under More actions, once tafs cloud has an id for it.
      AnswerWithActions(message.text, onReport?.takeIf { message.serverId != null }) {
        PageTurnText(message.text, pageTurn = message.pageTurn)
      }
      MessageTime(message)
    }
  }
}

/** When a message was sent, small, under it (row 44, C): in the device's 12- or 24-hour setting, the app's language. */
@Composable
private fun MessageTime(message: ChatMessage) {
  val is24 = android.text.format.DateFormat.is24HourFormat(androidx.compose.ui.platform.LocalContext.current)
  Text(messageTime(message.at, is24), style = scaled(11, color = Theme.dim), modifier = Modifier.testTag(MESSAGE_TIME))
}

internal const val DAY_HEADER = "day-header"
/** Try again under a failed run's line, for tests. */
internal const val FAILED_RETRY = "failed-retry"

/** The way to the end of the thread, and its dot when something new arrived below. */
internal const val JUMP_TO_LATEST = "jump-to-latest"
internal const val NEW_BELOW = "new-below"
internal const val MESSAGE_TIME = "message-time"
/** The steps done so far, under the working line. */
internal const val LIVE_STEPS = "live-steps"

/** A refused connection's lines, each as tafs cloud wrote it: the step's in the failure colour, then why and what to do next. */
@Composable
internal fun RefusedLines(refused: Refused) {
  Column(
    Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}.testTag("refused"),
    verticalArrangement = Arrangement.spacedBy(2.dp),
  ) {
    Text(refused.words, style = scaled(13, FontWeight.Medium, Theme.no))
    refused.why?.let { Text(it, style = scaled(13, color = Theme.soft)) }
    Text(refused.next, style = scaled(13, color = Theme.soft))
  }
}

/**
 * How long the taf worked and how many steps it took, folded: "Worked 4 s · 3 steps, 1 failed". Open, the steps tafs cloud has
 * words for, in order; a step without words is left out, and a tool's id is never shown.
 */
@Composable
private fun WorkSummary(work: Work) {
  var open by remember { mutableStateOf(false) }
  val steps = Chat.steps(work)
  Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Text(
      (if (steps.isEmpty()) "" else bot.tafs.app.design.disclosure(open)) + Chat.workLine(work),
      style = scaled(12, FontWeight.Medium, Theme.dim),
      modifier = Modifier.heightIn(min = 28.dp).tapping(enabled = steps.isNotEmpty()) { open = !open }.padding(vertical = 4.dp),
    )
    if (open) StepLines(steps)
  }
}

/**
 * Steps as the thread lists them, one line each: a failed step in the failure colour, with tafs cloud's reason under it when it
 * sent one; nothing of the app's own. The same lines live, under the working line, and folded, under "Worked … · N steps".
 */
@Composable
internal fun StepLines(steps: List<StepLine>, modifier: Modifier = Modifier) {
  Column(modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
    steps.forEach { step ->
      Text("• " + step.words + if (step.notMade) " · " + Words.Chat.notMade else "", style = scaled(12, color = if (step.failed) Theme.no else Theme.soft))
      step.why?.let { Text(it, style = scaled(12, color = Theme.dim), modifier = Modifier.padding(start = 10.dp)) }
    }
  }
}

/**
 * The work of the answer streaming now (docs/chat.md, "The work block"): one calm line of what it's at, tafs cloud's ("The live
 * line"), the steps done so far under it, then the words as they're written. No thinking text. When the run ends, the line and
 * its steps fold into the message's "Worked … · N steps". Before tafs cloud sends the line, the step at work stands in for it.
 */
@Composable
internal fun LiveWork(live: LiveAnswer) {
  val writing = live.text.isNotBlank()
  Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    val line = Chat.liveLine(live)
    if (line != null) {
      // Waiting for the owner, nothing is at work: the line says so in amber, with no spinner.
      val waiting = live.state?.state == "waiting_for_you"
      // With the phone's animations off, a spinner stands still and reads as stuck: none, and the line counts the time instead,
      // a second at a time (a change of words, never an animation).
      val animating = remember { android.animation.ValueAnimator.areAnimatorsEnabled() }
      // From when the answer began, as the stream says, so it reads the same however often the line is drawn again.
      val started = live.started.toEpochMilli()
      var now by remember { androidx.compose.runtime.mutableLongStateOf(System.currentTimeMillis()) }
      if (!animating && !waiting) LaunchedEffect(Unit) {
        while (true) {
          kotlinx.coroutines.delay(1_000)
          now = System.currentTimeMillis()
        }
      }
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        if (!waiting && animating) androidx.compose.material3.CircularProgressIndicator(Modifier.size(12.dp), strokeWidth = 1.5.dp, color = Theme.dim)
        Text(
          if (!waiting && !animating) "$line · ${Chat.elapsed(now - started)}" else line,
          style = scaled(13, color = if (waiting) Theme.amberText else Theme.dim),
        )
      }
    }
    // The steps done so far, as the folded list will show them: the owner sees what it has done while it works.
    Chat.liveSteps(live).takeIf { it.isNotEmpty() }?.let { StepLines(it, Modifier.testTag(LIVE_STEPS)) }
    // An answer still being written can't yet say whether its turn read a page (a resumed stream carries no flag): its links
    // ask first, until the thread read says.
    if (writing) PageTurnText(live.text, pageTurn = false, live = true)
  }
}

/** How the chat's latest run ended, said under it: part-way with what went through and Retry, stopped by the owner, or at a cap. */
@Composable
private fun EndedLine(end: ChatEnd, taf: String, state: AppState, onRetry: (String) -> Unit) {
  val words = when (end) {
    // Each call that went through with the amount KIFF recorded for it, once the Record has its line.
    is ChatEnd.Failed -> AppModel.failedWords(taf, end.done, end.words) { c -> c.invocation?.let(state::recordEntry)?.amountText }
    ChatEnd.Stopped -> Words.Chat.youStopped(taf)
    is ChatEnd.Capped -> AppModel.capWords(end.stop, taf) ?: return
  }
  Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Text(words, style = scaled(14, color = Theme.ink))
    if (end is ChatEnd.Failed && end.retryable) {
      Text(Words.Chat.retry, style = scaled(14, FontWeight.SemiBold, Theme.amberText), modifier = Modifier.tapping { onRetry(end.retry) }.padding(vertical = 6.dp))
    }
  }
}

/** The taf is working on an answer: dots where its words will be. */
@Composable
private fun TypingDots() {
  // With the phone's animations off, the dots stand still and read as stuck: words instead, counting the time a second at a
  // time ("Thinking · 3 s"), as the working line does.
  if (!remember { android.animation.ValueAnimator.areAnimatorsEnabled() }) {
    val started = remember { System.currentTimeMillis() }
    var now by remember { androidx.compose.runtime.mutableLongStateOf(started) }
    LaunchedEffect(Unit) {
      while (true) {
        kotlinx.coroutines.delay(1_000)
        now = System.currentTimeMillis()
      }
    }
    Text(
      "${Words.Chat.thinking} · ${Chat.elapsed(now - started)}",
      style = scaled(13, color = Theme.dim),
      modifier = Modifier.padding(vertical = 6.dp).semantics { contentDescription = Words.Chat.answering },
    )
    return
  }
  val transition = rememberInfiniteTransition(label = "typing")
  val phase by transition.animateFloat(
    initialValue = 0f,
    targetValue = (2 * PI).toFloat(),
    animationSpec = infiniteRepeatable(tween((2 * PI / 4 * 1000).toInt(), easing = LinearEasing), RepeatMode.Restart),
    label = "phase",
  )
  Row(
    Modifier.fillMaxWidth().padding(vertical = 6.dp).semantics { contentDescription = Words.Chat.answering },
    horizontalArrangement = Arrangement.spacedBy(5.dp),
  ) {
    repeat(3) { i ->
      Box(Modifier.size(7.dp).alpha(0.35f + 0.65f * max(0f, sin(phase - i * 0.9f))).clip(CircleShape).background(Theme.dim))
    }
  }
}

/** What became of a call the owner answered, in the chat. */
@Composable
private fun OutcomeLine(text: String, tone: Color, mark: String) {
  Row(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Theme.raised.copy(alpha = 0.6f)).padding(horizontal = 8.dp, vertical = 8.dp),
    horizontalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    Box(Modifier.padding(top = 2.dp).size(16.dp).clip(CircleShape).background(tone), contentAlignment = Alignment.Center) {
      Text(mark, style = scaled(10, FontWeight.Bold, Theme.panel))
    }
    Text(text, style = scaled(14, color = Theme.soft), modifier = Modifier.weight(1f))
  }
}

private fun outcomeTone(kind: RecordEntry.Kind): Color = when (kind) {
  RecordEntry.Kind.approved -> Theme.ok
  RecordEntry.Kind.notDone -> Theme.no
  RecordEntry.Kind.sending, RecordEntry.Kind.unknown -> Theme.amber
  else -> Theme.dim
}

private fun outcomeMark(kind: RecordEntry.Kind): String = when (kind) {
  RecordEntry.Kind.approved -> "✓"
  RecordEntry.Kind.sending -> "…"
  RecordEntry.Kind.unknown -> "?"
  else -> "✕"
}

/** The held call waiting for the owner, as a bar over the thread that takes them to it. */
@Composable
private fun NeedsYouPill(text: String, onClick: () -> Unit) {
  Row(
    Modifier
      .padding(horizontal = 12.dp)
      .shadow(6.dp, CircleShape, ambientColor = Theme.ink.copy(alpha = 0.12f))
      .clip(CircleShape)
      .background(Theme.panel)
      .border(BorderStroke(1.dp, Theme.amber.copy(alpha = 0.6f)), CircleShape)
      .tapping(onClick = onClick)
      .padding(horizontal = 10.dp, vertical = 8.dp),
    horizontalArrangement = Arrangement.spacedBy(8.dp),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Box(Modifier.size(8.dp).clip(CircleShape).background(Theme.amber))
    Text(text, style = scaled(14, FontWeight.SemiBold, Theme.ink), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
  }
}

/**
 * Under an owner's message that wasn't sent: why, then Delete (gone for good), Edit (back to the box) and Retry (sends it once). Retry waits, greyed,
 * while it can't go yet ([AppState.holdsRetry]).
 */
@Composable
private fun NotSentLine(
  why: String,
  canRetry: Boolean,
  onRetry: () -> Unit,
  onEdit: () -> Unit,
  onDelete: () -> Unit,
  /** Refused for a halt that holds: Resume takes Retry's place, and Retry comes back once it's resumed. */
  resume: (suspend () -> Unit)? = null,
  resumeError: String? = null,
) {
  val scope = rememberCoroutineScope()
  var resuming by remember { mutableStateOf(false) }
  Column(Modifier.fillMaxWidth().padding(start = 48.dp), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
    Text(listOf(ChatWords.NOT_SENT, why).filter { it.isNotBlank() }.joinToString(" · "), style = scaled(13, color = Theme.no), textAlign = TextAlign.End)
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
      // Delete takes the owner's words away for good: Coach never taps it (docs/drive.md).
      TextButton(onClick = onDelete, modifier = Modifier.confirms()) { Text(ChatWords.DELETE, style = scaled(14, color = Theme.soft)) }
      TextButton(onClick = onEdit) { Text(ChatWords.EDIT, style = scaled(14, color = Theme.soft)) }
      if (resume != null) ApprovalGate {
        // Resuming confirms behind the fingerprint, as the halt row does: Coach never taps it.
        TextButton(onClick = { scope.launch { resuming = true; resume(); resuming = false } }, enabled = !resuming, modifier = Modifier.confirms()) {
          Text(if (resuming) Words.Taf.Halt.resuming else Words.Taf.Halt.resumeWith(LocalBiometry.current), style = scaled(14, color = Theme.ink))
        }
      } else {
        TextButton(onClick = onRetry, enabled = canRetry) { Text(ChatWords.RETRY, style = scaled(14, color = if (canRetry) Theme.ink else Theme.soft)) }
      }
    }
    resumeError?.let { Text(it, style = scaled(13, color = Theme.no), textAlign = TextAlign.End) }
  }
}

/** The owner's words tafs cloud holds, as their own message, dimmed, with [line] under them. */
@Composable
private fun SteeredWords(text: String, line: String?) {
  Column(Modifier.fillMaxWidth().padding(start = 48.dp), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Text(
      text,
      style = scaled(15, color = Color.White),
      modifier = Modifier.alpha(0.7f).clip(RoundedCornerShape(18.dp)).brandBackground().padding(horizontal = 10.dp, vertical = 8.dp),
    )
    line?.let { Text(it, style = scaled(13, color = Theme.soft), textAlign = TextAlign.End) }
  }
}

/**
 * A taf's card handing a setting to Coach (kiff/tafs#476, gap 15): the owner's request in the taf's words, and Ask Coach, which opens
 * Coach on this taf with them in the box to send, as written or changed. Nothing is sent. Someone who can't change the taf reads it alone.
 */
@Composable
private fun AskCoachCard(text: String, ask: ((String) -> Unit)?) {
  if (text.isBlank()) return
  bot.tafs.app.design.Panel {
    Text(text, style = scaled(15, color = Theme.ink))
    ask?.let { bot.tafs.app.design.OutlineButton(bot.tafs.app.model.ChatWords.ASK_COACH, { it(text) }, Modifier.fillMaxWidth()) }
  }
}

/** No internet (design/no-internet-mockup): its mark and one quiet line, above the message box. */
@Composable
private fun OfflineLine(words: String) {
  Row(
    Modifier.fillMaxWidth().padding(horizontal = 12.dp).padding(bottom = 4.dp).clip(RoundedCornerShape(12.dp))
      .background(Theme.line.copy(alpha = 0.5f)).padding(horizontal = 12.dp, vertical = 8.dp).testTag(OFFLINE_LINE),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(8.dp),
  ) {
    Icon(painterResource(R.drawable.ic_no_internet), contentDescription = null, tint = Theme.soft, modifier = Modifier.size(16.dp))
    Text(words, style = scaled(13, color = Theme.soft))
  }
}

/**
 * A message that waits for the internet: its words (or its files' names) in a bubble with a dashed edge, then "Waiting to send" and
 * Don't send, which takes it out of the chat and puts its words back in the box.
 */
@Composable
private fun WaitingWords(waiting: bot.tafs.app.app.AppModel.Waiting, onDontSend: () -> Unit) {
  Column(
    Modifier.fillMaxWidth().padding(start = 48.dp).testTag(WAITING_ROW + waiting.messageId),
    horizontalAlignment = Alignment.End,
    verticalArrangement = Arrangement.spacedBy(4.dp),
  ) {
    val dash = Theme.dim
    Text(
      waiting.text.ifBlank { waiting.files.joinToString(", ") { it.name } },
      style = scaled(15, color = Theme.ink),
      modifier = Modifier
        .drawBehind {
          drawRoundRect(
            color = dash,
            cornerRadius = androidx.compose.ui.geometry.CornerRadius(18.dp.toPx()),
            style = androidx.compose.ui.graphics.drawscope.Stroke(
              width = 1.dp.toPx(),
              pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx())),
            ),
          )
        }
        .padding(horizontal = 12.dp, vertical = 8.dp),
    )
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
      Text(Words.Chat.Queued.waiting, style = scaled(13, color = Theme.soft))
      Text(
        Words.Chat.Queued.dontSend,
        style = scaled(13, FontWeight.SemiBold, Theme.ink).copy(textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline),
        modifier = Modifier.heightIn(min = 32.dp).wrapContentHeight().tapping(onClickLabel = Words.Chat.Queued.dontSend, onClick = onDontSend).testTag(DONT_SEND),
      )
    }
  }
}

/** The line above the box that says there's no internet. */
internal const val OFFLINE_LINE = "offline-line"

/** A message that waits for the internet, by its id; and its Don't send. */
internal const val WAITING_ROW = "waiting|"
internal const val DONT_SEND = "dont-send"

/** The row of the [i]th message the run at work hasn't read yet. */
internal fun steerKey(i: Int): String = "steer|$i"

/** The key and tag of a question that ran out, with its hold's id ([RanOutCard]). */
internal const val RAN_OUT = "ran-out-"

/**
 * A question that ran out, in its taf's chat (design/a-question-that-ran-out-mockup, the owner's yes of 29 December): what it was
 * and how much, the taf's words for it, that nothing was done, when it was asked and when it ran out; Do it now and Leave it.
 * Neither is signed: Do it now has the taf look again and ask anew, so no old question is ever approved from here.
 */
@Composable
internal fun RanOutCard(r: bot.tafs.app.kiff.RanOut, error: String?, press: suspend (bot.tafs.app.kiff.RanOut, Boolean) -> Boolean) {
  val scope = androidx.compose.runtime.rememberCoroutineScope()
  var busy by remember(r.id) { mutableStateOf(false) }
  val go: (Boolean) -> Unit = { now -> busy = true; scope.launch { try { press(r, now) } finally { busy = false } } }
  Panel(stroke = Theme.amber.copy(alpha = 0.45f), modifier = Modifier.fillMaxWidth().testTag(RAN_OUT + r.id)) {
    Eyebrow(Words.NeedsYou.RanOut.label, Theme.amberText)
    Text(r.amount?.takeIf { it.isNotBlank() }?.let { r.title + " · " + it } ?: r.title, style = scaled(16, FontWeight.Bold, Theme.ink))
    // The taf's own words for what it was for.
    r.about?.takeIf { it.isNotBlank() }?.let { Text(it, style = scaled(14, color = Theme.soft)) }
    Text(
      if (r.money) Words.NeedsYou.RanOut.nothingPaid else Words.NeedsYou.RanOut.nothingDone,
      style = scaled(14, color = Theme.ink),
      modifier = Modifier.fillMaxWidth().background(Theme.ink.copy(alpha = 0.06f), androidx.compose.foundation.shape.RoundedCornerShape(10.dp)).padding(10.dp),
    )
    r.askedAt?.let { Text(Words.NeedsYou.RanOut.asked(time = bot.tafs.app.model.answerByWords(it)), style = scaled(13, color = Theme.dim)) }
    r.ranOutAt?.let { Text(Words.NeedsYou.RanOut.ranOut(time = bot.tafs.app.model.answerByWords(it)), style = scaled(13, color = Theme.dim)) }
    error?.let { Text(it, style = scaled(13, color = Theme.no)) }
    PrimaryButton(Words.NeedsYou.RanOut.doItNow, { go(true) }, Modifier.fillMaxWidth(), enabled = !busy)
    OutlineButton(Words.NeedsYou.RanOut.leaveIt, { go(false) }, Modifier.fillMaxWidth(), enabled = !busy)
  }
}

/** The line under a message the run hasn't read yet: Coach's, a named taf's, or a taf with no name; at its next step, or once it carries on. */
internal fun steerLine(paused: Boolean, coach: Boolean, name: String?): String = when {
  coach -> if (paused) Words.Chat.Steer.coachReadsPaused else Words.Chat.Steer.coachReadsNext
  name != null -> if (paused) Words.Chat.Steer.tafReadsPaused(name) else Words.Chat.Steer.tafReadsNext(name)
  else -> if (paused) Words.Chat.Steer.itReadsPaused else Words.Chat.Steer.itReadsNext
}

/** Whether a message in the thread is the one the owner sent with [sent]: the same words, or them after its files' lines. */
internal fun sentWords(stored: String, sent: String): Boolean = stored == sent || stored.endsWith("\n\n" + sent)

/** Where a link that asks first goes: the chat's one [LinkConfirm], with what it asks. */
internal val LocalAskLink = androidx.compose.runtime.staticCompositionLocalOf<((url: String, ask: LinkAsk) -> Unit)?> { null }

/** Whether the chat's answers are a taf's (true) or Coach's: a taf's links always ask first. */
internal val LocalTafAnswers = androidx.compose.runtime.staticCompositionLocalOf { false }

/** What a tap on a link in an answer asks before anything opens (docs/chat.md, "The confirm"). As the iPhone's `PageLinks.Ask`. */
internal enum class LinkAsk {
  /** Not a clean `https` address, or one with a user or password in it: "This link won't open", with Cancel alone. */
  Blocked,

  /** tafs' own scheme or one of its services' domains: "This link won't open", with the line that a chat never opens tafs itself. */
  BlockedSelf,

  /** A page turn's link in a taf's answer: "Open this link?", with the line that a page the taf read gave it. */
  Taf,

  /** Any other link in a taf's answer: "Open this link?", with the line that it opens in the browser. */
  Plain,

  /** A page turn's link in Coach's answer: "Open this link?", with the page's line. */
  PageTurn,

  /** Coach's answer still arriving: "Open this link?", with the live line. */
  Live,
  ;

  /** Whether the question offers Open. */
  val opens: Boolean get() = this != Blocked && this != BlockedSelf
}

/**
 * What a tap on [url] asks, or null when it opens on the tap. A link that won't open is said so in any answer
 * ([ChatLinks.refusal]: not clean `https`, a user or password in it, or tafs' own). A clean one always asks in a taf's answer
 * ([taf]), and in Coach's only from a page turn or while it's still arriving.
 */
internal fun linkAsk(url: String, pageTurn: Boolean, live: Boolean, taf: Boolean): LinkAsk? = when (ChatLinks.refusal(url)) {
  ChatLinks.Refusal.Own -> LinkAsk.BlockedSelf
  ChatLinks.Refusal.NotSecure -> LinkAsk.Blocked
  null -> when {
    taf -> if (pageTurn) LinkAsk.Taf else LinkAsk.Plain
    pageTurn -> LinkAsk.PageTurn
    live -> LinkAsk.Live
    else -> null
  }
}

/**
 * Holds the chat's "Open this link?" (docs/chat.md): the site it really goes to, the whole address, Open and Cancel. It's kept
 * here, above the messages, so a live answer that finishes while it's up (drawn again as a message) doesn't take it away under
 * the person's finger. [taf]: the chat is a taf's, whose links all ask.
 */
@Composable
internal fun LinkConfirm(taf: Boolean = false, content: @Composable () -> Unit) {
  var confirming by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf<String?>(null) }
  var asked by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(LinkAsk.Blocked.name) }
  val uri = androidx.compose.ui.platform.LocalUriHandler.current
  androidx.compose.runtime.CompositionLocalProvider(
    LocalAskLink provides { url: String, ask: LinkAsk -> asked = ask.name; confirming = url },
    LocalTafAnswers provides taf,
  ) { content() }
  confirming?.let { url ->
    // Open only when the link opens: checked again here, on the address itself, whatever asked.
    val ask = LinkAsk.valueOf(asked).let { if (it.opens && !ChatLinks.opens(url)) LinkAsk.Blocked else it }
    bot.tafs.app.drive.DriveAlert(
      onDismissRequest = { confirming = null },
      title = { Text(if (ask.opens) Words.Chat.linkConfirmTitle else Words.Chat.linkBlockedTitle) },
      text = { Text(linkQuestion(ask, url), modifier = Modifier.testTag("link-confirm-body")) },
      confirmButton = {
        if (ask.opens) {
          androidx.compose.material3.TextButton({
            confirming = null
            runCatching { uri.openUri(url) }
          }, Modifier.confirms()) { Text(Words.Chat.linkConfirmOpen) }
        } else {
          androidx.compose.material3.TextButton({ confirming = null }) { Text(Words.Common.cancel, color = Theme.soft) }
        }
      },
      dismissButton = if (ask.opens) ({ androidx.compose.material3.TextButton({ confirming = null }) { Text(Words.Common.cancel, color = Theme.soft) } }) else null,
      containerColor = Theme.panel,
    )
  }
}

/**
 * The question's line for [ask], with the whole address set apart left to right (U+2066 … U+2069) in every language, its own
 * direction characters taken out, so a right-to-left sentence around it can't reorder its `/ ? . 0-9` parts: what's shown is
 * what opens. It's put in after formatting, since `Res.s` sets a value apart by its first letter (U+2068) and takes out any
 * direction character.
 */
internal fun linkQuestionBody(ask: LinkAsk, url: String): String = withAddress(url, when (ask) {
  LinkAsk.Blocked -> Words.Chat::linkBlockedBody
  LinkAsk.BlockedSelf -> Words.Chat::linkBlockedSelfBody
  LinkAsk.Taf -> Words.Chat::linkConfirmBodyTaf
  LinkAsk.Plain -> Words.Chat::linkConfirmBodyPlain
  LinkAsk.PageTurn -> Words.Chat::linkConfirmBody
  LinkAsk.Live -> Words.Chat::linkConfirmBodyLive
})

/** A page turn's line in Coach's answer, as the question shows it. */
internal fun linkConfirmBody(url: String): String = linkQuestionBody(LinkAsk.PageTurn, url)

/**
 * What the question says: the site the link really goes to on its own line first, then [linkQuestionBody]. The site is the
 * registrable part of the parsed host (after any `user@`, ASCII, punycode where a label mixes scripts), left to right, so a long
 * path, a subdomain or the link's words can't hide it. None for an address with no host.
 */
internal fun linkQuestion(ask: LinkAsk, url: String): String {
  val host = ChatLinks.host(url) ?: return linkQuestionBody(ask, url)
  return "\u2066${bot.tafs.app.model.Res.withoutDirection(ChatLinks.registrable(host))}\u2069\n\n" + linkQuestionBody(ask, url)
}

private fun withAddress(url: String, words: (String) -> String): String {
  val shown = "\u2066${bot.tafs.app.model.Res.withoutDirection(url)}\u2069"
  return words("\uE000").replace("\u2068\uE000\u2069", shown).replace("\uE000", shown)
}

/**
 * A taf's or Coach's words, as the chat draws them ([MarkdownText], its links drawn by [ChatLinks]). A tap on a link asks where
 * [linkAsk] says to, through the chat's [LinkConfirm]; otherwise (a clean link in Coach's settled answer) it opens.
 */
@Composable
internal fun PageTurnText(text: String, pageTurn: Boolean, live: Boolean = false) {
  val ask = LocalAskLink.current ?: { _, _ -> }
  val taf = LocalTafAnswers.current
  val uri = androidx.compose.ui.platform.LocalUriHandler.current
  MarkdownText(text, size = 16, modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp), onLink = { url ->
    val asks = linkAsk(url, pageTurn, live, taf)
    if (asks != null) ask(url, asks) else runCatching { uri.openUri(url) }
  })
}

/**
 * A chat refused for no plan: tafs cloud's words, what Solo gives (Plan & usage's own line for it), Choose a plan, and Not now.
 */
@Composable
private fun PlanPrompt(words: String, onPlan: () -> Unit, onDismiss: () -> Unit) {
  Panel(Modifier.padding(horizontal = 12.dp).padding(bottom = 6.dp).testTag(PLAN_PROMPT), stroke = Theme.amberText.copy(alpha = 0.45f)) {
    Text(words, style = scaled(14, FontWeight.SemiBold, Theme.amberText))
    OutlineButton(Words.Usage.choosePlan, onPlan, Modifier.fillMaxWidth(), color = Theme.amberText)
    TextButton(onClick = onDismiss, modifier = Modifier.align(Alignment.End)) { Text(Words.Common.notNow, style = scaled(14, color = Theme.soft)) }
  }
}

/** The prompt a chat refused for no plan shows, for tests. */
internal const val PLAN_PROMPT = "plan-prompt"

/**
 * The empty box's line: "Write the next message" while the taf works; in Coach's own chat, what Coach is for ("Ask anything
 * about your tafs", as iPhone and iPad say it); else the taf's name.
 */
internal fun boxHint(thinking: Boolean, coach: Boolean, name: String?): String = when {
  thinking -> Words.Chat.writeNext
  coach -> Words.Coach.askAnything
  else -> name?.let { Words.Chat.messageTaf(it) } ?: Words.Chat.messageYourTaf
}

/** The tag on what Coach's chat shows while its conversation is read ([coachChatUnread]). */
internal const val COACH_READING = "coach-reading"

/**
 * Whether Coach's conversation shown is one whose messages aren't read yet: one there is (`coachChat`), not a new one started
 * here (`coachFresh`), and no read of it kept, empty or not. Read and empty, or new, its start page is drawn.
 */
internal fun coachChatUnread(state: bot.tafs.app.app.AppState): Boolean =
  !state.coachFresh && state.coachChat != null && COACH_CHAT !in state.chats
