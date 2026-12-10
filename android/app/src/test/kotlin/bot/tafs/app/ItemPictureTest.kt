package bot.tafs.app

import bot.tafs.app.kiff.ItemPicture
import bot.tafs.app.kiff.TafsCloud
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * An item's picture (design/typed-items-mockup, rule 2: a file's first page at full width): tafs cloud's own preview route gives a
 * short-lived link, and the link is read bare: https to a named host with no user info, no sign-in sent, a redirect not followed,
 * at most [ItemPicture.MAX_BYTES]. Anything else is no picture, and the item's words stand for it.
 */
class ItemPictureTest {
  /**
   * Every case in the apps' shared vector (vectors/item-preview.json, which tafs cloud's, Linux's and Windows's tests read too): each
   * path asked or never asked, and each preview answer's address read or refused, as the vector says.
   */
  @Test fun everyPreviewCaseReadsAsTheSharedVectorSays() {
    val vector = bot.tafs.app.kiff.KiffClient.json.parseToJsonElement(java.io.File("../../vectors/item-preview.json").readText()).jsonObject
    val paths = vector.getValue("paths").jsonArray.map { it.jsonObject }
    val answers = vector.getValue("answers").jsonArray.map { it.jsonObject }
    assertTrue(paths.size >= 30 && answers.size >= 10)
    // The most a picture is read at its link, the one number every app reads.
    assertEquals("most_bytes", vector.getValue("most_bytes").jsonPrimitive.int, ItemPicture.MAX_BYTES)
    for (case in paths) {
      val src = case.getValue("src").jsonPrimitive.content
      assertEquals(case.getValue("id").jsonPrimitive.content, case.getValue("fetch").jsonPrimitive.boolean, ItemPicture.isPreviewPath(src))
    }
    for (case in answers) {
      val url = case["url"]?.jsonPrimitive?.contentOrNull
      assertEquals(case.getValue("id").jsonPrimitive.content, url, ItemPicture.previewUrl(case.getValue("body").jsonPrimitive.content))
    }
  }

  @Test fun onlyAnHttpsLinkToANamedHostWithNoUserInfoIsRead() {
    assertNotNull(ItemPicture.checked("https://files.example.com/a.png?X-Amz-Signature=x"))
    for (bad in listOf(
      "http://files.example.com/a.png",
      "https://user@files.example.com/a.png",
      "https://user:pass@files.example.com/a.png",
      "https:///a.png",
      "file:///etc/hosts",
      "javascript:alert(1)",
      "//files.example.com/a.png",
      "not a link",
      "",
    )) assertNull(bad, ItemPicture.checked(bad))
  }

  @Test fun theLinkIsReadBareCappedAndOnlyItsOwnAnswerCounts() = runTest {
    val t = FakeTransport()
    t.answerBytes("GET /a.png", 200, byteArrayOf(1, 2, 3))
    assertArrayEquals(byteArrayOf(1, 2, 3), ItemPicture.fetch("https://files.example.com/a.png", t))
    val asked = t.requestsTo("GET /a.png").single()
    assertTrue("no sign-in or cookie goes with it", asked.headers.isEmpty())
    assertEquals("the answer is capped", ItemPicture.MAX_BYTES, asked.maxBytes)

    // A redirect isn't followed (the transport never does), so it's no picture.
    t.answer("GET /b.png", 302, "", mapOf("location" to "https://elsewhere.example/x.png"))
    assertNull(ItemPicture.fetch("https://files.example.com/b.png", t))
    // Too large, empty, refused or dropped: no picture.
    t.answerBytes("GET /c.png", 200, ByteArray(ItemPicture.MAX_BYTES + 1))
    assertNull(ItemPicture.fetch("https://files.example.com/c.png", t))
    t.answerBytes("GET /d.png", 200, ByteArray(0))
    assertNull(ItemPicture.fetch("https://files.example.com/d.png", t))
    t.answer("GET /e.png", 403)
    assertNull(ItemPicture.fetch("https://files.example.com/e.png", t))
    t.drop("GET /f.png")
    assertNull(ItemPicture.fetch("https://files.example.com/f.png", t))
    // A link that fails the check is never asked for.
    assertNull(ItemPicture.fetch("http://files.example.com/g.png", t))
    assertTrue(t.requestsTo("GET /g.png").isEmpty())
  }

  @Test fun tafsCloudAsksOnlyItsOwnPreviewRouteThenReadsTheLinkWithNoSignIn() = runTest {
    val t = FakeTransport()
    val cloud = TafsCloud(t, token = "at_1")
    // A src that isn't tafs cloud's preview route reads nothing at all.
    for (src in listOf(
      "https://files.example.com/p.png",
      "/v1/me",
      "/v1/tafs/t1/items/i1",
      "/v1/tafs/t1/items/i1/preview?x=1",
      "/v1/tafs/../items/i1/preview",
      "/v1/tafs/t1/items/../preview",
    )) assertNull(src, cloud.itemPicture(src))
    assertTrue(t.requests.isEmpty())

    t.answer("GET /v1/tafs/t1/items/i1/preview", 200, """{"url":"https://files.example.com/p.png","url_expires":"2026-12-10T00:01:00Z"}""")
    t.answerBytes("GET /p.png", 200, byteArrayOf(9))
    assertArrayEquals(byteArrayOf(9), cloud.itemPicture("/v1/tafs/t1/items/i1/preview"))
    // The route is asked signed in; the link is read with no sign-in.
    assertEquals("Bearer at_1", t.requestsTo("GET /v1/tafs/t1/items/i1/preview").single().headers["Authorization"])
    assertNull(t.requestsTo("GET /p.png").single().headers["Authorization"])

    // The route answering a link that fails the check, or no link: nothing more is asked.
    t.answer("GET /v1/tafs/t1/items/i2/preview", 200, """{"url":"http://files.example.com/q.png"}""")
    assertNull(cloud.itemPicture("/v1/tafs/t1/items/i2/preview"))
    assertTrue(t.requestsTo("GET /q.png").isEmpty())
    t.answer("GET /v1/tafs/t1/items/i3/preview", 404, """{"error":"no preview"}""")
    assertNull(cloud.itemPicture("/v1/tafs/t1/items/i3/preview"))
  }
}
