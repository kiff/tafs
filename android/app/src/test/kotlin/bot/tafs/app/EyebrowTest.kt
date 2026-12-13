package bot.tafs.app

import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import bot.tafs.app.design.eyebrowCase
import bot.tafs.app.design.eyebrowStyle
import bot.tafs.app.design.ideographic
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A section's small heading in Korean, Japanese or Chinese keeps its words together: plain face, no tracking (as on iOS). Its
 * capitals follow the app's language: the dotted İ in Turkish and Azerbaijani, and Georgian as written.
 */
class EyebrowTest {
  @Test fun koreanJapaneseAndChineseAreIdeographicLatinIsnt() {
    for (t in listOf("내 TAFS", "기억하는 것", "確認が必要", "ひらがな", "需要你")) assertTrue(t, ideographic(t))
    for (t in listOf("YOUR TAFS", "Needs you", "À VOUS", "Ваши")) assertFalse(t, ideographic(t))
  }

  @Test fun scriptsWhoseLettersJoinOrStackArePlainToo() {
    // One heading per script, in the app's own words: Hindi and Nepali (Devanagari), Bengali, Thai, Lao and Khmer.
    for (t in listOf("आपके टैफ़्स", "तपाईंका ट्याफहरू", "আপনার ট্যাফ", "แท็ฟของคุณ", "ແທັບຂອງທ່ານ", "តាហ្វរបស់អ្នក")) assertTrue(t, ideographic(t))
    assertEquals(setOf("ar", "ur", "hi", "bn", "ne", "th", "lo", "km"), bot.tafs.app.design.JOINED_SCRIPTS)
  }

  @Test fun anIdeographicHeadingIsPlainAndUntrackedALatinOneStaysMonospacedAndTracked() {
    val ko = eyebrowStyle("확인 필요")
    assertEquals(null, ko.fontFamily)
    assertEquals(TextUnit.Unspecified, ko.letterSpacing)
    val en = eyebrowStyle("Needs you")
    assertEquals(FontFamily.Monospace, en.fontFamily)
    assertEquals(0.7.sp, en.letterSpacing)
  }

  @Test fun theCapitalsFollowTheLanguage() {
    val az = java.util.Locale.forLanguageTag("az")
    val tr = java.util.Locale.forLanguageTag("tr")
    assertEquals("KİM SAXLAYIR", eyebrowCase("kim saxlayır", az))
    assertEquals("İSTİFADƏ", eyebrowCase("istifadə", az))
    assertEquals("KİMİN", eyebrowCase("kimin", tr))
    assertEquals("KIM", eyebrowCase("kim", java.util.Locale.ENGLISH))
    assertEquals("À VOUS", eyebrowCase("à vous", java.util.Locale.FRENCH))
    // Georgian isn't set in Mtavruli: its eyebrow stays as written.
    assertEquals("შენი ტაფები", eyebrowCase("შენი ტაფები", java.util.Locale.forLanguageTag("ka")))
    assertEquals("KIM", eyebrowCase("kim", null))
  }
}
