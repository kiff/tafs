package bot.tafs.app

import bot.tafs.app.kiff.Brand
import bot.tafs.app.kiff.BrandCheck
import bot.tafs.app.kiff.BrandRefusal
import bot.tafs.app.kiff.CloudError
import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.views.BrandDraft
import bot.tafs.app.views.brandApprovable
import bot.tafs.app.views.brandRefusalLine
import java.io.File
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * Account › Brand (docs/android-app.md, contracts/brand-kit*.json), on the same contract files as the iPhone's `ContractTests`,
 * `BrandViewTests` and `BrandEditTests`: the kit is read leniently and drawn only when its hash rebuilds here and what's drawn is
 * exactly what was hashed; the check is rebuilt byte for byte, and signed only when its prompt and hosts are its form's.
 */
class BrandTest {
  private fun answer(file: String): JsonObject =
    KiffClient.json.parseToJsonElement(File("../../contracts/$file").readText()).jsonObject["answer"]!!.jsonObject

  private fun bytes(v: JsonElement): ByteArray = Jcs.canonical(v).toByteArray(Charsets.UTF_8)

  private fun JsonObject.with(key: String, value: JsonElement) = JsonObject(this + (key to value))

  private fun kitWith(change: (JsonObject) -> JsonObject): Brand {
    val a = answer("brand-kit.json")
    return Brand.read(bytes(a.with("kit", change(a["kit"]!!.jsonObject))))
  }

  /** A direction mark, built from its code point so no raw one sits in this file. */
  private val rlo = String(Character.toChars(0x202E))

  @Test fun theBrandKitReadsAndItsHashIsRebuiltHere() {
    val brand = Brand.read(bytes(answer("brand-kit.json")))
    val kit = brand.kit ?: return fail("brand-kit.json: no kit read")
    assertFalse(brand.kitUnread)
    assertTrue("SHA-256 of signed_form's JCS form is kit_sha256", kit.hashMatches)
    assertEquals("what's drawn is exactly what was hashed", kit.signedForm, kit.drawnForm)
    assertEquals("00f61da91422458b37a1155b39d4b8cc34f18aec55e35375ed88eca7b0e95bc7", kit.kitSha256)
    assertEquals("Acme support", kit.name)
    assertEquals("EE100000000", kit.company.vat)
    assertEquals("Répondez à cet e-mail pour nous écrire.", kit.footer["fr"])
    assertEquals(listOf("acme.example", "play.google.com"), kit.links.map { it.hostAscii })
    assertEquals("each host is its signed URL's", listOf("acme.example", "play.google.com"), kit.links.map { it.urlHost })
    assertNull(kit.logo)
    assertEquals(listOf("acme.example"), brand.ownHosts)
    assertEquals(listOf("image/png", "image/jpeg"), brand.limits.logoTypes)
    assertEquals(512, brand.limits.logoMaxPx)
    assertEquals(307200, brand.limits.logoDrawnMaxBytes)
    assertEquals(4, brand.limits.linksMax)
    assertTrue(brand.limits.languages.contains("zh-Hant"))
    assertEquals("VAT number", brand.words.fields["vat"])
    assertNotNull(brand.words.help["sign"])
    assertEquals("Check and sign", brand.words.actions["check"])
    assertEquals("every button the screen draws", 8, brand.words.actions.size)
    assertNotNull(brand.words.signHeading)
    assertNotNull(brand.words.signFooters)
    assertNotNull(brand.words.signHosts)
    assertTrue(brand.words.unread!!.contains("last one you signed"))
    assertTrue("the edit screen's line for a check it can't sign", brand.words.checkUnread!!.contains("nothing was signed"))
    assertEquals("Signed Dec 1, 2026 · version 1", kit.signedWords)
  }

  /** A kit whose signed form was changed after it was hashed: unread, never drawn as the kit mail uses. */
  @Test fun aKitWhoseFormChangedAfterHashingIsUnread() {
    val changed = kitWith { k -> k.with("signed_form", k["signed_form"]!!.jsonObject.with("name", JsonPrimitive("Someone else"))) }
    assertNull(changed.kit)
    assertTrue(changed.kitUnread)
  }

  /** What's drawn differs from what was hashed (a top-level name, the links): unread, though the hash rebuilds. */
  @Test fun aKitDrawnOtherwiseThanHashedIsUnread() {
    for ((key, value) in listOf("name" to JsonPrimitive("Someone else"), "links" to JsonArray(emptyList()))) {
      val drawnElsewhere = kitWith { it.with(key, value) }
      assertNull("drawn $key isn't the signed one", drawnElsewhere.kit)
      assertTrue(drawnElsewhere.kitUnread)
    }
  }

  /** A link whose host is sent as another site than its signed URL's: unread, never drawn as that site. */
  @Test fun aLinkDrawnAsAnotherSiteIsUnread() {
    val elsewhere = kitWith { k ->
      val links = k["links"] as JsonArray
      k.with("links", JsonArray(listOf(links[0].jsonObject.with("host_ascii", JsonPrimitive("evil.example"))) + links.drop(1)))
    }
    assertNull("a host that isn't the signed URL's", elsewhere.kit)
    assertTrue(elsewhere.kitUnread)
  }

  /** A direction character in a line, hashed and drawn alike: never drawn. */
  @Test fun aDirectionCharacterHashedAndDrawnAlikeIsNeverDrawn() {
    val reordered = "Acme$rlo support"
    val hidden = kitWith { k ->
      val form = k["signed_form"]!!.jsonObject.with("name", JsonPrimitive(reordered))
      k.with("name", JsonPrimitive(reordered)).with("signed_form", form).with("kit_sha256", JsonPrimitive(Brand.sha256(form)!!))
    }
    assertNull(hidden.kit)
    assertTrue(hidden.kitUnread)
  }

  /** No kit: none, and not unread. A kit missing a part it needs is unread, never one with blanks. */
  @Test fun noKitIsNoneAndAPartMissingIsUnread() {
    val none = Brand.read(bytes(answer("brand-kit.json").with("kit", JsonNull)))
    assertNull(none.kit)
    assertFalse(none.kitUnread)
    val missing = kitWith { JsonObject(it - "company") }
    assertNull(missing.kit)
    assertTrue(missing.kitUnread)
    val numberForName = kitWith { it.with("name", JsonPrimitive(7)) }
    assertTrue("a field of another shape", numberForName.kitUnread)
  }

  /**
   * The check before signing: the phone rebuilds tafs cloud's exact JCS string from `signed_form`, on a field holding a quote and a
   * backslash, and its SHA-256, and takes the prompt and ASCII hosts as sent. A check that doesn't rebuild, or names a host that
   * isn't ASCII, is never signed.
   */
  @Test fun theBrandCheckIsRebuiltByteForByteBeforeTheFingerprint() {
    val vector = answer("brand-kit-check.json")
    val sent = vector["answer"]!!.jsonObject
    val check = BrandCheck.read(bytes(sent))!!
    assertTrue("jcs and kit_sha256 rebuilt here", check.consistent)
    assertEquals("88fc8125f27f8f293dd7a30506f030d69dbf98e17f665effda81dd860e250e19", check.kitSha256)
    assertEquals(check.jcs, Jcs.canonical(check.signedForm))
    val bs = "\\"
    assertTrue("a quote and a backslash, escaped as RFC 8785 writes them", check.jcs.contains("Acme $bs\"support$bs\" $bs$bs team"))
    assertTrue("a plain /", check.jcs.contains("https://acme.example/privacy"))
    assertEquals(listOf("acme.example", "play.google.com"), check.hostsAscii)
    assertTrue(check.prompt.contains("acme.example, play.google.com"))
    // The request as drawn and the form signed differ only by tafs cloud's normalising: the sheet draws the signed form.
    assertEquals("#FF9A1A", (vector["request"]!!.jsonObject["colours"]!!.jsonObject["accent"] as JsonPrimitive).content)
    assertEquals("#ff9a1a", check.line("accent"))

    assertFalse("a hash that isn't the form's", BrandCheck.read(bytes(sent.with("kit_sha256", JsonPrimitive("0".repeat(64)))))!!.consistent)
    // Row 14: a prompt that shows nothing once drawn (only U+200B, U+2060) is none: nothing to sign under (table B, B2g/B2h).
    assertEquals(null, BrandCheck.read(bytes(sent.with("prompt", JsonPrimitive("\u200B\u2060")))))
    assertFalse("a JCS string that isn't the form's", BrandCheck.read(bytes(sent.with("jcs", JsonPrimitive(check.jcs.replace("Acme Ltd", "Acme Ltd ")))))!!.consistent)
    val cyrillicA = String(Character.toChars(0x0430))
    assertNull("a host that isn't ASCII", BrandCheck.read(bytes(sent.with("hosts_ascii", JsonArray(listOf(JsonPrimitive("acme.example"), JsonPrimitive("${cyrillicA}cme.example")))))))
    assertNull("no prompt", BrandCheck.read(bytes(sent.with("prompt", JsonPrimitive("  ")))))
  }

  /**
   * The fingerprint's prompt and hosts are tied to the form it signs: the vector is signable; hosts that aren't the form's, a prompt
   * that leaves a host or the sender out, or a form link that isn't https are never signed. The PUT body is the form's members with
   * `kit_sha256` beside them.
   */
  @Test fun aBrandCheckIsSignedOnlyWhenItsPromptAndHostsAreTheForms() {
    val sent = answer("brand-kit-check.json")["answer"]!!.jsonObject
    val check = BrandCheck.read(bytes(sent))!!
    assertEquals(listOf("acme.example", "play.google.com"), check.formHosts)
    assertTrue(check.signable)
    fun variant(key: String, value: JsonElement) = BrandCheck.read(bytes(sent.with(key, value)))!!
    fun hosts(vararg h: String) = JsonArray(h.map { JsonPrimitive(it) })
    assertFalse("a host that isn't the form's link", variant("hosts_ascii", hosts("evil.example", "play.google.com")).signable)
    assertFalse("the form's hosts, in its order", variant("hosts_ascii", hosts("play.google.com", "acme.example")).signable)
    assertFalse("a prompt that leaves the hosts out", variant("prompt", JsonPrimitive("Use this brand kit? Mail will come from \"Acme support\".")).signable)
    assertFalse("a prompt that leaves the sender out", variant("prompt", JsonPrimitive("Use this brand kit? It links to acme.example, play.google.com.")).signable)
    assertFalse("a prompt with a direction character", variant("prompt", JsonPrimitive(check.prompt + rlo)).signable)

    // A form link that isn't https: no hosts, so never signed, whatever the hash.
    fun withLinks(links: List<JsonElement>): BrandCheck {
      val form = check.signedForm.with("links", JsonArray(links))
      return BrandCheck.read(bytes(sent.with("signed_form", form).with("jcs", JsonPrimitive(Jcs.canonical(form))).with("kit_sha256", JsonPrimitive(Brand.sha256(form)!!))))!!
    }
    val links = check.signedForm["links"] as JsonArray
    val plain = withLinks(listOf(JsonObject(mapOf("label" to JsonPrimitive("Privacy"), "url" to JsonPrimitive("http://acme.example/privacy")))) + links.drop(1))
    assertTrue("consistent, so only the host rule refuses it", plain.consistent)
    assertNull(plain.formHosts)
    assertFalse(plain.signable)

    // Two links on one host: the host is named once, as tafs cloud lists it, and the check is still signable.
    val twice = withLinks(links + JsonObject(mapOf("label" to JsonPrimitive("Terms"), "url" to JsonPrimitive("https://acme.example/terms"))))
    assertEquals("each host once, in the links' order", listOf("acme.example", "play.google.com"), twice.formHosts)
    assertTrue("two links on one host can still be signed", twice.signable)

    val body = KiffClient.json.parseToJsonElement(String(check.putBody())).jsonObject
    assertEquals(check.kitSha256, (body["kit_sha256"] as JsonPrimitive).content)
    assertEquals("the form's members, as signed, and nothing more", check.signedForm, JsonObject(body - "kit_sha256"))
    assertEquals("sent as exact JCS bytes", Jcs.canonical(body), String(check.putBody()))
  }

  @Test fun brandRefusalsReadAsTafsCloudSendsThem() {
    val refused = answer("brand-kit-refused.json")
    val field = BrandRefusal.read(bytes(refused["field"]!!))!!
    assertEquals("brand_contrast", field.code)
    assertTrue(field.error.isNotEmpty())
    assertEquals("brand_logo_type", BrandRefusal.read(bytes(refused["logo"]!!))!!.code)
    assertNull("a code that isn't the brand kit's", BrandRefusal.read("""{"error":"x","code":"held_full"}""".toByteArray()))
  }

  /** A colour is drawn only from tafs cloud's `#rrggbb`; the logo only when its bytes hash to the signed `logo_sha256`, by that path only. */
  @Test fun coloursLogoBytesAndTheLogoPath() {
    assertEquals(0xff9a1a, Brand.colour("#ff9a1a"))
    assertEquals(0x111318, Brand.colour("#111318"))
    for (bad in listOf("ff9a1a", "#ff9a1", "#ff9a1a0", "#gg9a1a", "", "#")) assertNull(bad, Brand.colour(bad))

    val png = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3)
    val sha = bot.tafs.app.kiff.PlanqueClient.sha256Hex(png)
    assertTrue(Brand.logoMatches(png, sha))
    assertTrue("hex in either case", Brand.logoMatches(png, sha.uppercase()))
    assertFalse("a byte appended is another picture", Brand.logoMatches(png + 0, sha))
    assertFalse(Brand.logoMatches(png, ""))

    val hex = "ab".repeat(32)
    assertEquals("/v1/brand/logo/$hex", Brand.logoPath(hex))
    for (bad in listOf("", "AB".repeat(32), "ab".repeat(31), hex + "0", "https://elsewhere.example/$hex", "//elsewhere.example/x", "../../v1/me", "g".repeat(64))) {
      assertNull(bad, Brand.logoPath(bad))
    }
  }

  /** A draft from the signed kit sends back exactly the signed form's members: changing nothing and checking gives the same kit_sha256. */
  /**
   * A draft from a kit signed with a list of links (shape 1) keeps every other field as signed; its links start as empty named
   * slots, since a list doesn't fit them (words.reshape says to sign again). A first draft has every member, links as slots.
   */
  @Test fun aDraftFromAShapeOneKitKeepsItsFieldsAndStartsTheSlotsEmpty() {
    val kit = Brand.read(bytes(answer("brand-kit.json"))).kit!!
    val fields = BrandDraft.of(kit).fields
    assertEquals("everything but the links is the form that was signed", JsonObject(kit.signedForm - "links"), JsonObject(fields - "links"))
    assertEquals(JsonObject(emptyMap()), fields["links"])
    val first = BrandDraft.of(null).fields
    assertEquals(setOf("name", "signature", "company", "footer", "colours", "links", "logo_sha256"), first.keys)
    assertEquals("", (first["logo_sha256"] as JsonPrimitive).content)
    assertEquals(JsonObject(emptyMap()), first["links"])
  }

  @Test fun approveWaitsForASignableCheckAndAVerifiedLogo() {
    val sent = answer("brand-kit-check.json")["answer"]!!.jsonObject
    val check = BrandCheck.read(bytes(sent))!!
    assertNull("the vector has no logo", check.logoSha256)
    assertEquals(listOf("en", "fr"), check.footers.map { it.first })
    assertEquals("Répondez à cet e-mail pour nous écrire.", check.footers.last().second)
    assertTrue(brandApprovable(check, logoVerified = true, busy = false))
    assertFalse("a logo not yet verified", brandApprovable(check, logoVerified = false, busy = false))
    assertFalse(brandApprovable(check, logoVerified = true, busy = true))
    val elsewhere = BrandCheck.read(bytes(sent.with("hosts_ascii", JsonArray(listOf(JsonPrimitive("evil.example"), JsonPrimitive("play.google.com"))))))!!
    assertFalse("not signable", brandApprovable(elsewhere, logoVerified = true, busy = false))
  }

  @Test fun aRefusalShowsTafsCloudsWords() {
    val words = "The accent and text colours are too close to read one on the other."
    assertEquals(words, brandRefusalLine(CloudError(400, words)))
    assertEquals("its own words, where it sends them", "Chosen words", brandRefusalLine(CloudError(400, "Bad request", words = "Chosen words")))
  }

  /** Signing sends exactly the bytes signed, with the approval key's header, to tafs cloud; a check that isn't signable is never signed or sent. */
  @Test fun aKitIsPutOnlyAsSignedAndOnlyWhenSignable() = runTest {
    val sent = answer("brand-kit-check.json")["answer"]!!.jsonObject
    val check = BrandCheck.read(bytes(sent))!!
    val transport = FakeTransport()
    val cloud = TafsCloud(transport, token = "at_1")
    transport.answer("PUT /v1/brand", 200, """{"kit":null}""")
    transport.answer("GET /v1/brand", 200, """{"kit":null,"own_hosts":[],"limits":{},"words":{}}""")
    val signed = mutableListOf<Triple<String, String, ByteArray>>()
    cloud.putBrand(check) { method, path, body -> signed += Triple(method, path, body); "t=2026-12-01T12:00:00Z,v1=sig" }
    assertEquals(1, signed.size)
    assertEquals("PUT", signed[0].first)
    assertEquals("/v1/brand", signed[0].second)
    val put = transport.requestsTo("PUT /v1/brand").single()
    assertEquals("t=2026-12-01T12:00:00Z,v1=sig", put.headers["KIFF-Device-Signature"])
    assertTrue("the bytes signed are the bytes sent", put.body!!.contentEquals(signed[0].third))

    transport.reset()
    val elsewhere = BrandCheck.read(bytes(sent.with("hosts_ascii", JsonArray(listOf(JsonPrimitive("evil.example"), JsonPrimitive("play.google.com"))))))!!
    var asked = false
    try {
      cloud.putBrand(elsewhere) { _, _, _ -> asked = true; "x" }
      fail("an unsignable check was put")
    } catch (_: CloudError) {
    }
    assertFalse(asked)
    assertTrue(transport.requests.isEmpty())
  }

  /** The check is sent as the fields' exact JCS bytes; an upload's answer is taken only with a hash of 64 lowercase hex. */
  @Test fun theCheckGoesAsExactBytesAndAnUploadNeedsItsHash() = runTest {
    val transport = FakeTransport()
    val cloud = TafsCloud(transport, token = "at_1")
    val vector = answer("brand-kit-check.json")
    transport.answer("POST /v1/brand/check", 200, Jcs.canonical(vector["answer"]!!))
    val fields = vector["request"]!!.jsonObject
    assertNotNull(cloud.brandCheck(fields))
    assertEquals(Jcs.canonical(fields), String(transport.requestsTo("POST /v1/brand/check").single().body!!))

    val hex = "ab".repeat(32)
    transport.answer("POST /v1/brand/logo", 200, """{"sha256":"$hex","width":512,"height":256}""")
    val logo = cloud.uploadBrandLogo(byteArrayOf(1, 2, 3))
    assertEquals(hex, logo.sha256)
    assertEquals(512, logo.width)
    assertEquals("""{"data":"AQID"}""", String(transport.requestsTo("POST /v1/brand/logo").single().body!!))
    transport.answer("POST /v1/brand/logo", 200, """{"sha256":"${"AB".repeat(32)}"}""")
    try {
      cloud.uploadBrandLogo(byteArrayOf(1))
      fail("a hash that isn't 64 lowercase hex was taken")
    } catch (_: CloudError) {
    }

    // A signed logo is read by its hash only, and kept only when its bytes are that hash's.
    val png = byteArrayOf(1, 2, 3, 4)
    val sha = bot.tafs.app.kiff.PlanqueClient.sha256Hex(png)
    transport.answerBytes("GET /v1/brand/logo/$sha", 200, png)
    assertTrue(cloud.brandLogo(sha)!!.contentEquals(png))
    transport.answerBytes("GET /v1/brand/logo/$sha", 200, png + 0)
    assertNull("bytes that aren't the signed ones", cloud.brandLogo(sha))
    assertNull("no path from a value that isn't a hash", cloud.brandLogo("../../v1/me"))
  }
}
