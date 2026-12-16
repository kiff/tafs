package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Door
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.views.DOOR_GREETING
import bot.tafs.app.views.DOOR_GREETING_CLEAR
import bot.tafs.app.views.DOOR_GREETING_FIELD
import bot.tafs.app.views.DOOR_GREETING_MARKUP
import bot.tafs.app.views.DOOR_GREETING_FIXED
import bot.tafs.app.views.DOOR_GREETING_LANGUAGE
import bot.tafs.app.views.DOOR_GREETING_SAVE
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.DoorGreetingPanel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A phone door's greeting panel: drawn only on a phone door with tafs cloud's whole words, tafs cloud's own line read-only under
 * the field, Save only once the opening or its language changed (in tafs cloud's prompt words), and the clear only while a
 * greeting is set.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class DoorGreetingPanelTest {
  @get:Rule val compose = createComposeRule()

  private val taf = Taf(id = "refunds-1", name = "Refunds", job = "Refunds", tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1")
  private val fixed = "An AI assistant working for Acme reads the messages left on this line and prepares the replies."
  private val fijo = "Un asistente de inteligencia artificial que trabaja para Acme lee los mensajes de esta línea."
  private val words =
    """"words":{"greeting":{"title":"Greeting","line":"What callers hear first, before their message.","hint":"You've reached Acme's orders line",
        "fixed_line":"$fixed","on_prompt":"Set what every caller to Refunds hears first",CLEAR
        "languages":[{"code":"en-US","name":"English (United States)"},{"code":"es-US","name":"Spanish (United States)","fixed_line":"$fijo"}]}}"""

  private fun door(kind: String = "phone", greeting: String = "null", withWords: Boolean = true, clear: Boolean = true, markup: Boolean = false): Door =
    KiffClient.json.decodeFromString(
      Door.serializer(),
      """{"id":"door_ph","app":"$kind","kind":"$kind","label":"Phone","open":true,"address":"+573000000000","proof":"none","how":"",
          "keys":[],"today":0,"limit":20,"resting":false,"greeting":$greeting""" +
        (if (withWords) "," + words.replace("CLEAR", (if (clear) "\"clear\":\"Use the line's own greeting\"," else "") + (if (markup) "\"markup\":\"$markupWhy\"," else "")) else "") + "}",
    )

  private val set = mutableListOf<List<String>>()
  private var cleared = 0
  private val actions = DoorActions(
    load = {}, add = { _, _ -> null }, setOpen = { _, _, _ -> }, remove = { _, _ -> }, pair = { _, _, _, _ -> }, unpair = { _, _, _ -> },
    answer = { _, _, _, _ -> }, dismissError = {},
    setGreeting = { t, d, opening, language, reason -> set += listOf(t, d.id, opening, language, reason) },
    clearGreeting = { _, _ -> cleared++ },
  )

  @Before fun words() {
    RuntimeEnvironment.setQualifiers("en-w411dp-h891dp-port-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  private fun show(d: Door, busy: Boolean = false) {
    compose.setContent { TafsTheme { DoorGreetingPanel(taf, d, busy, actions) } }
    compose.waitForIdle()
  }

  @Test fun itIsNotDrawnWithoutTafsCloudsWords() {
    show(door(withWords = false))
    compose.onNodeWithTag(DOOR_GREETING).assertDoesNotExist()
  }

  @Test fun itIsNotDrawnOnADoorThatIsntAPhone() {
    show(door(kind = "email"))
    compose.onNodeWithTag(DOOR_GREETING).assertDoesNotExist()
  }

  @Test fun tafsCloudsLineIsDrawnAsItIsAndSaveSignsTheOpeningInThePickedLanguage() {
    show(door())
    compose.onNodeWithTag(DOOR_GREETING_FIXED).assertIsDisplayed()
    compose.onNodeWithText(fixed).assertIsDisplayed()
    compose.onNodeWithTag(DOOR_GREETING_SAVE).assertIsNotEnabled()
    compose.onNodeWithTag(DOOR_GREETING_CLEAR).assertDoesNotExist()
    compose.onNode(hasSetTextAction() and hasAnyAncestor(hasTestTag(DOOR_GREETING_FIELD))).performTextInput("  You've reached Acme's orders line  ")
    compose.onNodeWithTag(DOOR_GREETING_LANGUAGE + "es-US").performClick()
    // The line callers would hear in the language picked, before anything is saved.
    compose.onNodeWithText(fijo).assertIsDisplayed()
    compose.onNodeWithTag(DOOR_GREETING_SAVE).assertIsEnabled().performClick()
    compose.waitForIdle()
    assertEquals(listOf(listOf("refunds-1", "door_ph", "You've reached Acme's orders line", "es-US", "Set what every caller to Refunds hears first")), set)
  }

  @Test fun aSetGreetingIsShownAndClearedWithATap() {
    show(door(greeting = """{"opening":"You've reached Acme","language":"es-US"}"""))
    compose.onNodeWithText("You've reached Acme").assertIsDisplayed()
    compose.onNodeWithTag(DOOR_GREETING_SAVE).assertIsNotEnabled()
    compose.onNodeWithTag(DOOR_GREETING_CLEAR).performClick()
    compose.waitForIdle()
    assertEquals(1, cleared)
    assertTrue(set.isEmpty())
  }

  @Test fun withoutTafsCloudsWordsForItTheresNoClear() {
    show(door(greeting = """{"opening":"You've reached Acme","language":"es-US"}""", clear = false))
    compose.onNodeWithTag(DOOR_GREETING).assertIsDisplayed()
    compose.onNodeWithTag(DOOR_GREETING_CLEAR).assertDoesNotExist()
  }

  private val markupWhy = "A greeting can't hold < > or &."
  private fun type(text: String) =
    compose.onNode(hasSetTextAction() and hasAnyAncestor(hasTestTag(DOOR_GREETING_FIELD))).performTextInput(text)

  // tafs cloud refuses markup in a greeting, so an opening with <, > or & is never sent behind the fingerprint: Save stays off,
  // with tafs cloud's reason under the field when it serves one, and nothing of the app's own when it doesn't.
  @Test fun anOpeningWithMarkupCantBeSavedAndSaysWhyInTafsCloudsWords() {
    for (bad in listOf("Call <b>us</b>", "Tom & Jerry's shop", "a > b", "Hi {business}", "a } b")) {
      assertTrue(bad, bot.tafs.app.kiff.greetingHasMarkup(bad))
    }
    show(door(markup = true))
    type("Tom & Jerry's shop")
    compose.onNodeWithTag(DOOR_GREETING_SAVE).assertIsNotEnabled()
    compose.onNodeWithTag(DOOR_GREETING_MARKUP).assertIsDisplayed()
    compose.onNodeWithText(markupWhy).assertIsDisplayed()
    compose.onNodeWithTag(DOOR_GREETING_SAVE).performClick()
    compose.waitForIdle()
    assertTrue(set.isEmpty())
  }

  @Test fun withoutTafsCloudsReasonSaveIsStillOffAndNothingIsSaid() {
    show(door())
    type("Call <b>us</b>")
    compose.onNodeWithTag(DOOR_GREETING_SAVE).assertIsNotEnabled()
    compose.onNodeWithTag(DOOR_GREETING_MARKUP).assertDoesNotExist()
  }

  // Lines are joined into one, and the opening stops at its 300 characters.
  @Test fun anOpeningIsOneLineAndStopsAtItsLimit() {
    show(door())
    type("Hello\n\nthere   friend")
    type("x".repeat(400))
    compose.onNodeWithTag(DOOR_GREETING_SAVE).assertIsEnabled().performClick()
    compose.waitForIdle()
    val sent = set.single()[2]
    assertTrue(sent, sent.startsWith("Hello there friend"))
    assertEquals(bot.tafs.app.kiff.GREETING_OPENING_MAX, sent.length)
  }

  @Test fun saveIsOffWhileTheDoorIsBusy() {
    show(door(), busy = true)
    type("You've reached Acme")
    compose.onNodeWithTag(DOOR_GREETING_SAVE).assertIsNotEnabled()
  }

  @Test fun nothingIsSentWhileTheDoorIsBusy() {
    show(door(greeting = """{"opening":"You've reached Acme","language":"es-US"}"""), busy = true)
    compose.onNodeWithTag(DOOR_GREETING_CLEAR).performClick()
    compose.waitForIdle()
    assertEquals(0, cleared)
  }
}
