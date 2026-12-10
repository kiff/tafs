package bot.tafs.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.design.Theme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafItem
import bot.tafs.app.kiff.TafItemCard
import bot.tafs.app.model.Res
import bot.tafs.app.views.ITEM_CARD
import bot.tafs.app.views.ITEM_FACTS
import bot.tafs.app.views.ITEM_HEADLINE
import bot.tafs.app.views.ITEM_LINK
import bot.tafs.app.views.ITEM_OPENED
import bot.tafs.app.views.ITEM_QUOTE
import bot.tafs.app.views.ITEM_READ_ROW
import bot.tafs.app.views.ITEM_PICTURE
import bot.tafs.app.views.LocalItemPicture
import bot.tafs.app.views.ItemReadRow
import bot.tafs.app.views.ITEM_STEPS_BAR
import bot.tafs.app.views.ITEM_WAITING
import bot.tafs.app.views.TafItemCardView
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A taf's items as the typed items design draws them (design/typed-items-mockup, frames 2 and 3): each card laid out by the fields
 * it fills, never its kind. Frame 2's items are drawn into docs/screenshots/android/items/ with `-PitemScreenshots`, and frame 3's
 * opened item beside them; otherwise they're still drawn and checked. A card planted without each field draws everything else and
 * nothing in that field's place.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class ItemCardScreenshots(private val theme: String) {
  @get:Rule val compose = createComposeRule()

  private val repo = File(System.getProperty("tafs.repo") ?: "../..")

  private fun served(json: String): JsonObject = KiffClient.json.parseToJsonElement(json).jsonObject
  private fun card(o: JsonObject): TafItemCard = TafItemCard.of(TafItem.read(o)!!)

  private val case = served(
    """{"schema":1,"id":"case:4821","kind":"case","kind_label":{"text":"Case","by":"tafs"},"icon":"chat","taf":"taf-1",
       "title":{"text":"Refund for a torn jacket","by":"taf"},"state":{"code":"needs_you","label":"Needs you","tone":"waiting_on_you"},
       "source":{"line":"From a customer, by email · 10:12"},
       "preview":{"type":"text","text":"The jacket arrived torn. Can I get a refund?","by":"them"},
       "facts":[{"label":{"text":"Order","by":"taf"},"value":{"type":"text","text":"#4821"},"display":"#4821","by":"taf","card":true},
                {"label":{"text":"Amount","by":"taf"},"value":{"type":"money","amount_minor":6400,"currency":"EUR"},"display":"€64.00","card":true}]}""",
  )
  private val purchase = served(
    """{"schema":1,"id":"purchase:shoes","kind":"purchase","kind_label":{"text":"Purchase","by":"tafs"},"icon":"cart","taf":"taf-1",
       "title":{"text":"Trail running shoes, size 42","by":"taf"},"state":{"code":"on_its_way","label":"On its way","tone":"in_progress"},
       "source":{"line":"Bought by Shop helper · Mon 14:02"},
       "headline":{"label":{"text":"Paid","by":"taf"},"value":{"type":"money","amount_minor":8900,"currency":"EUR"},"display":"€89.00"},
       "facts":[{"label":{"text":"Shop","by":"taf"},"value":{"type":"text","text":"decathlon.fr"},"display":"decathlon.fr","by":"taf","card":true},
                {"label":{"text":"Arrives","by":"taf"},"value":{"type":"date","date":"2026-12-11"},"display":"Fri 11 Dec","card":true}],
       "steps":[{"text":"Ordered","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"Mon 14:02"},
                {"text":"Shipped","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"Tue 09:10"},
                {"text":"Delivered","by":"taf","state":{"code":"working","label":"Working","tone":"in_progress"},"current":true}],
       "steps_line":"2 of 3 done"}""",
  )
  private val weekly = served(
    """{"schema":1,"id":"run_result:weekly-49","kind":"weekly_sales","kind_label":{"text":"Weekly sales","by":"taf"},"icon":"chart","taf":"taf-1",
       "title":{"text":"Week 49","by":"taf"},"state":{"code":"done","label":"Done","tone":"done"},
       "source":{"line":"Made by Shop helper · Mon 08:00"},
       "headline":{"label":{"text":"Revenue","by":"taf"},"value":{"type":"money","amount_minor":431000,"currency":"EUR"},"display":"€4,310.00"},
       "preview":{"type":"table","columns":["Product","Sold","Revenue"],"rows":[["Wool scarf","31","€1,240"],["Linen shirt","22","€1,320"],["Canvas tote","34","€1,750"]],"by":"taf"}}""",
  )
  private val invoice = served(
    """{"schema":1,"id":"file:inv-118","kind":"invoice","kind_label":{"text":"Invoice","by":"taf"},"icon":"document","taf":"taf-1",
       "title":{"text":"INV-2026-118 for Atelier Nord","by":"taf"},
       "state":{"code":"done","label":"Done","tone":"done","note":{"text":"Sent to their accounts address, as the job says.","by":"taf"}},
       "source":{"line":"Made by Shop helper · Mon 09:04"},
       "preview":{"type":"image","src":"/v1/tafs/taf-1/items/file%3Ainv-118/preview","alt":"first page of the PDF"},
       "headline":{"label":{"text":"Total","by":"taf"},"value":{"type":"money","amount_minor":125000,"currency":"EUR"},"display":"€1,250.00"},
       "facts":[{"label":{"text":"Due","by":"taf"},"value":{"type":"date","date":"2027-01-08"},"display":"Fri 8 Jan 2027","card":true},
                {"label":{"text":"Client","by":"taf"},"value":{"type":"text","text":"Atelier Nord"},"display":"Atelier Nord","by":"taf","card":true},
                {"label":{"text":"Hours","by":"taf"},"value":{"type":"count","n":25},"display":"25","card":true},
                {"label":{"text":"Rate","by":"taf"},"value":{"type":"money","amount_minor":5000,"currency":"EUR"},"display":"€50.00","card":true},
                {"label":{"text":"Hours read from","by":"taf"},"value":{"type":"text","text":"Timesheet"},"display":"Timesheet","by":"taf"}],
       "steps":[{"text":"Hours read from the sheet","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"Mon 09:02"},
                {"text":"PDF made","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"Mon 09:03"},
                {"text":"Sent to the client","by":"taf","state":{"code":"done","label":"Done","tone":"done"},"at_display":"Mon 09:04"}],
       "steps_line":"3 of 3 done",
       "links":[{"text":"Open in Google Drive","host":"drive.google.com","url":"https://drive.google.com/file/d/x"}]}""",
  )

  private fun setUp() {
    RuntimeEnvironment.setQualifiers("en-w384dp-h900dp-port-450dpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    ApplicationProvider.getApplicationContext<android.content.Context>()
      .getSharedPreferences("tafs.display", android.content.Context.MODE_PRIVATE).edit().putString("theme", theme).commit()
  }

  /** A synthetic first page: white, with grey lines, as frame 3 draws a PDF's. */
  private val page: ByteArray by lazy {
    val b = android.graphics.Bitmap.createBitmap(600, 380, android.graphics.Bitmap.Config.ARGB_8888)
    val c = android.graphics.Canvas(b)
    c.drawColor(android.graphics.Color.WHITE)
    val line = android.graphics.Paint().apply { color = 0xFFDDDDDD.toInt(); strokeWidth = 3f }
    for (y in 40 until 360 step 28) c.drawLine(40f, y.toFloat(), 560f, y.toFloat(), line)
    java.io.ByteArrayOutputStream().also { b.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
  }

  /** How the cards read a picture: the page, unless a test says otherwise. */
  private var reader: suspend (String) -> ByteArray? = { page }

  /** What's drawn: set once as content, then changed through this state (a test may set content only once). */
  private val drawn = mutableStateOf(emptyList<JsonObject>())
  private var contentSet = false

  private fun draw(vararg items: JsonObject) {
    drawn.value = items.toList()
    if (!contentSet) {
      contentSet = true
      compose.setContent {
        TafsTheme {
          Column(
            Modifier.fillMaxSize().background(Theme.background).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
          ) {
            androidx.compose.runtime.CompositionLocalProvider(LocalItemPicture provides reader) {
              drawn.value.forEach { key(it["id"].toString() + it.keys.joinToString() + it["state"].toString()) { TafItemCardView(card(it)) } }
            }
          }
        }
      }
    }
    compose.waitForIdle()
  }

  private fun count(tag: String) = compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().size
  private fun shown(text: String) = compose.onAllNodesWithText(text, substring = true, useUnmergedTree = true).fetchSemanticsNodes().size

  /** Frame 2: the case outlined (it waits on the person), the purchase's money large over its steps' bar, the result's table. */
  @Test fun eachCardLeadsWithWhatItHolds() {
    setUp()
    draw(case, purchase, weekly, invoice)
    assertEquals("the one item that waits on the person is outlined", 1, count(ITEM_WAITING))
    assertEquals(3, count(ITEM_CARD))
    assertEquals("purchase, result and invoice: a headline each", 3, count(ITEM_HEADLINE))
    assertEquals("purchase and invoice fold their steps", 2, count(ITEM_STEPS_BAR))
    // The step tafs cloud marks as under way is named beside steps_line; a finished item names none.
    assertEquals(1, shown("2 of 3 done · Delivered"))
    assertEquals(1, shown("3 of 3 done"))
    assertEquals(0, shown("3 of 3 done ·"))
    // The card draws only the facts tafs cloud marks for it; the fifth, unmarked, waits for the opened item.
    assertEquals(0, shown("Timesheet"))
    // The customer's words, set apart.
    assertEquals(1, count(ITEM_QUOTE))
    // The invoice's first page, read and decoded off the main thread, then drawn.
    compose.waitUntil(5_000) { count(ITEM_PICTURE) == 1 }
    assertEquals(1, count(ITEM_PICTURE))
    captureScreenRoboImage(File(repo, "docs/screenshots/android/items/cards-$theme.png").path)
  }

  /** Frame 3: tapping a card opens all of it: every step with its time, every fact, its link and its source. */
  @Test fun aCardOpensTheWholeItem() {
    setUp()
    draw(invoice)
    compose.onNodeWithTag(ITEM_CARD).performClick()
    compose.waitForIdle()
    compose.onAllNodesWithTag(ITEM_OPENED, useUnmergedTree = true).assertCountEquals(1)
    assertEquals("the unmarked fact, opened", 1, shown("Timesheet"))
    // Only opened: each step and its time (09:04 is in the source line too, so 09:02 and 09:03 stand for the times).
    for (step in listOf("Hours read from the sheet", "PDF made", "Sent to the client", "Mon 09:02", "Mon 09:03")) {
      assertEquals(step, 1, shown(step))
    }
    // Opened, in frame 3's order: every fact (the unmarked one only here), then the steps with their times.
    val factTop = compose.onNodeWithText("Hours read from", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.top
    val stepTop = compose.onNodeWithText("PDF made", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.top
    assertTrue("opened: the facts come before the steps", factTop < stepTop)
    // Opened, the steps are a list, not the card's bar.
    assertEquals(1, count(ITEM_STEPS_BAR))
    // The page on the card behind and on the opened sheet.
    compose.waitUntil(5_000) { count(ITEM_PICTURE) == 2 }
    captureScreenRoboImage(File(repo, "docs/screenshots/android/items/opened-$theme.png").path)
  }

  /**
   * Frame 4: an item an answer read, as a row: its state while under way, else its headline; a tap opens the whole item.
   */
  @Test fun anAnswersReadItemIsARowThatOpensIt() {
    setUp()
    compose.setContent {
      TafsTheme {
        Column(Modifier.fillMaxSize().background(Theme.background).padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
          ItemReadRow(card(purchase))
          ItemReadRow(card(invoice))
        }
      }
    }
    compose.waitForIdle()
    assertEquals(2, count(ITEM_READ_ROW))
    assertEquals("under way: its state", 1, shown("On its way"))
    assertEquals("done: its headline", 1, shown("€1,250.00"))
    assertEquals(0, shown("€89.00"))
    captureScreenRoboImage(File(repo, "docs/screenshots/android/items/read-rows-$theme.png").path)
    compose.onAllNodesWithTag(ITEM_READ_ROW)[1].performClick()
    compose.waitForIdle()
    compose.onAllNodesWithTag(ITEM_OPENED, useUnmergedTree = true).assertCountEquals(1)
    assertEquals("opened: its steps", 1, shown("PDF made"))
  }

  /** A picture that doesn't read (none, or bytes that aren't a picture) leaves the item's words in its place. */
  @Test fun aPictureThatDoesntReadLeavesItsWords() {
    setUp()
    reader = { null }
    draw(invoice)
    assertEquals(0, count(ITEM_PICTURE))
    assertEquals(1, shown("first page of the PDF"))
    reader = { byteArrayOf(1, 2, 3) }
    draw(JsonObject(invoice + ("title" to KiffClient.json.parseToJsonElement("""{"text":"INV-2026-119","by":"taf"}"""))))
    assertEquals(0, count(ITEM_PICTURE))
    assertEquals(1, shown("first page of the PDF"))
  }

  /** A card without each field: nothing in that field's place, and everything else still drawn. */
  @Test fun aCardWithoutAFieldDrawsTheRest() {
    setUp()
    val parts = mapOf(
      "headline" to ITEM_HEADLINE,
      "steps" to ITEM_STEPS_BAR,
      "facts" to ITEM_FACTS,
      "links" to ITEM_LINK,
    )
    for ((field, tag) in parts) {
      val without = JsonObject(invoice - field)
      draw(without)
      assertEquals("$field: gone", 0, count(tag))
      for ((other, otherTag) in parts - field) assertEquals("$field gone, $other kept", 1, count(otherTag))
      assertEquals("$field gone, the title kept", 1, shown("INV-2026-118 for Atelier Nord"))
      assertEquals("$field gone, the source kept", 1, shown("Made by Shop helper · Mon 09:04"))
    }
    // No preview: the picture's words go; no note: its line goes.
    draw(JsonObject(invoice - "preview"))
    assertEquals(0, count(ITEM_PICTURE))
    assertEquals(0, shown("first page of the PDF"))
    assertEquals(1, count(ITEM_HEADLINE))
    val state = invoice["state"]!!.jsonObject
    draw(JsonObject(invoice + ("state" to JsonObject(state - "note"))))
    assertEquals(0, shown("Sent to their accounts address"))
    // Only a title and a state: today's card, its source last.
    draw(JsonObject(invoice.filterKeys { it in setOf("schema", "id", "kind", "kind_label", "icon", "taf", "title", "state", "source") }))
    for (tag in listOf(ITEM_HEADLINE, ITEM_STEPS_BAR, ITEM_FACTS, ITEM_LINK)) assertEquals(tag, 0, count(tag))
    assertEquals(1, count(ITEM_CARD))
  }

  companion object {
    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun themes(): List<Array<String>> = listOf(arrayOf("light"), arrayOf("dark"))
  }
}
