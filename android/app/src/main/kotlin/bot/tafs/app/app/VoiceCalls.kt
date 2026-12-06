package bot.tafs.app.app

import bot.tafs.app.kiff.CloudError
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.VoiceAudio
import bot.tafs.app.kiff.VoiceCallState
import bot.tafs.app.kiff.VoiceConsentRead
import bot.tafs.app.kiff.VoiceDialer
import bot.tafs.app.kiff.VoiceRefusal
import bot.tafs.app.kiff.VoiceSession
import bot.tafs.app.model.Words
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
 * ([asking]), and a call with its taf and its state ([call]). [error] is tafs cloud's words for a refusal, or its message.
 */
data class VoiceUi(
  val read: VoiceConsentRead? = null,
  val asking: String? = null,
  val busy: Boolean = false,
  val error: String? = null,
  val tafId: String? = null,
  val call: VoiceCallState? = null,
) {
  /** The Talk bubble shows only where tafs cloud turned calls on, and consent A is given or can be drawn whole. */
  val talkable: Boolean get() = read?.on == true && (read.given || read.drawable)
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
  /** The app's words for a refusal tafs cloud sends no `line` for yet, by its code; null keeps tafs cloud's message. */
  private val refusalWords: (String) -> String? = ::voiceRefusalWords,
) {
  private val _ui = MutableStateFlow(VoiceUi())
  val ui: StateFlow<VoiceUi> = _ui.asStateFlow()

  private var session: VoiceSession? = null
  private var following: Job? = null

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
    _ui.update { it.copy(asking = ACCOUNT, error = null) }
  }

  /** The Talk bubble on a taf's chat: consent A first if it isn't given for the words in force, else the call. */
  fun talk(tafId: String) {
    val now = _ui.value
    if (now.busy || now.call != null || now.read?.on != true) return
    if (now.read.given) {
      scope.launch { start(tafId) }
    } else if (now.read.drawable) {
      _ui.update { it.copy(asking = tafId, error = null) }
    }
  }

  /** Allow: the yes names the version and hash of the words drawn. A taf asked for is called once consent A is given. */
  suspend fun allow() {
    val now = _ui.value
    val words = now.read?.takeIf { it.drawable }?.words ?: return
    if (now.busy) return
    _ui.update { it.copy(busy = true, error = null) }
    try {
      val read = cloud.giveVoiceConsent(words.version, words.sha256)
      val tafId = now.asking
      _ui.update { it.copy(read = read, asking = null, busy = false) }
      if (read.given && tafId != null && tafId != ACCOUNT) start(tafId)
    } catch (e: CancellationException) {
      throw e
    } catch (e: CloudError) {
      // Words that changed since come back to be read again, never a yes to words not drawn.
      if (e.code == VoiceRefusal.CONSENT_CHANGED) load()
      _ui.update { it.copy(busy = false, error = e.words ?: e.message) }
    } catch (e: Exception) {
      _ui.update { it.copy(busy = false, error = e.message) }
    }
  }

  /** The microphone refused on this phone: no call starts, and the screen says why in the app's words. */
  fun refuseMic(words: String) = _ui.update { it.copy(error = words) }

  /** Not now: the sheet goes, nothing is sent. */
  fun notNow() = _ui.update { it.copy(asking = null, error = null) }

  /** Account's switch off: consent A withdrawn at tafs cloud, which ends an open call; this phone hangs up too. */
  suspend fun withdraw() {
    if (_ui.value.busy) return
    hangUp()
    _ui.update { it.copy(busy = true, error = null) }
    try {
      val read = cloud.withdrawVoiceConsent()
      _ui.update { it.copy(read = read, busy = false) }
    } catch (e: CancellationException) {
      throw e
    } catch (e: CloudError) {
      _ui.update { it.copy(busy = false, error = e.words ?: e.message) }
    } catch (e: Exception) {
      _ui.update { it.copy(busy = false, error = e.message) }
    }
  }

  /** The person's tap during a call: cancels a send in its window, or stops the run. */
  fun stop() = session?.stop()

  /** The person's hang-up, or leaving the call. */
  fun hangUp() {
    session?.hangUp()
  }

  /** The call screen closes once the call is over. */
  fun close() {
    if (_ui.value.call?.phase == VoiceCallState.Phase.Connecting || _ui.value.call?.phase == VoiceCallState.Phase.Open) return
    following?.cancel()
    session = null
    _ui.update { it.copy(call = null, tafId = null) }
  }

  /** Signed out: hang up, and nothing of the account stays. */
  fun signedOut() {
    session?.hangUp()
    following?.cancel()
    session = null
    _ui.value = VoiceUi()
  }

  companion object {
    /** Consent A asked from Account, not for a taf. */
    const val ACCOUNT = "#account"
  }

  private suspend fun start(tafId: String) {
    if (tafId == COACH_CHAT) return
    _ui.update { it.copy(busy = true, error = null) }
    val started = try {
      cloud.startVoice(tafId, language())
    } catch (e: CancellationException) {
      throw e
    } catch (e: CloudError) {
      // Consent A no longer in force: read it again, and ask for it before any call.
      if (e.code == VoiceRefusal.CONSENT_A) {
        load()
        _ui.update { it.copy(busy = false, asking = tafId.takeIf { _ui.value.read?.drawable == true }, error = e.words) }
      } else {
        // tafs cloud's `line` in the app's language first; the app's own line only where it sends none yet.
        _ui.update { it.copy(busy = false, error = e.words ?: e.field("line") ?: e.code?.let(refusalWords) ?: e.message) }
      }
      return
    } catch (e: Exception) {
      _ui.update { it.copy(busy = false, error = e.message) }
      return
    }
    val sound = audio()
    if (!started.openable || sound == null) {
      _ui.update { it.copy(busy = false) }
      return
    }
    val call = VoiceSession(started, dialer, sound, scope)
    session = call
    following?.cancel()
    following = scope.launch { call.state.collect { s -> _ui.update { it.copy(call = s) } } }
    _ui.update { it.copy(busy = false, tafId = tafId, call = call.state.value) }
    call.open()
  }
}

/**
 * The app's own words for a refused start whose answer carries no `words` yet, only where the code alone says what to tell the
 * person. `voice_credits` isn't here: its line depends on the plan and the period's end, which is tafs cloud's to word, so it keeps
 * tafs cloud's message until tafs cloud sends words for it.
 */
fun voiceRefusalWords(code: String): String? = when (code) {
  VoiceRefusal.NO_PLAN -> Words.Voice.Call.noPlan
  VoiceRefusal.COMPANY_LIMIT -> Words.Voice.Call.companyLimitReached
  VoiceRefusal.VOICE_UNAVAILABLE -> Words.Voice.Call.unavailable
  else -> null
}
