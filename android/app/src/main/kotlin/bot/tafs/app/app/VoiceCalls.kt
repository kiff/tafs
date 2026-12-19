package bot.tafs.app.app

import bot.tafs.app.kiff.CloudError
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.VoiceAudio
import bot.tafs.app.kiff.VoiceStart
import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.kiff.VoiceConsentRead
import bot.tafs.app.kiff.VoiceDialer
import bot.tafs.app.kiff.VoiceRefusal
import bot.tafs.app.kiff.VoiceSession
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Talking to a taf, as the screen draws it (docs/voice.md): tafs cloud's voice read ([read]), consent A asked for one taf
 * ([asking]), and a call with its taf and its state ([call]). [error] is tafs cloud's words for a refusal, or its message, and
 * [errorFor] is where it was asked: the taf whose chat tried the call, or [VoiceCalls.ACCOUNT]. Only that screen draws it, so a
 * call refused on one taf never shows its line on another taf's chat.
 */
data class VoiceUi(
  val read: VoiceConsentRead? = null,
  val asking: String? = null,
  val busy: Boolean = false,
  val error: String? = null,
  val errorFor: String? = null,
  val tafId: String? = null,
  val call: VoiceCallState? = null,
  /** Each taf chat's `voice.available` as tafs cloud last read it out, by the app's taf id; a taf with none read isn't in it. */
  val offered: Map<String, Boolean> = emptyMap(),
  /** The call made small: a bar over its taf's chat, the call going on (the voice F mockup's "During the call, made small"). */
  val small: Boolean = false,
  /** Muted from the bar: the microphone sends silence until Unmute, and the bar says "Muted", never that it's listening. */
  val muted: Boolean = false,
  /** When the call opened (ms), for the bar's time; null before it does. */
  val openedAt: Long? = null,
  /** Where the call can play now, for the call screen's Audio; empty before the call's audio says. */
  val outputs: List<bot.tafs.app.kiff.CallOutput> = emptyList(),
  /** Where the call plays now, one of [outputs]. */
  val output: bot.tafs.app.kiff.CallOutput? = null,
) {
  /** The Talk bubble shows only where tafs cloud turned calls on, and consent A is given or can be drawn whole. */
  val talkable: Boolean get() = read?.on == true && (read.given || read.drawable)

  /**
   * Talk on [tafId]'s chat: [talkable], and only where that taf's chat read said a call would start. A read that said nothing
   * draws no Talk, as on Linux and Windows.
   */
  fun talkableOn(tafId: String): Boolean = talkable && offered[tafId] == true
}

/**
 * Voice calls with a taf, in its own flow beside [AppState] (which is at the JVM's limit). The app asks tafs cloud and draws what it
 * says: whether calls are on, consent A and its yes, the start and its refusals; the relay runs the call. Consent A is asked only for
 * words drawn whole, and a yes names the version and hash drawn. Every end, a withdrawn consent and a sign-out hang up.
 */
class VoiceCalls(
  private val cloud: TafsCloud,
  private val scope: CoroutineScope,
  private val audio: () -> VoiceAudio?,
  private val dialer: VoiceDialer,
  /** The language the person speaks: the one the app's screens are drawn in (BCP 47), never the phone's when they differ. */
  private val language: () -> String,
  /**
   * tafs cloud's id for the taf the app names ([bot.tafs.app.model.Taf.cloudId]); null for one tafs cloud doesn't run. The app keys
   * a taf by its KIFF agent, and tafs cloud's routes take its own id, as the chat's reads do: the call is started with that.
   */
  private val cloudId: (String) -> String?,
  /**
   * The chat of [tafId] (the app's id) is read again: tafs cloud writes a call's exchanges there, so it's read each time a
   * message goes to the taf during the call (the run it starts is then followed as it works) and at once when the call is
   * over, with no tab switch: when it ends on its own while its screen is up, and when the person leaves one. The chat
   * itself lands at its newest when the screen goes.
   */
  private val ended: suspend (String) -> Unit = {},
  /** The clock for the call bar's time. */
  val now: () -> Long = System::currentTimeMillis,
) {
  private val _ui = MutableStateFlow(VoiceUi())
  val ui: StateFlow<VoiceUi> = _ui.asStateFlow()

  private var session: VoiceSession? = null
  private var following: Job? = null
  private var onScreen = true

  /**
   * The app on screen or not, as the taf's chat sees it (the activity started or stopped, a recreate for a turned phone aside). Out
   * of sight, an open call ends ([leave]), and a start still on its way opens nothing when it lands: no call runs unseen.
   */
  fun onScreen(visible: Boolean) {
    onScreen = visible
    if (!visible && _ui.value.call != null) leave()
  }

  /** Reads whether calls are on and consent A, as tafs cloud serves it in the person's language. */
  suspend fun load() {
    val read = try {
      cloud.voiceConsent()
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      return
    }
    _ui.update { it.copy(read = read) }
  }

  /** Account's switch turned on: consent A asked there, with no call after it. */
  fun askFromAccount() {
    val now = _ui.value
    if (now.busy || now.read?.on != true || now.read.given || !now.read.drawable) return
    _ui.update { it.copy(asking = ACCOUNT, error = null, errorFor = null) }
  }

  /** The Talk bubble on a taf's chat: consent A first if it isn't given for the words in force, else the call. */
  fun talk(tafId: String) {
    val now = _ui.value
    if (now.busy || now.call != null || now.read?.on != true) return
    if (now.read.given) {
      scope.launch { start(tafId) }
    } else if (now.read.drawable) {
      _ui.update { it.copy(asking = tafId, error = null, errorFor = null) }
    }
  }

  /**
   * Allow: the yes names the version and hash of the words drawn. With [call], a taf asked for is called once consent A is
   * given; the chat passes false and calls through its own Talk, which asks for the microphone only after this yes. True when
   * consent A is given.
   */
  suspend fun allow(call: Boolean = true): Boolean {
    val now = _ui.value
    val words = now.read?.takeIf { it.drawable }?.words ?: return false
    if (now.busy) return false
    _ui.update { it.copy(busy = true, error = null, errorFor = null) }
    try {
      val read = cloud.giveVoiceConsent(words.version, words.sha256)
      val tafId = now.asking
      _ui.update { it.copy(read = read, asking = null, busy = false) }
      if (call && read.given && tafId != null && tafId != ACCOUNT) start(tafId)
      return read.given
    } catch (e: CancellationException) {
      throw e
    } catch (e: CloudError) {
      // Words that changed since come back to be read again, never a yes to words not drawn.
      if (e.code == VoiceRefusal.CONSENT_CHANGED) load()
      _ui.update { it.copy(busy = false, error = e.words ?: e.message, errorFor = now.asking) }
    } catch (e: Exception) {
      _ui.update { it.copy(busy = false, error = e.message, errorFor = now.asking) }
    }
    return false
  }

  /** The microphone refused on this phone: no call starts, and that taf's chat says why in the app's words. */
  fun refuseMic(tafId: String, words: String) = _ui.update { it.copy(error = words, errorFor = tafId) }

  /** Not now: the sheet goes, nothing is sent. */
  fun notNow() = _ui.update { it.copy(asking = null, error = null, errorFor = null) }

  /** Account's switch off: consent A withdrawn at tafs cloud, which ends an open call; this phone hangs up too. */
  suspend fun withdraw() {
    if (_ui.value.busy) return
    hangUp()
    _ui.update { it.copy(busy = true, error = null, errorFor = null) }
    try {
      val read = cloud.withdrawVoiceConsent()
      _ui.update { it.copy(read = read, busy = false) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: CloudError) {
      _ui.update { it.copy(busy = false, error = e.words ?: e.message, errorFor = ACCOUNT) }
    } catch (e: Exception) {
      _ui.update { it.copy(busy = false, error = e.message, errorFor = ACCOUNT) }
    }
  }

  /** The person's tap during a call: cancels a send in its window, or stops the run. */
  fun stop() = session?.stop()

  /** The person's hang-up, or leaving the call. */
  fun hangUp() {
    val open = session != null && !over()
    session?.hangUp()
    if (open) endOnCloud()
  }

  private fun over() = _ui.value.call?.phase.let { it == VoiceCallState.Phase.Ended || it == VoiceCallState.Phase.MicRefused }

  /**
   * The hang-up goes over the relay's socket, which may already be gone (the app left with the call on, the network dropped), so
   * tafs cloud is also told the person ended their own call (`POST /v1/me/voice/end`). Its answer changes nothing here, and a
   * refusal or no connection is dropped: the relay's own end, or its hold running out, still closes the call.
   */
  private fun endOnCloud() {
    val call = callId
    scope.launch { runCatching { cloud.endVoice(call) } }
  }

  /** The open call's id, from its start's answer: End names it, so only this call ends. */
  private var callId: String? = null

  /** The call made small ([on]): a bar over its taf's chat, and the call goes on; false opens the full call screen again. */
  fun small(on: Boolean) {
    if (_ui.value.call != null) _ui.update { it.copy(small = on) }
  }

  /** The call's own audio, while a call runs: Audio reads its outputs and plays the call on the one the person picks. */
  private var sound: VoiceAudio? = null

  /** The call's outputs and the one in use, read again (the call screen showing, a device joining or leaving, a pick). */
  fun readOutputs() {
    val s = sound
    _ui.update { if (s == null) it.copy(outputs = emptyList(), output = null) else it.copy(outputs = s.outputs(), output = s.output()) }
  }

  /** Audio's pick: the call plays on [id], one of the outputs the screen shows, while it's connected. */
  fun useOutput(id: Int) {
    val s = sound ?: return
    if (_ui.value.outputs.none { it.id == id }) return
    s.useOutput(id)
    readOutputs()
  }

  /** Mute from the call bar or the call screen: the microphone sends silence until Unmute, and the call goes on. */
  fun mute(on: Boolean) {
    val call = session ?: return
    call.mute(on)
    _ui.update { it.copy(muted = on) }
  }

  /** Keep going, the answer to the voice's nudge: the relay keeps the call, and the nudge goes. */
  fun keepGoing() {
    session?.keepGoing()
  }

  /** "Don't ask again this call": no more nudges in this call. */
  fun remindersOff() {
    session?.remindersOff()
  }

  /** [tafId]'s chat read said whether a call to it would start ([available]); null when tafs cloud didn't say. */
  fun offered(tafId: String, available: Boolean?) =
    _ui.update { it.copy(offered = if (available == null) it.offered - tafId else it.offered + (tafId to available)) }

  /**
   * End call, Back, or the app leaving the screen: the call ends and the screen goes at once, back to the chat, where its results
   * are. [hangUp] alone leaves the screen up, saying the call ended, until [close].
   */
  fun leave() {
    // A call that already ended was read when it ended: leaving it after reads nothing more.
    val over = over()
    val was = _ui.value.tafId?.takeIf { session != null && !over }
    session?.hangUp()
    if (session != null && !over) endOnCloud()
    following?.cancel()
    session = null
    sound = null
    _ui.update { it.copy(call = null, tafId = null, small = false, muted = false, openedAt = null, outputs = emptyList(), output = null) }
    was?.let { id -> scope.launch { ended(id) } }
  }

  /** The call screen closes once the call is over. */
  fun close() {
    if (_ui.value.call?.phase == VoiceCallState.Phase.Connecting || _ui.value.call?.phase == VoiceCallState.Phase.Open) return
    following?.cancel()
    session = null
    sound = null
    _ui.update { it.copy(call = null, tafId = null, small = false, muted = false, openedAt = null, outputs = emptyList(), output = null) }
  }

  /** Signed out: hang up, and nothing of the account stays. */
  fun signedOut() {
    session?.hangUp()
    following?.cancel()
    session = null
    sound = null
    _ui.value = VoiceUi()
  }

  companion object {
    /** Consent A asked from Account, not for a taf. */
    const val ACCOUNT = "#account"
  }

  /**
   * Talk from the wrist, phone near (docs/watch-wear.md, Talk): a call to [tafId] started with this phone's session for the watch,
   * which dials tafs cloud's relay itself. Only the start: no session opens here, no microphone runs on the phone, and nothing is
   * kept. tafs cloud checks the switch, consent A, the taf, the minutes and that no other call is open, as for the phone's own
   * call. Null for Coach and for a taf tafs cloud doesn't run; a refusal throws [CloudError] with tafs cloud's line.
   */
  suspend fun startForWatch(tafId: String): VoiceStart? {
    if (tafId == COACH_CHAT) return null
    val id = cloudId(tafId) ?: return null
    return cloud.startVoice(id, language())
  }

  private suspend fun start(tafId: String) {
    if (tafId == COACH_CHAT) return
    // A taf tafs cloud doesn't run has no call to start (the chat shows no Talk for it).
    val id = cloudId(tafId) ?: return
    _ui.update { it.copy(busy = true, error = null, errorFor = null) }
    val started = try {
      cloud.startVoice(id, language())
    } catch (e: CancellationException) {
      throw e
    } catch (e: CloudError) {
      // Consent A no longer in force: read it again, and ask for it before any call.
      if (e.code == VoiceRefusal.CONSENT_A) {
        load()
        _ui.update { it.copy(busy = false, asking = tafId.takeIf { _ui.value.read?.drawable == true }, error = e.words, errorFor = tafId) }
      } else {
        // tafs cloud's `line`, in the app's language (docs/voice.md); a tafs cloud from before it sent only its message.
        _ui.update { it.copy(busy = false, error = e.words ?: e.field("line") ?: e.message, errorFor = tafId) }
      }
      return
    } catch (e: Exception) {
      _ui.update { it.copy(busy = false, error = e.message, errorFor = tafId) }
      return
    }
    // The app left the screen while the start was on its way: the session tafs cloud gave is never opened, so no microphone runs
    // out of sight.
    if (!onScreen) {
      _ui.update { it.copy(busy = false) }
      return
    }
    val sound = audio()
    if (!started.openable || sound == null) {
      _ui.update { it.copy(busy = false) }
      return
    }
    val call = VoiceSession(started, dialer, sound, scope)
    session = call
    this.sound = sound
    sound.watchOutputs { readOutputs() }
    callId = started.call.ifBlank { null }
    following?.cancel()
    following = scope.launch {
      var over = false
      var sent = 0
      call.state.collect { s ->
        // A call that ends while small comes back full screen, so the person sees that it ended, and why.
        val done = s.phase == VoiceCallState.Phase.Ended || s.phase == VoiceCallState.Phase.MicRefused
        _ui.update { it.copy(call = s, openedAt = it.openedAt ?: now().takeIf { s.phase == VoiceCallState.Phase.Open }, small = it.small && !done) }
        // A message went to the taf: its words and the run it starts are in the chat now, read as they come.
        if (!over && s.sent.size > sent) {
          sent = s.sent.size
          scope.launch { ended(tafId) }
        }
        if (!over && (s.phase == VoiceCallState.Phase.Ended || s.phase == VoiceCallState.Phase.MicRefused)) {
          over = true
          ended(tafId)
        }
      }
    }
    _ui.update { it.copy(busy = false, tafId = tafId, call = call.state.value, small = false, muted = false, openedAt = null) }
    call.open()
  }
}
