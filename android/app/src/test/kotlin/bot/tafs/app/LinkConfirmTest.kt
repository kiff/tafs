package bot.tafs.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.ChatLinks
import bot.tafs.app.design.Punycode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.LinkAsk
import bot.tafs.app.views.LinkConfirm
import bot.tafs.app.views.LocalAskLink
import bot.tafs.app.views.LocalTafAnswers
import bot.tafs.app.views.PageTurnText
import bot.tafs.app.views.linkAsk
import bot.tafs.app.views.linkConfirmBody
import bot.tafs.app.views.linkOpens
import bot.tafs.app.views.linkQuestion
import bot.tafs.app.views.linkQuestionBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * A link in an answer asks before it opens where docs/chat.md ("The confirm") says: always in a taf's answer, in Coach's from a
 * page turn or while it's still arriving. The question names the real site, then the whole address, Open and Cancel, and it stays
 * up when the answer it came from finishes. A link that isn't clean https, has a user in it or goes to tafs' own never opens.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class LinkConfirmTest {
  @get:Rule val compose = createComposeRule()

  private val opened = mutableListOf<String>()
  private var ask: ((String, LinkAsk) -> Unit)? = null
  private var tafAnswers: Boolean? = null
  private var live by mutableStateOf(true)
  private val address = "https://shop.example/a/very/long/path?q=1"

  @Before fun words() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  private fun chat(taf: Boolean = false) {
    compose.setContent {
      TafsTheme {
        CompositionLocalProvider(LocalUriHandler provides object : UriHandler { override fun openUri(uri: String) { opened += uri } }) {
          LinkConfirm(taf = taf) {
            ask = LocalAskLink.current
            tafAnswers = LocalTafAnswers.current
            // A live answer, then the same answer finished and drawn anew as a message.
            if (live) PageTurnText("[the shop]($address)", pageTurn = false, live = true) else PageTurnText("[the shop]($address)", pageTurn = false)
          }
        }
      }
    }
  }

  @Test fun itNamesTheSiteShowsTheWholeAddressAndCancelOpensNothing() {
    chat()
    compose.runOnIdle { ask!!(address, LinkAsk.Live) }
    compose.onNodeWithText(Words.Chat.linkConfirmTitle).assertExists()
    val body = compose.onNodeWithTag("link-confirm-body").fetchSemanticsNode().config.toString()
    assertTrue(body, body.contains(address))
    assertTrue(body, body.contains("\u2066shop.example\u2069"))
    compose.onNodeWithText(Words.Common.cancel).performClick()
    compose.onNodeWithText(Words.Chat.linkConfirmTitle).assertDoesNotExist()
    assertEquals(emptyList<String>(), opened)
  }

  @Test fun itStaysUpWhenTheAnswerFinishesAndOpenOpensItAsWritten() {
    chat()
    compose.runOnIdle { ask!!(address, LinkAsk.Live) }
    compose.onNodeWithText(Words.Chat.linkConfirmTitle).assertExists()
    live = false
    compose.waitForIdle()
    compose.onNodeWithText(Words.Chat.linkConfirmTitle).assertExists()
    compose.onNodeWithText(Words.Chat.linkConfirmOpen).performClick()
    compose.onNodeWithText(Words.Chat.linkConfirmTitle).assertDoesNotExist()
    assertEquals(listOf(address), opened)
  }

  /** A taf's chat tells its answers so; Coach's doesn't. */
  @Test fun aTafsChatMarksItsAnswers() {
    chat(taf = true)
    compose.runOnIdle { assertEquals(true, tafAnswers) }
  }

  /** Open is offered only for clean https: another app's scheme, tel:, sms:, plain http or a user in it gets Cancel alone. */
  @Test fun onlyACleanHttpsAddressCanBeOpened() {
    assertTrue(linkOpens("https://shop.example/a?q=1"))
    assertTrue(linkOpens("HTTPS://shop.example/"))
    // A search address writes its words with %20: that's fine.
    assertTrue(linkOpens("https://www.otto.de/suche/55%20zoll%20fernseher/"))
    for (url in listOf(
      "http://shop.example/", "tel:+15550100", "sms:+15550100", "mailto:a@shop.example", "market://details?id=x",
      "intent://pay#Intent;scheme=bank;end", "bank://pay?to=1", "javascript:alert(1)", "file:///sdcard/x", "content://x/y",
      "data:text/html,x", "https:///nohost", "https://shop.example/\u202Egnp.exe", "https://shop.example/a b", "not a url",
      // A user or password in it: it reads as otto.de and opens evil.example.
      "https://otto.de@evil.example/x", "https://user:pass@shop.example/",
      // Hidden as escapes: an override, a no-break space, a line separator, and bytes that aren't UTF-8.
      "https://shop.example/%E2%80%AEexe", "https://shop.example/a%C2%A0b", "https://shop.example/a%E2%80%A8b", "https://shop.example/%FF",
      // Double-encoded: decoded until nothing changes.
      "https://shop.example/%25E2%2580%25AE",
      // A broken escape.
      "https://shop.example/%G1", "https://shop.example/%+1",
      // A code point a browser drops from a host, as an escape.
      "https://sho%C2%ADp.example/",
    )) assertFalse(url, linkOpens(url))
    chat()
    compose.runOnIdle { ask!!("tel:+15550100", LinkAsk.Blocked) }
    compose.onNodeWithText(Words.Chat.linkBlockedTitle).assertExists()
    compose.onNodeWithText(Words.Chat.linkConfirmOpen).assertDoesNotExist()
    compose.onNodeWithText(Words.Common.cancel).performClick()
    compose.onNodeWithText(Words.Chat.linkBlockedTitle).assertDoesNotExist()
    assertEquals(emptyList<String>(), opened)
  }

  /** A link to tafs' own (its scheme, KIFF's domain, tafs cloud, its stream, planque) never opens; a look-alike isn't tafs'. */
  @Test fun tafsOwnLinksNeverOpen() {
    for (url in listOf(
      "tafs://taf/1", "https://kiff.dev/", "https://planque.kiff.dev/approve/1", "https://cloud.tafs.kiff.dev/v1/x", "https://KIFF.DEV./",
      "https://ghjfunc5ppretjo22bl5izlnya0zrocm.lambda-url.eu-west-1.on.aws/", "https://a.b.kiff.dev/", "https://planque%2Ekiff%2Edev/",
      "https://planque.kiff%252Edev/", "https://\uFF4B\uFF49\uFF46\uFF46.dev/", "https://kiff\u3002dev/", "https://ki\u00ADff.dev/",
    )) {
      assertEquals(url, ChatLinks.Refusal.Own, ChatLinks.refusal(url))
      assertEquals(url, LinkAsk.BlockedSelf, linkAsk(url, pageTurn = false, live = false, taf = true))
    }
    for (url in listOf("https://kiff.dev.evil.example/", "https://notkiff.dev/", "https://kiffdev.example/")) {
      assertNull(url, ChatLinks.refusal(url))
    }
  }

  /** A clean link always asks in a taf's answer; in Coach's only from a page turn or while it's still arriving. */
  @Test fun aTafsLinkAlwaysAsksAndCoachsOnlyFromAPageOrLive() {
    val clean = "https://shop.example/a"
    assertEquals(LinkAsk.Plain, linkAsk(clean, pageTurn = false, live = false, taf = true))
    assertEquals(LinkAsk.Plain, linkAsk(clean, pageTurn = false, live = true, taf = true))
    assertEquals(LinkAsk.Taf, linkAsk(clean, pageTurn = true, live = false, taf = true))
    assertNull(linkAsk(clean, pageTurn = false, live = false, taf = false))
    assertEquals(LinkAsk.PageTurn, linkAsk(clean, pageTurn = true, live = false, taf = false))
    assertEquals(LinkAsk.Live, linkAsk(clean, pageTurn = false, live = true, taf = false))
    for (url in listOf("tel:+15550100", "bank://pay?to=1", "http://shop.example/", "intent://x#Intent;end", "https://shop.example/a b", "https://otto.de@evil.example/")) {
      assertEquals(url, LinkAsk.Blocked, linkAsk(url, pageTurn = false, live = false, taf = false))
      assertEquals(url, LinkAsk.Blocked, linkAsk(url, pageTurn = true, live = true, taf = true))
    }
  }

  /** Each question says what's true of its link, and names the site it really goes to first: after any user part, the registrable part. */
  @Test fun eachQuestionSaysWhereItsLinkCameFromAndWhereItGoes() {
    val iso = { u: String -> "\u2066" + u + "\u2069" }
    assertEquals(Words.Chat.linkBlockedBody(iso("tel:+15550100")), linkQuestionBody(LinkAsk.Blocked, "tel:+15550100"))
    assertEquals(Words.Chat.linkBlockedSelfBody(iso("https://kiff.dev/")), linkQuestionBody(LinkAsk.BlockedSelf, "https://kiff.dev/"))
    assertEquals(Words.Chat.linkConfirmBodyLive(iso(address)), linkQuestionBody(LinkAsk.Live, address))
    assertEquals(Words.Chat.linkConfirmBody(iso(address)), linkQuestionBody(LinkAsk.PageTurn, address))
    assertEquals(Words.Chat.linkConfirmBodyTaf(iso(address)), linkQuestionBody(LinkAsk.Taf, address))
    assertEquals(Words.Chat.linkConfirmBodyPlain(iso(address)), linkQuestionBody(LinkAsk.Plain, address))
    // No host: the line alone.
    assertEquals(linkQuestionBody(LinkAsk.Blocked, "tel:+15550100"), linkQuestion(LinkAsk.Blocked, "tel:+15550100"))
    val sneaky = "https://otto.de@login.evil.example/otto.de/checkout"
    assertTrue(linkQuestion(LinkAsk.Blocked, sneaky).startsWith(iso("evil.example") + "\n\n"))
    assertTrue(linkQuestion(LinkAsk.Plain, "https://www.shop.co.uk/a").startsWith(iso("shop.co.uk") + "\n\n"))
    chat()
    compose.runOnIdle { ask!!("tel:+15550100", LinkAsk.Blocked) }
    compose.onNodeWithText(Words.Chat.linkBlockedTitle).assertExists()
    compose.onNodeWithText(Words.Chat.linkConfirmOpen).assertDoesNotExist()
  }

  /** Whatever asked, the question checks the address again: a link that won't open never gets Open. */
  @Test fun theQuestionChecksTheAddressAgain() {
    chat(taf = true)
    compose.runOnIdle { ask!!("https://otto.de@evil.example/", LinkAsk.Plain) }
    compose.onNodeWithText(Words.Chat.linkBlockedTitle).assertExists()
    compose.onNodeWithText(Words.Chat.linkConfirmOpen).assertDoesNotExist()
  }

  /** In Arabic the address sits in a right-to-left sentence: it's set apart left to right, whole, so what's shown is what opens. */
  @Test fun inArabicTheAddressIsSetApartLeftToRight() {
    RuntimeEnvironment.setQualifiers("ar")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val body = linkConfirmBody("https://shop.example/a/b?q=1&n=20")
    assertTrue(body, body.contains("\u2066https://shop.example/a/b?q=1&n=20\u2069"))
    assertTrue("in the Arabic words", body.any { it in '\u0600'..'\u06FF' })
    // A direction character in the address can't close the isolate early.
    assertFalse(linkConfirmBody("https://a.example/\u2069\u202Ex").contains("\u202E"))
  }

  /** The registrable part of a host, as the question names it. */
  @Test fun registrableDomains() {
    assertEquals("example.com", ChatLinks.registrable("a.b.example.com"))
    assertEquals("shop.co.uk", ChatLinks.registrable("www.shop.co.uk"))
    assertEquals("someone.github.io", ChatLinks.registrable("x.someone.github.io"))
    assertEquals("192.168.0.1", ChatLinks.registrable("192.168.0.1"))
    assertEquals("otto.de", ChatLinks.registrable("otto.de"))
  }

  /** The shown address: host first with no www., the path decoded, ?… for a query, capped, with no direction character. */
  @Test fun theShownAddress() {
    assertEquals("otto.de/suche/55 zoll fernseher", ChatLinks.shown("https://www.otto.de/suche/55%20zoll%20fernseher/"))
    assertEquals("shop.example/orders/5098?\u2026", ChatLinks.shown("https://shop.example/orders/5098?ref=mail"))
    val long = ChatLinks.shown("https://shop.example/" + "a".repeat(100))
    assertEquals(ChatLinks.CAP, long.length)
    assertTrue(long.endsWith("\u2026"))
    assertFalse(ChatLinks.shown("https://shop.example/%E2%80%AEexe").contains("\u202E"))
  }

  /**
   * A character the reader can't see in a link's words never hides the real site: the same 21 code points as the iPhone's and
   * tafs-linux's tests. A space or a no-break space still ends the host, and the words shown stay as written.
   */
  @Test fun aHiddenCharacterNeverHidesTheRealSite() {
    val hidden = listOf(0x00AD, 0x034F, 0x061C, 0x115F, 0x17B4, 0x180B, 0x200B, 0x200E, 0x202E, 0x2060, 0x2066, 0x3164, 0xFE0F,
      0xFEFF, 0xFFA0, 0xFFF0, 0x1BCA0, 0x1D173, 0xE0001, 0x0007, 0x0600)
    for (cp in hidden) {
      val words = "paypal" + String(Character.toChars(cp)) + ".com"
      val label = "U+%04X".format(cp)
      assertEquals(label, "paypal.com", ChatLinks.namedHost(words))
      assertEquals(label, "$words (evil.example)", ChatLinks.linkedWords(words, "https://evil.example/x"))
    }
    assertNull(ChatLinks.namedHost("paypal .com"))
    assertNull(ChatLinks.namedHost("paypal\u00A0.com"))
    // 001C is a control Java calls whitespace but Unicode doesn't, so it's dropped as on the iPhone.
    assertEquals("paypal.com", ChatLinks.namedHost("paypal\u001C.com"))
    // Words that are the link's own site, with a hidden character in them, still show the readable address.
    assertEquals("paypal.com/x", ChatLinks.linkedWords("pay\u200Bpal.com", "https://www.paypal.com/x"))
  }

  /** A label that mixes scripts shows as punycode; the encoder matches RFC 3492's known encodings. */
  @Test fun punycode() {
    assertEquals("bcher-kva", Punycode.encode("b\u00FCcher"))
    assertEquals("mnchen-3ya", Punycode.encode("m\u00FCnchen"))
    assertEquals("80ak6aa92e", Punycode.encode("\u0430\u0440\u0440\u04CF\u0435"))
    assertTrue(ChatLinks.singleScript("b\u00FCcher"))
    assertFalse(ChatLinks.singleScript("p\u0430ypal"))
  }
}
