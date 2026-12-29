@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.Home
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.NeedsYouRef
import bot.tafs.app.kiff.SignInItem
import bot.tafs.app.signing.ApprovalSigning
import bot.tafs.app.views.inNeedsYouOrder
import java.io.File
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Needs you's one order (`needs_you_order` on Home, docs/api.md): made once by tafs cloud for every app, newest first, each part
 * by its list and its id there. The app draws its rows in it and sorts nothing; with none sent, it draws them as before.
 */
class NeedsYouOrderTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer: ApprovalSigning = softwareSigner(auth)

  private fun ref(list: String, id: String) = NeedsYouRef(list, id)

  // MARK: Read as sent

  @Test fun eachPartIsReadOnItsOwnAndOneThatDoesntReadIsLeftOut() {
    val home = KiffClient.json.decodeFromString<Home>(
      """{"tafs":[],"others":[],"removing":[],"needs_you_order":[
        {"list":"sign_ins","id":"sign_in_stopped:taf-a:grt_cloud:shop.example"},
        {"list":"kiff_held","id":"ce_1"},
        {"list":"","id":"x"},{"list":"doors"},{"list":"refusals","id":7},"nonsense",
        {"list":"coach_waiting","id":"s1","since":"2026-12-29T10:00:00Z"}]}""",
    )
    assertEquals(
      listOf(ref("sign_ins", "sign_in_stopped:taf-a:grt_cloud:shop.example"), ref("kiff_held", "ce_1"), ref("coach_waiting", "s1")),
      home.needsYouOrder,
    )
  }

  @Test fun aHomeWithNoOrderHasNoneAndAnOrderThatIsntAListIsNone() {
    assertEquals(emptyList<NeedsYouRef>(), KiffClient.json.decodeFromString<Home>("""{"tafs":[],"others":[],"removing":[]}""").needsYouOrder)
    assertEquals(emptyList<NeedsYouRef>(), KiffClient.json.decodeFromString<Home>("""{"tafs":[],"others":[],"removing":[],"needs_you_order":{"list":"x"}}""").needsYouOrder)
  }

  @Test fun aSignInsIdIsReadAndNoneFromATafsCloudBeforeIt() {
    val words = """"words":{"title":"t","line":"l","sign_in":"Sign in again","later":"Later","skip":"Skip this run"}"""
    val withId = KiffClient.json.decodeFromString<SignInItem>("""{"id":"sign_in_soon:taf-a:grt_cloud:portal.example","kind":"sign_in_soon","grant":"grt_cloud","site":"portal.example",$words}""")
    assertEquals("sign_in_soon:taf-a:grt_cloud:portal.example", withId.id)
    val without = KiffClient.json.decodeFromString<SignInItem>("""{"kind":"sign_in_soon","grant":"grt_cloud","site":"portal.example",$words}""")
    assertEquals("", without.id)
  }

  // MARK: Drawn in it

  private data class Row(val name: String, val refs: List<NeedsYouRef>)

  @Test fun theRowsStandWhereTheOrderNamesThemANewerOneFirstAndAKnockLast() {
    val rows = listOf(
      Row("step", listOf(ref("your_steps", "h1"))),
      Row("held", listOf(ref("kiff_held", "ce_1"))),
      Row("knock", emptyList()),
      Row("signIn", listOf(ref("sign_ins", "si_1"))),
      Row("coach", listOf(ref("coach_waiting", "s1"))),
    )
    val order = listOf(ref("sign_ins", "si_1"), ref("kiff_held", "ce_1"), ref("your_steps", "h1"))
    // The Coach chat has a name the order doesn't hold yet: it came after Home was read, so it's the newest. The knock has none.
    assertEquals(listOf("coach", "signIn", "held", "step", "knock"), inNeedsYouOrder(rows, order) { it.refs }.map { it.name })
  }

  @Test fun aRowNamedInEitherOfTwoListsTakesItsFirstPlace() {
    val rows = listOf(Row("other", listOf(ref("refusals", "r1"))), Row("turn", listOf(ref("your_turns", "hd"), ref("held_sends", "hd"))))
    assertEquals(listOf("turn", "other"), inNeedsYouOrder(rows, listOf(ref("held_sends", "hd"), ref("refusals", "r1"))) { it.refs }.map { it.name })
  }

  @Test fun withNoOrderTheRowsAreAsTheyCame() {
    val rows = listOf(Row("a", listOf(ref("kiff_held", "2"))), Row("b", listOf(ref("kiff_held", "1"))))
    assertEquals(listOf("a", "b"), inNeedsYouOrder(rows, emptyList()) { it.refs }.map { it.name })
  }

  @Test fun theScreenDrawsEveryRowInTheOrderAndTheModelKeepsItFromHome() {
    val view = File("src/main/kotlin/bot/tafs/app/views/NeedsYouView.kt").readText()
    assertTrue("one list, in the order", view.contains("items(inNeedsYouOrder(rows, order) { it.refs }, key = { it.key }) { row -> row.draw() }"))
    for (list in listOf("your_steps", "phone_lines", "reconnects", "coach_waiting", "card_unit_exceptions", "kiff_held", "your_turns", "held_sends", "sign_ins", "refusals", "replies_waiting", "doors")) {
      assertTrue("$list is named", view.contains("ref(\"$list\""))
    }
    val main = File("src/main/kotlin/bot/tafs/app/MainActivity.kt").readText()
    assertTrue(main.contains("order = needsYouOrder,") && main.contains("val needsYouOrder by model.needsYouOrder.collectAsState()"))
  }

  @Test fun theModelKeepsTheOrderAsHomeSentIt() = runTest {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[],"needs_you_order":[{"list":"coach_waiting","id":"s2"},{"list":"coach_waiting","id":"s1"}]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    val m = testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, start = false, scope = backgroundScope).also { it.restore() }
    assertEquals(listOf(ref("coach_waiting", "s2"), ref("coach_waiting", "s1")), m.needsYouOrder.value)
  }
}
