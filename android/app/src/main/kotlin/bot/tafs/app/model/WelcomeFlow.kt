package bot.tafs.app.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * The first screens, as the shared flow has them (contracts/flows/welcome.json, bundled with the app): which pages, in what
 * order, with which words by key. The app writes no page's words or order of its own; it only draws them.
 */
@Serializable
data class WelcomeFlow(val pages: Pages) {
  @Serializable
  data class Pages(val order: List<Page> = emptyList())

  /** One page: `when` says at which moment it shows; `title`, `body` and the buttons' `words` are keys of app/strings. */
  @Serializable
  data class Page(
    val id: String,
    @SerialName("when") val shows: String,
    val picture: String? = null,
    val title: String? = null,
    val body: List<String> = emptyList(),
    val chat: List<Line> = emptyList(),
    val back: String? = null,
    val leave: Button? = null,
    val go: Button? = null,
    val other: Button? = null,
  )

  /** A line of the example chat: `person` or `coach`. */
  @Serializable
  data class Line(val from: String, val words: String)

  /** A button: its words by key, and where it goes (a page's id, or `coach`, `approve`, `back`). */
  @Serializable
  data class Button(val words: String? = null, val to: String, val read: String? = null)

  /** The pages right after a sign-in, in the flow's order. */
  val signedIn: List<Page> get() = pages.order.filter { it.shows == SIGNED_IN }

  companion object {
    const val SIGNED_IN = "signed_in"
    private val json = Json { ignoreUnknownKeys = true }

    /** The flow, or null when its file can't be read: then no app-made page stands in for it. */
    fun parse(text: String): WelcomeFlow? = runCatching { json.decodeFromString(serializer(), text) }.getOrNull()

    /** The flow as this app carries it, from the shared contracts bundled with it. */
    fun read(context: android.content.Context): WelcomeFlow? =
      runCatching { context.assets.open(ASSET).bufferedReader().use { it.readText() } }.getOrNull()?.let(::parse)

    const val ASSET = "welcome.json"
  }
}

/**
 * The words of the first screens, by their key in app/strings. One table, so a page that names a key the app can't say is
 * found by its test before anybody meets it: [say] answers null for such a key, and the page isn't drawn.
 */
object FlowWords {
  private val table: Map<String, () -> String> = mapOf(
    "welcome.taf_title" to { Words.Welcome.tafTitle },
    "welcome.taf_body" to { Words.Welcome.tafBody },
    "welcome.taf_example" to { Words.Welcome.tafExample },
    "welcome.coach_title" to { Words.Welcome.coachTitle },
    "welcome.coach_body" to { Words.Welcome.coachBody },
    "welcome.coach_split" to { Words.Welcome.coachSplit },
    "welcome.example_ask" to { Words.Welcome.exampleAsk },
    "welcome.example_coach" to { Words.Welcome.exampleCoach },
    "welcome.example_answer" to { Words.Welcome.exampleAnswer },
    "welcome.talk_to_coach" to { Words.Welcome.talkToCoach },
    "onboarding.skip" to { Words.Onboarding.skip },
    "common.next" to { Words.Common.next },
  )

  /** The keys this app can say. */
  val keys: Set<String> get() = table.keys

  fun say(key: String): String? = table[key]?.invoke()

  /** Every key a page names: its title, body, example chat and buttons. */
  fun keysOf(page: WelcomeFlow.Page): List<String> =
    listOfNotNull(page.title) + page.body + page.chat.map { it.words } + listOfNotNull(page.leave?.words, page.go?.words, page.other?.words)

  /** Whether every word of the page can be said: a page with one the app lacks isn't drawn. */
  fun canSay(page: WelcomeFlow.Page): Boolean = keysOf(page).all { it in table }
}
