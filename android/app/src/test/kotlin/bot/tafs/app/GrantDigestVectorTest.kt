package bot.tafs.app

import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PlanqueClient
import java.io.File
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * What a planque grant's digest covers, against the vector the apps and planque share (vectors/grant-digest.json, which tafs
 * cloud's tests and planque's read too): each case's view, with the vector's request, through [PlanqueClient.digestCovers] and
 * the digest the phone compares, so Android signs exactly the views planque lists and no other.
 */
class GrantDigestVectorTest {
  private val vector = KiffClient.json.parseToJsonElement(File("../../vectors/grant-digest.json").readText()).jsonObject
  private val planque = PlanqueClient(FakeTransport(), "https://planque.example")

  /**
   * A request that isn't an object covers nothing, so it never matches: not null (the grant's decode reads it as an empty request,
   * with no browser), nor a string, an array or a number, even with the digest of exactly that value. Fails when any value covers
   * (plant: `raw["request"] ?: return null`).
   */
  @Test fun aRequestThatIsntAnObjectCoversNothing() {
    for (value in listOf("null", "\"x\"", "[]", "7")) {
      val request = KiffClient.json.parseToJsonElement(value)
      val view = JsonObject(mapOf("request" to request, "digest" to kotlinx.serialization.json.JsonPrimitive(PlanqueClient.sha256Hex(Jcs.canonical(request).toByteArray()))))
      assertNull("request $value", planque.digestCovers(view))
      assertEquals("request $value", "no request", PlanqueClient.mismatchCause(view, null))
    }
  }

  @Test fun everyCaseCoversWhatTheVectorSays() {
    val request = vector["request"]!!
    var signable = 0
    for (case in vector["cases"]!!.jsonArray) {
      val name = case.jsonObject["name"]!!.jsonPrimitive.content
      val view = JsonObject(case.jsonObject["view"]!!.jsonObject + ("request" to request))
      val want = case.jsonObject["digest"]!!
      val covered = planque.digestCovers(view)
      if (want is JsonNull) {
        assertNull(name, covered)
        assertEquals(name, "a digest_v the app doesn't know".takeIf { view["digest_v"].let { it == null || it !is kotlinx.serialization.json.JsonPrimitive || it.isString || it.content != "2" } }
          ?: "v2 without its words or language", PlanqueClient.mismatchCause(view, covered))
      } else {
        assertEquals(name, want.jsonPrimitive.content, PlanqueClient.sha256Hex(Jcs.canonical(covered!!).toByteArray()))
        signable++
      }
    }
    // v1, and v2 in two languages and with one word changed.
    assertEquals(4, signable)
  }
}
