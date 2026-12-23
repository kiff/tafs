package bot.tafs.wear

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performSemanticsAction
import androidx.test.core.app.ApplicationProvider
import bot.tafs.watchlink.AskLine
import bot.tafs.watchlink.EventLine
import bot.tafs.watchlink.HeldLine
import bot.tafs.watchlink.TafLine
import bot.tafs.watchlink.WatchReply
import com.github.takahirom.roborazzi.captureRoboImage
import java.io.File
import java.text.NumberFormat
import java.util.Currency
import java.util.Locale
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The watch's Play store screenshots (docs/watch-wear.md, Versions): the real screens, drawn with the watch's own words in each of
 * the 8 languages and the phone app's sample (app/strings/<lang>/sample.json), never a mock-up, no frame and no caption, as Play's
 * Wear rules want. They tell the listing's story in what the watch does: a held call on the wrist, which only the phone approves
 * (Check your phone), the day's list, then a voice ask and Sent. Round, 450 × 450 px (225 dp at xhdpi). Drawn into
 * android/play/wear-screenshots/<locale>/ only when asked (`./gradlew :wear:testDebugUnitTest -PwearScreenshots`); otherwise each
 * screen is still drawn, so one that no longer draws fails here.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = WatchApplication::class)
class WearStoreScreenshots(private val language: String, private val playLocale: String) {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  /** The phone's words for [language], from app/strings, where the sample tafs and their states live. */
  private fun phoneWords(file: String): JSONObject = JSONObject(File(repo, "app/strings/$language/$file.json").readText())

  private val sample by lazy { phoneWords("sample") }
  private val taf by lazy { phoneWords("taf") }

  /** Nothing is drawn outside the round face: no pixel beyond the circle the watch shows is lit, so no letter is lost on it. */
  private fun whole(): Boolean {
    val img = compose.onRoot().captureToImage().asAndroidBitmap()
    val r = img.width / 2f
    for (y in 0 until img.height) for (x in 0 until img.width) {
      val dx = x + 0.5f - r
      val dy = y + 0.5f - r
      if (dx * dx + dy * dy <= (r - 1f) * (r - 1f)) continue
      val p = img.getPixel(x, y)
      if ((android.graphics.Color.red(p) + android.graphics.Color.green(p) + android.graphics.Color.blue(p)) / 3 > 60) return false
    }
    return true
  }

  private fun shot(name: String, scrollToWhole: Boolean = false, content: @androidx.compose.runtime.Composable () -> Unit) {
    RuntimeEnvironment.setQualifiers("$language-w225dp-h225dp-round-watch-xhdpi")
    Locale.setDefault(Locale.forLanguageTag(playLocale))
    Res.install(ApplicationProvider.getApplicationContext())
    // The watch's window is black (Theme.DeviceDefault on Wear OS); the JVM has no window, so it's drawn here as the watch shows it.
    compose.setContent { WatchTheme { Box(Modifier.fillMaxSize().background(Color.Black)) { content() } } }
    // A screen longer than the watch's face is scrolled, a few pixels at a time, to where nothing falls outside the round face
    // at its edge (Play refused 0.4.0 for content cut off on a round watch).
    if (scrollToWhole) {
      var tries = 0
      while (!whole() && tries++ < 120) {
        compose.onAllNodes(hasScrollAction()).onFirst().performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 3f) }
        compose.waitForIdle()
      }
      assertTrue("$name: no place where every line stands inside the round face", whole())
    }
    val out = File(repo, "android/play/wear-screenshots/$playLocale/$name.png")
    compose.onRoot().captureRoboImage(out.path)
    opaqueForPlay(out)
    // Drawn in the watch's own words: the screen's language is the one asked for.
    assertTrue(Res.language, Res.language == language)
  }

  private val actions = Actions.none

  private val defaultLocale = Locale.getDefault()

  @org.junit.After fun restoreLocale() = Locale.setDefault(defaultLocale)

  /**
   * A whole amount in euros, written as the watch shows it: the phone sends `Money.formatted`, which writes a whole amount with no
   * cents in the app's language ("€12", "12 €"), and the watch draws that string as it comes.
   */
  private fun euros(amount: Int): String = NumberFormat.getCurrencyInstance(Locale.forLanguageTag(playLocale)).apply {
    currency = Currency.getInstance("EUR")
    minimumFractionDigits = 0
    maximumFractionDigits = 0
  }.format(amount)

  private fun s(key: String) = sample.getString(key)

  private fun read(): WatchModel.Shown.Read {
    val reship = HeldLine("h1", s("sample.parcels.name"), s("sample.parcels.reship_5098"), euros(12), reason = null, refusable = true)
    val tafs = listOf(
      TafLine("t1", s("sample.parcels.name"), taf.getString("taf.state.waiting"), halted = false),
      TafLine("t2", s("sample.leads.name"), taf.getString("taf.state.working"), halted = false),
      TafLine("t3", s("sample.support.name"), taf.getString("taf.state.working"), halted = false),
    )
    return WatchModel.Shown.Read(
      WatchModel.NeedsYouRead(count = 1, words = Res.p(R.plurals.watch_held_calls, 1, Res.number(1)), calls = listOf(reship)),
      WatchModel.TafsRead(tafs, allHalted = false),
    )
  }


  /**
   * The day's line, its three events and the voice ask, per language: sample words with no key in app/strings (the calendar and
   * a spoken ask come from tafs cloud and the person), so they're this test's own, written for the listing in each language
   * (summary, then 09:00 Lead follow-up, 14:00 Support replies, 17:30 Late parcels, then the ask).
   */
  private val day: List<String> get() = when (language) {
    "de" -> listOf("3 Dinge heute", "Nord Atelier zurückrufen", "Neue Tickets beantworten", "Die Scans des Versanddiensts prüfen",
      "Verschieb Nord Atelier auf Donnerstag 10 Uhr")
    "fr" -> listOf("3 choses aujourd'hui", "Rappeler Nord Atelier", "Répondre aux nouveaux tickets", "Vérifier les scans du transporteur",
      "Décale Nord Atelier à jeudi 10 h")
    "es" -> listOf("3 cosas hoy", "Devolver la llamada a Nord Atelier", "Responder los tickets nuevos", "Revisar los escaneos del transportista",
      "Mueve a Nord Atelier al jueves a las 10")
    "it" -> listOf("3 cose oggi", "Richiamare Nord Atelier", "Rispondere ai nuovi ticket", "Controllare le scansioni del corriere",
      "Sposta Nord Atelier a giovedì alle 10")
    "nl" -> listOf("3 dingen vandaag", "Nord Atelier terugbellen", "Nieuwe tickets beantwoorden", "De scans van de vervoerder controleren",
      "Verzet Nord Atelier naar donderdag 10 uur")
    "pl" -> listOf("3 rzeczy na dziś", "Oddzwoń do Nord Atelier", "Odpowiedz na nowe zgłoszenia", "Sprawdź skany przewoźnika",
      "Przełóż Nord Atelier na czwartek na 10")
    "pt" -> listOf("3 coisas hoje", "Ligar de volta à Nord Atelier", "Responder aos novos pedidos", "Verificar as leituras da transportadora",
      "Passa a Nord Atelier para quinta às 10")
    else -> listOf("3 things today", "Call Nord Atelier back", "Answer new tickets", "Check the carrier's scans",
      "Move my call with Nord Atelier to Thursday at ten")
  }

  @androidx.compose.runtime.Composable
  private fun coach(voice: WatchModel.Voice) {
    val pages = pages(false)
    WatchPages(read(), null, false, voice = voice, result = null, working = emptyList(), ready = emptyList(), act = actions,
      pages = pages, pager = androidx.wear.compose.foundation.pager.rememberPagerState(initialPage = pages.indexOf(Page.Coach)) { pages.size })
  }

  /** 1. A held call on the wrist: the reship that waits for a yes, Refuse and Approve on your phone. */
  @Test fun aHeldCall() = shot("1-held-call", scrollToWhole = true) { OverScreen(Over.HeldCall("h1"), read(), null, actions, go = {}, close = {}) }

  /** 2. Approve on your phone, tapped: the watch never approves; the phone's key signs the yes. */
  @Test fun checkYourPhone() = shot("2-check-your-phone") { OverScreen(Over.Handoff, read(), null, actions, go = {}, close = {}) }

  /** 3. The day's list, with each taf's next step at its time. */
  @Test fun today() = shot("3-today", scrollToWhole = true) {
    val day = WatchReply.CalendarDay(
      "2026-11-19", day[0],
      listOf(
        EventLine("09:00", s("sample.leads.name"), day[1]),
        // Late parcels at 14:00: the row under 09:00 shows on the face, and its name wraps between words in every language
        // (Support replies' one word would break mid-word in de and nl).
        EventLine("14:00", s("sample.parcels.name"), day[3]),
        EventLine("17:30", s("sample.support.name"), day[2], count = 3),
      ),
    )
    OverScreen(Over.Calendar, read(), WatchModel.Reading.Read(WatchModel.DayRead(day, today = true)), actions, go = {}, close = {})
  }

  /** 4. A voice ask, its words as they're heard. */
  @Test fun aVoiceAsk() = shot("4-voice-ask") { coach(WatchModel.Voice.Listening(day[4], null, since = System.currentTimeMillis() - 12_000)) }

  /** 5. Sent, while the taf is at work on it. */
  @Test fun sent() = shot("5-sent") {
    coach(WatchModel.Voice.Sent(AskLine("wa_1", "w_00000001", AskLine.WORKING, s("sample.leads.name"), null, taf.getString("taf.state.working"), "2026-11-19T08:02:00Z")))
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
