package bot.tafs.app

import bot.tafs.app.kiff.AIConsent
import bot.tafs.app.kiff.AIConsentWords
import bot.tafs.app.kiff.CaseAction
import bot.tafs.app.kiff.DoorCases
import bot.tafs.app.kiff.DoorSettingText
import bot.tafs.app.kiff.KiffMapping
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Words that show nothing once drawn (blank, or only characters that draw nothing: table B, B2g/B2h) are no words, at every gate
 * that lets the owner sign, allow or turn something on under served words: no button is drawn and nothing is signed under them.
 * Such a character inside a word is drawn as sent. Fails when a gate counts them as text again (plant: `KiffMapping.shows`
 * without `isInvisible`).
 */
class HasWordsTest {
  private val nothing = listOf("", "  ", "​", "⁠﻿ ­‎", "⁪᠎", String(Character.toChars(0xE0041)))

  @Test fun wordsOfOnlyCharactersThatDrawNothingShowNothing() {
    nothing.forEach { assertFalse(it, KiffMapping.shows(it)) }
    assertTrue(KiffMapping.shows("Send"))
    assertTrue(KiffMapping.shows("Se​nd"))
  }

  /** Row 6: a case's action is drawn only with a label that shows, and a signed one only under a prompt that shows. */
  @Test fun aCaseActionIsNeverDrawnOrSignedUnderWordsThatShowNothing() {
    for (blank in nothing) {
      assertEquals(blank, emptyList<CaseAction>(), DoorCases.drawn(listOf(CaseAction("send", blank, signed = true, prompt = "Send this reply"))))
      val view = bot.tafs.app.kiff.CaseView(id = "c1", door = "d1", from = "ana@example.com", status = "open", at = "2026-12-19T10:00:00Z",
        actions = listOf(CaseAction("send", "Send", signed = true, prompt = blank), CaseAction("close", "Close")))
      assertEquals(blank, listOf("close"), DoorCases.drawn(view).map { it.id })
    }
    assertEquals(1, DoorCases.drawn(listOf(CaseAction("send", "Send", signed = true, prompt = "Send this reply"))).size)
  }

  /** Row 7: a door's setting is drawn as a switch only when its name, its line and its on-prompt all show. */
  @Test fun aDoorSettingWithWordsThatShowNothingIsNoSwitch() {
    val whole = DoorSettingText("Answer strangers", "Replies to anyone who writes", "Turn on answering strangers")
    assertTrue(whole.whole)
    for (blank in nothing) {
      assertFalse(blank, whole.copy(title = blank).whole)
      assertFalse(blank, whole.copy(line = blank).whole)
      assertFalse(blank, whole.copy(onPrompt = blank).whole)
    }
  }

  /** Row 8: the AI consent's Allow is drawn only when its title, a line, Allow and Not now all show. */
  @Test fun anAIConsentWithWordsThatShowNothingIsNeverDrawn() {
    val words = AIConsentWords("AI in tafs", listOf("Coach uses AI to set up your tafs"), "Allow", "Not now")
    assertTrue(AIConsent(words = words).drawable)
    for (blank in nothing) {
      assertFalse(blank, AIConsent(words = words.copy(title = blank)).drawable)
      assertFalse(blank, AIConsent(words = words.copy(lines = listOf(blank))).drawable)
      assertFalse(blank, AIConsent(words = words.copy(allow = blank)).drawable)
      assertFalse(blank, AIConsent(words = words.copy(notNow = blank)).drawable)
    }
  }
}
