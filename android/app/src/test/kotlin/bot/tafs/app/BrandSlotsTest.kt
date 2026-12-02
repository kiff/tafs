package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Brand
import bot.tafs.app.kiff.BrandCheck
import bot.tafs.app.kiff.BrandPreview
import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.UploadedLogo
import bot.tafs.app.model.Res
import bot.tafs.app.views.BRAND_CHECK
import bot.tafs.app.views.BRAND_EDIT
import bot.tafs.app.views.BRAND_RESHAPE
import bot.tafs.app.views.BRAND_SIGN_LINK
import bot.tafs.app.views.BRAND_SLOT
import bot.tafs.app.views.BRAND_WHERE
import bot.tafs.app.views.BrandDraft
import bot.tafs.app.views.BrandSheet
import bot.tafs.app.views.previewWebView
import java.io.File
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Account › Brand with named links (shape 2, contracts/brand-kit-v2*.json): the kit read and drawn only as signed, each slot's host
 * its own value's, the check's hosts in tafs cloud's slot order, the draft sending exactly the contract's request, the words for
 * where each field shows, a shape 1 kit drawn as signed with words.reshape, and the preview drawn in a view that can only draw.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h2400dp-port")
class BrandSlotsTest {
  @get:Rule val compose = createComposeRule()

  private fun answer(file: String): JsonObject =
    KiffClient.json.parseToJsonElement(File("../../contracts/$file").readText()).jsonObject["answer"]!!.jsonObject

  private fun bytes(v: JsonElement): ByteArray = Jcs.canonical(v).toByteArray(Charsets.UTF_8)

  private fun JsonObject.with(key: String, value: JsonElement) = JsonObject(this + (key to value))

  private fun v2(change: (JsonObject) -> JsonObject = { it }): Brand {
    val a = answer("brand-kit-v2.json")
    return Brand.read(bytes(a.with("kit", change(a["kit"]!!.jsonObject))))
  }

  @Test fun aShapeTwoKitReadsAndIsDrawnOnlyAsSigned() {
    val brand = v2()
    val kit = brand.kit ?: return assertTrue("brand-kit-v2.json: no kit read", false)
    assertEquals(2, kit.shape)
    assertTrue(kit.hashMatches)
    assertEquals("what's drawn is exactly what was hashed", kit.signedForm, kit.drawnForm)
    val slots = kit.slots!!
    assertEquals(listOf("website", "privacy", "terms", "support"), slots.pages.map { it.first })
    assertEquals("help.acme.example", slots.support!!.hostAscii)
    assertEquals("Support@acme.example", slots.supportEmail!!.address)
    assertEquals("acme.example", slots.supportEmail!!.domain)
    assertEquals("Status", slots.other!!.label)
    assertTrue(kit.hostsSigned)
    // The words for where each field and named link shows, the names, the preview and the line for a shape 1 kit.
    assertEquals("At the top of every mail, beside your logo.", brand.words.where["name"])
    assertEquals(setOf("website", "privacy", "terms", "support", "support_email", "other"), brand.words.whereSlots.keys)
    assertEquals("Privacy policy", brand.words.slots["privacy"])
    assertEquals("How your mail looks", brand.words.previewTitle)
    assertNotNull(brand.words.previewNote)
    assertTrue(brand.words.reshape!!.contains("Sign it again"))
  }

  /** A slot drawn as another site than it's signed to, or an unknown shape: unread, never drawn. */
  @Test fun aSlotDrawnAsAnotherSiteOrAnUnknownShapeIsUnread() {
    fun links(k: JsonObject) = k["links"]!!.jsonObject
    val otherElsewhere = v2 { k -> k.with("links", links(k).with("other", links(k)["other"]!!.jsonObject.with("host_ascii", JsonPrimitive("evil.example")))) }
    assertTrue("other's host isn't its URL's", otherElsewhere.kitUnread)
    val pageElsewhere = v2 { k -> k.with("links", links(k).with("privacy", links(k)["privacy"]!!.jsonObject.with("host_ascii", JsonPrimitive("evil.example")))) }
    assertTrue("a page's host isn't its URL's", pageElsewhere.kitUnread)
    val emailElsewhere = v2 { k -> k.with("links", links(k).with("support_email", links(k)["support_email"]!!.jsonObject.with("host_ascii", JsonPrimitive("evil.example")))) }
    assertTrue("the email's host isn't its domain", emailElsewhere.kitUnread)
    assertTrue("a shape this app doesn't know", v2 { it.with("shape", JsonPrimitive(3)) }.kitUnread)
    val dropped = v2 { k -> k.with("links", JsonObject(links(k) - "terms")) }
    assertTrue("a slot drawn missing that was signed", dropped.kitUnread)
  }

  /** The check: rebuilt byte for byte, its hosts the form's in tafs cloud's slot order (the email's domain in its place), signable. */
  @Test fun aShapeTwoCheckIsRebuiltAndItsHostsAreTheFormsInSlotOrder() {
    val vector = answer("brand-kit-v2-check.json")
    val check = BrandCheck.read(bytes(vector["answer"]!!))!!
    assertTrue(check.consistent)
    assertEquals(listOf("acme.example", "help.acme.example", "status.acme.example"), check.formHosts)
    assertEquals(check.formHosts, check.hostsAscii)
    assertTrue(check.signable)
    assertEquals(listOf("website", "privacy", "terms", "support", "support_email", "other"), check.slotLinks.map { it.first })
    assertEquals("Status", check.slotLinks.last().second)
    // Hosts in another order, or one that isn't the form's: never signed.
    val reordered = BrandCheck.read(bytes(vector["answer"]!!.jsonObject.with("hosts_ascii",
      kotlinx.serialization.json.JsonArray(listOf("help.acme.example", "acme.example", "status.acme.example").map { JsonPrimitive(it) }))))!!
    assertFalse(reordered.signable)
  }

  /** Whatever the links hold beyond the six slots would be signed but never drawn: such a check is never signed. */
  @Test fun aKeyOutsideTheSlotsIsNeverSigned() {
    val answer = answer("brand-kit-v2-check.json")["answer"]!!.jsonObject
    fun withLinks(links: JsonObject): BrandCheck {
      val form = answer["signed_form"]!!.jsonObject.with("links", links)
      return BrandCheck.read(bytes(answer.with("signed_form", form).with("jcs", JsonPrimitive(Jcs.canonical(form)))
        .with("kit_sha256", JsonPrimitive(Brand.sha256(form)!!))))!!
    }
    val links = answer["signed_form"]!!.jsonObject["links"]!!.jsonObject
    val extra = withLinks(links.with("careers", JsonPrimitive("https://elsewhere.example/jobs")))
    assertTrue("consistent, so only the slot rule refuses it", extra.consistent)
    assertNull(extra.formHosts)
    assertFalse(extra.signable)
    val otherExtra = withLinks(links.with("other", links["other"]!!.jsonObject.with("note", JsonPrimitive("x"))))
    assertNull("an other link with more than its label and URL", otherExtra.formHosts)
    val otherNoLabel = withLinks(links.with("other", JsonObject(mapOf("url" to JsonPrimitive("https://status.acme.example")))))
    assertNull("an other link with no label", otherNoLabel.formHosts)
    val otherBare = withLinks(links.with("other", JsonPrimitive("https://status.acme.example")))
    assertNull("an other link as a bare URL", otherBare.formHosts)
    // Links of any other shape than a list or slots: never signable.
    val form = answer["signed_form"]!!.jsonObject.with("links", JsonPrimitive("https://elsewhere.example"))
    val bareLinks = BrandCheck.read(bytes(answer.with("signed_form", form).with("jcs", JsonPrimitive(Jcs.canonical(form)))
      .with("kit_sha256", JsonPrimitive(Brand.sha256(form)!!)).with("hosts_ascii", kotlinx.serialization.json.JsonArray(emptyList()))))!!
    assertTrue(bareLinks.consistent)
    assertNull("links as a string", bareLinks.formHosts)
    assertFalse(bareLinks.signable)
    for (bad in listOf("a@b@acme.example", "@acme.example", "support@", "support@acme.exämple")) {
      assertNull(bad, withLinks(links.with("support_email", JsonPrimitive(bad))).formHosts)
    }
  }

  /** The draft as typed is exactly the contract's request, and a draft from the signed shape 2 kit is its signed form. */
  @Test fun theDraftSendsTheContractsRequest() {
    val request = answer("brand-kit-v2-check.json")["request"]!!.jsonObject
    val c = request["company"]!!.jsonObject
    val links = request["links"]!!.jsonObject
    fun str(o: JsonObject, k: String) = (o[k] as JsonPrimitive).content
    val draft = BrandDraft(str(request, "name"), str(request, "signature"), str(c, "legal_name"), str(c, "registry"), str(c, "address"), str(c, "vat"),
      request["footer"]!!.jsonObject.mapValues { (it.value as JsonPrimitive).content }, str(request["colours"]!!.jsonObject, "accent"), str(request["colours"]!!.jsonObject, "ink"),
      str(links, "website"), str(links, "privacy"), str(links, "terms"), str(links, "support"), str(links, "support_email"),
      str(links["other"]!!.jsonObject, "label"), str(links["other"]!!.jsonObject, "url"), str(request, "logo_sha256"))
    assertEquals(request, draft.fields)
    val kit = v2().kit!!
    assertEquals("unchanged, the draft is the form that was signed", kit.signedForm, BrandDraft.of(kit).fields)
    // A slot only when typed; half an other link is still sent, for tafs cloud's words to refuse.
    assertEquals(JsonObject(mapOf("other" to JsonObject(mapOf("label" to JsonPrimitive(""), "url" to JsonPrimitive("https://x.example"))))),
      BrandDraft(otherUrl = "https://x.example").links)
  }

  /** The preview goes as the fields' exact bytes and reads both mails; an answer missing a part isn't taken. */
  @Test fun thePreviewSendsExactBytesAndReadsBothMails() = runTest {
    val transport = FakeTransport()
    val cloud = TafsCloud(transport, token = "at_1")
    transport.answer("POST /v1/brand/preview", 200, """{"reply":{"html":"<p>r</p>","text":"r"},"owner":{"html":"<p>o</p>","text":"o"}}""")
    val fields = answer("brand-kit-v2-check.json")["request"]!!.jsonObject
    val p = cloud.brandPreview(fields)
    assertEquals(BrandPreview("<p>r</p>", "r", "<p>o</p>", "o"), p)
    assertEquals(Jcs.canonical(fields), String(transport.requestsTo("POST /v1/brand/preview").single().body!!))
    assertNull(BrandPreview.read("""{"reply":{"html":"x"}}""".toByteArray()))
  }

  /** The preview's view can only draw: no script, no network or file loads, and every link refused. */
  @Test fun thePreviewViewCanOnlyDraw() {
    val view = previewWebView(ApplicationProvider.getApplicationContext(), "<a href=\"https://evil.example\">x</a>")
    assertFalse(view.settings.javaScriptEnabled)
    assertTrue(view.settings.blockNetworkLoads)
    assertFalse(view.settings.allowFileAccess)
    assertFalse(view.settings.allowContentAccess)
    val client = Shadows.shadowOf(view).webViewClient!!
    assertTrue("a link is refused", client.shouldOverrideUrlLoading(view, null as android.webkit.WebResourceRequest?))
  }

  private fun draw(brand: Brand, check: suspend (JsonObject) -> BrandCheck? = { null }) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      TafsTheme {
        BrandSheet(brand, canManage = true, load = {}, check = check, upload = { UploadedLogo("ab".repeat(32), null, null) },
          logo = { null }, sign = { brand }, onClose = {}, preview = { throw AssertionError("no preview in this test") })
      }
    }
    compose.waitForIdle()
  }

  /** The edit screen names each link and says where each field shows, and a typed slot is what's sent. */
  @Test fun theEditScreenSaysWhereEachFieldShowsAndSendsTheSlotsTyped() {
    var sent: JsonObject? = null
    draw(v2(), check = { sent = it; null })
    compose.onNodeWithTag(BRAND_EDIT).performClick()
    compose.onNodeWithTag("$BRAND_WHERE.name").assertExists()
    compose.onNodeWithText("At the top of every mail, beside your logo.").assertExists()
    compose.onNodeWithTag("$BRAND_SLOT.privacy").performScrollTo()
    compose.onNodeWithText("Privacy policy").assertExists()
    compose.onNodeWithText("In the footer of every mail, as 'Privacy policy'.").assertExists()
    compose.onNodeWithTag(BRAND_CHECK).performScrollTo().performClick()
    compose.waitForIdle()
    assertEquals(v2().kit!!.signedForm["links"], sent!!["links"])
  }

  /** A shape 1 kit is drawn as signed, with tafs cloud's line to sign it again; a shape 2 kit has none. */
  @Test fun aShapeOneKitIsDrawnWithTheLineToSignAgain() {
    val v1 = Brand.read(bytes(answer("brand-kit.json")))
    assertFalse(v1.kitUnread)
    draw(v1)
    compose.onNodeWithTag(BRAND_RESHAPE).assertExists()
    compose.onAllNodesWithText("Acme support").assertCountEquals(2)
  }

  @Test fun aShapeTwoKitHasNoLineToSignAgain() {
    draw(v2())
    compose.onAllNodesWithTag(BRAND_RESHAPE).assertCountEquals(0)
    compose.onNodeWithText("Privacy policy").assertExists()
  }

  /** The sign step names each signed slot as tafs cloud does, the other link by its own label. */
  @Test fun theSignStepNamesEachSignedSlot() {
    val check = BrandCheck.read(bytes(answer("brand-kit-v2-check.json")["answer"]!!))!!
    draw(v2(), check = { check })
    compose.onNodeWithTag(BRAND_EDIT).performClick()
    compose.onNodeWithTag(BRAND_CHECK).performScrollTo().performClick()
    compose.waitForIdle()
    compose.onAllNodesWithTag(BRAND_SIGN_LINK).assertCountEquals(6)
    compose.onNodeWithText("Support email").assertExists()
    compose.onNodeWithText("Status").assertExists()
  }
}
