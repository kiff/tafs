package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffError
import bot.tafs.app.kiff.ProfileWords
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * KIFF's words for a connection in the app's language (`POST /v1/profiles/words?v=2&lang=`): asked in the app's language, drawn
 * as KIFF wrote them, and signed with the language the words themselves carry (`words_lang`), never the one asked for. English
 * is asked and signed with none. The fixture is KIFF's own French golden for Stripe refunds.
 */
class ProfileWordsLangTest {
  private val transport = FakeTransport()
  private val kiff = KiffClient(transport, token = "tok")
  private val words = "POST /v1/profiles/words"
  private fun resource(name: String) = javaClass.classLoader!!.getResource("profile/$name.json")!!.readText()
  private val profile: JsonObject = KiffClient.json.parseToJsonElement(resource("stripe-refunds")).jsonObject
  private val french = resource("lang/fr/stripe-refunds.v2.expected")
  private val english = resource("stripe-refunds.expected")

  @Test fun frenchWordsAreAskedInFrenchDrawnAsKiffWroteThemAndSignedAsFrench() = runTest {
    transport.answer(words, 200, french)
    val w = kiff.profileWords(profile, "fr")
    assertEquals("https://api.kiff.dev/v1/profiles/words?v=2&lang=fr", transport.requestsTo(words).single().url)
    val golden = KiffClient.json.parseToJsonElement(french).jsonObject
    assertEquals("fr", w.lang)
    assertEquals("Look up a payment : lit depuis Stripe, ne modifie rien.", w.lines.first().text)
    val signed = w.approval()
    assertEquals(golden["profile_sha256"], signed["profile_sha256"])
    assertEquals(golden["words_sha256"], signed["words_sha256"])
    assertEquals(JsonPrimitive("fr"), signed["words_lang"])
  }

  @Test fun englishIsAskedWithNoLanguageAndSignsNone() = runTest {
    transport.answer(words, 200, english)
    val w = kiff.profileWords(profile, "en")
    assertEquals("https://api.kiff.dev/v1/profiles/words?v=2", transport.requestsTo(words).single().url)
    assertNull(w.lang)
    assertEquals(setOf("profile_sha256", "words_sha256"), w.approval().keys)
  }

  @Test fun aLanguageKiffHasNoWordsInFallsBackToEnglishDrawnAndSignedAsEnglish() = runTest {
    transport.answer(words, 400, """{"error":"invalid_request","detail":"KIFF has no Card words in lang \"pt-PT\""}""")
    transport.answer(words, 400, """{"error":"invalid_request","detail":"KIFF has no Card words in lang \"pt\""}""")
    transport.answer(words, 200, english)
    val w = kiff.profileWords(profile, "pt-PT")
    assertEquals(
      listOf("?v=2&lang=pt-PT", "?v=2&lang=pt", "?v=2"),
      transport.requestsTo(words).map { it.url.removePrefix("https://api.kiff.dev/v1/profiles/words") },
    )
    assertNull("English words never carry a language", w.lang)
    assertFalse(w.approval().containsKey("words_lang"))
  }

  @Test fun theLanguageSignedIsTheAnswersNeverTheOneAsked() = runTest {
    // Asked in German, answered in French: what's drawn is French, so French is what's signed.
    transport.answer(words, 200, french)
    assertEquals(JsonPrimitive("fr"), kiff.profileWords(profile, "de").approval()["words_lang"])
    transport.reset()
    // Asked in French, answered in English (a KIFF from before languages): English, signed with none.
    transport.answer(words, 200, english)
    assertFalse(kiff.profileWords(profile, "fr").approval().containsKey("words_lang"))
  }

  @Test fun anotherRefusalIsNotTakenForAMissingLanguage() = runTest {
    transport.answer(words, 503, """{"error":"unavailable"}""")
    val e = runCatching { kiff.profileWords(profile, "fr") }.exceptionOrNull()
    assertTrue("$e", e is KiffError.Server && e.status == 503)
    assertEquals("nothing asked again in English", 1, transport.requestsTo(words).size)
  }

  @Test fun aLanguageThatIsntAPlainTagIsRefused() {
    val golden = KiffClient.json.parseToJsonElement(french).jsonObject
    fun answer(lang: kotlinx.serialization.json.JsonElement): JsonObject {
      val w = JsonObject(golden.getValue("words").jsonObject + ("lang" to lang))
      return JsonObject(golden + ("words" to w) + ("words_sha256" to JsonPrimitive(ProfileWords.digest(w))))
    }
    for (bad in listOf(JsonPrimitive(""), JsonPrimitive(1), JsonPrimitive("fr\"x"), JsonPrimitive("fr\u00e9"), JsonPrimitive("FR"), JsonObject(emptyMap()))) {
      assertTrue("$bad", runCatching { ProfileWords.checked(profile, answer(bad)) }.exceptionOrNull() is ProfileWords.Mismatch)
    }
  }
}
