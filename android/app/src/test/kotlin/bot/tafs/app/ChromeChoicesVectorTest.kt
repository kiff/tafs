package bot.tafs.app

import bot.tafs.app.kiff.ChromeChoiceEntry
import bot.tafs.app.kiff.ChromeChoiceList
import bot.tafs.app.kiff.ChromeChoices
import bot.tafs.app.kiff.KiffClient
import java.io.File
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The phone reads a paired Chrome's choices, and asks for the fingerprint, as tafs cloud's own tests do: against the same bytes
 * (vectors/chrome-choices.json, docs/chrome.md "Its choices").
 */
class ChromeChoicesVectorTest {
  private val vector: JsonObject = KiffClient.json.parseToJsonElement(File("../../vectors/chrome-choices.json").readText()).jsonObject
  private val list: ChromeChoiceList = KiffClient.json.decodeFromJsonElement(ChromeChoiceList.serializer(), vector.getValue("get"))
  private fun entry(id: String): ChromeChoiceEntry = list.chromes.single { it.chromeId == id }

  @Test fun theGetIsReadAsTafsCloudAnswersIt() {
    assertEquals(listOf("chr_work0001", "chr_home0002", "chr_new00003"), list.chromes.map { it.chromeId })
    val home = entry("chr_home0002")
    assertTrue(home.answered)
    assertEquals(ChromeChoices(refuseCookies = true, goOnAfterYou = false), home.choices)
    assertEquals("2026-12-08T16:05:00.000Z", home.changedAt)
    val laptop = entry("chr_new00003")
    assertFalse("no yes to the current words", laptop.answered)
    assertNull(laptop.answeredAt)
    assertNull("no record: after is null", laptop.changedAt)
  }

  /**
   * For every change the vector sends with the session alone or with the approval key, the phone asks for the fingerprint exactly
   * where tafs cloud wants it: a widening (200 signed, or 403 `fingerprint_needed` unsigned) takes it, a narrowing doesn't.
   */
  @Test fun theFingerprintIsAskedExactlyWhereTafsCloudWantsIt() {
    var checked = 0
    for (case in vector.getValue("put").jsonArray.map { it.jsonObject }) {
      val body = case.getValue("body").jsonObject
      val status = case.getValue("status").jsonPrimitive.int
      val code = case["code"]?.jsonPrimitive?.content
      val signed = case.getValue("signed").jsonPrimitive.boolean
      // Refusals for other reasons (a stale `after`, a malformed body, other words) say nothing about the fingerprint.
      val wants = when {
        status == 200 -> signed
        status == 403 && code == "fingerprint_needed" -> true
        else -> continue
      }
      // A 200 unsigned is a narrowing; a 200 signed may also be sent unsigned only if it narrows, which the vector doesn't do.
      val next = KiffClient.json.decodeFromJsonElement(ChromeChoices.serializer(), body.getValue("choices"))
      val now = entry(case.getValue("chrome_id").jsonPrimitive.content)
      assertEquals(case.getValue("case").jsonPrimitive.content, wants, now.needsSignature(next))
      checked += 1
    }
    assertTrue("the vector's widening and narrowing cases were all read", checked >= 5)
  }

  @Test fun theBodyCarriesTheChoicesTheWordsVersionAndAfter() {
    val cloud = bot.tafs.app.kiff.TafsCloud(FakeTransport(), token = "at_1")
    val body = KiffClient.json.parseToJsonElement(String(cloud.chromeChoicesBody(ChromeChoices(refuseCookies = true), "1", null))).jsonObject
    assertEquals(setOf("choices", "version", "after"), body.keys)
    assertEquals(JsonNull, body["after"])
    assertEquals(true, body.getValue("choices").jsonObject.getValue("refuse_cookies").jsonPrimitive.boolean)
    assertEquals(false, body.getValue("choices").jsonObject.getValue("go_on_after_you").jsonPrimitive.boolean)
    val after = KiffClient.json.parseToJsonElement(String(cloud.chromeChoicesBody(ChromeChoices(), "1", "2026-12-08T16:05:00.000Z"))).jsonObject
    assertEquals("2026-12-08T16:05:00.000Z", after.getValue("after").jsonPrimitive.content)
  }
}
