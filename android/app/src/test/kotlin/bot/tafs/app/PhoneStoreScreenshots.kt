package bot.tafs.app

import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.COACH_CHAT
import bot.tafs.app.app.Mode
import bot.tafs.app.design.LocalBiometry
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.CardAnswer
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.ShownComponent
import bot.tafs.app.model.ChatMessage
import bot.tafs.app.model.Words.Sample.Coach as Lines
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.CoachScreen
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.LocalApprovalReadiness
import bot.tafs.app.views.TafActions
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.design.Theme
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.OnboardingView
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The phone's Play store screenshots (docs/android-app.md, Store screenshots): the real screens over the sample, drawn with the
 * app's own words in each of the 8 languages, reached by tapping as the person would. Never a mock-up, and nothing drawn over
 * them. 1080 × 1918 px, an S23's width (384 × 682 dp at 450 dpi), about 9:16, inside Play's 2:1 limit for a phone. Drawn into
 * android/play/phone-screenshots/<locale>/ only when asked (`./gradlew :app:testDebugUnitTest -PphoneScreenshots`); otherwise
 * each screen is still drawn, so one that no longer draws fails here.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class PhoneStoreScreenshots(private val language: String, private val playLocale: String) {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  /** The phone in [language], its words installed as the app installs them at start (TafsApplication). */
  private fun phone() {
    RuntimeEnvironment.setQualifiers("$language-w384dp-h682dp-port-450dpi")
    // The JVM's default locale too, as a phone in that language has it: dates and times (`AccountTime`) are written in it.
    java.util.Locale.setDefault(java.util.Locale.forLanguageTag(playLocale))
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    // Drawn in the app's own words: the screen's language is the one asked for.
    assertEquals(language, Res.language)
  }

  private val defaultLocale = java.util.Locale.getDefault()

  @org.junit.After fun restoreLocale() = java.util.Locale.setDefault(defaultLocale)

  private fun shot(name: String) {
    compose.waitForIdle()
    val out = File(repo, "android/play/phone-screenshots/$playLocale/$name.png")
    captureScreenRoboImage(out.path)
    opaqueForPlay(out)
  }

  /**
   * The sample, signed in, as the store's screenshots open it (`showForScreenshots`): Coach's button is shown. On the phone's own
   * clock, as the app runs, so its held calls are still waiting rather than expired.
   */
  private fun sample(brief: Boolean = false): AppModel = testModel(clock = { java.time.Instant.now() }).also {
    it.showForScreenshots()
    if (brief) it.showBriefForScreenshots()
  }

  /** The signed-in app, on a phone whose fingerprint is set up for approvals, as RootView provides it. */
  private fun app(model: AppModel) = compose.setContent {
    phoneTheme {
      bot.tafs.app.views.ProvideApprovalReadiness(model.state.value.mode, bot.tafs.app.model.ApprovalReadiness.Ready, recheck = {}) {
        SignedInView(model, onSignIn = {})
      }
    }
  }

  /** The app's theme, on a phone with a fingerprint set up (an S23's), named in its language as MainActivity names it. */
  @Composable private fun phoneTheme(content: @Composable () -> Unit) = TafsTheme {
    CompositionLocalProvider(LocalBiometry provides bot.tafs.app.signing.Biometry.name(strongEnrolled = true, face = false, fingerprintEnrolled = true), content = content)
  }

  private fun tap(words: String) = compose.onNode(hasText(words) and hasClickAction()).performClick()

  /** Your brief, in Needs you's place: its decisions, what's done and the next move. */
  @Test fun brief() {
    phone()
    val model = sample(brief = true)
    app(model)
    tap(model.state.value.needsYouTabTitle)
    shot("1-your-brief")
  }

  /** The tafs at work: each one's line and Card, and the held call that needs you on top. */
  @Test fun tafs() {
    phone()
    app(sample())
    shot("2-tafs")
  }

  /** Needs you: the held calls, each with its Card's reason and its answers. */
  @Test fun needsYou() {
    phone()
    app(sample())
    tap(Words.NeedsYou.title)
    shot("3-needs-you")
  }

  /** The Record: what each taf did and what was held, as it happened, in the sample's words. */
  @Test fun record() {
    phone()
    // The sample's entries over a working day, as a day's would be, and not all in its first minute. The Record heads them by the
    // phone's own date, so they're today's, from the morning to the afternoon, whatever the hour the picture is made at. A first
    // sample says which looks at its clock make an entry; the second gives each of those its hour, and every other look the
    // hour before it.
    var looks = 0
    val made = testModel(clock = { java.time.Instant.ofEpochSecond((looks++).toLong()) }).state.value.record
      .map { it.at.epochSecond.toInt() }.distinct().sorted()
    val zone = bot.tafs.app.model.zone
    val morning = java.time.LocalDate.now(zone).atTime(8, 10).atZone(zone).toInstant()
    val step = java.time.Duration.ofMinutes(500).dividedBy(maxOf(1, made.size - 1).toLong())
    val hours = made.withIndex().associate { (i, look) -> look to morning.plus(step.multipliedBy(i.toLong())) }
    var look = 0
    var last = morning
    val model = testModel(clock = { (hours[look] ?: last).also { last = it; look++ } }).also { it.showForScreenshots() }
    app(model)
    tap(Words.Record.title)
    shot("7-record")
  }

  /**
   * Connect apps: the account's own apps, each with the tafs that use it, then apps to connect, as tafs cloud answers them in
   * [language] (contracts/connect-apps-sample/<language>.json, written by tafs cloud's tests, never by hand). Its words are tafs
   * cloud's in that language: a language it has no file for fails here, rather than drawing another language's words. The
   * contract is never edited: the ways to connect it also sends are scrolled off screen, as the sheet scrolls.
   */
  @Test fun connectApps() {
    phone()
    val file = File(repo, "contracts/connect-apps-sample/$language.json")
    val answer = KiffClient.json.parseToJsonElement(file.readText()).jsonObject["answer"]!!.jsonObject
    val access = """{"agents":{"sample-1":{"use":true,"oversee":true,"manage":true}}}"""
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"sample","tenant_display_name":"Sample"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf-aaaa0000000000000000","name":"Sample","kiff_agent":"sample-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/access", 200, access)
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/connect/apps", 200, answer.toString())
    val secrets = bot.tafs.app.kiff.InMemorySecretStore().apply {
      save("at_1", AppModel.TOKEN); save("t_01", AppModel.TENANT); save("1", AppModel.KEYED)
    }
    val model = testModel(transport = transport, secrets = secrets, clock = { java.time.Instant.now() }, start = false)
    kotlinx.coroutines.runBlocking { model.restore(); model.refresh(); model.loadConnectApps() }
    compose.setContent {
      phoneTheme {
        Box(Modifier.fillMaxSize().background(Theme.background)) {
          bot.tafs.app.views.ConnectAppsSheet(model.state.value, load = {}, onConnect = { _, _, _ -> }, onAskCoach = { _ -> }, onClose = {}, onDisconnect = {})
        }
      }
    }
    // Every app the answer lists as the account's own is on screen, by its own name.
    answer["apps"]!!.jsonArray.map { it.jsonObject }.filter { it["connected"]?.jsonPrimitive?.content == "true" }.forEach {
      compose.onAllNodes(hasText(it["name"]!!.jsonPrimitive.content)).fetchSemanticsNodes().isNotEmpty().let { shown ->
        org.junit.Assert.assertTrue("${it["name"]} is listed", shown)
      }
    }
    // The account's own apps lead: the sheet is scrolled, as the person would, until "Yours" is at the top of its list. The ways
    // to connect (cloud browser, Chrome) sit above it and fall off screen, so the shot speaks of your own apps only.
    val yours = hasText(Words.Connect.Apps.yours, ignoreCase = true)
    val list = compose.onAllNodes(androidx.compose.ui.test.hasScrollAction() and androidx.compose.ui.test.hasAnyDescendant(yours))
      .fetchSemanticsNodes().minBy { it.boundsInRoot.height }
    val dy = compose.onNode(yours).fetchSemanticsNode().boundsInRoot.top - list.boundsInRoot.top
    compose.onNode(androidx.compose.ui.test.SemanticsMatcher("the list holding Yours") { it.id == list.id })
      .performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.ScrollBy) { it(0f, dy) }
    compose.waitForIdle()
    shot("8-connect-apps")
  }

  /**
   * Coach setting up a taf from the person's own words: its plan, a connection approved, and the rules to agree to. Coach's
   * words are tafs cloud's; the sample's stand-ins (`sample.coach.*`) are in each language, as the sample brief's are.
   */
  @Test fun coach() {
    phone()
    // 09:41 today, so the thread's time is the same whenever the screenshots are drawn.
    val t0 = java.time.LocalDate.now(java.time.ZoneOffset.UTC).atTime(9, 41).toInstant(java.time.ZoneOffset.UTC)
    fun q(text: String) = kotlinx.serialization.json.JsonPrimitive(text).toString()
    fun component(json: String) = KiffClient.json.decodeFromString<SetupComponent>(json)
    val plan = component(
      """{"type":"steps","id":"plan","line":${q(Lines.planLine)},"steps":[
        {"label":${q(Lines.Step.connect)},"status":"done"},{"label":${q(Lines.Step.read)},"status":"done"},{"label":${q(Lines.Step.rules)},"status":"active"},
        {"label":${q(Lines.Step.card)},"status":"pending"},{"label":${q(Words.Version.tryIt)},"status":"pending"},{"label":${q(Lines.Step.start)},"status":"pending"}]}""",
    )
    val connect = component("""{"type":"approval","id":"connect","title":${q(Lines.Step.connect)},"grant":"g1","draft":"dr_1"}""")
    // The rules as Coach sends them: a notice that lists them, and the question that agrees to that notice (`agrees`). The app
    // offers Agree only where tafs cloud says it takes it (`agreeable`), so nothing is agreed to unseen.
    val notice = component("""{"type":"notice","id":"rules_list","text":${q(Lines.rules)},"rules":[{"tool":"browse_pay"}]}""")
    val rules = component(
      """{"type":"confirm","id":"rules","title":${q(Lines.rulesTitle)},"agrees":"rules_list","agreeable":true,"options":[{"label":${q(Lines.agree)},"value":"agree"},{"label":${q(Lines.change)},"value":"change"}]}""",
    )
    val grant = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(
      """{"id":"g1","status":"connected","text":${q(Lines.grant)},"request":{"server":"https://payments.example"}}""",
    )
    val state = AppState(
      mode = Mode.kiff, ready = true, kiffAccount = Account("t_01", "sample", capabilities = listOf("members.manage")),
      coachChecked = true, coachCloudId = "setup_1", coachAgent = "setup-sample", coachChat = "s1", grants = listOf(grant),
      coachComponents = listOf(
        ShownComponent(t0, "s1", "r1", plan),
        ShownComponent(t0.plusSeconds(10), "s1", "r1", connect, CardAnswer(words = Words.Coach.Answer.approvedShort)),
        // The notice of what the taf will do, as tafs cloud sends a new taf's today: no question to agree to under it.
        ShownComponent(t0.plusSeconds(59), "s1", "r1", notice),
      ),
      chats = mapOf(
        COACH_CHAT to listOf(
          ChatMessage(t0.minusSeconds(30), ChatMessage.From.owner, Lines.ask, "s1"),
          ChatMessage(t0.plusSeconds(5), ChatMessage.From.taf, Lines.connectFirst, "s1"),
          ChatMessage(t0.plusSeconds(50), ChatMessage.From.taf, Lines.connected, "s1"),
        ),
      ),
    )
    val actions = TafActions(
      answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
      sendChat = { _, _, _, _ -> }, issuer = "KIFF",
      doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
      coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
      connections = ConnectionActions({ false }),
    )
    compose.setContent {
      phoneTheme {
        CompositionLocalProvider(LocalApprovalReadiness provides bot.tafs.app.model.ApprovalReadiness.Ready) {
          CoachScreen(state, actions, loadCoach = {}, onBack = {})
        }
      }
    }
    // The notice says what the taf will do, in the sample's words for what tafs cloud sends today.
    compose.onNode(hasText(Lines.rules)).assertExists()
    // The thread from its first line: the person's ask whole under the step header, as scrolling back up shows it (the
    // thread opens at its latest, where a long ask's first lines sit under the header in most languages).
    val ask = hasText(Lines.ask)
    val thread = compose.onAllNodes(androidx.compose.ui.test.hasScrollAction() and androidx.compose.ui.test.hasAnyDescendant(ask))
      .fetchSemanticsNodes().minBy { it.boundsInRoot.height }
    compose.onNode(androidx.compose.ui.test.SemanticsMatcher("Coach's thread") { it.id == thread.id })
      .performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.ScrollBy) { it(0f, -100_000f) }
    compose.waitForIdle()
    compose.onNode(ask).assertIsDisplayed()
    shot("4-coach")
  }

  private val transport = FakeTransport()
  private val signer = softwareSigner()


  /** Signing in on a phone: the welcome with its terms ticked, so Continue is on (the one way to sign in, docs/onboarding.md). */
  @Test fun signIn() {
    phone()
    compose.setContent {
      phoneTheme {
        Box(Modifier.fillMaxSize().background(Theme.background)) {
          OnboardingView(onSample = {}, signInInApp = { _, _ -> kotlinx.coroutines.awaitCancellation() }, termsVersion = { "v1" })
        }
      }
    }
    compose.onNodeWithTag("onboarding.tick").performScrollTo().performClick()
    compose.waitForIdle()
    shot("5-sign-in")
  }

  /** Signed in: "You're connected." */
  @Test fun connected() {
    phone()
    compose.setContent {
      phoneTheme {
        Box(Modifier.fillMaxSize().background(Theme.background)) {
          Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) { bot.tafs.app.views.SignedInCelebration(onGo = {}) }
        }
      }
    }
    compose.waitUntil(5_000) { compose.onAllNodes(hasText(Words.SignIn.connected)).fetchSemanticsNodes().isNotEmpty() }
    shot("6-connected")
  }

  companion object {
    /** The 8 languages, each with the Play listing's own locale for its folder. */
    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun languages(): List<Array<String>> = listOf(
      arrayOf("en", "en-US"), arrayOf("de", "de-DE"), arrayOf("fr", "fr-FR"), arrayOf("es", "es-ES"),
      arrayOf("it", "it-IT"), arrayOf("pt", "pt-PT"), arrayOf("nl", "nl-NL"), arrayOf("pl", "pl-PL"),
    )
  }
}

/**
 * Play takes a phone or Wear OS screenshot only as a JPEG or a 24-bit PNG with no alpha: the recorded image is written again as
 * opaque RGB. Only when recording, so a normal run leaves the committed images as they are.
 */
internal fun opaqueForPlay(file: java.io.File) {
  if (System.getProperty("roborazzi.test.record") != "true" || !file.exists()) return
  val drawn = javax.imageio.ImageIO.read(file)
  val rgb = java.awt.image.BufferedImage(drawn.width, drawn.height, java.awt.image.BufferedImage.TYPE_INT_RGB)
  rgb.createGraphics().apply { drawImage(drawn, 0, 0, null); dispose() }
  javax.imageio.ImageIO.write(rgb, "png", file)
}
