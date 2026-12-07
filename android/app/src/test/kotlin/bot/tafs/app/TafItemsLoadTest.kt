package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf's items as the model reads them (docs/android-app.md, "A taf's items"): the first page, then More's pages under it with no
 * id twice, a failure that keeps what's drawn, a 404 that is no items, and a More with no next that reads nothing. Fails when More
 * replaces what's drawn (plant: `page.items` in place of `page.after(now.items)`), or when a failure empties the panel.
 */
class TafItemsLoadTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val t0 = Instant.parse("2026-12-07T09:00:00Z")
  private val path = "GET /v1/tafs/taf_1/items"

  private suspend fun model(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage","holds.answer"]}""")
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""",
    )
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0 }, start = false).also { it.restore(); it.refresh() }
  }

  private fun item(id: String) =
    """{"id":"$id","title":{"text":"Item $id"},"state":{"code":"done","label":"Done","tone":"done"},"source":{"line":"by Refunds"}}"""

  private fun page(vararg ids: String, next: String? = null) =
    """{"items":[${ids.joinToString(",") { item(it) }}]""" + (next?.let { ""","next":"$it"""" } ?: "") + "}"

  private fun AppModel.ids() = tafItems.value["refunds-1"]?.items?.map { it.id }

  @Test fun moreAddsTheNextPageUnderWhatsDrawnWithNoIdTwice() = runTest {
    val m = model()
    transport.answer(path, 200, page("a", "b", next = "c1"))
    transport.answer(path, 200, page("b", "c"))
    m.loadItems("refunds-1")
    assertEquals(listOf("a", "b"), m.ids())
    assertEquals("c1", m.tafItems.value["refunds-1"]?.next)
    m.loadItems("refunds-1", more = true)
    // "b" changed between the reads and came back on page 2: drawn once, where it was.
    assertEquals(listOf("a", "b", "c"), m.ids())
    assertNull(m.tafItems.value["refunds-1"]?.next)
    assertFalse(m.tafItems.value["refunds-1"]!!.loading)
    // More asked by the cursor tafs cloud named, as a query value.
    assertTrue(transport.requestsTo(path).last().url.endsWith("/v1/tafs/taf_1/items?cursor=c1"))
  }

  @Test fun moreWithNoNextReadsNothing() = runTest {
    val m = model()
    transport.answer(path, 200, page("a"))
    m.loadItems("refunds-1")
    m.loadItems("refunds-1", more = true)
    assertEquals(1, transport.requestsTo(path).size)
    assertEquals(listOf("a"), m.ids())
  }

  @Test fun aFailureKeepsWhatsDrawn() = runTest {
    val m = model()
    transport.answer(path, 200, page("a", next = "c1"))
    transport.answer(path, 500, """{"error":"internal"}""")
    m.loadItems("refunds-1")
    m.loadItems("refunds-1", more = true)
    assertEquals(listOf("a"), m.ids())
    // More stays, so it can be asked again.
    assertEquals("c1", m.tafItems.value["refunds-1"]?.next)
    assertFalse(m.tafItems.value["refunds-1"]!!.loading)
  }

  /** An older tafs cloud, or its switch off: the route is a 404, which is no items, and the panel draws nothing. */
  @Test fun aNotFoundIsNoItems() = runTest {
    val m = model()
    transport.answer(path, 404, """{"error":"not_found"}""")
    m.loadItems("refunds-1")
    val kept = m.tafItems.value["refunds-1"]!!
    assertTrue(kept.items.isEmpty())
    assertNull(kept.next)
  }

  /** A taf with no tafs cloud id (the sample) reads nothing. */
  @Test fun aTafNotOnTafsCloudReadsNothing() = runTest {
    val m = model()
    m.loadItems("no-such-taf")
    assertTrue(transport.requestsTo(path).isEmpty())
    assertNull(m.tafItems.value["no-such-taf"])
  }
}
