package bot.tafs.app

import bot.tafs.app.kiff.HttpResponse
import bot.tafs.app.model.Res
import bot.tafs.app.model.ServedOverlay
import bot.tafs.app.model.ServedSource
import bot.tafs.app.model.ServedWordsStore
import java.io.File
import java.nio.file.Files
import java.util.Locale
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * tafs cloud's served words over this build's own lines (docs/android-app.md, "Served words"): which lines a pack may change, how a
 * served line becomes a resource's text and back, and the phone's copy with its `ETag`.
 */
class ServedOverlayTest {
  private val build = ServedOverlay.Build(
    values = mapOf("taf.greet" to listOf("name", "name|possessive"), "taf.count" to listOf("count")),
    held = setOf("approval.sign"),
    plain = setOf("taf.greet", "taf.title", "approval.sign"),
  )

  /**
   * This build's own resources, by key: what [ServedOverlay.lines] checks a served line against. `words.language` and
   * `app.name` have resources too (as the lines' language and the app's name do), but no key of app/strings names them.
   */
  private val resources = mapOf(
    "taf.greet" to "Hello %1\$s, %2\$s chat: 100%% yours",
    "taf.title" to "Your tafs",
    "approval.sign" to "Approve once",
    "words.language" to "en",
    "app.name" to "tafs",
  )

  private fun pack(vararg lines: Pair<String, Any>, lang: String = "en") = ServedOverlay.Pack(
    lang, "v1",
    JsonObject(lines.associate { (k, v) -> k to if (v is String) JsonPrimitive(v) else Json.parseToJsonElement(v.toString()) }),
  )

  @Test fun aLineIsReadBackAsAppStringsWritesItAndWrittenAsItsResource() {
    val values = build.values["taf.greet"]
    val written = ServedOverlay.asWritten(resources.getValue("taf.greet"), values)
    assertEquals("Hello {name}, {name|possessive} chat: 100% yours", written)
    assertEquals(resources["taf.greet"], ServedOverlay.asResource(written!!, values))
    // A plain line with no values is its own text both ways: a % in it isn't doubled, since it isn't formatted.
    assertEquals("50% off", ServedOverlay.asWritten("50% off", null))
    assertEquals("50% off", ServedOverlay.asResource("50% off", null))
    // A placeholder the line doesn't carry, or a position past its values, is no line at all.
    assertNull(ServedOverlay.asResource("Hi {who}", values))
    assertNull(ServedOverlay.asWritten("Hi %3\$s", values))
  }

  @Test fun aServedLineStandsOnlyForAPlainLineTheBuildHasAndDoesntHold() {
    val shown = ServedOverlay.lines(
      pack(
        "taf.greet" to "Hi {name}, {name|possessive} chat: all 100% yours",
        "taf.title" to "Your tafs",
        "approval.sign" to "Approve it",
        "taf.count" to """{"one": "{count} taf", "other": "{count} tafs"}""",
        "words.language" to "de",
        "app.name" to "Other",
      ),
      build,
    ) { resources[it] }
    // Changed and allowed: the greeting, written as its resource. Unchanged: nothing to lay over.
    assertEquals(mapOf("taf.greet" to "Hi %1\$s, %2\$s chat: all 100%% yours"), shown)
  }

  @Test fun aServedLineTheBuildsLineDoesntAllowKeepsTheBuilds() {
    val refused = listOf(
      "Hi {name}" to "a placeholder dropped",
      "Hi {name}, {name|possessive} chat, {extra}" to "a placeholder added",
      "Hi {name}, {name|possessive} chat: see https://example.com" to "an address added",
      "Hi {name}, {name|possessive} chat: <b>yours</b>" to "markup added",
      "Hi {name}, {name|possessive} chat:\u200B yours" to "a hidden character added",
      "Hi {name}, {name} chat: yours" to "a modifier dropped",
      "Hi {name}, {name|possessive} chat:\u202E yours" to "a direction character added",
      "" to "nothing to show",
    )
    for ((line, why) in refused) {
      assertTrue(why, ServedOverlay.lines(pack("taf.greet" to line), build) { resources[it] }.isEmpty())
    }
    // A plural form for a plain line, and a key the build has no resource for, keep the build's too.
    assertTrue(ServedOverlay.lines(pack("taf.title" to """{"one": "x", "other": "y"}"""), build) { resources[it] }.isEmpty())
    assertTrue(ServedOverlay.lines(pack("taf.title" to "Tafs"), build) { null }.isEmpty())
  }

  @Test fun onlyAPackForTheLinesLanguageWithAVersionIsRead() {
    val body = """{"lang":"pt-BR","version":"abc","lines":{"taf.title":"Seus tafs"}}"""
    assertEquals("abc", ServedOverlay.Pack.parse(body, "pt-BR")?.version)
    assertEquals("abc", ServedOverlay.Pack.parse(body, "pt-br")?.version)
    assertNull(ServedOverlay.Pack.parse(body, "pt"))
    assertNull(ServedOverlay.Pack.parse("""{"lang":"en","lines":{}}""", "en"))
    assertNull(ServedOverlay.Pack.parse("""{"lang":"en","version":"","lines":{}}""", "en"))
    assertNull(ServedOverlay.Pack.parse("""{"lang":"en","version":"v","lines":[]}""", "en"))
    assertNull(ServedOverlay.Pack.parse("not json", "en"))
  }

  /** A source whose ids are its keys' order, for the overlay's own tests. */
  private class Fixed(private val byId: Map<Int, String>) : Res.Source {
    override fun string(id: Int) = byId.getValue(id)
    override fun plural(id: Int, count: Int) = "plural $id $count"
    override val locale: Locale = Locale.ENGLISH
    override fun list(items: List<String>, language: String) = items.joinToString()
    override fun ordinal(n: Long, language: String) = "$n."
  }

  private val ids = mapOf("taf_greet" to 1, "taf_title" to 2, "approval_sign" to 3)
  private val base = Fixed(mapOf(1 to resources.getValue("taf.greet"), 2 to resources.getValue("taf.title"), 3 to resources.getValue("approval.sign")))

  @Test fun theSourceAnswersAServedLineByItsIdAndEverythingElseFromTheBuild() {
    val source = ServedSource(base) { "en" }
    ServedSource.show("en", mapOf(2 to "Tafs"))
    assertEquals("Tafs", source.string(2))
    assertEquals("Your tafs", source.built(2))
    assertEquals("Approve once", source.string(3))
    assertEquals("plural 9 2", source.plural(9, 2))
    // Another source in the same language (a screen's, a language pick's) shows them too; one in another language doesn't.
    assertEquals("Tafs", ServedSource(base) { "en" }.string(2))
    assertEquals("Your tafs", ServedSource(base) { "de" }.string(2))
    ServedSource.show("en", emptyMap())
    assertEquals("Your tafs", source.string(2))
  }

  private class Fetches(vararg answers: HttpResponse?) {
    private val queue = ArrayDeque(answers.toList())
    val asked = mutableListOf<Pair<String, String?>>()
    suspend fun fetch(lang: String, etag: String?): HttpResponse {
      asked += lang to etag
      return queue.removeFirst() ?: throw java.io.IOException("no network")
    }
  }

  /** A store for [lang] over [base]; each test starts with no served lines. */
  private fun store(dir: File, fetches: Fetches, lang: String = "en", buildId: String = "186") = ServedWordsStore(
    dir, lang, { build }, buildId, idOf = { ids[it] ?: 0 }, builtText = base::string, fetch = fetches::fetch,
  )

  private fun reading(lang: String = "en"): ServedSource {
    for (each in listOf("en", "de")) ServedSource.show(each, emptyMap())
    return ServedSource(base) { lang }
  }

  private fun ok(body: String, etag: String = "\"e1\"") = HttpResponse(200, body.toByteArray(), mapOf("ETag" to etag))

  @Test fun aNewPackIsKeptWithItsEtagAndShownOnlyFromTheNextScreen() = runBlocking {
    val dir = Files.createTempDirectory("words").toFile()
    val source = reading()
    val fetches = Fetches(
      ok("""{"lang":"en","version":"e1","lines":{"taf.title":"All your tafs"}}"""),
      HttpResponse(304, ByteArray(0)),
    )
    val words = store(dir, fetches)
    assertTrue(words.refresh())
    // Kept, not shown: the screen on show keeps its words.
    assertEquals("Your tafs", source.string(2))
    words.showKept()
    assertEquals("Your tafs", source.string(2))
    ServedSource.apply("en")
    assertEquals("All your tafs", source.string(2))
    assertFalse(words.refresh())
    assertEquals(listOf("en" to null, "en" to "\"e1\""), fetches.asked)
    assertEquals("All your tafs", source.string(2))

    // The next start shows the phone's copy before anything is asked.
    val again = reading()
    store(dir, Fetches()).showKept()
    ServedSource.apply("en")
    assertEquals("All your tafs", again.string(2))
    // Another language never shows this one's copy: it has none of its own here.
    val german = reading("de")
    store(dir, Fetches(), lang = "de").showKept()
    ServedSource.apply("de")
    assertEquals("Your tafs", german.string(2))
  }

  @Test fun tafsCloudIsAskedAtMostOnceAnHourAnsweredOrNot() = runBlocking {
    val words = store(Files.createTempDirectory("words").toFile(), Fetches(null))
    val hour = ServedWordsStore.ASK_EVERY_MS
    assertTrue(words.due(1_000))
    assertFalse(words.refresh(now = 1_000))
    assertFalse(words.due(1_000 + hour - 1))
    assertTrue(words.due(1_000 + hour))
    // A clock set back counts as due, never as a wait that doesn't end.
    assertTrue(words.due(500))
  }

  @Test fun aFailureOrAPackThatIsntThisLanguagesKeepsWhatThePhoneHas() = runBlocking {
    val dir = Files.createTempDirectory("words").toFile()
    val source = reading()
    val words = store(
      dir,
      Fetches(
        ok("""{"lang":"en","version":"e1","lines":{"taf.title":"All your tafs"}}"""),
        null,
        HttpResponse(503, """{"error":"words_unavailable"}""".toByteArray()),
        ok("""{"lang":"de","version":"e2","lines":{"taf.title":"Deine tafs"}}""", "\"e2\""),
        ok("""{"lang":"en","version":"e3","lines":"""),
      ),
    )
    assertTrue(words.refresh())
    repeat(4) { assertFalse(words.refresh()) }
    words.showKept()
    ServedSource.apply("en")
    assertEquals("All your tafs", source.string(2))
    val kept = reading()
    store(dir, Fetches()).showKept()
    ServedSource.apply("en")
    assertEquals("All your tafs", kept.string(2))
    assertEquals("\"e1\"", File(dir, "served-words-en.json.etag").readText())
  }

  @Test fun aHeldKeyIsNeverShownFromAPackEvenOneThePhoneKept() = runBlocking {
    val dir = Files.createTempDirectory("words").toFile()
    val source = reading()
    val words = store(dir, Fetches(ok("""{"lang":"en","version":"e1","lines":{"approval.sign":"Approve it all"}}""")))
    assertTrue(words.refresh())
    words.showKept()
    ServedSource.apply("en")
    assertEquals("Approve once", source.string(3))
    assertEquals("en" to 0, ServedSource.serving)
  }

  @Test fun aColdStartShowsTheLinesThisBuildCheckedBeforeAnyScreenAndNeverAnotherBuilds() = runBlocking {
    val dir = Files.createTempDirectory("words").toFile()
    reading()
    store(dir, Fetches(ok("""{"lang":"en","version":"e1","lines":{"taf.title":"All your tafs","approval.sign":"Approve it all"}}""")))
      .opened(now = 1_000)
    // A new process: the quick read gives only what passed this build's checks, the held line left out.
    val cold = reading()
    assertEquals(mapOf(2 to "All your tafs"), store(dir, Fetches()).quick())
    ServedSource.show("en", store(dir, Fetches()).quick())
    assertEquals("All your tafs", cold.string(2))
    assertEquals("Approve once", cold.string(3))
    // Another build, or another language, takes none of them: its own checks run on the pack first.
    assertEquals(emptyMap<Int, String>(), store(dir, Fetches(), buildId = "187").quick())
    assertEquals(emptyMap<Int, String>(), store(dir, Fetches(), lang = "de").quick())
  }

  @Test fun aLateResultForALanguageLeftBehindNeverTakesTheNewOnesPlace() {
    val german = reading("de")
    ServedSource.prepare("de", mapOf(2 to "Deine tafs"))
    ServedSource.prepare("en", mapOf(2 to "All your tafs"))
    ServedSource.apply("de")
    assertEquals("Deine tafs", german.string(2))
  }

  @Test fun anUnchangedPackIsntCheckedAgainAndTwoOpensAtOnceAskOnce() = runBlocking {
    val dir = Files.createTempDirectory("words").toFile()
    reading()
    var checked = 0
    val fetches = Fetches(ok("""{"lang":"en","version":"e1","lines":{"taf.title":"All your tafs"}}"""))
    val words = ServedWordsStore(
      dir, "en", { checked++; build }, "186", idOf = { ids[it] ?: 0 }, builtText = base::string, fetch = fetches::fetch,
    )
    kotlinx.coroutines.coroutineScope {
      repeat(2) { launch(kotlinx.coroutines.Dispatchers.Default) { words.opened(now = 1_000) } }
    }
    assertEquals(1, fetches.asked.size)
    assertEquals(1, checked)
    words.opened(now = 2_000)
    assertEquals(1, checked)
    assertEquals(listOf("served-words-en.json", "served-words-en.json.etag", "served-words-en.lines.json"), dir.list()!!.sorted())
  }

  // This build's own table, against its own resources and app/strings: every plain key names a string resource, and each
  // language's resource reads back as that language's app/strings line and is written again exactly as its resource.

  private val table: ServedOverlay.Build by lazy { ServedOverlay.Build.parse(File("src/main/res/raw/words_values.json").readText()) }

  private fun appStrings(lang: String): Map<String, String> =
    File("../../app/strings/$lang").listFiles { f -> f.extension == "json" }.orEmpty().flatMap { file ->
      Json.parseToJsonElement(file.readText()).jsonObject.entries.mapNotNull { (k, v) -> (v as? JsonPrimitive)?.let { k to it.content } }
    }.toMap()

  private fun folder(lang: String): String = when {
    lang == "en" -> "values"
    lang.split("-").drop(1).any { it.length == 4 } -> "values-b+" + lang.replace("-", "+")
    "-" in lang -> "values-${lang.substringBefore("-")}-r${lang.substringAfter("-")}"
    else -> "values-$lang"
  }

  @Test fun everyPlainKeyIsAStringResourceAndNoneIsTheLanguagesOwn() {
    val english = XmlWords("values")
    assertTrue("the table wasn't read", table.plain.size > 2_000)
    val missing = table.plain.filter { english.stringNamed(ServedOverlay.resourceName(it)) == null }
    assertTrue("plain keys with no string resource: ${missing.take(5)}", missing.isEmpty())
    assertFalse("words.language" in table.plain)
    assertTrue(table.held.isNotEmpty() && table.held.all { it in table.plain || english.pluralNames.contains(ServedOverlay.resourceName(it)) })
  }

  @Test fun everyShippedLanguagesLinesGoBothWaysExactly() {
    val shipped = Json.parseToJsonElement(File("../../app/strings/languages.json").readText()).jsonObject["shipped"]!!
      .let { it as kotlinx.serialization.json.JsonArray }.map { (it as JsonPrimitive).content }
    assertTrue(shipped.size > 10)
    var checked = 0
    for (lang in shipped) {
      val xml = XmlWords(folder(lang))
      val lines = appStrings(lang)
      for (key in table.plain) {
        val line = lines[key] ?: continue
        val resource = xml.stringNamed(ServedOverlay.resourceName(key)) ?: continue
        val values = table.values[key]
        assertEquals("$lang $key read back", line, ServedOverlay.asWritten(resource, values))
        assertEquals("$lang $key written", resource, ServedOverlay.asResource(line, values))
        checked++
      }
    }
    assertTrue("only $checked lines checked", checked > 50_000)
  }
}
