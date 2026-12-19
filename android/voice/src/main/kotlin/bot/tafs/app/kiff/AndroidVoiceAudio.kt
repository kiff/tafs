package bot.tafs.app.kiff

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.os.SystemClock
import androidx.core.content.ContextCompat
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/**
 * The phone's microphone and speaker for a voice call (docs/voice.md): 16-bit PCM, mono, at 24 kHz both ways, as the relay takes
 * and sends it. The phone is in communication mode for the call, with the platform's echo cancelling and noise suppression where it
 * has them, and plays through the loudspeaker unless a headset is connected, the voice raised to a speaker's level
 * ([VoiceLoudness]). Nothing is kept: audio goes to the socket or the
 * speaker and nowhere else.
 */
/**
 * [micLift] raises the person's voice toward a speech level before it goes to the relay, with the platform's gain control where
 * the device has it: on for the watch, whose mic hears a voice at arm's length too quietly for the voice's turn detection (a
 * peak near 3,000 of 32,767 with no speech detected); off for the phone, whose calls are heard at that distance as they are.
 */
class AndroidVoiceAudio(
  private val context: Context,
  private val micLift: Boolean = false,
  /**
   * The watch: the taf's voice plays as media speech, outside the platform's call mode. A watch's call output path is band-limited
   * and processed for calls, which on its small speaker sounds boxed; with no echo canceller there anyway (`processed` 0), the
   * call's echo is held by [EchoGate], not by the call path. The phone keeps the call path, its echo canceller's reference.
   */
  private val mediaPlayback: Boolean = false,
) : VoiceAudio {
  private val audioManager = context.getSystemService(AudioManager::class.java)
  private var record: AudioRecord? = null
  private var track: AudioTrack? = null
  private var effects: List<android.media.audiofx.AudioEffect> = emptyList()
  private val player = Executors.newSingleThreadExecutor { Thread(it, "tafs-voice-speaker") }
  private val generation = AtomicInteger()
  private var previousMode = AudioManager.MODE_NORMAL

  /** The call's hold on audio focus: music and the radio pause or lower while the call runs, and come back after. */
  private var focus: android.media.AudioFocusRequest? = null

  /** Bluetooth SCO started for the call on Android 11 (before 12 picks a communication device): stopped when the call ends. */
  private var scoStarted = false

  /** Devices coming or going during the call (a car's hands-free joining, a headset taken off): the call's device is picked again. */
  private var deviceCallback: android.media.AudioDeviceCallback? = null

  /** The mic's own input, and how many times it changed during the call (`in_port`, `route_changes`): counts only. */
  private var routing: android.media.AudioRouting.OnRoutingChangedListener? = null
  @Volatile private var inType: Int? = null
  @Volatile private var inId: Int? = null
  private val routeChanges = java.util.concurrent.atomic.AtomicLong()

  /** The voice raised to a speaker's level, on the speaker's thread only; one per call, as this object is. */
  val loudness = VoiceLoudness()

  /** The person's voice raised the same way, on the mic's thread only, when [micLift] is on. */
  private val micLoudness = VoiceLoudness()

  @Volatile private var running = false

  // The call's own counts (`mic`): whole numbers only, never audio or words.
  private val buffers = java.util.concurrent.atomic.AtomicLong()
  private val bytes = java.util.concurrent.atomic.AtomicLong()
  private val failed = java.util.concurrent.atomic.AtomicLong()
  private val played = java.util.concurrent.atomic.AtomicLong()
  private val playDropped = java.util.concurrent.atomic.AtomicLong()
  @Volatile private var processed = 0L

  /** The voice's own sound kept out of the mic where nothing cancels its echo (`processed` 0 on the loudspeaker). */
  private val echo = EchoGate()
  @Volatile private var loudspeaker = false

  /** The output the person chose on the call screen ([useOutput]), by its device id, while it's connected. */
  @Volatile private var chosen: Int? = null

  /** The call screen's watch on the outputs ([watchOutputs]), until the call's audio stops. */
  @Volatile private var outputsChanged: (() -> Unit)? = null

  override fun watchOutputs(onChange: () -> Unit) {
    outputsChanged = onChange
  }

  override fun outputs(): List<CallOutput> {
    val am = audioManager ?: return emptyList()
    if (mediaPlayback) return emptyList()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      return outputsOf(am.availableCommunicationDevices.map { Triple(it.id, it.type, it.productName?.toString()) })
    }
    return legacyOutputs(am)
  }

  override fun output(): CallOutput? {
    val am = audioManager ?: return null
    if (mediaPlayback) return null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val d = am.communicationDevice ?: return null
      return outputsOf(listOf(Triple(d.id, d.type, d.productName?.toString()))).firstOrNull()
    }
    val list = legacyOutputs(am)
    @Suppress("DEPRECATION")
    return if (list.size == 1) list.first() else list.firstOrNull { (it.kind == CallOutput.Kind.Speaker) == am.isSpeakerphoneOn }
  }

  override fun useOutput(id: Int) {
    val am = audioManager ?: return
    if (mediaPlayback) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val device = am.availableCommunicationDevices.firstOrNull { it.id == id } ?: return
      // Android may refuse the device: then the call stays where it was, and nothing is held as the person's pick.
      if (!am.setCommunicationDevice(device)) return
      chosen = id
      loudspeaker = device.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
    } else {
      if (legacyOutputs(am).none { it.id == id }) return
      chosen = id
      @Suppress("DEPRECATION")
      am.isSpeakerphoneOn = id == SPEAKER_ID
      @Suppress("DEPRECATION")
      loudspeaker = am.isSpeakerphoneOn
    }
    outputsChanged?.invoke()
  }

  /** Android 11: with no headset on the call, the earpiece or loudspeaker the person chose holds; with one, the choice goes. */
  @Suppress("DEPRECATION")
  private fun keepLegacyChoice(am: AudioManager) {
    val c = chosen ?: return
    if (scoStarted || am.isWiredHeadsetOn) {
      chosen = null
      return
    }
    am.isSpeakerphoneOn = c == SPEAKER_ID
    loudspeaker = am.isSpeakerphoneOn
  }

  /**
   * Android 11, which has no list of the call's devices: the headset the call is on, alone, or else the phone's earpiece and
   * loudspeaker, the two a phone call switches between.
   */
  @Suppress("DEPRECATION")
  private fun legacyOutputs(am: AudioManager): List<CallOutput> {
    if (scoStarted || am.isWiredHeadsetOn) {
      val outs = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map { Triple(it.id, it.type, it.productName?.toString()) }
      val type = callDevice(outs.map { it.second })
      return outputsOf(outs.filter { it.second == type }).take(1)
    }
    return listOf(CallOutput(PHONE_ID, CallOutput.Kind.Phone), CallOutput(SPEAKER_ID, CallOutput.Kind.Speaker))
  }

  override fun startMic(onPcm: (ByteArray, Int) -> Unit): Boolean {
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return false
    val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    if (min <= 0) return false
    val chunk = maxOf(min, TENTH_OF_A_SECOND)
    val mic = try {
      AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, chunk * 2)
    } catch (_: SecurityException) {
      return false
    } catch (_: IllegalArgumentException) {
      return false
    }
    if (mic.state != AudioRecord.STATE_INITIALIZED) {
      mic.release()
      return false
    }
    effects = listOfNotNull(
      if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(mic.audioSessionId) else null,
      if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(mic.audioSessionId) else null,
      if (micLift && AutomaticGainControl.isAvailable()) AutomaticGainControl.create(mic.audioSessionId) else null,
    ).onEach { it.enabled = true }
    processed = if (effects.any { it is AcousticEchoCanceler && it.enabled }) 1L else 0L
    enterCall()
    try {
      mic.startRecording()
    } catch (_: IllegalStateException) {
      release(mic)
      return false
    }
    if (mic.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
      release(mic)
      return false
    }
    record = mic
    noteInput(mic.routedDevice)
    routing = android.media.AudioRouting.OnRoutingChangedListener { r -> noteInput(r.routedDevice) }
      .also { mic.addOnRoutingChangedListener(it, android.os.Handler(android.os.Looper.getMainLooper())) }
    running = true
    thread(name = "tafs-voice-mic") {
      val buffer = ByteArray(chunk)
      while (running) {
        val n = mic.read(buffer, 0, buffer.size)
        if (n > 0 && running) {
          buffers.incrementAndGet()
          bytes.addAndGet(n.toLong())
          if (micLift) micLoudness.apply(buffer, n)
          if (echo.silences(SystemClock.elapsedRealtime(), processed == 1L, loudspeaker)) buffer.fill(0, 0, n)
          onPcm(buffer, n)
        } else if (n < 0) {
          failed.incrementAndGet()
          break
        }
      }
    }
    return true
  }

  override fun play(pcm: ByteArray) {
    val at = generation.get()
    speak {
      if (at != generation.get() || !running) return@speak
      val out = pcm.copyOf()
      loudness.apply(out)
      val wrote = speaker()?.write(out, 0, out.size, AudioTrack.WRITE_BLOCKING) ?: -1
      if (wrote > 0) {
        played.incrementAndGet()
        echo.played(SystemClock.elapsedRealtime(), wrote, RATE)
      } else {
        playDropped.incrementAndGet()
      }
    }
  }

  /** The tone and the taps, each on its own static player beside the voice's, made once a call. */
  private var toneTrack: AudioTrack? = null
  private var tapsTrack: AudioTrack? = null

  override val echoUnguarded: Boolean get() = processed != 1L && loudspeaker

  override fun cue(cue: VoiceCue) {
    speak {
      if (!running) return@speak
      when (cue) {
        VoiceCue.Listening -> {
          val t = toneTrack ?: cueTrack(TONE)?.also { toneTrack = it } ?: return@speak
          runCatching { t.stop(); t.reloadStaticData(); t.play() }
          // Where nothing cancels the echo, the tone counts as voice for its silence, so it never comes back as speech.
          echo.played(SystemClock.elapsedRealtime(), TONE.size, RATE)
        }
        is VoiceCue.Working -> if (cue.on) {
          val t = tapsTrack ?: cueTrack(TAPS)?.also { tapsTrack = it } ?: return@speak
          runCatching { t.stop(); t.reloadStaticData(); t.setLoopPoints(0, TAPS.size / 2, -1); t.play() }
        } else {
          tapsTrack?.let { runCatching { it.pause(); it.stop() } }
        }
      }
    }
  }

  /** A static player holding [pcm], with the voice's own attributes; null when the platform won't make one. */
  private fun cueTrack(pcm: ByteArray): AudioTrack? = runCatching {
    AudioTrack.Builder()
      .setAudioAttributes(AudioAttributes.Builder().setUsage(playbackUsage(mediaPlayback)).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
      .setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
      .setTransferMode(AudioTrack.MODE_STATIC)
      .setBufferSizeInBytes(pcm.size)
      .build()
      .also { t ->
        if (t.write(pcm, 0, pcm.size) != pcm.size || t.state != AudioTrack.STATE_INITIALIZED) {
          t.release()
          throw IllegalStateException()
        }
      }
  }.getOrNull()

  override fun flush() {
    generation.incrementAndGet()
    echo.cut(SystemClock.elapsedRealtime())
    speak {
      track?.let {
        it.pause()
        it.flush()
        it.play()
      }
    }
  }

  /** On the speaker's own thread; after [stop] it's gone, and a frame that arrives late is dropped. */
  private fun speak(work: () -> Unit) {
    try {
      player.execute(work)
    } catch (_: java.util.concurrent.RejectedExecutionException) {
    }
  }

  override fun stop() {
    running = false
    generation.incrementAndGet()
    routing?.let { l -> record?.let { runCatching { it.removeOnRoutingChangedListener(l) } } }
    routing = null
    record?.let { release(it) }
    record = null
    if (player.isShutdown) return
    speak {
      track?.let {
        runCatching { it.stop() }
        it.release()
      }
      track = null
      listOfNotNull(toneTrack, tapsTrack).forEach { runCatching { it.stop() }; it.release() }
      toneTrack = null
      tapsTrack = null
    }
    player.shutdown()
    leaveCall()
  }

  override fun counts(): MicCounts = MicCounts(
    buffers = buffers.get(), converted = buffers.get(), failed = failed.get(), bytes = bytes.get(), channels = 1,
    rate = RATE.toLong(), processed = processed, played = played.get(), playDropped = playDropped.get(),
    voiceRms = loudness.voiceRms.toLong(), voicePeak = loudness.voicePeak.toLong(), loudRms = loudness.loudRms.toLong(),
    loudPeak = loudness.loudPeak.toLong(), inPort = portCode(inType), routeChanges = routeChanges.get(),
  )

  /** The mic's input now: a change from the one before counts as a route change. */
  private fun noteInput(device: AudioDeviceInfo?) {
    val id = device?.id
    if (movedInput(inId, id)) routeChanges.incrementAndGet()
    inId = id
    inType = device?.type
  }

  private fun speaker(): AudioTrack? = track ?: run {
    val min = AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
    if (min <= 0) return null
    val t = AudioTrack.Builder()
      .setAudioAttributes(
        AudioAttributes.Builder().setUsage(playbackUsage(mediaPlayback)).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build(),
      )
      .setAudioFormat(
        AudioFormat.Builder().setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build(),
      )
      .setTransferMode(AudioTrack.MODE_STREAM)
      .setBufferSizeInBytes(min * 4)
      .build()
    if (t.state != AudioTrack.STATE_INITIALIZED) {
      t.release()
      return null
    }
    t.play()
    track = t
    t
  }

  private fun release(mic: AudioRecord) {
    runCatching { mic.stop() }
    effects.forEach { it.release() }
    effects = emptyList()
    mic.release()
  }

  /**
   * Communication mode for the call: on a car's or a Bluetooth headset when one is connected, else a wired one, else the
   * loudspeaker; and audio focus, so music lowers or pauses while the call runs.
   */
  private fun enterCall() {
    val am = audioManager ?: return
    focus = android.media.AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      .setAudioAttributes(AudioAttributes.Builder().setUsage(playbackUsage(mediaPlayback)).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
      .build()
      .also { runCatching { am.requestAudioFocus(it) } }
    if (mediaPlayback) {
      // No call mode: the voice plays where media plays, on the speaker unless headphones or earbuds are connected.
      loudspeaker = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).none { it.type in HEADSETS || it.type in MEDIA_HEADSETS }
      return
    }
    previousMode = am.mode
    am.mode = AudioManager.MODE_IN_COMMUNICATION
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      // Named, never left to the platform's default: a car's hands-free or a Bluetooth headset takes the call's mic and voice.
      val devices = am.availableCommunicationDevices
      val pick = callDevice(devices.map { it.type })
      pick?.let { t -> devices.firstOrNull { it.type == t }?.let { am.setCommunicationDevice(it) } }
      loudspeaker = pick == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
    } else {
      followSco(am)
    }
    deviceCallback = object : android.media.AudioDeviceCallback() {
      override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = followDevice()
      override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = followDevice()
    }.also { am.registerAudioDeviceCallback(it, android.os.Handler(android.os.Looper.getMainLooper())) }
  }

  /**
   * A device came or went during the call: the call's device is picked again by the same order as at its start, so a car's
   * hands-free that joins takes the mic and the voice, and a headset taken off gives them back. The mic follows the call's device.
   */
  private fun followDevice() {
    val am = audioManager ?: return
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val devices = am.availableCommunicationDevices
        // The person's choice on the call screen holds while it's connected; once it goes, the call's own order picks again.
        if (devices.any { it.id == chosen }) return
        chosen = null
        val pick = callDevice(devices.map { it.type }) ?: return
        if (am.communicationDevice?.type == pick) return
        devices.firstOrNull { it.type == pick }?.let { am.setCommunicationDevice(it) }
        loudspeaker = pick == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
      } else {
        followSco(am)
        keepLegacyChoice(am)
      }
    } finally {
      outputsChanged?.invoke()
    }
  }

  /** Android 11: Bluetooth SCO on while a hands-free is the call's device, off when it goes; else the loudspeaker as before. */
  @Suppress("DEPRECATION")
  private fun followSco(am: AudioManager) {
    val hands = callDevice(am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map { it.type }) == AudioDeviceInfo.TYPE_BLUETOOTH_SCO
    if (hands && !scoStarted) {
      am.startBluetoothSco()
      am.isBluetoothScoOn = true
      scoStarted = true
    } else if (!hands && scoStarted) {
      am.isBluetoothScoOn = false
      am.stopBluetoothSco()
      scoStarted = false
    }
    am.isSpeakerphoneOn = !am.isWiredHeadsetOn && !scoStarted && !am.isBluetoothScoOn
    loudspeaker = am.isSpeakerphoneOn
  }

  private fun leaveCall() {
    chosen = null
    outputsChanged = null
    val am = audioManager ?: return
    deviceCallback?.let { runCatching { am.unregisterAudioDeviceCallback(it) } }
    deviceCallback = null
    focus?.let { runCatching { am.abandonAudioFocusRequest(it) } }
    focus = null
    if (mediaPlayback) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      am.clearCommunicationDevice()
    } else {
      if (scoStarted) {
        @Suppress("DEPRECATION")
        am.isBluetoothScoOn = false
        @Suppress("DEPRECATION")
        am.stopBluetoothSco()
        scoStarted = false
      }
      @Suppress("DEPRECATION")
      am.isSpeakerphoneOn = false
    }
    am.mode = previousMode
  }

  companion object {
    /** Android 11's two outputs, which have no device ids of their own: the phone's earpiece and its loudspeaker. */
    const val PHONE_ID = -1
    const val SPEAKER_ID = -2

    /** What the call screen shows a device as; null for a device that isn't somewhere to hear the call (the phone line). */
    fun outputKind(type: Int): CallOutput.Kind? = when (type) {
      AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> CallOutput.Kind.Phone
      AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER_SAFE -> CallOutput.Kind.Speaker
      AudioDeviceInfo.TYPE_BUS -> CallOutput.Kind.Car
      AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADSET,
      AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_HEARING_AID,
      AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> CallOutput.Kind.Headset
      AudioDeviceInfo.TYPE_TELEPHONY, AudioDeviceInfo.TYPE_REMOTE_SUBMIX, AudioDeviceInfo.TYPE_BUILTIN_MIC -> null
      else -> CallOutput.Kind.Other
    }

    /**
     * The call's outputs from devices (id, type, the device's own name): one per device, and a name only for a device that has
     * one of its own. The phone's earpiece and loudspeaker are named by the app, never by the phone's model.
     */
    fun outputsOf(devices: List<Triple<Int, Int, String?>>): List<CallOutput> = devices.filterNot { (_, type, _) ->
      // A phone that lists its safe speaker beside its speaker has one loudspeaker to offer, never two rows called Speaker.
      type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER_SAFE && devices.any { it.second == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
    }.mapNotNull { (id, type, name) ->
      val kind = outputKind(type) ?: return@mapNotNull null
      val own = name?.trim()?.takeIf { it.isNotEmpty() && kind != CallOutput.Kind.Phone && kind != CallOutput.Kind.Speaker }
      CallOutput(id, kind, own)
    }.distinctBy { it.id }

    /** The voice's playback usage: media speech on the watch ([mediaPlayback]), the call path on the phone. */
    fun playbackUsage(mediaPlayback: Boolean): Int =
      if (mediaPlayback) AudioAttributes.USAGE_MEDIA else AudioAttributes.USAGE_VOICE_COMMUNICATION

    /** Outputs that take media off the speaker: Bluetooth earbuds and headphones over A2DP, and hearing aids. */
    val MEDIA_HEADSETS = setOf(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_HEARING_AID)

    const val RATE = VoiceRelay.SAMPLE_RATE

    /** The cues at the call's rate, as 16-bit PCM ([VoiceCues]). */
    private val TONE: ByteArray by lazy { VoiceCues.pcm16(VoiceCues.listening(RATE.toDouble())) }
    private val TAPS: ByteArray by lazy { VoiceCues.pcm16(VoiceCues.working(RATE.toDouble())) }

    /**
     * The mic's input as the relay's `in_port` counts it: 0 the phone's own, 1 a Bluetooth hands-free or headset, 2 a car's own
     * audio (an Android Automotive bus), 3 another (wired, USB), 4 none.
     */
    fun portCode(type: Int?): Long = when (type) {
      null -> 4
      AudioDeviceInfo.TYPE_BUILTIN_MIC -> 0
      AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET -> 1
      AudioDeviceInfo.TYPE_BUS -> 2
      else -> 3
    }

    /** Whether the mic's input moved: a change from a known input, never the first one noted. */
    fun movedInput(before: Int?, now: Int?): Boolean = before != null && now != before

    /**
     * The device a phone's call goes to, from the types it can use: a car's hands-free or a Bluetooth headset first (SCO, then
     * LE audio), then a wired or USB headset, then headphones, else the built-in loudspeaker; null when none is offered.
     */
    fun callDevice(types: List<Int>): Int? =
      listOf(
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_USB_HEADSET,
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER,
      ).firstOrNull { it in types }

    /** A tenth of a second of 16-bit mono at 24 kHz: 4,800 bytes. */
    const val TENTH_OF_A_SECOND = RATE / 10 * 2

    val HEADSETS = setOf(
      AudioDeviceInfo.TYPE_WIRED_HEADSET,
      AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
      AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
      AudioDeviceInfo.TYPE_USB_HEADSET,
      AudioDeviceInfo.TYPE_BLE_HEADSET,
    )
  }
}
