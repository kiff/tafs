package bot.tafs.app

import bot.tafs.app.model.Res
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

/**
 * A line in a right-to-left language sets each text value apart (FSI … PDI), so "Rae" or "€150.00" inside an Arabic or Hebrew
 * sentence keeps its own direction without turning the sentence, as iOS's #1557. Left to right, values are exactly as passed,
 * so no line in today's eight languages changes. What's copied carries no direction character.
 */
class IsolatedValuesTest {
  @Test fun rightToLeftLinesIsolateTheirValues() {
    for (language in listOf("ar", "he", "iw", "fa", "ur")) {
      assertArrayEquals(language, arrayOf<Any?>("\u2068Rae\u2069", "\u2068€150.00\u2069", 3), Res.isolated(arrayOf<Any?>("Rae", "€150.00", 3), language))
    }
  }

  @Test fun leftToRightLinesAreUnchanged() {
    for (language in listOf("en", "de", "fr", "es", "it", "pt", "nl", "pl", "ja", "ko")) {
      val args = arrayOf<Any?>("Rae", "€150.00", 3)
      assertArrayEquals(language, args, Res.isolated(args, language))
      assertFalse(Res.rightToLeft(language))
    }
    assertTrue(Res.rightToLeft("ar-SA"))
  }

  /** A value's own direction characters are taken out inside the isolate, so none can close it early, whoever calls. */
  @Test fun aValueCantCloseItsIsolate() =
    assertArrayEquals(arrayOf<Any?>("\u2068AcmeLTD ok\u2069"), Res.isolated(arrayOf("Acme\u202ELTD \u2069ok\u2066"), "ar"))

  /**
   * Each language the app ships reads in CLDR's direction for it: right to left exactly where most of its lines' letters are
   * right-to-left ones (bidi class R or AL), so a language added in either direction is drawn the way its own words run.
   */
  @Test fun eachShippedLanguageReadsInItsWordsDirection() {
    val folders = File("src/main/res").listFiles { f -> f.name.startsWith("values") && File(f, "strings.xml").exists() }!!
    var checked = 0
    for (folder in folders) {
      val strings = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File(folder, "strings.xml")).getElementsByTagName("string")
      val words = (0 until strings.length).map { strings.item(it) }
      val language = words.firstOrNull { it.attributes.getNamedItem("name")?.nodeValue == "words_language" }?.textContent ?: continue
      var letters = 0
      var rightToLeft = 0
      for (line in words) line.textContent.codePoints().filter { Character.isLetter(it) }.forEach {
        letters++
        val d = Character.getDirectionality(it)
        if (d == Character.DIRECTIONALITY_RIGHT_TO_LEFT || d == Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC) rightToLeft++
      }
      assertEquals("${folder.name} ($language)", rightToLeft * 2 > letters, Res.rightToLeft(language))
      checked++
    }
    assertTrue("only $checked languages found", checked >= 40)
  }

  @Test fun whatsCopiedCarriesNone() =
    assertEquals("Rae paid DE89 3704", Res.withoutDirection("\u2068Rae\u2069 paid \u2066DE89 3704\u2069\u200F"))
}
