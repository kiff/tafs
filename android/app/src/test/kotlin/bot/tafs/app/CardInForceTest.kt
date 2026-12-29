package bot.tafs.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.LocalBiometry
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.design.Theme
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.CardInForce
import bot.tafs.app.kiff.Grant
import bot.tafs.app.kiff.GrantRequest
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KnobWire
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.TafCard
import bot.tafs.app.model.Words
import bot.tafs.app.views.CARD_BAND
import bot.tafs.app.views.CARD_METER
import bot.tafs.app.views.CARD_MORE
import bot.tafs.app.views.CARD_READING
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.LocalCardsInForce
import bot.tafs.app.views.LocalImproveInCoach
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TafDetailView
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import java.time.Instant
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.Rule
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** KIFF's answers for a Card tab, one for each way it can come back. The names, figures and accounts are made up. */
internal object CardAnswers {
  private fun line(group: String, heading: String, category: String, words: String) =
    """{"group":"$group","group_words":"$heading","category":"$category","words":"$words"}"""

  private const val WAIT = "If you don't answer within 1 day, nothing is done."
  private const val STOP = "If it ever runs far more than usual in a day, KIFF asks you first."
  private const val NOTHING_BUT = "Nothing asks you first, unless it runs far more than usual in a day."
  const val ONLY_READS = "In its apps it only reads: it sends, changes and pays nothing there."

  /** One thing asks, in the language of its chat; no limit. */
  val asksOnce = """{"category_lines":[${line("goes_ahead", "Agit sans demander", "read", "Chercher un événement dans l'agenda")},
    ${line("goes_ahead", "Agit sans demander", "read", "Lister les nouveaux mails reçus")},
    ${line("goes_ahead", "Agit sans demander", "read", "Lire un mail")},
    ${line("asks_first", "Vous demande d'abord", "change", "Ajouter un événement à votre agenda, sans invité")},
    ${line("asks_first", "Vous demande d'abord", "limit", "Sans réponse en 1 jour, rien n'est fait.")},
    ${line("cant", "Ne peut pas", "closed", "Il ne peut rien envoyer, modifier ou partager d'autre.")}]}"""

  /** A limit of money, with its rest. */
  val limited = """{"category_lines":[${line("goes_ahead", "Goes ahead", "limit", "Refund a payment: up to €204 each, €408 a day")},
    ${line("goes_ahead", "Goes ahead", "read", "Look up payments and customers")},
    ${line("asks_first", "Asks you first", "money", "A refund over €204, or past €408 in a day")},
    ${line("asks_first", "Asks you first", "limit", WAIT)},
    ${line("cant", "Can't", "closed", "It can't delete anything or write to anyone.")}],
    "limits":[{"limit":40800,"remaining":27800,"status":"ok","left_words":"€278 of €408 left today","of_words":"Refund a payment: up to €204 each, €408 a day"}]}"""

  /** It only reads, on an ordinary Card: nothing asks but KIFF's own stop. */
  val reads = """{"category_lines":[${line("goes_ahead", "Goes ahead", "read", "List the emails you got yesterday")},
    ${line("goes_ahead", "Goes ahead", "read", "Read who sent each one")},
    ${line("asks_first", "Asks you first", "limit", STOP)},${line("asks_first", "Asks you first", "limit", WAIT)},
    ${line("cant", "Can't", "closed", "It can't send, change or share anything.")}],
    "asks_none":"$NOTHING_BUT","only_reads":"$ONLY_READS","limits":[{"limit":10000,"remaining":9999,"status":"ok","origin":"guard"}]}"""

  /** Ten tools and two limits, one of them a count. */
  val many = """{"category_lines":[${(listOf("Look up an order and its customer", "Answer a customer by email", "Refund an order, within its limits", "Update a product's stock") + (5..10).map { "Step $it" })
    .joinToString(",") { line("goes_ahead", "Goes ahead", "read", it) }},
    ${line("asks_first", "Asks you first", "money", "A refund over €50, or past €200 in 7 days")},
    ${line("asks_first", "Asks you first", "send", "More than 20 emails to customers in a day")},
    ${line("cant", "Can't", "closed", "It can't delete a product or change a price.")}],
    "limits":[{"limit":20000,"remaining":12000,"status":"ok","left_words":"€120 of €200 left, counting the last 7 days","of_words":"Refunds: up to €50 each"},
      {"limit":20,"remaining":14,"status":"ok","left_words":"14 of 20 left today","of_words":"Emails to customers"},
      {"limit":5,"status":"unavailable"}]}"""

  const val UNREAD_WORDS = "What it may do can't be read just now. Try again in a moment."
  const val unread = """{"cards":1,"unread":"not_read","unread_words":"$UNREAD_WORDS"}"""

  fun read(answer: String): CardInForce? = CardInForce.of(KiffClient.json.parseToJsonElement(answer) as JsonObject)
}

/** What the app takes from KIFF's answer: each sentence as it came, and nothing at all rather than a list with a line missing. */
class CardInForceTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val asked = "GET /v1/me/agents/refunds-1/card-lines"

  @Test fun eachPartIsAsKiffSentIt() {
    val card = CardAnswers.read(CardAnswers.many)!!
    assertEquals(listOf("goes_ahead" to 10, "asks_first" to 2, "cant" to 1), card.groups.map { it.id to it.lines.size })
    assertNull("no sentence that KIFF didn't say", card.asksNone)
    assertNull(card.onlyReads)
    // A limit with no rest in KIFF's words is in no meter: its own line says it.
    assertEquals(listOf("€120 of €200 left, counting the last 7 days", "14 of 20 left today"), card.left.map { it.words })
    assertEquals(listOf(0.6f, 0.7f), card.left.map { it.share })
    val french = CardAnswers.read(CardAnswers.asksOnce)!!
    assertEquals("Vous demande d'abord", french.groups.first { it.id == "asks_first" }.heading)
    assertEquals(listOf(false, true), french.lines("asks_first").map { it.term })
  }

  @Test fun aRestThatWasntReadHasNoMeter() {
    fun left(more: String) = CardAnswers.read("""{"category_lines":[{"group":"goes_ahead","words":"Read"}],"limits":[{"left_words":"5 of 9 left",$more}]}""")!!.left.single().share
    assertEquals(null, left(""""status":"unavailable","limit":9,"remaining":5"""))
    assertEquals(null, left(""""status":"ok","limit":0,"remaining":0"""))
    assertEquals(null, left(""""status":"ok","limit":9"""))
    assertEquals(null, left(""""status":"ok","limit":"9","remaining":"5""""))
    assertEquals("more room than the limit is a full meter", 1f, left(""""status":"ok","limit":9,"remaining":12"""))
  }

  /** Why there are no lines is KIFF's to say. "Nothing asks" never comes out of an answer that has none. */
  @Test fun anAnswerWithNoLinesSaysWhyOrNothing() {
    assertEquals(CardInForce(unread = CardAnswers.UNREAD_WORDS), CardAnswers.read(CardAnswers.unread))
    for (none in listOf("{}", """{"cards":0}""", """{"unread":"not_read"}""", """{"category_lines":[]}""", """{"category_lines":"x","asks_none":"Nothing asks you first."}"""))
      assertNull(none, CardAnswers.read(none))
  }

  @Test fun aLineThatDoesntReadLeavesTheTabAsItWas() {
    for (odd in listOf("7", "null", "{}", """{"group":"asks_first","words":" "}""", """{"group":"a_group_of_tomorrow","words":"Fly"}""", """{"group":"asks_first","words":7}"""))
      assertNull(odd, CardAnswers.read("""{"category_lines":[{"group":"goes_ahead","words":"Read"},$odd]}"""))
  }

  private suspend fun model(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage","holds.answer"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"working","status":"active","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, clock = { Instant.parse("2026-10-28T09:00:00Z") }, signer = softwareSigner(auth), start = false)
      .also { it.restore(); it.refresh() }
  }

  @Test fun itsAskedForWithWhatsLeft() = runTest {
    transport.answer(asked, 200, CardAnswers.limited)
    val m = model()
    m.loadCardInForce("refunds-1")
    assertEquals("€278 of €408 left today", m.cardsInForce.value["refunds-1"]!!.left.single().words)
    assertTrue(transport.requestsTo(asked).single().url.endsWith("?include=use"))
  }

  /** A KIFF from before, or none for this person: KIFF's answer that there's nothing to draw, so the tab is as it was. */
  @Test fun aKiffThatHasNothingToDrawLeavesTheTabAsItWas() = runTest {
    for (status in listOf(404, 403)) {
      transport.reset()
      transport.answer(asked, status, """{"error":"no"}""")
      val m = model()
      m.loadCardInForce("refunds-1")
      assertTrue("$status", "refunds-1" in m.cardsInForce.value)
      assertNull("$status", m.cardsInForce.value["refunds-1"])
    }
  }

  /** One that's down, or no network, with nothing read before: the tab says it couldn't read it, never one answer for both. */
  @Test fun aFirstReadThatFailsIsSaidAsSuch() = runTest {
    transport.answer(asked, 500, """{"error":"no"}""")
    val m = model()
    m.loadCardInForce("refunds-1")
    assertEquals(CardInForce(failed = true), m.cardsInForce.value["refunds-1"])
    transport.reset()
    transport.drop(asked)
    val n = model()
    n.loadCardInForce("refunds-1")
    assertEquals(CardInForce(failed = true), n.cardsInForce.value["refunds-1"])
  }

  /** Try again that reads it draws it: the failure doesn't stay. */
  @Test fun aReadAfterAFailureDrawsIt() = runTest {
    transport.answer(asked, 500, "{}")
    transport.answer(asked, 200, CardAnswers.limited)
    val m = model()
    m.loadCardInForce("refunds-1")
    m.loadCardInForce("refunds-1")
    val card = m.cardsInForce.value["refunds-1"]!!
    assertTrue(!card.failed)
    assertEquals("€278 of €408 left today", card.left.single().words)
  }

  /** What KIFF folds goes under Details and out of its group; were every line folded, none is. */
  @Test fun foldedLinesGoUnderDetailsUnlessEveryLineIs() {
    val stop = "If it ever runs far more than usual in a day, KIFF asks you first."
    val card = CardAnswers.read("""{"category_lines":[{"group":"goes_ahead","category":"read","words":"Read a page"},
      {"group":"asks_first","category":"limit","words":"$stop","folded":true},
      {"group":"asks_first","category":"limit","words":"Up to 20 a day","folded":"true"}]}""")!!
    assertEquals(listOf(stop), card.details)
    assertEquals("a mark that isn't true keeps it where it is", listOf("Up to 20 a day"), card.lines("asks_first").map { it.words })
    val all = CardAnswers.read("""{"category_lines":[{"group":"asks_first","category":"limit","words":"$stop","folded":true}]}""")!!
    assertEquals(emptyList<String>(), all.details)
    assertEquals(listOf(stop), all.lines("asks_first").map { it.words })
  }

  /** Signed out, nothing of it is left for the next session. */
  @Test fun signingOutTakesItAway() = runTest {
    transport.answer(asked, 200, CardAnswers.limited)
    val m = model()
    m.loadCardInForce("refunds-1")
    m.signOut()
    assertTrue(m.cardsInForce.value.isEmpty())
  }

  /** Read once and not again: what it may do stands, and what was left today isn't said any more. */
  @Test fun aReadThatFailsLaterTakesAwayWhatWasLeft() = runTest {
    transport.answer(asked, 200, CardAnswers.limited)
    transport.answer(asked, 500, "{}")
    val m = model()
    m.loadCardInForce("refunds-1")
    m.loadCardInForce("refunds-1")
    val card = m.cardsInForce.value["refunds-1"]!!
    assertEquals(2, card.lines("goes_ahead").size)
    assertTrue(card.left.isEmpty())
  }
}

/** The Card tab as it's drawn, on the taf's own page. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class CardInForceTabTest {
  @get:Rule val compose = createComposeRule()
  private val page = CardPage()

  private fun shown(words: String) = compose.onNodeWithText(words, useUnmergedTree = true)

  @Test fun whatAsksStandsInTheBandAndTheWaitUnderIt() {
    page.show(compose, CardAnswers.limited)
    compose.onNodeWithTag(CARD_BAND).assertIsDisplayed()
    shown("A refund over €204, or past €408 in a day").assertExists()
    shown("€278 of €408 left today").assertExists()
    assertEquals(1, compose.onAllNodesWithTag(CARD_METER, useUnmergedTree = true).fetchSemanticsNodes().size)
    // Halt is promised in the calm band alone.
    shown(Words.Taf.haltAnyTimeBelow).assertDoesNotExist()
    shown("Shop · owner@example.com").assertExists()
  }

  @Test fun whereNothingAsksItSaysSoInKiffsWords() {
    page.show(compose, CardAnswers.reads)
    shown(CardAnswers.ONLY_READS).assertExists()
    shown("NOTHING ASKS YOU FIRST, UNLESS IT RUNS FAR MORE THAN USUAL IN A DAY.").assertExists()
    // That sentence names KIFF's own stop: its line isn't said again under it, nor headed as something that asks.
    shown("If it ever runs far more than usual in a day, KIFF asks you first.").assertDoesNotExist()
    shown("ASKS YOU FIRST").assertDoesNotExist()
    shown(Words.Taf.haltAnyTimeBelow).assertExists()
    assertTrue("KIFF's own ceiling is in no meter", compose.onAllNodesWithTag(CARD_METER, useUnmergedTree = true).fetchSemanticsNodes().isEmpty())
  }

  /** Whoever can't halt it isn't told that they can, nor sent to Coach. */
  @Test fun someoneWhoOnlyUsesItIsPromisedNothing() {
    page.show(compose, CardAnswers.reads, manage = false)
    shown(CardAnswers.ONLY_READS).assertExists()
    shown(Words.Taf.haltAnyTimeBelow).assertDoesNotExist()
    shown(Words.Taf.changeWithCoach).assertDoesNotExist()
  }

  @Test fun tenToolsShowFourAndFoldTheRest() {
    page.show(compose, CardAnswers.many)
    shown("Update a product's stock").assertExists()
    shown("Step 5").assertDoesNotExist()
    compose.onNodeWithTag(CARD_MORE, useUnmergedTree = true).performScrollTo().performClick()
    compose.waitForIdle()
    shown("Step 10").assertExists()
    compose.onNodeWithTag(CARD_MORE, useUnmergedTree = true).assertDoesNotExist()
  }

  @Test fun changeItWithCoachOpensCoachOnThisTaf() {
    page.show(compose, CardAnswers.limited)
    compose.onNode(hasText(Words.Taf.changeWithCoach) and hasClickAction()).performScrollTo().performClick()
    assertEquals(listOf("refunds-1"), page.improved)
  }

  @Test fun linesKiffCouldntReadSayWhyAndNeverThatNothingAsks() {
    page.show(compose, CardAnswers.unread)
    shown(CardAnswers.UNREAD_WORDS).assertExists()
    shown(Words.Taf.haltAnyTimeBelow).assertDoesNotExist()
    shown("GOES AHEAD").assertDoesNotExist()
  }

  /** Asked and not answered: the Card as it was drawn before. Not asked yet: neither. */
  @Test fun withNothingOfItTheTabIsAsItWas() {
    page.show(compose, null)
    compose.onNodeWithTag(CARD_BAND).assertDoesNotExist()
    compose.onNodeWithTag(CARD_READING).assertDoesNotExist()
    shown(Words.Card.issuedBy).assertExists()
    assertEquals(listOf("refunds-1"), page.asked.distinct())
  }

  /**
   * Where nothing keeps KIFF's answers (a screen drawn alone, as the UI tests draw a taf's page), nothing could end the wait: the
   * tab is drawn as before, never the reading wheel for ever, and KIFF isn't asked.
   */
  @Test fun withNowhereToKeepKiffsAnswerTheTabIsAsItWasAndNothingIsAsked() {
    page.show(compose, null, answered = false, provided = false)
    compose.onNodeWithTag(CARD_READING).assertDoesNotExist()
    shown(Words.Card.issuedBy).assertExists()
    assertEquals(emptyList<String>(), page.asked)
  }

  @Test fun beforeKiffHasAnsweredItReads() {
    page.show(compose, null, answered = false)
    compose.onNodeWithTag(CARD_READING).assertExists()
    shown(Words.Card.issuedBy).assertDoesNotExist()
  }
}

/** A taf's page open on its Card tab, with KIFF's answer in it. */
internal class CardPage {
  val improved = mutableListOf<String>()
  val asked = mutableListOf<String>()

  private val actions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({ false }),
    loadCardInForce = { asked += it },
  )

  fun show(
    compose: androidx.compose.ui.test.junit4.ComposeContentTestRule, answer: String?, manage: Boolean = true, answered: Boolean = true,
    qualifiers: String = "en-w400dp-h1100dp-port-xhdpi", dark: Boolean = false, name: String = "Refunds",
    /** Whether the screen keeps KIFF's answers at all ([LocalCardsInForce] provided), as the app does and a screen drawn alone does not. */
    provided: Boolean = true,
    job: String = "Refunds a customer's payment when they ask for it, within its limits.", starts: String = "When a request comes in.",
  ) {
    // Night stands before the density: Android takes its qualifiers in one order.
    RuntimeEnvironment.setQualifiers(if (dark) qualifiers.replace("-xhdpi", "-night-xhdpi") else qualifiers)
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val taf = Taf(
      id = "refunds-1", name = name, job = job, tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1",
      kiffCards = listOf(TafCard(id = "c1", title = name, rules = emptyList())), worksFromChat = false, nextRunWords = starts,
    )
    val state = AppState(
      mode = Mode.kiff, ready = true, tafs = listOf(taf), kiffAccount = Account("t_01", "acme", capabilities = listOf("cards.manage")),
      access = mapOf("refunds-1" to Access(use = true, oversee = true, manage = manage)), knobs = mapOf("refunds-1" to KnobWire()),
      grants = listOf(Grant(id = "g1", status = "connected", title = "Shop · owner@example.com", request = GrantRequest(agent = "refunds-1"))),
    )
    val inForce = if (answered) mapOf("refunds-1" to answer?.let { CardAnswers.read(it)!! }) else emptyMap()
    compose.setContent {
      TafsTheme {
        CompositionLocalProvider(LocalBiometry provides "your fingerprint", LocalImproveInCoach provides { improved += it }, LocalCardsInForce provides inForce.takeIf { provided }) {
          Box(Modifier.fillMaxSize().background(Theme.background)) {
            TafDetailView("refunds-1", state, actions, onBack = {}, onHalt = {}, onUsage = {}, onVersions = {}, showBack = true)
          }
        }
      }
    }
    compose.waitForIdle()
    compose.onNode(hasText(Words.Taf.Section.card) and hasClickAction()).performClick()
    compose.waitForIdle()
  }
}

/**
 * The Card tab for review beside its drawing's frames, the owner's B. Written to android/app/build/outputs/roborazzi/ only when asked
 * (`./gradlew :app:testDebugUnitTest -PphoneScreenshots --tests '*CardTabScreenshot*'`); otherwise still drawn.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class CardTabScreenshot {
  @get:Rule val compose = createComposeRule()
  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  private fun shot(
    name: String, answer: String?, qualifiers: String = "en-w384dp-h860dp-port-xhdpi", dark: Boolean = false, title: String = "Refunds",
    job: String = "Refunds a customer's payment when they ask for it, within its limits.", starts: String = "When a request comes in.",
  ) {
    CardPage().show(compose, answer, qualifiers = qualifiers, dark = dark, name = title, job = job, starts = starts)
    captureScreenRoboImage(File(repo, "android/app/build/outputs/roborazzi/card-tab-$name.png").path)
  }

  @Test fun asksOnce() = shot("1-asks-once", CardAnswers.asksOnce, title = "Dates de l'école dans l'agenda",
    job = "Matin et soir, il ajoute à votre agenda Google les dates des mails de l'école.", starts = "Tous les jours à 7 h et à 18 h, heure de Paris.")

  @Test fun aLimit() = shot("2-limit", CardAnswers.limited)

  @Test fun nothingAsks() = shot("3-nothing-asks", CardAnswers.reads, title = "Email count by sender",
    job = "Every morning it tells you how many emails each sender sent you the day before.", starts = "Every day at 8:00, Paris time.")

  @Test fun tenTools() = shot("4-ten-tools", CardAnswers.many, title = "Shop orders and stock",
    job = "Answers order questions, refunds small mistakes and keeps stock up to date.", starts = "When a message comes in.", qualifiers = "en-w384dp-h1000dp-port-xhdpi")

  @Test fun wideAndDark() = shot("5-wide-dark", CardAnswers.limited, qualifiers = "en-w1280dp-h800dp-land-xhdpi", dark = true)

  @Test fun unread() = shot("6-unread", CardAnswers.unread)

  @Test fun rightToLeft() = shot("7-right-to-left", CardAnswers.limited, qualifiers = "ar-ldrtl-w384dp-h860dp-port-xhdpi")
}
