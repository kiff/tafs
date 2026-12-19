package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.AllowOffer
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.HoldAllow
import java.io.File
import java.net.URI
import java.time.Instant
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * "Allow this from now on" on a held call (docs/allow-from-now-on.md): the app's own rule for the button, tafs cloud's offer made
 * on the tap, and one signature only over KIFF's draft as the phone read it, when it is what was offered. Fakes stand in for KIFF and
 * tafs cloud.
 */
class AllowFromNowOnTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-11-12T09:00:00Z")

  /** A held call as KIFF serves it, with its answer on "Allow this from now on" ([allowable]; null: a KIFF from before it). */
  private fun held(breaches: String = """[{"outcome":"per_action_exceeded","limit":15000,"quantity":"amount","unit":"EUR","scale":2}]""", kind: String = "", allowable: Boolean? = true) =
    """{"id":"ce_9","subject":"refunds-1","action":"create_refund","title":"Refund a payment","entity_id":"ch_1","accounting_version":3,
       "reason_text":"Over the Card's limit for one action","breaches":$breaches,"parameters":{"amount":32000},"created_at":"2026-11-12T09:00:00Z","expires_at":"2099-01-01T00:00:00Z"$kind${allowable?.let { ",\"allowable\":$it" } ?: ""}}"""

  private val home = """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}"""

  private fun reads(held: String = held(), capabilities: String = """"holds.answer","cards.manage","holds.allow"""") {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":[$capabilities]}""")
    transport.answer("GET /v1/home", 200, home)
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[$held]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true}}}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore(); it.refresh() }
  }

  private val allow = "POST /v1/tafs/taf_1/holds/ce_9/allow"
  private val confirm = "POST /v1/me/agent-drafts/dr_9/confirm"

  private val offer =
    """{"offer":{"changes":[{"mandate_id":"c1","kind":"per_action","before":15000,"after":32000,"unit":"EUR",
       "words_before":"Refunds up to €150 each","words_after":"Refunds up to €320 each","rounded":false}],
       "would":{"calls":4,"words":"With this Card, 4 more refunds would have gone out on their own (€1,180)"},
       "draft":"dr_9","confirm_key":"critical","send_held":true,"round":{"after":35000,"words":"€350"}}}"""

  /** KIFF's draft: card c1 revised with its per-call limit at [max], and anything else [extra] adds. */
  private fun draft(max: Long = 32000, extra: String = "", retires: String = "") =
    """{"id":"dr_9","agent_id":"refunds-1","status":"draft","version":"v7","cards":[
       {"revises":"c1","grants":[{"action":"create_refund","per_action_max":[{"quantity":"amount","max":$max,"unit":"EUR","scale":2}]}],
        "current":{"grants":[{"action":"create_refund","per_action_max":[{"quantity":"amount","max":15000,"unit":"EUR","scale":2}]}],"lines":["Refunds up to €150 each"]},
        "lines":["Refunds up to €${max / 100} each"]}$extra]$retires}"""

  private fun parsedDraft(json: String) = KiffClient.json.decodeFromString<AgentDraft>(json)
  private fun parsedOffer(json: String = offer) = KiffClient.json.decodeFromString<bot.tafs.app.kiff.AllowAnswer>(json).offer!!

  /** Whether the phone would sign [draft] for held call ce_9 (create_refund, refunds-1), offered [o]. */
  private fun signs(draft: String, o: AllowOffer = parsedOffer(), agent: String = "refunds-1") =
    HoldAllow.matches(parsedDraft(draft), o, agent, "ce_9", "create_refund")

  /** A draft with one Card c1, its terms [now] and in force [was], each a Card's JSON body. */
  private fun card(now: String, was: String, from: String = "") =
    """{"id":"dr_9","agent_id":"refunds-1","status":"draft","version":"v7"$from,"cards":[{"revises":"c1",$now,"lines":["Refunds, as KIFF words them"],"current":{$was,"lines":["Refunds, as they are"]}}]}"""

  private val cap = """{"quantity":"amount","max":15000,"unit":"EUR","scale":2}"""
  private val raised = """{"quantity":"amount","max":32000,"unit":"EUR","scale":2}"""
  private fun refund(vararg caps: String) = """{"action":"create_refund","per_action_max":[${caps.joinToString(",")}]}"""
  private val day = """{"quantity":"amount","limit":50000,"window":"day","unit":"EUR","scale":2}"""

  private fun totalOffer(after: Long = 60000, unit: String = "EUR") = parsedOffer(
    """{"offer":{"changes":[{"mandate_id":"c1","kind":"total","before":50000,"after":$after,"unit":"$unit","words_before":"","words_after":""}],
       "draft":"dr_9","confirm_key":"critical","send_held":true}}""",
  )

  // MARK: Openings (K4)

  /**
   * KIFF may fill a draft's openings (a category the Card opens: irreversible, delete, money). This phone draws no line for one,
   * so a draft that opens anything the Card in force doesn't is never what was offered, and nothing is signed.
   */
  @Test fun aDraftThatOpensACategoryTheOfferDidntNameIsntSigned() {
    val opens = ""","opens":[{"class":"money"}]"""
    assertTrue("as offered", signs(card(now = """"grants":[${refund(raised)}]""", was = """"grants":[${refund(cap)}]""")))
    assertFalse("an opening filled", signs(card(now = """"grants":[${refund(raised).dropLast(1)}$opens}]""", was = """"grants":[${refund(cap)}]""")))
    // An opening the Card in force already has, kept as it is: the same terms.
    assertTrue(
      "kept",
      signs(card(now = """"grants":[${refund(raised).dropLast(1)}$opens}]""", was = """"grants":[${refund(cap).dropLast(1)}$opens}]""")),
    )
  }

  // MARK: The app's own rule for the button

  @Test fun theButtonShowsOnAHoldACardChangeCanLiftForWhoeverManagesCards() = runTest {
    reads()
    val m = model()
    val call = m.state.value.held.single()
    assertTrue(m.state.value.offersAllow(call))
    assertTrue("no request is made to draw it", transport.requestsTo(allow).isEmpty())
  }

  /** Whether a Card change can lift the hold is KIFF's answer: on a hold the app would once have offered it, KIFF's no stands. */
  @Test fun noButtonWhereKiffSaysNo() = runTest {
    reads(held = held(allowable = false))
    assertFalse(model().let { it.state.value.offersAllow(it.state.value.held.single()) })
  }

  /** A KIFF from before it serves `allowable`: no answer, no button. */
  @Test fun noButtonWithoutKiffsAnswer() = runTest {
    reads(held = held(allowable = null))
    assertFalse(model().let { it.state.value.offersAllow(it.state.value.held.single()) })
  }

  /** KIFF's yes on a hold one of whose fields didn't read: never offered, since the person couldn't see what it allows. */
  @Test fun noButtonOnAHoldThatDoesntReadEvenWhereKiffSaysYes() = runTest {
    reads(held = held(kind = ""","summary":["not words"]"""))
    val m = model()
    val call = m.state.value.held.single()
    assertTrue(call.unreadable)
    assertFalse(m.state.value.offersAllow(call))
    assertFalse(m.openAllowNow(call))
  }

  @Test fun noButtonUntilKiffSaysItsLive() = runTest {
    // Before KIFF's draft for it answers, KIFF's /v1/me doesn't list holds.allow: no button, so no tap into a 404.
    reads(capabilities = """"holds.answer","cards.manage"""")
    val m = model()
    assertFalse(m.state.value.offersAllow(m.state.value.held.single()))
    assertTrue(transport.requestsTo(allow).isEmpty())
  }

  @Test fun noButtonWithoutCardsManage() = runTest {
    reads(capabilities = """"holds.answer"""")
    assertFalse(model().let { it.state.value.offersAllow(it.state.value.held.single()) })
  }

  // MARK: The device signs what the person saw

  @Test fun aDraftThatCarriesExactlyTheOfferedChangeMatches() {
    assertTrue(signs(draft()))
  }

  @Test fun aDraftWithAnotherFigureAnotherCardChangedARetiredCardOrANewCardIsNotWhatWasOffered() {
    assertFalse("another figure", signs(draft(max = 50000)))
    val otherCard = """,{"revises":"c2","grants":[{"action":"list_charges"}],"current":{"grants":[{"action":"list_charges"},{"action":"create_refund"}]}}"""
    assertFalse("another Card changed", signs(draft(extra = otherCard)))
    assertFalse("a Card retired", signs(draft(retires = ""","retires":[{"id":"c3"}]""")))
    val newCard = """,{"grants":[{"action":"create_refund"}]}"""
    assertFalse("a Card that revises none in force", signs(draft(extra = newCard)))
    val unchanged = """,{"revises":"c2","unchanged":true,"current":{"grants":[{"action":"list_charges"}]},"grants":[{"action":"list_charges"}]}"""
    assertTrue("a Card left as it is doesn't count", signs(draft(extra = unchanged)))
  }

  @Test fun aChangeOfAKindTheContractDoesntNameIsNeverSigned() {
    val unknown = parsedOffer().let { it.copy(changes = it.changes.map { c -> c.copy(kind = "something_new") }) }
    assertFalse(signs(draft(), unknown))
  }

  @Test fun theChangedCardReadsAsTheCardInForceWithOnlyTheOfferedFigureMoved() {
    val g = "\"grants\":"
    assertTrue("the offered cap, nothing else", signs(card("$g[${refund(raised)}]", "$g[${refund(cap)}]")))
    assertFalse("a second cap moved too", signs(card("$g[${refund(raised, cap.replace("amount", "count"))}]", "$g[${refund(cap, cap.replace("amount", "count").replace("15000", "3"))}]")))
    assertFalse("a cap added", signs(card("$g[${refund(raised, cap.replace("amount", "fee"))}]", "$g[${refund(cap)}]")))
    assertFalse("a cap taken away", signs(card("$g[${refund()}]", "$g[${refund(cap)}]")))
    val list = """{"action":"list_charges","per_action_max":[$cap]}"""
    assertFalse(
      "the cap moved on another action",
      signs(card("$g[${refund(cap)},${list.replace("15000", "32000")}]", "$g[${refund(cap)},$list]")),
    )
    assertFalse("an action added", signs(card("$g[${refund(raised)},{\"action\":\"delete_customer\"}]", "$g[${refund(cap)}]")))
    assertFalse("an action taken away", signs(card("$g[${refund(raised)}]", "$g[${refund(cap)},{\"action\":\"list_charges\"}]")))
    assertFalse("a total added", signs(card("$g[${refund(raised)}],\"aggregates\":[$day]", "$g[${refund(cap)}]")))
    assertFalse("a total's window changed", signs(card("$g[${refund(raised)}],\"aggregates\":[${day.replace("day\"", "week\"")}]", "$g[${refund(cap)}],\"aggregates\":[$day]")))
    assertFalse("a total's figure changed", signs(card("$g[${refund(raised)}],\"aggregates\":[${day.replace("50000", "90000")}]", "$g[${refund(cap)}],\"aggregates\":[$day]")))
    assertFalse("what happens past a limit changed", signs(card("$g[${refund(raised)}],\"on_exceed\":\"refuse\"", "$g[${refund(cap)}],\"on_exceed\":\"owner\"")))
    assertTrue("KIFF's lines and a grant's title are words, not terms", signs(card("$g[${refund(raised).replace("{", "{\"title\":\"Refund\",")}],\"lines\":[\"x\"]", "$g[${refund(cap)}],\"lines\":[\"y\"]")))
  }

  @Test fun theUnitMustBeTheOffersExactly() {
    val g = "\"grants\":"
    assertFalse("another currency", signs(card("$g[${refund(raised.replace("EUR", "USD"))}]", "$g[${refund(cap.replace("EUR", "USD"))}]")))
    val noUnit = parsedOffer().let { it.copy(changes = it.changes.map { c -> c.copy(unit = null) }) }
    assertFalse("an offer with no unit for a cap in euros", signs(card("$g[${refund(raised)}]", "$g[${refund(cap)}]"), noUnit))
  }

  @Test fun aTotalOrACountChangesOnlyItsFigureInItsWindow() {
    val g = "\"grants\":"
    val week = day.replace("day\"", "week\"")
    assertTrue(signs(card("$g[${refund(cap)}],\"aggregates\":[${day.replace("50000", "60000")},$week]", "$g[${refund(cap)}],\"aggregates\":[$day,$week]"), totalOffer()))
    assertFalse("another figure", signs(card("$g[${refund(cap)}],\"aggregates\":[${day.replace("50000", "70000")}]", "$g[${refund(cap)}],\"aggregates\":[$day]"), totalOffer()))
    assertFalse("the window moved with it", signs(card("$g[${refund(cap)}],\"aggregates\":[${day.replace("50000", "60000").replace("day\"", "week\"")}]", "$g[${refund(cap)}],\"aggregates\":[$day]"), totalOffer()))
    assertFalse("the cap moved too", signs(card("$g[${refund(raised)}],\"aggregates\":[${day.replace("50000", "60000")}]", "$g[${refund(cap)}],\"aggregates\":[$day]"), totalOffer()))
    assertFalse("another unit", signs(card("$g[${refund(cap)}],\"aggregates\":[${day.replace("50000", "60000")}]", "$g[${refund(cap)}],\"aggregates\":[$day]"), totalOffer(unit = "USD")))
    // Two totals at the same figure, a day's and a week's: the offer's window says which one moves.
    val weekSame = day.replace("day\"", "week\"")
    val inDay = totalOffer().let { t -> t.copy(changes = t.changes.map { it.copy(window = "day") }) }
    assertTrue(signs(card("$g[${refund(cap)}],\"aggregates\":[${day.replace("50000", "60000")},$weekSame]", "$g[${refund(cap)}],\"aggregates\":[$day,$weekSame]"), inDay))
    assertFalse("the week's moved instead", signs(card("$g[${refund(cap)}],\"aggregates\":[$day,${weekSame.replace("50000", "60000")}]", "$g[${refund(cap)}],\"aggregates\":[$day,$weekSame]"), inDay))
  }

  @Test fun aResourceChangeIsExactlyTheScopeInForcePlusTheOfferedValue() {
    val g = "\"grants\":"
    val resource = parsedOffer(
      """{"offer":{"changes":[{"mandate_id":"c1","kind":"resource","parameter":"customer","value":"cus_42","words_before":"","words_after":""}],
         "draft":"dr_9","confirm_key":"critical","send_held":true}}""",
    )
    fun scoped(vararg values: String) = refund(cap).dropLast(1) + ""","resources":{"parameter":"customer","values":[${values.joinToString(",") { "\"$it\"" }}]}}"""
    assertTrue(signs(card("$g[${scoped("cus_1", "cus_42")}]", "$g[${scoped("cus_1")}]"), resource))
    assertTrue("in any order", signs(card("$g[${scoped("cus_42", "cus_1")}]", "$g[${scoped("cus_1")}]"), resource))
    assertFalse("the scope as it was: not what was offered", signs(card("$g[${scoped("cus_1")}]", "$g[${scoped("cus_1")}]"), resource))
    assertFalse("another value with it", signs(card("$g[${scoped("cus_1", "cus_42", "cus_7")}]", "$g[${scoped("cus_1")}]"), resource))
    assertFalse("another value instead", signs(card("$g[${scoped("cus_1", "cus_7")}]", "$g[${scoped("cus_1")}]"), resource))
    assertFalse("the scope dropped: any customer", signs(card("$g[${refund(cap)}]", "$g[${scoped("cus_1")}]"), resource))
    assertFalse("a cap moved with it", signs(card("$g[${scoped("cus_1", "cus_42").replace("15000", "32000")}]", "$g[${scoped("cus_1")}]"), resource))
    val other = resource.copy(changes = resource.changes.map { it.copy(parameter = "invoice") })
    assertFalse("another parameter's scope", signs(card("$g[${scoped("cus_1", "cus_42")}]", "$g[${scoped("cus_1")}]"), other))
  }

  @Test fun everyOtherTermOfTheCardMustReadAsInForce() {
    // A draft that differs from the Card in force only in one more term, beside the offered cap: never signed.
    val g = "\"grants\":"
    fun withGrant(extra: String) = refund(raised).dropLast(1) + ",$extra}"
    fun inForceGrant(extra: String) = refund(cap).dropLast(1) + ",$extra}"
    val all = "\"entity_states\":[\"paid\"],\"next_steps\":[\"return_first\"],\"resources\":{\"parameter\":\"customer\",\"values\":[\"cus_1\"]}"
    assertTrue("the same states, steps and scope", signs(card("$g[${withGrant(all)}]", "$g[${inForceGrant(all)}]")))
    assertFalse("a state restriction dropped", signs(card("$g[${refund(raised)}]", "$g[${inForceGrant("\"entity_states\":[\"paid\"]")}]")))
    assertFalse("a state added", signs(card("$g[${withGrant("\"entity_states\":[\"paid\",\"open\"]")}]", "$g[${inForceGrant("\"entity_states\":[\"paid\"]")}]")))
    assertFalse("a next step added", signs(card("$g[${withGrant("\"next_steps\":[\"proof_first\"]")}]", "$g[${refund(cap)}]")))
    assertFalse("a scope widened", signs(card("$g[${withGrant("\"resources\":{\"parameter\":\"customer\",\"values\":[\"cus_1\",\"cus_2\"]}")}]", "$g[${inForceGrant("\"resources\":{\"parameter\":\"customer\",\"values\":[\"cus_1\"]}")}]")))
    assertFalse("a scope dropped", signs(card("$g[${refund(raised)}]", "$g[${inForceGrant("\"resources\":{\"parameter\":\"customer\",\"values\":[\"cus_1\"]}")}]")))
    val perItem = day.dropLast(1) + ",\"per\":\"invoice\"}"
    assertFalse("a per-item total made one total", signs(card("$g[${refund(raised)}],\"aggregates\":[$day]", "$g[${refund(cap)}],\"aggregates\":[$perItem]")))
    assertFalse("what a total counts", signs(card("$g[${refund(raised)}],\"aggregates\":[${day.dropLast(1)},\"measure\":\"attempts\"}]", "$g[${refund(cap)}],\"aggregates\":[$day]")))
    assertTrue("a sum counts what was done unless it says", signs(card("$g[${refund(raised)}],\"aggregates\":[${day.dropLast(1)},\"measure\":\"effects\"}]", "$g[${refund(cap)}],\"aggregates\":[$day]")))
    assertTrue("a window a draft doesn't name is the calendar day", signs(card("$g[${refund(raised)}],\"aggregates\":[${day.replace(",\"window\":\"day\"", "")}]", "$g[${refund(cap)}],\"aggregates\":[${day.replace("\"day\"", "\"calendar_day\"")}]")))
    assertFalse("valid for longer", signs(card("$g[${refund(raised)}],\"valid_until\":\"2027-12-31T00:00:00Z\"", "$g[${refund(cap)}],\"valid_until\":\"2026-12-31T00:00:00Z\"")))
    assertFalse("valid forever", signs(card("$g[${refund(raised)}]", "$g[${refund(cap)}],\"valid_until\":\"2026-12-31T00:00:00Z\"")))
    assertTrue("the same end, written another way", signs(card("$g[${refund(raised)}],\"valid_until\":\"2026-12-31T01:00:00+01:00\"", "$g[${refund(cap)}],\"valid_until\":\"2026-12-31T00:00:00Z\"")))
    assertFalse("valid from earlier", signs(card("$g[${refund(raised)}],\"valid_from\":\"2026-01-01T00:00:00Z\"", "$g[${refund(cap)}],\"valid_from\":\"2026-11-01T00:00:00Z\"")))
    assertFalse("another holder", signs(card("$g[${refund(raised)}],\"subjects\":[\"refunds-1\",\"payouts-1\"]", "$g[${refund(cap)}],\"subjects\":[\"refunds-1\"]")))
    assertTrue("holders not named keep the Card's", signs(card("$g[${refund(raised)}]", "$g[${refund(cap)}],\"subjects\":[\"refunds-1\"]")))
    val unchanged = """,{"revises":"c2","unchanged":true,"current":{"grants":[{"action":"list_charges"}],"valid_until":"2026-12-31T00:00:00Z"},"grants":[{"action":"list_charges"}]}"""
    assertFalse("a Card marked unchanged that drops its end", signs(draft(extra = unchanged)))
  }

  @Test fun theCardsHoldersDomainTimeZoneAndHoldTimeMustReadAsInForce() {
    // The rest of what KIFF compares between two Cards: a draft that differs from the Card in force only there is never signed.
    val g = "\"grants\":"
    val inForce = "$g[${refund(cap)}],\"subject\":\"refunds-1\",\"subjects\":[\"refunds-1\"],\"domain\":\"Payments\",\"environment\":\"live\"," +
      "\"location\":\"Europe/Paris\",\"hold_expiry_seconds\":600"
    fun after(extra: String = "") = "$g[${refund(raised)}]$extra"
    assertTrue("domain and environment as written, without case; the rest kept", signs(card(after(",\"domain\":\"payments\",\"environment\":\"LIVE\""), inForce)))
    assertFalse("another first holder, its list left out", signs(card(after(",\"subject\":\"payouts-1\",\"domain\":\"payments\",\"environment\":\"live\""), inForce)))
    assertTrue("the same first holder, its list left out", signs(card(after(",\"subject\":\"refunds-1\",\"domain\":\"payments\",\"environment\":\"live\""), inForce)))
    assertFalse("moved from live to test", signs(card(after(",\"domain\":\"payments\",\"environment\":\"test\""), inForce)))
    assertFalse("another domain", signs(card(after(",\"domain\":\"shipping\",\"environment\":\"live\""), inForce)))
    assertFalse("a domain left out: not the Card's", signs(card(after(",\"environment\":\"live\""), inForce)))
    assertFalse("another time zone", signs(card(after(",\"domain\":\"payments\",\"environment\":\"live\",\"location\":\"America/New_York\""), inForce)))
    assertTrue("the same time zone, written", signs(card(after(",\"domain\":\"payments\",\"environment\":\"live\",\"location\":\"Europe/Paris\""), inForce)))
    assertFalse("a hold that waits longer", signs(card(after(",\"domain\":\"payments\",\"environment\":\"live\",\"hold_expiry\":\"24h\""), inForce)))
    assertTrue("the same hold time, written another way", signs(card(after(",\"domain\":\"payments\",\"environment\":\"live\",\"hold_expiry\":\"10m\""), inForce)))
    assertTrue("keep keeps it", signs(card(after(",\"domain\":\"payments\",\"environment\":\"live\",\"hold_expiry\":\"keep\""), inForce)))
    assertFalse("a hold time that can't be read", signs(card(after(",\"domain\":\"payments\",\"environment\":\"live\",\"hold_expiry\":\"soon\""), inForce)))
    assertFalse("a revoked Card", signs(card(after(",\"domain\":\"payments\",\"environment\":\"live\",\"revoked_at\":\"2026-11-12T00:00:00Z\""), inForce)))
    assertFalse("over a revoked Card", signs(card(after(",\"domain\":\"payments\",\"environment\":\"live\""), "$inForce,\"revoked_at\":\"2026-11-12T00:00:00Z\"")))
  }

  /** The Card in force quoted is the Card revised: with KIFF's `current.id`, it must be `revises`; without it, as before. */
  @Test fun theCardInForceQuotedMustBeTheCardRevised() {
    val g = "\"grants\":"
    assertFalse("current names another Card", signs(card("$g[${refund(raised)}]", "\"id\":\"c2\",$g[${refund(cap)}]")))
    assertTrue("current names the Card revised", signs(card("$g[${refund(raised)}]", "\"id\":\"c1\",$g[${refund(cap)}]")))
    assertTrue("no current.id: as today", signs(card("$g[${refund(raised)}]", "$g[${refund(cap)}]")))
    val unchanged = """,{"revises":"c2","unchanged":true,"current":{"id":"c9","grants":[{"action":"list_charges"}]},"grants":[{"action":"list_charges"}]}"""
    assertFalse("a Card left as it is quotes another", signs(draft(extra = unchanged)))
    assertTrue("a Card left as it is quotes itself", signs(draft(extra = unchanged.replace("\"id\":\"c9\"", "\"id\":\"c2\""))))
  }

  @Test fun aCardMarkedUnchangedMustReadAsInForce() {
    val sneaky = """,{"revises":"c2","unchanged":true,"current":{"grants":[{"action":"list_charges"}]},"grants":[{"action":"list_charges"},{"action":"delete_customer"}]}"""
    assertFalse(signs(draft(extra = sneaky)))
  }

  @Test fun theDraftMustBeThisHeldCallsAgentsAndFromThisHoldWhenKiffSays() {
    val g = "\"grants\":"
    assertFalse("another agent's draft", signs(draft().replace("refunds-1", "payouts-1")))
    assertFalse("a draft with no agent", signs(draft().replace("\"agent_id\":\"refunds-1\",", "")))
    assertFalse("made from another held call", signs(card("$g[${refund(raised)}]", "$g[${refund(cap)}]", from = ""","from_hold":"ce_8"""")))
    assertTrue("made from this one", signs(card("$g[${refund(raised)}]", "$g[${refund(cap)}]", from = ""","from_hold":"ce_9"""")))
  }

  // MARK: The sheet, from the tap to the signature

  @Test fun theOfferIsMadeOnTheTapReadFromKiffAndSignedWithTheHeldCallWhenTheSwitchIsOn() = runTest {
    reads()
    transport.answer(allow, 200, offer)
    transport.answer("GET /v1/me/agent-drafts/dr_9", 200, draft())
    transport.answer(confirm, 200, """{"id":"dr_9","status":"confirmed","version":"v7","hold":{"id":"ce_9","status":"approved"}}""")
    val m = model()
    m.openAllowNow(m.state.value.held.single())
    assertEquals("{}", String(transport.requestsTo(allow).single().body!!))
    assertTrue(m.state.value.allow!!.matches)
    assertTrue(m.confirmAllow())
    val body = KiffClient.json.parseToJsonElement(String(transport.requestsTo(confirm).single().body!!)).jsonObject
    assertEquals("v7", body.getValue("version").jsonPrimitive.content)
    assertEquals("ce_9", body.getValue("hold").jsonObject.getValue("id").jsonPrimitive.content)
    assertEquals("3", body.getValue("hold").jsonObject.getValue("accounting_version").jsonPrimitive.content)
    assertEquals("one fingerprint, for the new Card", 1, auth.asked.size)
    assertNull("the sheet closes", m.state.value.allow)
  }

  @Test fun withTheSwitchOffTheCardChangesAndTheHeldCallStillWaits() = runTest {
    reads()
    transport.answer(allow, 200, offer)
    transport.answer("GET /v1/me/agent-drafts/dr_9", 200, draft())
    transport.answer(confirm, 200, """{"id":"dr_9","status":"confirmed","version":"v7"}""")
    val m = model()
    m.openAllowNow(m.state.value.held.single())
    m.setAllowSendHeld(false)
    assertTrue(m.confirmAllow())
    val body = KiffClient.json.parseToJsonElement(String(transport.requestsTo(confirm).single().body!!)).jsonObject
    assertNull("no held call goes with it", body["hold"])
  }

  @Test fun aDraftThatIsntWhatWasOfferedIsNeverSigned() = runTest {
    reads()
    transport.answer(allow, 200, offer)
    transport.answer("GET /v1/me/agent-drafts/dr_9", 200, draft(max = 99000))
    val m = model()
    m.openAllowNow(m.state.value.held.single())
    assertFalse(m.state.value.allow!!.matches)
    assertFalse(m.confirmAllow())
    assertTrue(transport.requestsTo(confirm).isEmpty())
    assertTrue("nothing was asked of the owner", auth.asked.isEmpty())
  }

  @Test fun noOfferSaysTafsCloudsWordsWithNothingToSign() = runTest {
    reads()
    transport.answer(allow, 200, """{"none":"no_change","words":"No Card limit holds this one back."}""")
    val m = model()
    m.openAllowNow(m.state.value.held.single())
    assertEquals("No Card limit holds this one back.", m.state.value.allow!!.answer!!.words)
    assertFalse(m.confirmAllow())
    assertTrue(transport.requestsTo("GET /v1/me/agent-drafts/dr_9").isEmpty())
  }

  @Test fun roundingUpAsksTafsCloudForTheRoundedDraftAndNeverRoundsHere() = runTest {
    reads()
    transport.answer(allow, 200, offer)
    transport.answer("GET /v1/me/agent-drafts/dr_9", 200, draft())
    val m = model()
    m.openAllowNow(m.state.value.held.single())
    m.loadAllow(round = true)
    assertEquals("""{"round":true}""", String(transport.requestsTo(allow).last().body!!))
    assertTrue(m.state.value.allow!!.rounded)
  }

  @Test fun roundingUpKeepsThePersonsSwitch() = runTest {
    reads()
    transport.answer(allow, 200, offer)
    transport.answer("GET /v1/me/agent-drafts/dr_9", 200, draft())
    val m = model()
    m.openAllowNow(m.state.value.held.single())
    m.setAllowSendHeld(false)
    m.loadAllow(round = true)
    assertFalse("the person turned it off; tafs cloud's send_held: true doesn't turn it back on", m.state.value.allow!!.sendHeld)
  }

  @Test fun aLateAnswerForAnotherCallLeavesTheOpenSheetAlone() = runTest {
    val second = held().replace("\"ce_9\"", "\"ce_10\"").replace("\"ch_1\"", "\"ch_2\"")
    reads(held = "${held()},$second")
    transport.answer(allow, 200, offer)
    transport.answer("POST /v1/tafs/taf_1/holds/ce_10/allow", 200, offer.replace("dr_9", "dr_10"))
    transport.answer("GET /v1/me/agent-drafts/dr_9", 200, draft())
    transport.answer("GET /v1/me/agent-drafts/dr_10", 200, draft().replace("dr_9", "dr_10"))
    val m = model()
    val (first, other) = m.state.value.held.sortedBy { it.kiffId }.let { it.first { c -> c.kiffId == "ce_9" } to it.first { c -> c.kiffId == "ce_10" } }
    val slow = transport.holdNext(allow)
    launch { m.openAllowNow(first) }
    runCurrent()
    m.closeAllow()
    m.openAllowNow(other)
    m.setAllowSendHeld(false)
    val before = m.state.value.allow
    slow.complete(Unit)
    runCurrent()
    assertEquals("ce_9's answer, come late, changes nothing on ce_10's sheet", before, m.state.value.allow)
    assertEquals("dr_10", m.state.value.allow!!.draft!!.id)
  }

  @Test fun aDraftThatCouldntBeReadIsAnErrorNotAMismatch() = runTest {
    reads()
    transport.answer(allow, 200, offer)
    transport.drop("GET /v1/me/agent-drafts/dr_9")
    val m = model()
    m.openAllowNow(m.state.value.held.single())
    val open = m.state.value.allow!!
    assertNull(open.draft)
    assertFalse(open.matches)
    assertTrue("the error says what went wrong", open.error != null)
    assertFalse(m.confirmAllow())
  }

  @Suppress("unused")
  private fun order() = transport.requests.map { it.method + " " + URI(it.url).path }

  // Its second half: a Card key the check doesn't read is never signed.

  /** Sets one RFC 6901 pointer's value in a JSON document, creating its last key. */
  private fun set(doc: JsonElement, path: List<String>, value: JsonElement): JsonElement {
    if (path.isEmpty()) return value
    val key = path.first()
    if (doc is JsonArray) {
      val i = key.toInt()
      return JsonArray(doc.mapIndexed { n, v -> if (n == i) set(v, path.drop(1), value) else v })
    }
    val o = (doc as? JsonObject).orEmpty().toMutableMap()
    o[key] = set(o[key] ?: JsonNull, path.drop(1), value)
    return JsonObject(o)
  }

  /**
   * The shared vector (vectors/agent-draft-keys.json, which iOS and tafs cloud's tests read too), over KIFF's own draft pinned in
   * contracts/: this app's keys are the vector's, and each case passes or is refused as it says.
   */
  @Test fun aDraftCardKeyTheCheckDoesntReadIsNeverSigned() {
    val vector = KiffClient.json.parseToJsonElement(File("../../vectors/agent-draft-keys.json").readText()).jsonObject
    val keys = vector.getValue("keys").jsonObject.mapValues { (_, v) -> v.jsonArray.map { it.jsonPrimitive.content }.toSet() }
    assertEquals(keys, HoldAllow.KEYS)
    val contract = KiffClient.json.parseToJsonElement(File("../../" + vector.getValue("contract").jsonPrimitive.content).readText()).jsonObject
    val cases = vector.getValue("cases").jsonArray
    assertTrue(cases.size > 10)
    for (c in cases.map { it.jsonObject }) {
      var draft: JsonElement = contract.getValue("answer")
      for ((pointer, value) in c.getValue("set").jsonObject) draft = set(draft, pointer.split("/").drop(1), value)
      assertEquals(c.getValue("name").jsonPrimitive.content, c.getValue("ok").jsonPrimitive.boolean, HoldAllow.keysKnown(draft.toString()))
    }
  }

  /** KIFF's draft as pinned (Rae's €150 refund cap raised to €320) is what its offer says, keys and all. */
  @Test fun kiffsPinnedDraftIsWhatItsOfferSays() {
    val raw = KiffClient.json.parseToJsonElement(File("../../contracts/kiff-agent-draft-from-hold.json").readText()).jsonObject.getValue("answer").toString()
    val o = parsedOffer(
      """{"offer":{"changes":[{"mandate_id":"rae-refund","kind":"per_action","before":15000,"after":32000,"unit":"EUR",
         "words_before":"up to €150 each","words_after":"up to €320 each","rounded":false}],"draft":"drf_fixed","confirm_key":"critical","send_held":true}}""",
    )
    assertTrue(HoldAllow.keysKnown(raw))
    assertTrue(HoldAllow.matches(parsedDraft(raw), o, "rae", "exc_fixed", "refund"))
  }
}
