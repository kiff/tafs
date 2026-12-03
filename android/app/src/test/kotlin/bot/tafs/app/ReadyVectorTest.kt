package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Ready
import bot.tafs.app.views.showsReady
import java.io.File
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The shared Get tafs ready vector (vectors/ready-read.json): what Home draws from tafs cloud's `GET /v1/ready` for each case, the
 * steps in order (known ids only, each once, `done` only for "done"), the count, whether it's complete and whether it shows. Each
 * case is a contract's answer with its pointers set, then removed. The same cases every app reads, so no app counts differently.
 */
class ReadyVectorTest {
  private val vector = KiffClient.json.parseToJsonElement(File("../../vectors/ready-read.json").readText()).jsonObject
  private val cases = vector.getValue("cases").jsonArray.map { it.jsonObject }

  private fun contract(c: JsonObject) =
    KiffClient.json.parseToJsonElement(File("../../" + c.getValue("contract").jsonPrimitive.content).readText()).jsonObject

  /** RFC 6901 tokens of a pointer. */
  private fun tokens(pointer: String) = pointer.split("/").drop(1).map { it.replace("~1", "/").replace("~0", "~") }

  /** [doc] with [value] at [path] (null: removed there); an index one past an array's end appends. */
  private fun at(doc: JsonElement, path: List<String>, value: JsonElement?): JsonElement {
    val key = path.first()
    return when (doc) {
      is JsonObject -> {
        val rest = doc.toMutableMap()
        if (path.size == 1) { if (value == null) { check(key in rest) { "no $key" }; rest.remove(key) } else rest[key] = value }
        else rest[key] = at(rest.getValue(key), path.drop(1), value)
        JsonObject(rest)
      }
      is JsonArray -> {
        val rest = doc.toMutableList()
        val i = key.toInt()
        if (path.size == 1) {
          when {
            value == null -> rest.removeAt(i)
            i == rest.size -> rest.add(value)
            else -> rest[i] = value
          }
        } else rest[i] = at(rest[i], path.drop(1), value)
        JsonArray(rest)
      }
      else -> error("no ${path.joinToString("/")}")
    }
  }

  private fun answer(c: JsonObject): JsonElement {
    var doc: JsonElement = contract(c).getValue("answer")
    c["set"]?.jsonObject?.forEach { (pointer, value) -> doc = at(doc, tokens(pointer), value) }
    c["remove"]?.jsonArray?.forEach { doc = at(doc, tokens(it.jsonPrimitive.content), null) }
    return doc
  }

  /**
   * An answer with no checklist to read (steps that aren't a list, or no steps field) is a failed read, as the reference walk and
   * the desktops have it: `ready()` throws, so Home keeps what it showed, none on a first read.
   */
  @Test fun anAnswerWithNoStepsListIsAFailedRead() = runTest {
    for (body in listOf("""{"steps":"plan","left":2}""", """{"left":2}""")) {
      val transport = FakeTransport()
      transport.answer("GET /v1/ready", 200, body)
      val failed = runCatching { bot.tafs.app.kiff.TafsCloud(transport).apply { token = "at_1" }.ready() }
      assertTrue(body, failed.isFailure)
    }
  }

  @Test fun everyCaseOfTheSharedVector() {
    check(cases.size >= 11) { "the vector has ${cases.size} cases" }
    for (c in cases) {
      val name = c.getValue("name").jsonPrimitive.content
      val want = c.getValue("expect").jsonObject
      // As the app reads it: tafs cloud's answer, or nothing when it can't be read (the checklist isn't drawn).
      val ready = Ready.read(answer(c))
      val steps = want["steps"]
      if (steps == null || steps is JsonNull) {
        // No checklist to read: a failed read, never an empty checklist that would clear what Home showed.
        assertNull(name, ready)
      } else {
        val drawn = ready?.shown.orEmpty().map { Triple(it.id, it.done, it.optional) }
        val expected = steps.jsonArray.map { s ->
          val o = s.jsonObject
          Triple(o.getValue("id").jsonPrimitive.content, o.getValue("done").jsonPrimitive.boolean, o.getValue("optional").jsonPrimitive.boolean)
        }
        assertEquals(name, expected, drawn)
      }
      assertEquals(name, want.getValue("done").jsonPrimitive.int, ready?.done ?: 0)
      assertEquals(name, want.getValue("total").jsonPrimitive.int, ready?.required?.size ?: 0)
      assertEquals(name, want.getValue("complete").jsonPrimitive.boolean, ready?.complete ?: false)
      assertEquals(name, want.getValue("shows").jsonPrimitive.boolean, showsReady(ready, hidden = false))
    }
  }
}
