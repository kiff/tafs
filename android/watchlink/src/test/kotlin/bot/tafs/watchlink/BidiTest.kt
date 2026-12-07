package bot.tafs.watchlink

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The right-to-left rule both apps fill their lines through (the phone's `Res`, the watch's `Res`). */
class BidiTest {
  @Test fun rightToLeftLanguagesSetEachTextValueApart() {
    for (language in listOf("ar", "ar-SA", "he", "iw", "fa", "ur")) {
      assertTrue(language, Bidi.rightToLeft(language))
      assertArrayEquals(language, arrayOf<Any?>("\u2068Rae\u2069", "\u2068€150.00\u2069", 3), Bidi.isolated(arrayOf<Any?>("Rae", "€150.00", 3), language))
    }
  }

  @Test fun aLanguagesDirectionIsCldrsNotAListOfOurs() {
    // Kashmiri and Sorani were never on the list this replaced; CLDR writes both in Arabic letters.
    for (language in listOf("ar", "ar-SA", "ar_EG", "he", "iw", "fa", "fa-AF", "ur", "yi", "ps", "sd", "ug", "ckb", "ks")) {
      assertTrue(language, Bidi.rightToLeft(language))
    }
    for (language in listOf("en", "fr", "tr", "zh-Hant", "sr-Latn", "pt-BR", "pt_BR", "hi", "pa", "ja", "ka", "hy", "mn", "bn", "th", "xx", "")) {
      assertFalse(language, Bidi.rightToLeft(language))
    }
  }

  @Test fun aTagThatNamesItsScriptReadsAsThatScript() {
    for (language in listOf("ms-Arab", "ku-Arab", "ha-Arab", "az-Arab", "pa-Arab", "dv-Thaa", "syr-Syrc", "nqo-Nkoo", "ff-Adlm")) {
      assertTrue(language, Bidi.rightToLeft(language))
    }
    // Sindhi and Kashmiri in Devanagari read left to right, though their Arabic-letter forms don't.
    for (language in listOf("sd-Deva", "ks-Deva", "sr-Cyrl", "uz-Latn")) {
      assertFalse(language, Bidi.rightToLeft(language))
    }
  }

  @Test fun leftToRightValuesAreAsPassed() {
    for (language in listOf("en", "de", "ja", "et", "lt", "lv", "cs", "pt-BR")) {
      val args = arrayOf<Any?>("Rae", "€150.00", 3)
      assertFalse(language, Bidi.rightToLeft(language))
      assertArrayEquals(language, args, Bidi.isolated(args, language))
    }
  }

  @Test fun aValueCantCloseItsIsolate() =
    assertArrayEquals(arrayOf<Any?>("\u2068AcmeLTD ok\u2069"), Bidi.isolated(arrayOf("Acme\u202ELTD \u2069ok\u2066"), "ar"))

  @Test fun withoutDirectionTakesOutOnlyDirectionCharacters() =
    assertEquals("Rae paid DE89 3704 \u0645", Bidi.withoutDirection("\u2068Rae\u2069 paid \u2066DE89 3704\u2069\u200F \u061C\u0645"))
}
