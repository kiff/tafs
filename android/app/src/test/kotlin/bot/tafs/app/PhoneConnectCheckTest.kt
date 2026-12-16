package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PhoneConnectCheck
import bot.tafs.app.kiff.PhoneLine
import java.io.File
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf's phone line steps (`phone_connect`, docs/doors.md, "A line proposed, signed and claimed") against the shared vector
 * (vectors/phone-connect.json, which tafs cloud's tests and the other apps read too): the phone signs the relay tools or the
 * phone Card only when they're no looser than the step's line says.
 */
class PhoneConnectCheckTest {
  /** Sets one RFC 6901 pointer; null removes that key, or that item of a list. */
  private fun setAt(doc: JsonElement, path: List<String>, value: JsonElement): JsonElement {
    val key = path.first()
    val last = path.size == 1
    if (doc is JsonArray) {
      val i = key.toInt()
      val items = doc.toMutableList()
      when {
        last && value is JsonNull -> items.removeAt(i)
        last && i == items.size -> items.add(value)
        last -> items[i] = value
        else -> items[i] = setAt(items[i], path.drop(1), value)
      }
      return JsonArray(items)
    }
    val o = (doc as? JsonObject).orEmpty().toMutableMap()
    if (last) { if (value is JsonNull) o.remove(key) else o[key] = value } else o[key] = setAt(o[key] ?: JsonObject(emptyMap()), path.drop(1), value)
    return JsonObject(o)
  }

  private val v = KiffClient.json.parseToJsonElement(File("../../vectors/phone-connect.json").readText()).jsonObject
  private val line = v.getValue("line").jsonObject.let {
    PhoneLine(number = it.getValue("number").jsonPrimitive.content, country = it.getValue("country").jsonPrimitive.content,
      type = it.getValue("type").jsonPrimitive.content, credits = it.getValue("credits").jsonPrimitive.long)
  }

  @Test fun eachCaseOfTheSharedVectorIsSignedOrRefusedAsItSays() {
    val base = v.getValue("base").jsonPrimitive.content
    val taf = v.getValue("taf").jsonObject
    val id = taf.getValue("id").jsonPrimitive.content
    val agent = taf.getValue("kiff_agent").jsonPrimitive.content
    val cases = v.getValue("cases").jsonArray.map { it.jsonObject }
    assertTrue(cases.size >= 28)
    for (c in cases) {
      val on = c.getValue("on").jsonPrimitive.content
      var doc: JsonElement = v.getValue(on)
      for ((pointer, value) in c.getValue("set").jsonObject) doc = setAt(doc, pointer.split("/").drop(1), value)
      val ok = when (on) {
        "connect" -> PhoneConnectCheck.connectOk(doc, base)
        "card" -> PhoneConnectCheck.cardOk(doc, id, agent, line)
        else -> error(on)
      }
      assertEquals(c.getValue("name").jsonPrimitive.content, c.getValue("ok").jsonPrimitive.content.toBooleanStrict(), ok)
    }
  }

  /** The base is this app's own: the same batch read against another configured tafs cloud is refused. */
  @Test fun theBaseIsTheAppsOwnNeverTheBodys() {
    assertTrue(PhoneConnectCheck.connectOk(v.getValue("connect"), "https://cloud.tafs.example/"))
    assertFalse(PhoneConnectCheck.connectOk(v.getValue("connect"), "https://cloud.tafs.kiff.dev"))
  }

  /** The Card is checked against the line the step names: another line's number or a cheaper month is refused. */
  @Test fun theCardIsCheckedAgainstTheStepsOwnLine() {
    val taf = v.getValue("taf").jsonObject
    val id = taf.getValue("id").jsonPrimitive.content
    val agent = taf.getValue("kiff_agent").jsonPrimitive.content
    val card = v.getValue("card")
    assertTrue(PhoneConnectCheck.cardOk(card, id, agent, line))
    assertFalse("another number", PhoneConnectCheck.cardOk(card, id, agent, line.copy(number = "+5716019999")))
    assertFalse("a smaller month", PhoneConnectCheck.cardOk(card, id, agent, line.copy(credits = 1000)))
    assertFalse("another taf", PhoneConnectCheck.cardOk(card, "taf-ffff0000000000000000", agent, line))
    assertFalse("no agent", PhoneConnectCheck.cardOk(card, id, "", line))
  }
}
