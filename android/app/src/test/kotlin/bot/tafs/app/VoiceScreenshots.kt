package bot.tafs.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import bot.tafs.app.design.Theme
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.app.VoiceCalls
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.VoiceAudio
import bot.tafs.app.kiff.VoiceDialer
import bot.tafs.app.kiff.VoiceLine
import bot.tafs.app.kiff.VoiceLineListener
import bot.tafs.app.kiff.Access
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.TafState
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TafChatView
import androidx.compose.ui.test.junit4.createComposeRule
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Talk and the call as the person sees them, to read beside the voice design (kiff's voice mockup, F as refined): a taf's chat with
 * Talk above the box, and the call while the taf thinks, with the words heard, in light and dark. Driven by tafs cloud's own voice
 * answers (contracts/voice-call.json) on a fake transport, so no account and no device. Drawn into
 * docs/screenshots/android/voice/ only when asked (`./gradlew :app:testDebugUnitTest -PvoiceScreenshots`); otherwise each screen
 * is still drawn, so one that no longer draws fails here.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class VoiceScreenshots(private val theme: String) {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")
  private val contract = KiffClient.json.parseToJsonElement(File(repo, "contracts/voice-call.json").readText()).jsonObject["answer"]!!.jsonObject
  private val transport = FakeTransport()
  private val scope = TestScope()
  private var listener: VoiceLineListener? = null

  private val voice = VoiceCalls(
    TafsCloud(transport, token = "at_1"), scope,
    audio = { object : VoiceAudio {
      override fun startMic(onPcm: (ByteArray, Int) -> Unit) = true
      override fun play(pcm: ByteArray) {}
      override fun flush() {}
      override fun stop() {}
    } },
    dialer = VoiceDialer { _, l -> listener = l; object : VoiceLine {
      override fun text(message: String) = true
      override fun audio(pcm: ByteArray) = true
      override fun close() {}
    } },
    language = { "en" }, cloudId = { "taf_1" },
  )

  private val taf = Taf(
    id = "inbox-1", name = "Inbox summaries", job = "Summarise the inbox", tools = emptyList(), colorIndex = 1,
    card = Card(emptyList(), "You"), cloudId = "taf_1", state = TafState.idle,
  )
  private val state = AppState(
    mode = Mode.kiff, ready = true, tafs = listOf(taf), kiffAccount = Account("t_01", "acme", capabilities = listOf("cards.manage")),
    access = mapOf("inbox-1" to Access(use = true, oversee = true, manage = true)),
  )
  private val actions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}, openPlan = {}),
    connections = ConnectionActions({}, { false }),
    voice = voice,
  )

  /** A phone the store's size, in [theme], with consent A given and calls on, as tafs cloud answers for an account on the list. */
  private fun phone() {
    RuntimeEnvironment.setQualifiers("en-w384dp-h682dp-port-450dpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    ApplicationProvider.getApplicationContext<android.content.Context>()
      .getSharedPreferences("tafs.display", android.content.Context.MODE_PRIVATE).edit().putString("theme", theme).commit()
    val given = JsonObject(contract["consent_read"]!!.jsonObject + ("consent" to contract["consent_given"]!!.jsonObject["consent"]!!))
    transport.answer("GET /v1/me/voice", 200, given.toString())
    voice.offered("inbox-1", true)
  }

  private fun shot(name: String) {
    compose.waitForIdle()
    captureScreenRoboImage(File(repo, "docs/screenshots/android/voice/$name-$theme.png").path)
  }

  /** A taf's chat: Talk above the box, and the box's 🎙 that stays dictation. */
  @Test fun chat() {
    phone()
    compose.setContent { TafsTheme { Box(Modifier.fillMaxSize().background(Theme.background)) { TafChatView("inbox-1", state, actions) } } }
    scope.runCurrent()
    shot("chat")
  }

  /** The call, while the taf thinks, with the person's words as heard. */
  @Test fun call() {
    phone()
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, contract["start"]!!.jsonObject["answer"]!!.toString())
    compose.setContent { TafsTheme { Box(Modifier.fillMaxSize().background(Theme.background)) { TafChatView("inbox-1", state, actions) } } }
    scope.runCurrent()
    voice.talk("inbox-1")
    scope.runCurrent()
    listener!!.onOpen()
    listener!!.onText("""{"type":"state","state":"thinking"}""")
    listener!!.onText("""{"type":"words","turn":"t1","text":"What came in this afternoon?"}""")
    scope.runCurrent()
    shot("call")
  }

  /** A chat with its messages scrolled to the newest: Talk floats over them, and the newest ends above it. */
  @Test fun chatScrolled() {
    phone()
    val t0 = java.time.Instant.parse("2026-12-11T09:00:00Z")
    val lines = (0 until 10).map { i ->
      if (i % 2 == 0) bot.tafs.app.model.ChatMessage(t0.plusSeconds(60L * i), bot.tafs.app.model.ChatMessage.From.owner, "What came in since ${9 + i / 2}:00?", "s1")
      else bot.tafs.app.model.ChatMessage(t0.plusSeconds(60L * i), bot.tafs.app.model.ChatMessage.From.taf, "Three new messages: two invoices and a reply from Dana about Friday's call.", "s1")
    }
    val withLines = state.copy(chats = mapOf("inbox-1" to lines))
    compose.setContent { TafsTheme { Box(Modifier.fillMaxSize().background(Theme.background)) { TafChatView("inbox-1", withLines, actions) } } }
    scope.runCurrent()
    shot("chat-scrolled")
  }

  /** The call made small: the bar over the chat, and the bar muted. */
  @Test fun bar() {
    phone()
    transport.answer("POST /v1/tafs/taf_1/voice/session", 200, contract["start"]!!.jsonObject["answer"]!!.toString())
    compose.setContent { TafsTheme { Box(Modifier.fillMaxSize().background(Theme.background)) { TafChatView("inbox-1", state, actions) } } }
    scope.runCurrent()
    voice.talk("inbox-1")
    scope.runCurrent()
    listener!!.onOpen()
    listener!!.onText("""{"type":"state","state":"listening"}""")
    scope.runCurrent()
    voice.small(true)
    shot("bar")
    voice.mute(true)
    shot("bar-muted")
  }

  companion object {
    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun themes(): List<Array<String>> = listOf(arrayOf("light"), arrayOf("dark"))
  }
}
