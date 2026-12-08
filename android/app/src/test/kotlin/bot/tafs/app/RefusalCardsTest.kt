@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.RefusalItem
import bot.tafs.app.signing.ApprovalSigning
import java.io.File
import java.time.Instant
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Needs you's refusal cards (docs/android-app.md › Needs you): Home lists a taf's fill and click that KIFF refused because it's
 * closed on its Card, as tafs cloud serves it (contracts/home-refusals.json), every word tafs cloud's. One this build can't act on
 * is left out, and another account's are never shown. The app decides nothing about them. A fake KIFF and tafs cloud stand in.
 */
class RefusalCardsTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val t0 = Instant.parse("2026-10-29T10:00:00Z")
  private val signer: ApprovalSigning = softwareSigner(auth) { t0 }

  /** The contract's refusal, as tafs cloud's tests wrote it. */
  private val served: String =
    KiffClient.json.parseToJsonElement(File("../../contracts/home-refusals.json").readText()).jsonObject
      .getValue("answer").jsonObject.getValue("refusals").toString()

  private fun reads(refusals: String = served) {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[],"refusals":$refusals}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also {
      it.restore()
      it.refresh()
    }
  }

  @Test fun homeListsTheContractsRefusalInTafsCloudsWords() = runTest {
    reads()
    val m = model()
    val item = m.refusals.value.single()
    assertEquals("refusal:run2:browse_act", item.id)
    assertEquals(RefusalItem.OPEN_CARD, item.action)
    assertEquals("taf-aaaa0000000000000000", item.ask.taf)
    assertEquals("Rae: It needs to fill in and click on decathlon.fr. Add it to its Card.", item.ask.message)
    assertEquals("It needs to fill in and click on decathlon.fr", item.words.title)
    assertEquals("Its Card doesn't allow it yet. Coach drafts the change for you to sign.", item.words.body)
    assertEquals("Add it to its Card", item.words.add)
  }

  @Test fun oneItCantActOnIsLeftOutAndARepeatIsOne() = runTest {
    val one = KiffClient.json.parseToJsonElement(served).let { (it as kotlinx.serialization.json.JsonArray).single().toString() }
    // Another action, another kind, no ask, no button's words, no id, and the same id twice: only the first good one stays.
    val bad = listOf(
      one.replace("\"open_card\"", "\"allow_page\""),
      one.replace("\"kind\":\"refusal\"", "\"kind\":\"notice\"").replace("refusal:run2", "refusal:run3"),
      one.replace("\"message\":\"Rae: It needs to fill in and click on decathlon.fr. Add it to its Card.\"", "\"message\":\"\"").replace("refusal:run2", "refusal:run4"),
      one.replace("\"add\":\"Add it to its Card\"", "\"add\":\"\"").replace("refusal:run2", "refusal:run5"),
      one.replace("\"id\":\"refusal:run2:browse_act\"", "\"id\":\"\""),
      "{\"kind\":\"refusal\"}",
    )
    reads("[" + (listOf(one) + bad + one).joinToString(",") + "]")
    val m = model()
    assertEquals(listOf("refusal:run2:browse_act"), m.refusals.value.map { it.id })
  }

  @Test fun aHomeWithNoneListsNone() = runTest {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    val m = model()
    assertTrue(m.refusals.value.isEmpty())
  }

  @Test fun anotherAccountNeverSeesTheLastOnesRefusals() = runTest {
    reads()
    val m = model()
    assertEquals(1, m.refusals.value.size)
    m.signOut(tellKiff = false)
    assertTrue("a sign-out empties them", m.refusals.value.isEmpty())

    val n = model()
    assertEquals(1, n.refusals.value.size)
    // The new account's Home has none: while its read is on its way, the last account's card is already gone.
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.hold("GET /v1/home")
    val switching = launch { n.useSession("at_2", "t_02") }
    testScheduler.runCurrent()
    assertTrue("a new session never shows the last one's", n.refusals.value.isEmpty())
    transport.release("GET /v1/home")
    switching.join()
    assertTrue("and its own Home has none", n.refusals.value.isEmpty())
  }

  @Test fun itsButtonWritesTafsCloudsAskInCoachAndSendsNothing() = runTest {
    reads()
    val m = model()
    val item = m.refusals.value.single()
    val before = transport.requests.size
    m.askCoachAbout(item.ask.taf, item.ask.message)
    assertTrue("Coach opens", m.state.value.coachRequested)
    assertEquals(item.ask.message, m.state.value.drafts[bot.tafs.app.app.COACH_CHAT])
    // Writing the ask sends nothing: the owner sends it, and signs Coach's draft of the change there.
    assertTrue(transport.requests.drop(before).none { it.method == "POST" })
  }
}
