package bot.tafs.app

import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.RunResult
import bot.tafs.app.kiff.TafResult
import java.io.File
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf's run result as tafs cloud serves it (`vectors/taf-result.json`'s `served`), read by the phone. Every served case reads
 * to the card it holds, word for word; tafs cloud's own checks (caps, plain text) are pinned by its runner, not repeated here.
 * Fails when a served result is dropped or a word is changed on the way (plant: the summary's fields left out).
 */
class TafResultVectorTest {
  private val cases = KiffClient.json.parseToJsonElement(File("../../vectors/taf-result.json").readText()).jsonObject
    .getValue("cases").jsonArray.map { it.jsonObject }

  private fun JsonObject.s(name: String) = (this[name] as? JsonPrimitive)?.content

  @Test fun everyServedResultReadsAsTafsCloudServedIt() {
    val served = cases.filter { it["served"] !is JsonNull && it["served"] != null }
    assertTrue("the vector has served results", served.size >= 5)
    for (c in served) {
      val name = c.getValue("name").jsonPrimitive.content
      val s = c.getValue("served").jsonObject
      val read = assertNotNullAnd(name, TafResult.read(s))
      assertEquals(name, s.s("kind"), read.kind.name)
      assertEquals(name, s.s("title"), read.title)
      val spoken = s.getValue("spoken").jsonObject
      assertEquals(name, spoken.s("short"), read.short)
      assertEquals(name, spoken.s("more"), read.more)
      val body = s["body"] as? JsonObject
      when (read.kind) {
        TafResult.Kind.summary -> {
          assertEquals(name, body?.s("text"), read.text)
          val fields = (body?.get("fields") as? JsonArray).orEmpty().map { it.jsonObject.s("label") to it.jsonObject.s("value") }
          assertEquals(name, fields, read.fields)
        }
        TafResult.Kind.list -> assertEquals(name, body!!.getValue("items").jsonArray.map { it.jsonPrimitive.content }, read.items)
        TafResult.Kind.table -> {
          assertEquals(name, body!!.getValue("columns").jsonArray.map { it.jsonPrimitive.content }, read.columns)
          assertEquals(name, body.getValue("rows").jsonArray.map { r -> r.jsonArray.map { it.jsonPrimitive.content } }, read.rows)
        }
        TafResult.Kind.file -> {
          val f = s.getValue("file").jsonObject
          assertEquals(name, f.s("id"), read.file?.id)
          assertEquals(name, f.s("name"), read.file?.name)
          assertEquals(name, s.s("of"), read.of?.name)
        }
        TafResult.Kind.other -> error("$name: a served kind read as unknown")
      }
    }
  }

  /** No result served (tafs cloud refused it): the card is the run's plain answer. */
  /** Plant: ▶ on a working run's result, or on a plain answer, fails here. */
  @Test fun readAloudFollowsTheVectorsByStateAndResult() {
    val file = KiffClient.json.parseToJsonElement(File("../../vectors/taf-result.json").readText()).jsonObject
    val rows = file.getValue("read_aloud").jsonObject.getValue("cases").jsonArray.map { it.jsonObject }
    assertEquals("every state, with and without a result", RunResult.State.entries.size * 2, rows.size)
    val served = cases.first { it["served"] is JsonObject }.getValue("served")
    for (r in rows) {
      val state = r.getValue("state").jsonPrimitive.content
      val withResult = r.getValue("result").jsonPrimitive.content.toBooleanStrict()
      val item = assertNotNullAnd(state, RunResult.read(buildJsonObject {
        put("id", "result.r"); put("at", "2026-12-07T08:00:00Z"); put("state", state)
        if (withResult) put("result", served) else put("answer", "Done.")
      }))
      assertEquals("$state, result $withResult", r.getValue("read_aloud").jsonPrimitive.content.toBooleanStrict(), item.readsAloud)
    }
  }

  @Test fun noServedResultIsNoCard() {
    val none = cases.filter { it["served"] is JsonNull }
    assertTrue("the vector has refused results", none.isNotEmpty())
    for (c in none) assertNull(c.getValue("name").jsonPrimitive.content, TafResult.read(c["served"]))
  }

  /** A kind a later tafs cloud serves, which this app doesn't know: its title and short line, nothing lost. */
  @Test fun aKindThisAppDoesntKnowKeepsItsTitleAndShortLine() {
    val read = TafResult.read(KiffClient.json.parseToJsonElement("""{"kind":"chart","title":"Sales","spoken":{"short":"Up 4%."},"body":{"x":1}}"""))
    assertEquals(TafResult(TafResult.Kind.other, "Sales", "Up 4%."), read)
  }

  /** The thread's item: its state, where it came from, and the plain answer when there's no result. */
  @Test fun aRunsItemReadsItsStateAndItsAnswer() {
    val item = buildJsonObject {
      put("id", "result.run_1"); put("at", "2026-12-07T08:00:00Z"); put("session", "s1"); put("run", "run_1")
      put("from", "By Outlook · new email"); put("state", "waiting"); put("waits_on", "app")
      put("answer", "Two emails, one refund."); put("answer_cut", true)
    }
    val read = assertNotNullAnd("item", RunResult.read(item))
    assertEquals(RunResult.State.waiting, read.state)
    assertTrue(read.waitsOnApp)
    assertEquals("By Outlook · new email", read.from)
    assertEquals("Two emails, one refund.", read.answer)
    assertTrue(read.answerCut)
    assertNull(read.result)
    // `answer_cut` is a boolean: the word "true" isn't one.
    assertTrue(!RunResult.read(buildJsonObject { put("id", "result.r"); put("at", "2026-12-07T08:00:00Z"); put("state", "done"); put("answer", "x"); put("answer_cut", "true") })!!.answerCut)
    // A state this app doesn't know, or no id: left out.
    assertNull(RunResult.read(buildJsonObject { put("id", "result.r"); put("at", "2026-12-07T08:00:00Z"); put("state", "paused") }))
    assertNull(RunResult.read(buildJsonObject { put("at", "2026-12-07T08:00:00Z"); put("state", "done") }))
  }

  /** A done run with neither a result nor an answer has nothing to show; any other state, or an answer, does. */
  @Test fun aDoneRunWithNothingIsEmpty() {
    fun run(state: String, answer: String? = null) = RunResult.read(buildJsonObject {
      put("id", "result.r"); put("at", "2026-12-07T08:00:00Z"); put("state", state); answer?.let { put("answer", it) }
    })!!
    assertTrue(run("done").empty)
    assertTrue(!run("done", answer = "Two emails.").empty)
    // A blank answer is none: the reader trims it away.
    assertTrue(run("done", answer = "   ").empty)
    assertTrue(!run("stopped").empty)
    assertTrue(!run("working").empty)
    assertTrue(!run("waiting").empty)
  }

  private fun <T> assertNotNullAnd(what: String, value: T?): T { assertNotNull(what, value); return value!! }
}
