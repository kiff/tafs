package bot.tafs.app.kiff

import android.util.Log
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString

/** A call's open socket, as the session uses it: text and audio out, and closing. */
interface VoiceLine {
  fun text(message: String): Boolean
  fun audio(pcm: ByteArray): Boolean
  fun close()
}

/** What the socket tells the session: open, a text message, an audio frame, or gone (closed or failed). */
interface VoiceLineListener {
  fun onOpen()
  fun onText(message: String)
  fun onAudio(pcm: ByteArray)
  fun onGone()
}

/** Opens a call's socket at the relay's `wss://` address. */
fun interface VoiceDialer {
  fun dial(url: String, listener: VoiceLineListener): VoiceLine
}

/**
 * Where a call's voice can play, for the call screen's Audio button: the phone's own earpiece or loudspeaker, or a connected device
 * (headphones, a hands-free, a car) by the name the device gives. [name] is null for the phone's own two, which have no name of
 * their own to show (Android names both by the phone's model).
 */
data class CallOutput(val id: Int, val kind: Kind, val name: String? = null) {
  enum class Kind { Phone, Speaker, Headset, Car, Other }
}

/** The phone's microphone and speaker for a call, 16-bit PCM mono at [VoiceRelay.SAMPLE_RATE]. */
interface VoiceAudio {
  /** Starts recording and hands each recorded buffer on; false when the microphone can't be used. */
  fun startMic(onPcm: (ByteArray, Int) -> Unit): Boolean
  fun play(pcm: ByteArray)

  /** Stops playing now: what's queued is dropped. */
  fun flush()
  fun stop()

  /** What the microphone and the player did so far (the `mic` message's counts; the socket's sends are the session's). */
  fun counts(): MicCounts = MicCounts()

  /** The call's own sounds ([VoiceCue]), on their own player beside the voice: never through its loudness, never up the microphone. */
  fun cue(cue: VoiceCue) {}

  /**
   * Whether nothing cancels the call's echo: no echo canceller, on the loudspeaker. Then there are no taps, which the microphone
   * would hear through the whole wait, and the tone counts as voice for the echo's silence.
   */
  val echoUnguarded: Boolean get() = false

  /** The outputs the call can play on now; none where the audio can't say (before the call's audio starts, the watch). */
  fun outputs(): List<CallOutput> = emptyList()

  /** The output the call plays on now, one of [outputs]; null where the audio can't say. */
  fun output(): CallOutput? = null

  /** The person chose [id], one of [outputs]: the call plays there while it's connected, then the call's own order picks again. */
  fun useOutput(id: Int) {}

  /** [onChange] runs on the main thread each time the outputs or the one in use change, until the call's audio stops. */
  fun watchOutputs(onChange: () -> Unit) {}
}

/**
 * OkHttp's WebSocket, and only that: the platform's TLS as it is (no trust manager, host verifier or pinning of our own), no
 * interceptor, no cache, `wss://` only. The ticket and session go in the hello frame, never in the address or a header. A failure is
 * logged as a fixed code, never the response or the error's text.
 */
class OkHttpVoiceDialer(
  private val client: OkHttpClient = OkHttpClient.Builder()
    .pingInterval(15, TimeUnit.SECONDS)
    // The handshake may wait on a relay waking from zero; once open, OkHttp reads the socket with no timeout and the pings
    // keep it honest.
    .readTimeout(25, TimeUnit.SECONDS)
    // The relay's address is the start's, as tafs cloud sent it: never followed anywhere else.
    .followRedirects(false)
    .followSslRedirects(false)
    .build(),
) : VoiceDialer {
  override fun dial(url: String, listener: VoiceLineListener): VoiceLine {
    require(url.startsWith("wss://"))
    val dialled = System.nanoTime()
    val opened = java.util.concurrent.atomic.AtomicBoolean(false)
    val socket = client.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: Response) {
        opened.set(true)
        listener.onOpen()
      }
      override fun onMessage(webSocket: WebSocket, text: String) = listener.onText(text)
      override fun onMessage(webSocket: WebSocket, bytes: ByteString) = listener.onAudio(bytes.toByteArray())
      override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        webSocket.close(NORMAL, null)
        listener.onGone()
      }
      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        // Which failure it was, in numbers only: the handshake's status (0 when there was no answer), whether the socket had
        // opened, and how long after dialling. Never the response, the error's text or the address.
        Log.w(TAG, socketFailedLine(response?.code ?: 0, opened.get(), (System.nanoTime() - dialled) / 1_000_000))
        listener.onGone()
      }
    })
    return object : VoiceLine {
      override fun text(message: String) = socket.send(message)
      override fun audio(pcm: ByteArray) = socket.send(pcm.toByteString())
      override fun close() {
        if (!socket.close(NORMAL, null)) socket.cancel()
      }
    }
  }

  companion object {
    private const val NORMAL = 1000
    private const val TAG = "tafs.voice"

    /**
     * The one log line for a socket that failed: a fixed code with three numbers. [status] is the handshake's HTTP status (0 when
     * the relay never answered: DNS, TLS, a timeout, or a socket that broke after opening), [opened] says whether the socket had
     * opened, and [afterMs] is the time since dialling.
     */
    fun socketFailedLine(status: Int, opened: Boolean, afterMs: Long): String =
      "voice_socket_failed status=$status opened=$opened after_ms=${afterMs.coerceAtLeast(0)}"
  }
}

/**
 * One call, from the start's answer to its end (docs/voice.md): the socket opens on the relay's address, the hello goes first with the
 * ticket and the session, then the microphone streams and the voice plays. The socket has [VoiceRelay.OPEN_WITHIN_MS] to open,
 * and a first socket that fails before it opens is dialled once more: the call stays on connecting meanwhile. What the relay says is kept in [state] as it says it.
 * A text the contract doesn't name ends the call; an audio frame that isn't whole 16-bit PCM of at most 16 KB is dropped. Every end
 * closes the socket, stops the microphone and the speaker, and lets go of the ticket and session.
 */
class VoiceSession(
  start: VoiceStart,
  private val dialer: VoiceDialer,
  private val audio: VoiceAudio,
  private val scope: CoroutineScope,
) : VoiceLineListener {
  private val _state = MutableStateFlow(VoiceCallState.of(start))
  val state: StateFlow<VoiceCallState> = _state.asStateFlow()

  private var start: VoiceStart? = start
  private var line: VoiceLine? = null
  private var helloTimer: Job? = null
  private var micTimer: Job? = null
  private val sent = java.util.concurrent.atomic.AtomicLong()
  private val sendFailed = java.util.concurrent.atomic.AtomicLong()
  private val peak = java.util.concurrent.atomic.AtomicLong()
  private var opened = false

  /** Which dial the socket's callbacks are for: a late callback from an earlier socket is ignored. */
  private var attempt = 0
  private var redialled = false

  /**
   * The socket's callbacks come on OkHttp's thread, a hang-up on the main thread and the hello's timer on the scope's: opening,
   * reading and ending are done under this one lock, so an end can never fall between the open's check and the microphone.
   */
  private val lock = Any()

  @Volatile private var over = false

  /**
   * Mute, from the call bar or the call screen: while on, the microphone's frames go as silence, never as no frames, so a
   * half-said turn ends, and the relay is told ({type: mute, on}), so quiet ends a muted call only after its 5 minutes, not 30 s
   * (contracts/voice-call-socket.json). Set it with [mute].
   */
  @Volatile var muted = false
    private set

  /**
   * Turns the microphone off or on: silence frames while off, and the relay told each time it changes, once the socket is open.
   * A mute before it opens is told right after the hello, which always goes first.
   */
  fun mute(on: Boolean): Unit = synchronized(lock) {
    if (muted == on) return
    muted = on
    if (opened && !over) line?.text(VoiceRelay.mute(on))
  }

  /** The person answered the voice's nudge with Keep going: the relay keeps the call, and the nudge goes. */
  fun keepGoing(): Unit = synchronized(lock) {
    if (!opened || over) return
    line?.text(VoiceRelay.keepGoing)
    _state.update { it.copy(nudging = false) }
  }

  /** The person asked for no more nudges in this call. */
  fun remindersOff(): Unit = synchronized(lock) {
    if (!opened || over) return
    line?.text(VoiceRelay.remindersOff)
    _state.update { it.copy(nudging = false) }
  }

  /** Dials the relay; a start that isn't whole is never opened. */
  fun open() {
    val call = start
    if (call == null || !call.openable) return end()
    helloTimer = scope.launch {
      delay(VoiceRelay.OPEN_WITHIN_MS)
      synchronized(lock) { if (!opened) end() }
    }
    dial(call)
  }

  private fun dial(call: VoiceStart): Unit = synchronized(lock) {
    if (over) return
    val mine = ++attempt
    line = dialer.dial(call.url, object : VoiceLineListener {
      override fun onOpen() { if (current(mine)) this@VoiceSession.onOpen() }
      override fun onText(message: String) { if (current(mine)) this@VoiceSession.onText(message) }
      override fun onAudio(pcm: ByteArray) { if (current(mine)) this@VoiceSession.onAudio(pcm) }
      override fun onGone() { if (current(mine)) this@VoiceSession.onGone() }
    })
  }

  private fun current(dial: Int): Boolean = synchronized(lock) { dial == attempt }

  /** The person's tap: cancels a send in its window, or stops the run. */
  fun stop() {
    if (!over) line?.text(VoiceRelay.stop)
  }

  /** The person's hang-up, or anything else on the phone that ends the call (Account's switch, sign-out, leaving the call). */
  fun hangUp(): Unit = synchronized(lock) {
    if (over) return
    line?.text(VoiceRelay.hangup)
    end()
  }

  override fun onOpen(): Unit = synchronized(lock) {
    val call = start ?: return
    if (over) return
    if (line?.text(VoiceRelay.hello(call)) != true) return end()
    opened = true
    helloTimer?.cancel()
    if (muted) line?.text(VoiceRelay.mute(true))
    val mic = audio.startMic { pcm, length ->
      if (over) return@startMic
      // Muted, only silence goes, and nothing of what the microphone heard is measured: `peak` is the loudest sample sent.
      val silent = muted
      if (!silent) peak.accumulateAndGet(VoiceRelay.loudest(pcm, length), ::maxOf)
      VoiceRelay.frames(if (silent) ByteArray(length) else pcm, length).forEach { if (line?.audio(it) == true) sent.incrementAndGet() else sendFailed.incrementAndGet() }
    }
    when {
      // Ended while the microphone was starting (a hang-up from another thread): it never stays on.
      over -> audio.stop()
      !mic -> {
        _state.update { it.copy(phase = VoiceCallState.Phase.MicRefused) }
        line?.text(VoiceRelay.hangup)
        end()
      }
      // While the call is open, its own counts go to the relay every 5 s, so a call the relay ends itself still says what the
      // microphone, the socket and the speaker did (`mic`).
      else -> micTimer = scope.launch {
        while (true) {
          delay(VoiceRelay.MIC_EVERY_MS)
          if (over) break
          line?.text(VoiceRelay.mic(counted()))
        }
      }
    }
  }

  /** The microphone's and the player's counts, with the socket's sends and the loudest sample sent. */
  fun counted(): MicCounts = audio.counts().copy(sent = sent.get(), sendFailed = sendFailed.get(), peak = peak.get())

  /**
   * The relay's message. One of a type this app doesn't read yet is left as it is: the call goes on, so a type the relay adds later
   * never hangs up an older app. A text that isn't a message, or a known type in the wrong shape, ends the call (the socket's terms):
   * the app never acts on a message it can't read.
   */
  override fun onText(message: String): Unit = synchronized(lock) {
    if (over) return
    if (VoiceRelay.isNewType(message)) return
    val event = VoiceRelay.read(message) ?: return end()
    if (event is RelayEvent.State) cues(_state.value.state, event.state)
    if (event == RelayEvent.Flush) audio.flush()
    _state.update { it.on(event) }
    if (event is RelayEvent.Ended) end()
  }

  override fun onAudio(pcm: ByteArray): Unit = synchronized(lock) {
    if (over || pcm.isEmpty() || pcm.size > VoiceRelay.MAX_FRAME_BYTES || pcm.size % 2 != 0) return
    // The taps stop before the voice's first word.
    working(false)
    audio.play(pcm)
  }

  /**
   * The call's sounds as its state changes ([VoiceCue]), as the iPhone's: the tone each time it turns to listening, the taps while
   * the taf works. Where nothing cancels the echo there are no taps ([VoiceAudio.echoUnguarded]).
   */
  private fun cues(old: String, next: String) {
    if (next == "listening" && old != "listening") audio.cue(VoiceCue.Listening)
    working(next == "working" && !audio.echoUnguarded)
  }

  /** Whether the taps are on: changed only when it changes. */
  var tapping = false
    private set

  private fun working(on: Boolean) {
    if (on == tapping) return
    tapping = on
    audio.cue(VoiceCue.Working(on))
  }

  /**
   * The socket closed or failed. Before it opened, and only once, it's dialled again after a pause: the relay may still be
   * starting, and the ticket hasn't been used. An opened socket that goes ends the call.
   */
  override fun onGone(): Unit = synchronized(lock) {
    val call = start
    if (over || call == null) return
    if (opened || redialled) return end()
    redialled = true
    // The failed socket's own late callbacks (its close's failure) no longer count.
    attempt++
    line?.close()
    line = null
    scope.launch {
      delay(VoiceRelay.REDIAL_AFTER_MS)
      dial(call)
    }
  }

  /** Ends once: a call already ended, or refused the microphone, keeps that; anything else is ended here. */
  private fun end(): Unit = synchronized(lock) {
    if (over) return
    over = true
    helloTimer?.cancel()
    micTimer?.cancel()
    audio.stop()
    line?.close()
    line = null
    start = null
    _state.update { if (it.phase == VoiceCallState.Phase.Ended || it.phase == VoiceCallState.Phase.MicRefused) it else it.copy(phase = VoiceCallState.Phase.Ended) }
  }
}
