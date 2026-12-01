package bot.tafs.app

import bot.tafs.app.kiff.DoorSendCheck
import bot.tafs.app.kiff.KiffClient
import java.io.File
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf's door tools and their Cards (`send_connect`, docs/doors.md, "Connecting them") against the shared vector
 * (vectors/door-send-connect.json, which tafs cloud's tests and the other apps read too): the phone signs a connect batch or a
 * Cards draft only when it's no looser than the step's words say.
 */
class DoorSendCheckTest {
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

  @Test fun eachCaseOfTheSharedVectorIsSignedOrRefusedAsItSays() {
    val v = KiffClient.json.parseToJsonElement(File("../../vectors/door-send-connect.json").readText()).jsonObject
    val base = v.getValue("base").jsonPrimitive.content
    val taf = v.getValue("taf").jsonObject
    val id = taf.getValue("id").jsonPrimitive.content
    val agent = taf.getValue("kiff_agent").jsonPrimitive.content
    val paired = v.getValue("paired").jsonArray.map { it.jsonPrimitive.content }
    val cases = v.getValue("cases").jsonArray.map { it.jsonObject }
    assertTrue(cases.size >= 30)
    for (c in cases) {
      val on = c.getValue("on").jsonPrimitive.content
      var doc: JsonElement = v.getValue(on)
      for ((pointer, value) in c.getValue("set").jsonObject) doc = setAt(doc, pointer.split("/").drop(1), value)
      val ok = when (on) {
        "connect" -> DoorSendCheck.connectOk(doc, base, id)
        "card" -> DoorSendCheck.cardOk(doc, id, agent, paired)
        else -> error(on)
      }
      assertEquals(c.getValue("name").jsonPrimitive.content, c.getValue("ok").jsonPrimitive.content.toBooleanStrict(), ok)
    }
  }

  /** The base is this app's own: the same batch read against another configured tafs cloud is refused. */
  @Test fun theBaseIsTheAppsOwnNeverTheBodys() {
    val v = KiffClient.json.parseToJsonElement(File("../../vectors/door-send-connect.json").readText()).jsonObject
    val id = v.getValue("taf").jsonObject.getValue("id").jsonPrimitive.content
    assertTrue(DoorSendCheck.connectOk(v.getValue("connect"), "https://cloud.tafs.example/", id))
    assertFalse(DoorSendCheck.connectOk(v.getValue("connect"), "https://cloud.tafs.kiff.dev", id))
    assertFalse("another taf", DoorSendCheck.connectOk(v.getValue("connect"), "https://cloud.tafs.example", "taf-0000"))
  }
}
