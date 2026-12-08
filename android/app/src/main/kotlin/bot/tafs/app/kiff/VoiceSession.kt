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

/** The phone's microphone and speaker for a call, 16-bit PCM mono at [VoiceRelay.SAMPLE_RATE]. */
interface VoiceAudio {
  /** Starts recording and hands each recorded buffer on; false when the microphone can't be used. */
  fun startMic(onPcm: (ByteArray, Int) -> Unit): Boolean
  fun play(pcm: ByteArray)

  /** Stops playing now: what's queued is dropped. */
  fun flush()
  fun stop()
}

/**
 * OkHttp's WebSocket, and only that: the platform's TLS as it is (no trust manager, host verifier or pinning of our own), no
 * interceptor, no cache, `wss://` only. The ticket and session go in the hello frame, never in the address or a header. A failure is
 * logged as a fixed code, never the response or the error's text.
 */
class OkHttpVoiceDialer(
  private val client: OkHttpClient = OkHttpClient.Builder()
    .pingInterval(15, TimeUnit.SECONDS)
    // The relay's address is the start's, as tafs cloud sent it: never followed anywhere else.
    .followRedirects(false)
    .followSslRedirects(false)
    .build(),
) : VoiceDialer {
  override fun dial(url: String, listener: VoiceLineListener): VoiceLine {
    require(url.startsWith("wss://"))
    val socket = client.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: Response) = listener.onOpen()
      override fun onMessage(webSocket: WebSocket, text: String) = listener.onText(text)
      override fun onMessage(webSocket: WebSocket, bytes: ByteString) = listener.onAudio(bytes.toByteArray())
      override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        webSocket.close(NORMAL, null)
        listener.onGone()
      }
      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        Log.w(TAG, "voice_socket_failed")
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

  private companion object {
    const val NORMAL = 1000
    const val TAG = "tafs.voice"
  }
}

/**
 * One call, from the start's answer to its end (docs/voice.md): the socket opens on the relay's address, the hello goes first with the
 * ticket and the session, then the microphone streams and the voice plays. What the relay says is kept in [state] as it says it.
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
  private var opened = false

  /**
   * The socket's callbacks come on OkHttp's thread, a hang-up on the main thread and the hello's timer on the scope's: opening,
   * reading and ending are done under this one lock, so an end can never fall between the open's check and the microphone.
   */
  private val lock = Any()

  @Volatile private var over = false

  /** Dials the relay; a start that isn't whole is never opened. */
  fun open() {
    val call = start
    if (call == null || !call.openable) return end()
    helloTimer = scope.launch {
      delay(VoiceRelay.HELLO_WITHIN_MS)
      synchronized(lock) { if (!opened) end() }
    }
    line = dialer.dial(call.url, this)
  }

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
    val mic = audio.startMic { pcm, length -> if (!over) VoiceRelay.frames(pcm, length).forEach { line?.audio(it) } }
    when {
      // Ended while the microphone was starting (a hang-up from another thread): it never stays on.
      over -> audio.stop()
      !mic -> {
        _state.update { it.copy(phase = VoiceCallState.Phase.MicRefused) }
        line?.text(VoiceRelay.hangup)
        end()
      }
    }
  }

  /** A text the contract doesn't name ends the call (the socket's terms): the app never acts on a message it can't read. */
  override fun onText(message: String): Unit = synchronized(lock) {
    if (over) return
    val event = VoiceRelay.read(message) ?: return end()
    if (event == RelayEvent.Flush) audio.flush()
    _state.update { it.on(event) }
    if (event is RelayEvent.Ended) end()
  }

  override fun onAudio(pcm: ByteArray): Unit = synchronized(lock) {
    if (over || pcm.isEmpty() || pcm.size > VoiceRelay.MAX_FRAME_BYTES || pcm.size % 2 != 0) return
    audio.play(pcm)
  }

  override fun onGone(): Unit = synchronized(lock) { end() }

  /** Ends once: a call already ended, or refused the microphone, keeps that; anything else is ended here. */
  private fun end(): Unit = synchronized(lock) {
    if (over) return
    over = true
    helloTimer?.cancel()
    audio.stop()
    line?.close()
    line = null
    start = null
    _state.update { if (it.phase == VoiceCallState.Phase.Ended || it.phase == VoiceCallState.Phase.MicRefused) it else it.copy(phase = VoiceCallState.Phase.Ended) }
  }
}
