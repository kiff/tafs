package bot.tafs.app

import bot.tafs.app.kiff.ActivityAmount
import bot.tafs.app.kiff.ActivityCall
import bot.tafs.app.kiff.ActivityCalls
import bot.tafs.app.kiff.CardException
import bot.tafs.app.kiff.CardExceptions
import bot.tafs.app.kiff.Home
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.kiff.ToolOutcome
import bot.tafs.app.model.CardRule
import bot.tafs.app.views.pendingLines
import bot.tafs.app.model.Money
import bot.tafs.app.model.RecordEntry
import bot.tafs.app.model.TafState
import bot.tafs.app.model.Outside
import bot.tafs.app.model.Window
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MappingTest {
  private val json = KiffClient.json

  private fun exceptions(text: String): List<CardException> = json.decodeFromString<CardExceptions>(text).exceptions
  private fun calls(text: String): List<ActivityCall> = json.decodeFromString<ActivityCalls>(text).calls
  private fun home(text: String): Home = json.decodeFromString(text)

  private fun eur(minor: Long) = Money.of(minor, "EUR", 2)

  // MARK: Words (iOS's own vectors)

  @Test fun aToolIsNamedInWordsPastItsPrefixes() {
    assertEquals("list accounts", KiffMapping.toolWords("bxkwf7vi_list_accounts"))
    assertEquals("refund payment", KiffMapping.toolWords("bxkwf7vi_refund_payment"))
    // A word is not a prefix.
    assertEquals("create refund", KiffMapping.toolWords("create_refund"))
    assertEquals("create refund", KiffMapping.toolWords("stripe.create_refund"))
    assertEquals("issue credit", KiffMapping.toolWords("kiff__issue-credit"))
  }

  @Test fun aHeldCallIsNamedByItsTitleWithItsActionWhereTheTitleWouldReadAlike() {
    assertEquals("Write Stripe API data · refund payment", KiffMapping.says("bxkwf7vi_refund_payment", "Write Stripe API data"))
    assertEquals("Refund a payment", KiffMapping.says("bxkwf7vi_refund_payment", "Refund a payment"))
    assertEquals("Create refund", KiffMapping.says("create_refund", "Create refund"))
    assertEquals("Refund a payment", KiffMapping.says("create_refund", "Refund a payment"))
    assertEquals("refund payment", KiffMapping.says("bxkwf7vi_refund_payment", null))
    assertEquals("Write Stripe API data · stripe create refund", KiffMapping.says("stripe_create_refund", "Write Stripe API data"))
  }

  @Test fun aTitleOfOnlySpacesIsNoTitle() {
    assertEquals("create refund", KiffMapping.name("create_refund", "   "))
  }

  // MARK: Held calls (iOS's own fixtures)

  private val heldGateway = """
    {"exceptions":[{"id":"ce_1","subject":"refunds-k5j6m5qx","action":"create_refund","title":"Refund a payment","entity_id":"tc-bc422e3c",
      "status":"held","reason_text":"150.00 EUR is above the 100.00 EUR limit for one call","breaches":[{"outcome":"per_action_exceeded","reason":"150.00 EUR is above the 100.00 EUR limit for one call","quantity":"sum(amount)","limit":10000,"unit":"EUR","scale":2}],
      "parameters":{"amount":15000},"parameter_units":{"amount":{"unit":"EUR","scale":2}},
      "arguments":{"payment_intent":"pi_3USLXh","amount":15000,"kiff_operation_id":"op_1"},
      "created_at":"2026-10-19T19:00:00.000Z","expires_at":"2026-10-19T19:10:00Z"}]}
  """.trimIndent()

  @Test fun aHeldGatewayCallSaysWhatItIsOnNotItsToolCallId() {
    val held = KiffMapping.held(exceptions(heldGateway)[0])
    assertEquals("Refund a payment", held.proposed.summary)
    // The amount shows above it, and KIFF's operation id isn't the owner's.
    assertEquals(listOf("payment_intent: pi_3USLXh"), held.details)
    assertEquals(eur(15000), held.proposed.amount)
    assertEquals("150.00 EUR is above the 100.00 EUR limit for one call", held.reason)
  }

  @Test fun aHeldCallKeepsKiffsIdsAndTimes() {
    val held = KiffMapping.held(exceptions(heldGateway)[0])
    assertEquals("ce_1", held.kiffId)
    assertEquals("refunds-k5j6m5qx", held.tafId)
    assertEquals(Instant.parse("2026-10-19T19:00:00Z"), held.heldAt)
    assertEquals(Instant.parse("2026-10-19T19:10:00Z"), held.expiresAt)
    assertTrue(held.approvableOnce)
    // The same on every refresh, so an answer removes the right row.
    assertEquals(held.id, KiffMapping.held(exceptions(heldGateway)[0]).id)
    assertEquals(KiffMapping.heldId("ce_1"), held.id)
  }

  @Test fun aHeldCallOverBothLimitsGivesOneReasonTheTotal() {
    val e = exceptions(
      """
      {"exceptions":[{"id":"ce_2","subject":"refunds-k5j6m5qx","action":"create_refund","title":"Refund a payment","entity_id":"tc-1",
        "status":"held","can_approve_once":false,
        "breaches":[{"outcome":"per_action_exceeded","reason":"300.00 EUR is above the 100.00 EUR limit for one call","quantity":"sum(amount)","limit":10000,"unit":"EUR","scale":2},
                    {"outcome":"limit_reached","reason":"300.00 EUR would go over the 250.00 EUR total","quantity":"sum(amount)","limit":25000,"unit":"EUR","scale":2}],
        "parameters":{"amount":30000},"parameter_units":{"amount":{"unit":"EUR","scale":2}},
        "created_at":"2026-10-24T19:00:00.000Z","expires_at":"2026-10-24T19:10:00Z"}]}
      """.trimIndent(),
    )[0]
    val held = KiffMapping.held(e)
    assertFalse(held.approvableOnce)
    // One reason, the total's: with no `reason_text`, KIFF's outcome for the breach that decides it in the shared words, never the
    // machine reason or a figure the app works out.
    assertEquals(bot.tafs.app.model.Words.Card.Outcome.overTotal, held.reason)
  }

  @Test fun aHeldCallWithNoUnitKeepsKiffsWordsAndAShownAmountIsBare() {
    val e = exceptions(
      """
      {"exceptions":[{"id":"ce_3","subject":"a","action":"send_credit","entity_id":"tc-2","status":"held",
        "breaches":[{"outcome":"per_action_exceeded","reason":"50 is above the 30 limit for one call","quantity":"sum(amount)","limit":30}],
        "parameters":{"amount":50},"created_at":"2026-10-24T19:00:00Z"}]}
      """.trimIndent(),
    )[0]
    val held = KiffMapping.held(e)
    assertEquals(Money.bare(50), held.proposed.amount)
    // No unit KIFF declares, and no `reason_text`: the shared outcome words, never KIFF's machine reason or money words.
    assertEquals(bot.tafs.app.model.Words.Card.Outcome.overOneAction, held.reason)
  }

  /** A hold over a count of calls, as KIFF keeps it: the machine's reason, and KIFF's own words when [reasonText] is sent. */
  private fun countHold(limit: Long, used: Long, window: String? = "calendar_day", reasonText: String? = null, per: String = "") = exceptions(
    """{"exceptions":[{"id":"ce_5","subject":"setup-acme","action":"taf_results","created_at":"2026-10-30T22:50:00Z",
       ${reasonText?.let { "\"reason_text\":\"$it\"," } ?: ""}"can_approve_once":false,
       "breaches":[{"outcome":"limit_reached","quantity":"count","limit":$limit,"used":$used,"draw":1,${window?.let { "\"window\":\"$it\"," } ?: ""}$per
         "reason":"count limit $limit per calendar_day reached: $used used, this action draws 1"}]}]}""",
  )[0]

  /**
   * Why a call is held is KIFF's own words for it (`reason_text`), else KIFF's outcome in the shared words: never KIFF's machine
   * reason, and never the app's own wording of a count or a window. Fails when the machine reason comes back (plant: `?: e.reason`).
   */
  @Test fun aHeldCallsReasonIsKiffsOwnWords() {
    assertEquals("Each call asks you first, in KIFF's words", KiffMapping.held(countHold(0, 0, reasonText = "Each call asks you first, in KIFF's words")).reason)
    assertEquals("20 calls a day: this would be the 21st", KiffMapping.held(countHold(20, 20, reasonText = "20 calls a day: this would be the 21st")).reason)
    val bare = KiffMapping.held(countHold(20, 20)).reason
    assertEquals(bot.tafs.app.model.Words.Card.Outcome.overTotal, bare)
    assertFalse("never the machine reason: $bare", "count limit" in bare)
  }

  /** A blank `reason_text` is none: the shared outcome words, and Refuse only. Fails when blank text is drawn as KIFF's words. */
  @Test fun aBlankReasonTextCountsAsNone() {
    val held = KiffMapping.held(countHold(20, 20, reasonText = "   "))
    assertEquals(bot.tafs.app.model.Words.Card.Outcome.overTotal, held.reason)
    assertTrue("no words of KIFF's: Refuse only", held.unreadable)
    // Only direction marks or a control character: drawn, they say nothing, so they're none too.
    for (unseen in listOf("\u200E", "\u2066\u2069", "\u0007")) {
      val h = KiffMapping.held(countHold(20, 20, reasonText = unseen))
      assertEquals("reason ${unseen.map { it.code }}", bot.tafs.app.model.Words.Card.Outcome.overTotal, h.reason)
      assertTrue("reason ${unseen.map { it.code }}: Refuse only", h.unreadable)
    }
  }

  /**
   * The shared words for each of KIFF's outcomes, and the breach they're about: a hold that can't be approved once is about its
   * total, its first breach that isn't one action's; else its first. Anything else, or no breach, is "outside the Card".
   */
  @Test fun theOutcomeWordsAreTheSharedFourForTheBreachThatDecides() {
    val o = bot.tafs.app.model.Words.Card.Outcome
    assertEquals(o.overOneAction, KiffMapping.outcomeText("per_action_exceeded"))
    assertEquals(o.overTotal, KiffMapping.outcomeText("limit_reached"))
    assertEquals(o.notAResource, KiffMapping.outcomeText("resource_not_on_card"))
    assertEquals(o.outside, KiffMapping.outcomeText("something_new"))
    assertEquals(o.outside, KiffMapping.outcomeText(null))
    fun hold(once: Boolean) = exceptions(
      """{"exceptions":[{"id":"ce_9","subject":"a","action":"create_refund","status":"held","can_approve_once":$once,"created_at":"2026-10-24T19:00:00Z",
         "breaches":[{"outcome":"per_action_exceeded","reason":"r1"},{"outcome":"limit_reached","reason":"r2"}]}]}""",
    )[0]
    assertEquals("can't approve once: the total's", o.overTotal, KiffMapping.held(hold(false)).reason)
    assertEquals("can approve once: the first breach's", o.overOneAction, KiffMapping.held(hold(true)).reason)
  }

  /**
   * A hold KIFF sent no `reason_text` for is Refuse only, whatever else it says: approving a hold whose why the owner can't read is
   * never offered. With KIFF's words, it's approvable as KIFF allows. Fails when the missing words stop gating Approve (plant: drop
   * `kiffWhy == null` from `unread`).
   */
  @Test fun aHoldWithNoReasonTextIsRefuseOnly() {
    assertTrue(KiffMapping.held(countHold(20, 20)).unreadable)
    assertFalse(KiffMapping.held(countHold(20, 20, reasonText = "20 calls a day: this would be the 21st")).unreadable)
  }

  /**
   * Allow this from now on follows KIFF's `allowable` alone: true offers it, false or missing doesn't, whatever the breach. A held
   * call with a field that doesn't read, or with no words of KIFF's, is never allowable, even where KIFF says it is. Fails when the app goes back to a rule of
   * its own (plant: `allowable` from the breaches).
   */
  @Test fun aHeldCallIsAllowableExactlyWhenKiffSaysSo() {
    fun held(extra: String) = KiffMapping.held(exceptions(
      """{"exceptions":[{"id":"ce_a","subject":"a","action":"stripe.create_refund","entity_id":"tc-9","created_at":"2026-10-24T19:00:00Z",""" +
        """"reason_text":"Over the Card's limit for one action","breaches":[{"outcome":"per_action_exceeded"}]$extra}]}""",
    )[0])
    assertTrue(held(""","allowable":true""").allowable)
    assertFalse(held(""","allowable":false""").allowable)
    assertFalse("missing is never assumed", held("").allowable)
    // No words of KIFF's is Refuse only, so it's never allowable either, even where KIFF says it is.
    val noWords = KiffMapping.held(exceptions(
      """{"exceptions":[{"id":"ce_b","subject":"a","action":"stripe.create_refund","entity_id":"tc-9","created_at":"2026-10-24T19:00:00Z",""" +
        """"breaches":[{"outcome":"per_action_exceeded"}],"allowable":true}]}""",
    )[0])
    assertFalse("no words of KIFF's", noWords.allowable)
  }

  @Test fun aCallWithNoArgumentsSaysWhatItIsByItsEntity() {
    val e = exceptions("""{"exceptions":[{"id":"ce_4","subject":"a","action":"stripe.create_refund","entity_id":"tc-9","created_at":"2026-10-24T19:00:00Z"}]}""")[0]
    assertEquals("create refund tc-9", KiffMapping.held(e).proposed.summary)
  }

  @Test fun aHoldWithNoEndLapsesTenMinutesAfterItWasHeld() {
    val e = exceptions("""{"exceptions":[{"id":"ce_5","subject":"a","action":"x","entity_id":"e","created_at":"2026-10-24T19:00:00Z"}]}""")[0]
    assertEquals(Instant.parse("2026-10-24T19:10:00Z"), KiffMapping.held(e).expiresAt)
  }

  /**
   * A held coupon's percent and months are written under Details though KIFF also lists them as parameters: the amount line
   * draws one parameter, with its unit, and only that one is left out here; a skip of every parameter showed "50% off" nowhere.
   */
  @Test fun everyArgumentIsWrittenButTheAmountTheLineAboveDraws() {
    val e = exceptions(
      """{"exceptions":[{"id":"ce_p","subject":"a","action":"x","entity_id":"e","created_at":"2026-12-30T19:00:00Z",
         "parameters":{"amount":500,"percent_off":50,"duration_in_months":2},"parameter_units":{"amount":{"unit":"EUR","scale":2}},
         "arguments":{"amount":500,"duration_in_months":2,"name":"Half price","percent_off":50,"kiff_reason":"why"}}]}""",
    )[0]
    assertEquals(listOf("duration_in_months: 2", "name: Half price", "percent_off: 50"), KiffMapping.details(e))
  }

  // Only the one argument the amount line draws is left out: another named the same but for case is a figure of its own.
  @Test fun onlyTheArgumentTheAmountLineDrawsIsLeftOut() {
    fun details(params: String, args: String) = KiffMapping.details(
      exceptions(
        """{"exceptions":[{"id":"ce_q","subject":"a","action":"x","entity_id":"e","created_at":"2026-12-30T19:00:00Z",
           "parameters":$params,"parameter_units":{"amount":{"unit":"EUR","scale":2}},"arguments":$args}]}""",
      )[0],
    )
    assertEquals(listOf("Amount: 7"), details("""{"amount":500}""", """{"Amount":7,"amount":500}"""))
    // KIFF names the parameter in its own case and the call in another: that one is the line's, and nothing else is left out.
    assertEquals(listOf("tip: 3"), details("""{"amount":500}""", """{"AMOUNT":500,"tip":3}"""))
    // An argument that carries another figure than the one drawn is what the vendor gets: it's written, by either name.
    assertEquals(listOf("AMOUNT: 999", "tip: 3"), details("""{"amount":500}""", """{"AMOUNT":999,"tip":3}"""))
    assertEquals(listOf("amount: 999"), details("""{"amount":500}""", """{"amount":999}"""))
    // The same figure written as text, or with a fraction, isn't the whole number drawn: it's written, so nothing is lost.
    assertEquals(listOf("amount: 500"), details("""{"amount":500}""", """{"amount":"500"}"""))
  }

  @Test fun anArgumentIsWrittenOutAsText() {
    val e = exceptions(
      """{"exceptions":[{"id":"ce_6","subject":"a","action":"x","entity_id":"e","created_at":"2026-10-24T19:00:00Z",
         "arguments":{"b_flag":true,"a_small":1.5e-05,"c_count":50,"d_name":"Ana","e_list":[1,2],"f_null":null,"g_empty":""}}]}""",
    )[0]
    assertEquals(
      listOf("a_small: 0.000015", "b_flag: true", "c_count: 50", "d_name: Ana", "e_list:", "  1: 1", "  2: 2", "f_null: null"),
      KiffMapping.details(e),
    )
  }

  // Red-team, 27 Nov: a held browser call's steps showed as "steps: …", so the owner signed steps they never saw; a step the
  // line hid could have clicked Submit while the taf's words said only "fill". Every step is written out, in order, indented.
  /**
   * A number past 100 written digits is written as sent, at once: a taf's 1e999999999 would be a billion zeros (case 7, as
   * KIFF writes `details`). The edge counts the 0 before a point and no trailing zero.
   */
  /**
   * One held call whose arguments hold a number no double can read never empties Needs you: the list still has every call, and
   * that call's Details write the number as sent. KIFF passes a taf's arguments through as sent, so a taf could otherwise blank
   * the owner's list with one call (a reader through Double refuses 1e400).
   */
  @Test fun aNumberNoDoubleReadsLeavesEveryHeldCallListed() {
    val list = exceptions(
      """{"exceptions":[
        {"id":"ce_1","subject":"a","action":"browse_act","entity_id":"e","created_at":"2026-11-27T18:00:00Z","arguments":{"huge":1e400,"tiny":1e-400,"long":0.12345678901234567890,"big":98765432109876543210987}},
        {"id":"ce_2","subject":"a","action":"refund","entity_id":"e","created_at":"2026-11-27T18:01:00Z","arguments":{"charge":"ch_1"}}]}""",
    )
    assertEquals(listOf("ce_1", "ce_2"), list.map { it.id })
    assertEquals(listOf("big: 98765432109876543210987", "huge: 1e400", "long: 0.1234567890123456789", "tiny: 1e-400"), KiffMapping.details(list[0]))
    assertEquals(listOf("charge: ch_1"), KiffMapping.details(list[1]))
  }

  /**
   * Keys go in Unicode code point order at every level, as KIFF writes them: U+FF01 (a full-width "!") comes before an emoji
   * (U+1F600), though a String's own order puts the emoji's surrogate pair (0xD83D) first.
   */
  @Test fun keysGoInCodePointOrderNotUtf16Order() {
    val e = exceptions(
      """{"exceptions":[{"id":"ce_k","subject":"a","action":"x","entity_id":"e","created_at":"2026-11-27T18:00:00Z",
        "arguments":{"\uD83D\uDE00":1,"\uFF01":2,"a":{"\uD83D\uDE00":3,"\uFF01":4}}}]}""",
    )[0]
    assertEquals(listOf("a:", "  \uFF01: 4", "  \uD83D\uDE00: 3", "\uFF01: 2", "\uD83D\uDE00: 1"), KiffMapping.details(e))
  }

  @Test fun aHugeNumberIsWrittenAsSentNeverPadded() {
    fun text(n: String) = KiffMapping.argumentText(kotlinx.serialization.json.Json.parseToJsonElement(n))
    assertEquals("1" + "0".repeat(99), text("1e99"))
    assertEquals("0." + "0".repeat(98) + "1", text("1e-99"))
    for (n in listOf("1e100", "1e-100", "1e400", "1e-400", "-1E+400", "1e999999999", "-2.5E+999999999", "1e2147483648", "1e99999999999999999999", "1000e2147483647", "-1000E+2147483647")) {
      assertEquals(n, text(n))
    }
    assertEquals("15" + "0".repeat(97), text("1.50e98"))
    assertEquals("0", text("-0.0e5"))
    // A zero whose exponent is too large to read is still 0, as KIFF writes it.
    for (n in listOf("0e500", "0e99999999999999999999", "-0.000E-999999999", "0.0")) assertEquals(n, "0", text(n))
  }

  @Test fun aHeldBrowserCallsStepsAreWrittenOutInFullNeverFolded() {
    val e = exceptions(
      """{"exceptions":[{"id":"ce_6b","subject":"a","action":"browse_act","entity_id":"e","created_at":"2026-11-27T16:35:00Z",
         "arguments":{"kiff_reason":"Owner asked to fill customer name Test","url":"https://www.httpbin.org/forms/post",
           "steps":[{"kind":"fill","selector":"input[name=custname]","value":"Test"},{"kind":"click","text":"Submit order"}],
           "options":{},"tags":[]}}]}""",
    )[0]
    val lines = KiffMapping.details(e)
    assertEquals(
      listOf(
        "options: {}",
        "steps:",
        "  1:",
        "    kind: fill",
        "    selector: input[name=custname]",
        "    value: Test",
        "  2:",
        "    kind: click",
        "    text: Submit order",
        "tags: []",
        "url: https://www.httpbin.org/forms/post",
      ),
      lines,
    )
    // Nothing is folded, and the taf's own words stay out of the call's lines.
    assertTrue(lines.none { "…" in it })
    assertTrue(lines.none { "Owner asked" in it })
  }

  /** KIFF's machine `reason` is never drawn: with no `reason_text` and no breach, the hold is "outside the Card", Refuse only. */
  @Test fun aHoldsMachineReasonIsNeverDrawn() {
    val e = exceptions("""{"exceptions":[{"id":"ce_7","subject":"a","action":"x","entity_id":"e","created_at":"2026-10-24T19:00:00Z","reason":"Ask first"}]}""")[0]
    assertEquals("Outside the Card", KiffMapping.held(e).reason)
    assertTrue(KiffMapping.held(e).unreadable)
    val none = exceptions("""{"exceptions":[{"id":"ce_8","subject":"a","action":"x","entity_id":"e","created_at":"2026-10-24T19:00:00Z"}]}""")[0]
    assertEquals("Outside the Card", KiffMapping.held(none).reason)
  }

  @Test fun theNextStepsAndProposalComeFromKiff() {
    val e = exceptions(
      """{"exceptions":[{"id":"ce_9","subject":"a","action":"x","entity_id":"e","created_at":"2026-10-24T19:00:00Z","next_steps":["return first"],"proposal_id":"prop_1","accounting_version":3}]}""",
    )[0]
    val held = KiffMapping.held(e)
    assertEquals(listOf("return first"), held.nextSteps)
    assertEquals("prop_1", held.proposalId)
    assertEquals(3, held.accountingVersion)
  }

  // MARK: The list

  private val homeJson = """
    {"tafs":[
      {"id":"taf_1","name":"Refunds","job":"raw job","kiff_agent":"refunds-k5j6m5qx","status":"active","next_run":"2026-10-28T10:00:00.000Z","color":2,"state":"working","waiting":0,
       "job_summary":"Settles refund requests.",
       "card":{"ids":["card_1"],"active":true,"expires":"2027-01-01T00:00:00Z","tools":["Payments","Email"],
         "rules":[{"action":"create_refund","label":"Refund a payment","outside":"hold","per_action":{"minor":10000,"unit":"EUR","scale":2},"per_window":{"minor":100000,"unit":"EUR","scale":2},"window":"day"},
                  {"action":"delete_all","label":"Delete everything","outside":"refuse","window":"week"}],
         "used":{"create_refund":{"minor":20000,"unit":"EUR","scale":2}},"usage_unknown":["delete_all"],
         "cards":[{"id":"card_1","title":"Refunds","environment":"","live":true,"active":true,"expires":"2027-01-01T00:00:00Z",
           "rules":[{"action":"create_refund","label":"Refund a payment","outside":"hold","per_window":{"minor":100000,"unit":"EUR","scale":2},"window":"day"}],
           "total":{"limit":{"minor":100000,"unit":"EUR","scale":2},"used":{"minor":20000,"unit":"EUR","scale":2},"remaining":{"minor":80000,"unit":"EUR","scale":2},"window":"day",
             "pending_text":"€49.00 of it is from 1 call the tool refused. It counts until KIFF can confirm nothing moved."},
           "counted":[{"tool":"create_refund","title":"Refund a payment","lines":["Refund a payment: moves money through Stripe. It pays out or charges.","Refund a payment: counted in the currency Stripe reports."]},
                      {"tool":"list_charges","title":"List charges","lines":[]}]},
          {"id":"card_t","title":"Refunds (test)","environment":"test","live":false,"active":true,"rules":[],
           "calls":{"limit":50,"used":3,"remaining":45,"window":"week","pending_text":"2 of them are from calls the tool refused, in test."}},
          {"id":"card_u","title":"Refunds (reads)","environment":"","live":true,"active":true,"rules":[],
           "total":{"limit":{"minor":30000},"used":null,"window":"day","unit_words":"Its currency comes from create_refund, which isn't connected.",
             "unit_missing":{"tools":["create_refund"],"connected":false}}},
          {"id":"card_r","title":"Reminders","environment":"","live":true,"active":true,"rules":[],
           "calls":{"limit":20,"used":3,"remaining":17,"window":"rolling_7d"},
           "each_item":["1 call in any 7 days for each invoice id",""]}]}},
      {"id":"taf_2","name":"Access","kiff_agent":"access-1","status":"paused","color":3,"state":"paused","waiting":0,"card":{"ids":["c2","c3"],"active":true,"tools":[],"rules":[],"used":{},"usage_unknown":[]}},
      {"id":"taf_3","name":"Deploys","kiff_agent":"deploys-1","color":4,"state":"waiting","waiting":2,"card":{"ids":["c4"],"active":true,"tools":[],"rules":[]}},
      {"id":"taf_4","name":"Billing","kiff_agent":"billing-1","color":5,"state":"halted","card":{"ids":["c5"],"active":true}},
      {"id":"taf_5","name":"Chatty","kiff_agent":"chatty-1","color":0,"state":"working","unscheduled":true,"card":{"ids":["c6"],"active":true}},
      {"id":"taf_13","name":"Support","kiff_agent":"support-1","color":0,"state":"working","unscheduled":true,"card":{"ids":[],"active":false},
       "work":{"status":"idle","line":"Works from its doors and its chat","needs_you":0}},
      {"id":"taf_6","name":"Idle","kiff_agent":"idle-1","color":1,"state":"idle","card":{"ids":["c7"],"active":true}},
      {"id":"taf_7","name":"Stopped","kiff_agent":"stopped-1","color":1,"state":"stopped","card":{"ids":[],"active":false}},
      {"id":"taf_8","name":"Running","kiff_agent":"running-1","color":1,"state":"working","card":{"ids":["c8"],"active":true}},
      {"id":"taf_11","name":"Desk","kiff_agent":"desk-1","color":1,"state":"working","card":{"ids":["c9"],"active":true},
       "work":{"status":"waiting_on_app","line":"The desk answers when the customer replies.","needs_you":0}},
      {"id":"taf_14","name":"OnNotRunning","kiff_agent":"on-1","color":1,"state":"working","next_run":"2026-10-29T18:00:00.000Z","next_run_words":"Next run Thu 19:00","card":{"ids":["c11"],"active":true},
       "work":{"status":"idle","line":"Next run Thu 19:00","needs_you":0}},
      {"id":"taf_16","name":"OnNoLine","kiff_agent":"noline-1","color":1,"state":"working","card":{"ids":["c13"],"active":true},
       "work":{"status":"idle","line":" ","needs_you":0}},
      {"id":"taf_15","name":"RunOpen","kiff_agent":"open-1","color":1,"state":"working","next_run_words":"Next run Thu 19:00","card":{"ids":["c12"],"active":true},
       "work":{"status":"working","line":"Working on 2 invoices","needs_you":0}},
      {"id":"taf_17","name":"SignedOut","kiff_agent":"signedout-1","color":1,"state":"working","next_run":"2026-10-29T18:00:00.000Z","next_run_words":"Next run Thu 19:00","card":{"ids":["c14"],"active":true},
       "work":{"status":"idle","line":"Refunds can't reach Outlook until then.","needs_you":0,"attention":true}},
      {"id":"taf_12","name":"Later","kiff_agent":"later-1","color":1,"state":"something_new","card":{"ids":["c10"],"active":true},
       "work":{"status":"idle","line":"Last done at 09:40","needs_you":0}}],
     "others":[{"name":"Billing bot","kiff_agent":"billing-x","color":1,"state":"idle","waiting":0,"card":{"ids":["c9","c10"],"active":true}}],
     "removing":[{"id":"taf_9","name":"Old"}],"doors_offered":["email"]}
  """.trimIndent()

  private val tafs by lazy { home(homeJson).tafs.map { KiffMapping.taf(it, "You") } }
  private fun named(name: String) = tafs.first { it.name == name }

  /**
   * While tafs cloud says a taf needs attention (an app it uses signed out), its line is the taf's status alone: marked so no state
   * chip ("Ready") and no next run are drawn beside it, though tafs cloud still sends both. Fails when attention keeps the next run
   * (plant: keep `nextRunWords` under attention) or isn't marked.
   */
  @Test fun aTafThatNeedsAttentionShowsTafsCloudsLineAloneWithNoNextRun() {
    val t = named("SignedOut")
    assertTrue(t.attention)
    assertEquals("Refunds can't reach Outlook until then.", t.now)
    assertNull("no next run beside it", t.nextRunWords)
    assertFalse("a taf on its schedule isn't marked", named("OnNotRunning").attention)
  }

  /**
   * Attention replaces only a taf at work or ready: one waiting on its owner, paused or halted keeps its own state, its chip and its
   * line, whatever tafs cloud's `work.attention` says, so "Waiting on you" is never hidden. Fails when attention is decided before
   * those states (plant: move the attention branch above `waiting` in `KiffMapping.taf`).
   */
  @Test fun waitingPausedAndHaltedKeepTheirStateUnderAttention() {
    val work = ""","work":{"status":"idle","line":"Refunds can't reach Outlook until then.","needs_you":0,"attention":true}"""
    fun one(state: String) = KiffMapping.taf(home("""{"tafs":[{"id":"taf_1","name":"T","kiff_agent":"t-1","color":1,"state":"$state",""" +
      """"card":{"ids":["c1"],"active":true}$work}],"others":[],"removing":[],"doors_offered":[]}""").tafs.single(), "You")
    for ((state, kept, line) in listOf<Triple<String, TafState, String>>(
      Triple("waiting", TafState.waiting, bot.tafs.app.model.Words.Taf.Now.waitingOnYou),
      Triple("paused", TafState.paused, bot.tafs.app.model.Words.Taf.State.paused),
      Triple("halted", TafState.halted, bot.tafs.app.model.Words.Taf.Now.halted),
    )) {
      val t = one(state)
      assertEquals(state, kept, t.state)
      assertEquals(state, line, t.now)
      assertFalse("$state isn't marked: its chip stays", t.attention)
    }
    assertTrue("a ready taf under attention is marked", one("idle").attention)
  }

  @Test fun aTafIsKnownByItsKiffAgentAndNamedAsTafsCloudSaysIt() {
    val refunds = named("Refunds")
    assertEquals("refunds-k5j6m5qx", refunds.id)
    assertEquals("Settles refund requests.", refunds.job)
    assertEquals(listOf("Payments", "Email"), refunds.tools)
    assertEquals(2, refunds.colorIndex)
    assertEquals(listOf("card_1"), refunds.kiffCardIds)
    assertEquals("You", refunds.card.issuedBy)
    assertEquals(Instant.parse("2027-01-01T00:00:00Z"), refunds.card.expires)
    assertFalse(refunds.card.revoked)
  }

  @Test fun whatATotalHoldsFromRefusedCallsIsKiffsOwnWords() {
    val refunds = named("Refunds")
    val words = "€49.00 of it is from 1 call the tool refused. It counts until KIFF can confirm nothing moved."
    assertEquals(words, refunds.shownCards.first { it.id == "card_1" }.total?.pending)
    // Each once, from its live and active Cards: the test Card's own line isn't what the taf may do for real.
    assertEquals("2 of them are from calls the tool refused, in test.", refunds.shownCards.first { it.id == "card_t" }.calls?.pending)
    assertEquals(listOf(words), pendingLines(refunds))
    assertEquals(emptyList<String>(), pendingLines(named("Access")))
  }

  @Test fun aTotalWithNoCurrencyCarriesKiffsWordsForWhy() {
    val cards = named("Refunds").shownCards
    assertEquals("Its currency comes from create_refund, which isn't connected.", cards.first { it.id == "card_u" }.total?.unitWords)
    assertNull("a Card whose currency is known says nothing", cards.first { it.id == "card_1" }.total?.unitWords)
  }

  @Test fun aTafsCardLinesCarryTheirUnitsAndWhatHappensOutsideThem() {
    val rules = named("Refunds").card.rules
    assertEquals(eur(10000), rules[0].perAction)
    assertEquals(eur(100000), rules[0].perWindow)
    assertEquals(Window.day, rules[0].window)
    assertEquals(bot.tafs.app.model.Outside.hold, rules[0].outside)
    assertEquals(bot.tafs.app.model.Outside.refuse, rules[1].outside)
    assertEquals(Window.week, rules[1].window)
  }

  @Test fun whatATafHasUsedIsKiffsAndWhatItCouldNotReadIsSaidSo() {
    val refunds = named("Refunds")
    assertEquals(eur(20000), refunds.used["create_refund"])
    assertEquals(setOf("delete_all"), refunds.usageUnknown)
    assertEquals(eur(20000), refunds.usedOf(refunds.card.rules[0]))
  }

  @Test fun eachKiffCardIsKeptOnItsOwnWithItsTotalOrItsCount() {
    val cards = named("Refunds").kiffCards!!
    assertEquals(listOf("card_1", "card_t", "card_u", "card_r"), cards.map { it.id })
    assertEquals(eur(100000), cards[0].total!!.limit)
    assertEquals(eur(20000), cards[0].total!!.used)
    assertEquals("${eur(80000).formatted}", cards[0].hero!!.figure)
    assertFalse(cards[1].live)
    assertEquals("TEST", cards[1].environmentLabel)
    assertEquals(50, cards[1].calls!!.limit)
    assertEquals(3, cards[1].calls!!.used)
    // What's left is KIFF's figure, never limit minus used: here KIFF holds back 2 calls the tool refused (45, not 47).
    assertEquals(45, cards[1].calls!!.remaining)
    assertEquals(Window.week, cards[1].calls!!.window)
  }

  /** KIFF's windows read in their own words, never as a day; a total for each item apart is its own line (kiff/tafs#476). */
  @Test fun aCardsWeekAndItsTotalsForEachItemReadAsTafsCloudSaysThem() {
    val card = named("Refunds").kiffCards!!.first { it.id == "card_r" }
    assertEquals(Window.rolling_7d, card.calls!!.window)
    assertEquals("in any 7 days", card.calls!!.window.label)
    assertEquals("in the last 7 days", card.calls!!.window.current)
    assertEquals(listOf("1 call in any 7 days for each invoice id"), card.eachItem)
    assertTrue(named("Refunds").kiffCards!!.first().eachItem.isEmpty())
    assertEquals("in any hour", KiffMapping.window("rolling_1h").label)
    assertEquals("in total", KiffMapping.window("lifetime").label)
  }

  @Test fun howThisIsCountedIsKiffsLinesPerToolAsApproved() {
    val cards = named("Refunds").kiffCards!!
    val counted = cards[0].counted
    assertEquals("a tool with no lines isn't shown", listOf("Refund a payment"), counted.map { it.title })
    assertEquals("Refund a payment: counted in the currency Stripe reports.", counted.single().lines[1])
    assertTrue("a Card KIFF says nothing for has none", cards[1].counted.isEmpty())
  }

  @Test fun aTafStateReadsInTheAppsWords() {
    assertEquals(TafState.working to "Next run " + bot.tafs.app.model.shortTime(Instant.parse("2026-10-28T10:00:00Z")), named("Refunds").let { it.state to it.now })
    assertEquals(TafState.paused to "Paused", named("Access").let { it.state to it.now })
    assertEquals(TafState.waiting to "Waiting for you", named("Deploys").let { it.state to it.now })
    assertEquals(TafState.halted to "Halted · resume it from Halt", named("Billing").let { it.state to it.now })
    // A taf with no schedule isn't at work until it's told something in its chat.
    assertEquals(TafState.idle to "Works from its chat", named("Chatty").let { it.state to it.now })
    // A door taf with no schedule: tafs cloud's line says it works from its doors too, and it's drawn as sent.
    assertEquals(TafState.idle to "Works from its doors and its chat", named("Support").let { it.state to it.now })
    // The same line on its Runs panel; none for a taf tafs cloud sends no line for.
    assertEquals("Works from its doors and its chat", named("Support").workLine)
    assertEquals(null, named("Chatty").workLine)
    assertEquals(TafState.idle to "Acting under KIFF", named("Idle").let { it.state to it.now })
    assertEquals(TafState.revoked to "Card not active", named("Stopped").let { it.state to it.now })
    assertEquals(TafState.working to "Running", named("Running").let { it.state to it.now })
    // On, with no run open: tafs cloud's work says idle, so it's not drawn as Working; its line, as served, says what's next.
    assertEquals(TafState.idle to "Next run Thu 19:00", named("OnNotRunning").let { it.state to it.now })
    // A run open: Working, as before.
    assertEquals(TafState.working, named("RunOpen").state)
    // On with no run open and no line served: the app's own Ready, never Working.
    assertEquals(TafState.idle to "Ready", named("OnNoLine").let { it.state to it.now })
    // A run waiting for an app's event is the app's, in tafs cloud's words; never "Waiting for you", nor its next run.
    assertEquals(TafState.idle to "The desk answers when the customer replies.", named("Desk").let { it.state to it.now })
    // A state this app doesn't know reads as tafs cloud's line for its work, never as a Card stopped.
    assertEquals(TafState.idle to "Last done at 09:40", named("Later").let { it.state to it.now })
  }

  @Test fun anAgentTafsDoesNotRunIsDescribedByItsCards() {
    val other = home(homeJson).others.map { KiffMapping.taf(it, "You") }.single()
    assertEquals("billing-x", other.id)
    assertEquals("Works under 2 KIFF Cards.", other.job)
    assertEquals("Works under 1 KIFF Card.", named("Deploys").job)
    assertNull("no finish: shown as before", other.finish)
  }

  @Test fun settingUpReadsEachByNameWithItsWordsAndNoState() {
    val sent = """{"tafs":[],"setting_up":[{"name":"Invoicing day test","kiff_agent":"invoicing-x","color":2,"finish":{"taf":"setup_1","session":"s7","words":"Finish setting up"}},
      {"name":"No chat","kiff_agent":"no-chat","color":1,"finish":{"taf":"setup_1","session":"","words":"Finish setting up"}}],
      "others":[{"name":"Invoicing day test","kiff_agent":"invoicing-x","color":2,"state":"idle","waiting":0,"card":{"ids":["c1"],"active":true}}],"removing":[]}"""
    val h = home(sent)
    val rows = KiffMapping.settingUp(h.settingUp!!, "You")
    assertEquals(listOf("Invoicing day test", "No chat"), rows.map { it.name })
    assertEquals("Finish setting up", rows[0].now)
    assertEquals("s7", rows[0].finish?.session)
    // Not this person's Coach chat (no finish, or none to open): the name alone, never "Ready".
    assertNull(rows[1].finish)
    assertEquals("", rows[1].now)
    // An item with no name is skipped, as on iPhone and iPad, and never fails the Home read with it.
    assertEquals(emptyList<String>(), KiffMapping.settingUp(home("""{"tafs":[],"setting_up":[{"kiff_agent":"x","color":1}]}""").settingUp!!, "You").map { it.name })
    // An item that isn't one, or has a field of the wrong kind, is skipped too; the rest of Home still reads.
    val odd = home("""{"tafs":[],"setting_up":[7,{"name":"Bad","kiff_agent":"b","color":"red"},{"name":"Refunds","color":2}]}""")
    assertEquals(listOf("Refunds"), KiffMapping.settingUp(odd.settingUp!!, "You").map { it.name })
    assertEquals("setting-up:Refunds", KiffMapping.settingUp(odd.settingUp!!, "You").single().id)
    // A tafs cloud from before setting_up sends none: null, and the app draws others as before.
    assertNull(home("""{"tafs":[],"others":[],"removing":[]}""").settingUp)
  }

  /** No Finish and no Discard here: tafs cloud's note is the row's line, as sent; a Finish's words win over it; blank is none. */
  @Test fun aSettingUpRowWithNoWayInReadsTafsCloudsNote() {
    val sent = """{"tafs":[],"setting_up":[{"name":"Day summary","kiff_agent":"balance-x","color":1,"note":"Someone else is setting this up. Only they can finish or discard it."},
      {"name":"Mine","kiff_agent":"mine-x","color":2,"finish":{"taf":"setup_1","session":"s7","words":"Finish setting up"},"note":"never drawn"},
      {"name":"Blank","kiff_agent":"blank-x","color":3,"note":"  "}]}"""
    val rows = KiffMapping.settingUp(home(sent).settingUp!!, "You")
    assertEquals("Someone else is setting this up. Only they can finish or discard it.", rows[0].now)
    assertNull(rows[0].finish)
    assertEquals("Finish setting up", rows[1].now)
    assertEquals("", rows[2].now)
  }

  @Test fun anAgentWhoseSetupStoppedPartwayShowsTafsCloudsNameAndWordsAndKeepsTheChat() {
    val sent = """{"tafs":[],"others":[{"name":"Invoicing day test","kiff_agent":"invoicing-day-test-x","color":2,"state":"idle","waiting":0,
      "card":{"ids":["c1"],"active":true},"finish":{"taf":"setup_1","session":"s7","words":"Finish setting up"}}],"removing":[]}"""
    val other = home(sent).others.map { KiffMapping.taf(it, "You") }.single()
    assertEquals("Invoicing day test", other.name)
    assertEquals("Finish setting up", other.now)
    assertEquals("s7", other.finish?.session)
    // A finish with no chat or no words is none: the row shows as before.
    val empty = home(sent.replace(""""session":"s7"""", """"session":""""")).others.map { KiffMapping.taf(it, "You") }.single()
    assertNull(empty.finish)
    assertEquals(bot.tafs.app.model.Words.Taf.Now.actingUnderKiff, empty.now)
  }

  @Test fun theHomeListHoldsRemovalsAndIgnoresWhatItDoesNotUse() {
    val h = home(homeJson)
    assertEquals(15, h.tafs.size)
    assertEquals(listOf("taf_9"), h.removing.map { it.id })
  }

  @Test fun theExtraRoomAGivenCallLeavesIsKiffsAndShownApartFromTheCardsOwnTotal() {
    val rule = CardRule(
      action = "refund", label = "Refunds", perWindow = eur(33000), window = Window.day,
      extraRoom = eur(3000), baseLimit = eur(30000), roomEnds = Instant.parse("2099-01-01T00:00:00Z"),
    )
    assertEquals(eur(30000), rule.ownTotal)
    assertTrue(rule.roomWords!!.startsWith("+${eur(3000).formatted} extra room until "))
    assertEquals("${eur(30000).formatted} in total a day, then it asks you · ${rule.roomWords}", rule.summary)
    assertEquals("${eur(30000).formatted} a day · ${rule.roomWords}", rule.copy(outside = Outside.refuse).summary)
  }

  @Test fun aRuleThatAsksPastItsLimitsSaysSoInTheCardsWords() {
    val hold = CardRule(action = "refund", label = "Refunds", perAction = eur(4000), perWindow = eur(30000), countPerWindow = 20, window = Window.day)
    assertEquals(
      "up to ${eur(4000).formatted} each; more asks you first · ${eur(30000).formatted} in total a day, then it asks you · 20 calls a day, then it asks you",
      hold.summary,
    )
    assertEquals("1 call a week, then it asks you", CardRule(action = "list", label = "Lists", countPerWindow = 1, window = Window.week).summary)
    assertEquals("Each call asks you first", CardRule(action = "list", label = "Lists", countPerWindow = 0).summary)
    val refuse = hold.copy(outside = Outside.refuse)
    assertEquals("≤ ${eur(4000).formatted} each · ${eur(30000).formatted} a day · 20 calls a day", refuse.summary)
    assertEquals("0 calls a day", CardRule(action = "list", label = "Lists", countPerWindow = 0, outside = Outside.refuse).summary)
  }

  // MARK: The Record

  private val activityJson = """
    {"calls":[
      {"proposal_id":"p1","action_name":"create_refund","title":"Refund a payment","actor_id":"refunds-k5j6m5qx","outcome":"allowed","created_at":"2026-10-28T08:00:00Z","held":false,
       "tool_outcome":{"status":"done"},"amount":{"value":"150.00","unit":"EUR"},"read_only":false,"entity_id":"tc-1","on_hash":"sha256:abc","on_arg":"payment",
       "receipt":{"trace_id":"tr_1","status":"signed"},"made_at":"2026-10-28T07:59:00Z"},
      {"proposal_id":"p2","action_name":"create_refund","title":"Refund a payment","actor_id":"refunds-k5j6m5qx","outcome":"allowed","created_at":"2026-10-28T08:10:00Z","held":true,
       "tool_outcome":{"status":"done"},"answer":{"decision":"approved","by":"admin","you":true,"signed":true,"device":"dev_1","at":"2026-10-28T08:09:00Z"}},
      {"proposal_id":"p3","action_name":"create_refund","actor_id":"refunds-k5j6m5qx","outcome":"allowed","created_at":"2026-10-28T08:20:00Z","held":false,"tool_outcome":{"status":"refused_by_tool","message":"card declined"},"amount":{"value":"30.00","unit":"EUR"}},
      {"proposal_id":"p4","action_name":"x","actor_id":"refunds-k5j6m5qx","outcome":"allowed","created_at":"2026-10-28T08:30:00Z","tool_outcome":{"status":"not_sent","message":"vendor down"}},
      {"proposal_id":"p5","action_name":"x","actor_id":"refunds-k5j6m5qx","outcome":"allowed","created_at":"2026-10-28T08:40:00Z","tool_outcome":{"status":"sending"}},
      {"proposal_id":"p6","action_name":"x","actor_id":"refunds-k5j6m5qx","outcome":"allowed","created_at":"2026-10-28T08:50:00Z","tool_outcome":{"status":"unknown"}},
      {"proposal_id":"p7","action_name":"x","actor_id":"refunds-k5j6m5qx","outcome":"allowed","created_at":"2026-10-28T09:00:00Z"},
      {"proposal_id":"p8","action_name":"x","actor_id":"refunds-k5j6m5qx","outcome":"owner_required","created_at":"2026-10-28T09:10:00Z"},
      {"proposal_id":"p9","action_name":"x","actor_id":"refunds-k5j6m5qx","outcome":"denied","created_at":"2026-10-28T09:20:00Z","reason":"over the limit"},
      {"proposal_id":"p10","action_name":"x","actor_id":"refunds-k5j6m5qx","outcome":"denied","created_at":"2026-10-28T09:30:00Z"},
      {"proposal_id":"p11","action_name":"x","actor_id":"someone-else","outcome":"allowed","created_at":"2026-10-28T09:40:00Z","tool_outcome":{"status":"done"}},
      {"proposal_id":"p12","action_name":"x","outcome":"allowed","created_at":"2026-10-28T09:50:00Z","tool_outcome":{"status":"done"}}]}
  """.trimIndent()

  private val record by lazy { KiffMapping.record(calls(activityJson), setOf("refunds-k5j6m5qx")) }
  private fun line(proposal: String) = record.first { it.id == KiffMapping.recordId(proposal) }

  @Test fun onlyTheCallsOfTafsTheAppShowsAreInTheRecord() {
    assertEquals(10, record.size)
    assertTrue(record.all { it.tafId == "refunds-k5j6m5qx" })
  }

  @Test fun aCallDoneWithinItsCardIsDoneAndOneTheOwnerApprovedSaysSo() {
    assertEquals(RecordEntry.Kind.done to "Done, within its Card", line("p1").let { it.kind to it.detail })
    val approved = line("p2")
    assertEquals(RecordEntry.Kind.approved to "Approved by you, then done", approved.kind to approved.detail)
    assertEquals(true, approved.ownerApproved)
  }

  @Test fun aCallTheVendorRefusedStillCountsAndSaysSo() {
    val refused = line("p3")
    assertEquals(RecordEntry.Kind.notDone, refused.kind)
    assertEquals("The app refused it. No money moved, but it still counts against today's total.", refused.detail)
    assertEquals(true, refused.refusedByTool)
  }

  @Test fun theToolsOtherAnswersAreKeptApart() {
    assertEquals(RecordEntry.Kind.notDone, line("p4").kind)
    assertTrue(line("p4").detail.endsWith("nothing reached the app: vendor down"))
    assertEquals(RecordEntry.Kind.sending, line("p5").kind)
    assertEquals(RecordEntry.Kind.unknown, line("p6").kind)
    // No outcome at all is never read as done.
    assertEquals(RecordEntry.Kind.unknown, line("p7").kind)
    assertTrue(line("p7").detail.contains("wasn't recorded"))
  }

  @Test fun aCallKiffHoldsIsWaitingAndOneItRefusedHasItsReason() {
    assertEquals(RecordEntry.Kind.held to "Waiting for you", line("p8").let { it.kind to it.detail })
    assertEquals(RecordEntry.Kind.refused to "Not sent · over the limit", line("p9").let { it.kind to it.detail })
    assertEquals(RecordEntry.Kind.refused to "Not sent", line("p10").let { it.kind to it.detail })
  }

  @Test fun anAmountIsWrittenAsTheAppWritesMoneyAndALineKeepsWhatKiffSaid() {
    val p1 = line("p1")
    assertEquals(eur(15000).formatted, p1.amountText)
    // The title whole, with its amount after it: "Save a dispute response" cut to "Save US$800" read as saving the money.
    assertEquals("Refund a payment · ${eur(15000).formatted}", p1.titleWithAmount)
    assertEquals("Save a dispute response · US$800.00", p1.copy(title = "Save a dispute response", amountText = "US$800.00").titleWithAmount)
    assertEquals("Refund order · ${eur(15000).formatted}", p1.copy(title = "Refund order").titleWithAmount)
    assertEquals("Refund a payment", p1.copy(amountText = null).titleWithAmount)
    assertEquals("tc-1", p1.entityId)
    assertEquals("sha256:abc", p1.onHash)
    assertEquals("payment", p1.onArg)
    assertEquals("signed", p1.receipt!!.status)
    assertEquals("tr_1", p1.receipt.traceId)
    assertEquals(Instant.parse("2026-10-28T07:59:00Z"), p1.madeAt)
    assertEquals(Instant.parse("2026-10-28T08:00:00Z"), p1.at)
  }

  @Test fun aLineSaysWhoDecidedAndWhatBecameOfIt() {
    val p1 = line("p1")
    assertEquals("within its Card", p1.decidedLine)
    assertEquals("done", p1.resultLine)
    val p2 = line("p2")
    assertTrue(p2.answeredByOwner)
    assertEquals("approved by you", p2.decidedLine)
    assertEquals("you", p2.answerer)
    assertEquals("refused by its Card", line("p9").decidedLine)
    assertEquals("nothing sent", line("p9").resultLine)
    assertEquals("waiting for you", line("p8").decidedLine)
  }

  @Test fun anotherPersonsAnswerIsNamedByTheirRole() {
    val answered = line("p2").copy(answer = line("p2").answer!!.copy(you = false, by = "admin"))
    assertEquals("approved by an admin", answered.decidedLine)
    val refused = line("p2").copy(answer = line("p2").answer!!.copy(you = false, by = "billing_manager", decision = "refused"))
    assertEquals("refused by someone with the role billing manager", refused.decidedLine)
    assertEquals("someone else", line("p2").copy(answer = line("p2").answer!!.copy(you = false, by = null)).answerer)
  }

  @Test fun aRecordLineKeepsItsIdOnEveryRefresh() {
    assertEquals(record.map { it.id }, KiffMapping.record(calls(activityJson), setOf("refunds-k5j6m5qx")).map { it.id })
  }

  @Test fun whatItActedOnReadsAsItsArgumentAndTheLastFiveCharacters() {
    val entry = line("p1").copy(onValue = "pi_3USLXhQbstR")
    assertEquals("payment …QbstR", entry.onText)
    assertEquals("payment pi_1", line("p1").copy(onValue = "pi_1").onText)
    assertNull(line("p1").onText)
  }

  // MARK: Amounts

  @Test fun anAmountIsWrittenInItsUnit() {
    assertEquals(eur(15000).formatted, KiffMapping.amountText(ActivityAmount("150.00", "EUR")))
    assertEquals(Money.of(80, "USD", 0).formatted, KiffMapping.amountText(ActivityAmount("80", "USD")))
    // No unit: as KIFF wrote it.
    assertEquals("5", KiffMapping.amountText(ActivityAmount("5")))
    // A unit that isn't a currency: as written.
    assertEquals("12.5 kg", KiffMapping.amountText(ActivityAmount("12.5", "kg")))
    assertNull(KiffMapping.amountText(ActivityAmount("abc", "EUR")))
  }

  @Test fun onlyACurrencyIsMoney() {
    assertTrue(KiffMapping.isCurrency("EUR"))
    assertTrue(KiffMapping.isCurrency("usd"))
    assertFalse(KiffMapping.isCurrency("kg"))
    assertFalse(KiffMapping.isCurrency("ZZZ"))
    assertFalse(KiffMapping.isCurrency(null))
  }

  @Test fun aWritesAmountCountsAsMoneyOrAnotherUnitOrNothing() {
    fun call(amount: ActivityAmount?, readOnly: Boolean? = null) =
      ActivityCall("p", "x", outcome = "allowed", createdAt = Instant.EPOCH, amount = amount, readOnly = readOnly, toolOutcome = ToolOutcome("refused_by_tool"))
    assertEquals(KiffMapping.Counted.money, KiffMapping.counted(call(ActivityAmount("1", "EUR"))))
    assertEquals(KiffMapping.Counted.amount, KiffMapping.counted(call(ActivityAmount("1", "kg"))))
    assertEquals(KiffMapping.Counted.nothing, KiffMapping.counted(call(null)))
    assertEquals(KiffMapping.Counted.nothing, KiffMapping.counted(call(ActivityAmount("1", "EUR"), readOnly = true)))
  }

  @Test fun aVendorsRefusalNamesTheVendorAsConnected() {
    val (kind, detail) = KiffMapping.executed(ToolOutcome("refused_by_tool"), approved = false, vendor = "Stripe", counts = KiffMapping.Counted.amount)
    assertEquals(RecordEntry.Kind.notDone, kind)
    assertEquals("Stripe refused it. Nothing was done, but it still counts against today's total.", detail)
    assertNotNull(KiffMapping.executed(null, approved = true))
  }

  /**
   * The fourth line (KIFF's `tool_outcome.counted: false`): the vendor refused, nothing was done, and no Card total kept it, so it
   * doesn't count. Money and amounts keep their lines whatever KIFF says; an older KIFF (no field) keeps today's.
   */
  @Test fun aRefusalNoTotalKeptSaysItDoesntCount() {
    val notCounted = ToolOutcome("refused_by_tool", counted = false)
    assertEquals(bot.tafs.app.model.Words.Record.toolRefusedNotCounted(who = "Gmail"), KiffMapping.executed(notCounted, approved = false, vendor = "Gmail").second)
    assertEquals(bot.tafs.app.model.Words.Record.toolRefusedNotCountedWhy(who = "Gmail", why = ": Quota exceeded."),
      KiffMapping.executed(notCounted.copy(message = "Quota exceeded."), approved = false, vendor = "Gmail").second)
    // An older KIFF, or a Card that counts attempts: today's line.
    assertEquals(bot.tafs.app.model.Words.Record.toolRefusedCounts(who = "Gmail"), KiffMapping.executed(ToolOutcome("refused_by_tool"), approved = false, vendor = "Gmail").second)
    assertEquals(bot.tafs.app.model.Words.Record.toolRefusedCounts(who = "Gmail"), KiffMapping.executed(notCounted.copy(counted = true), approved = false, vendor = "Gmail").second)
    // Money keeps its own line.
    assertEquals(bot.tafs.app.model.Words.Record.toolRefusedMoney(who = "Stripe"),
      KiffMapping.executed(notCounted, approved = false, vendor = "Stripe", counts = KiffMapping.Counted.money).second)
    // KIFF's field, read from the activity.
    val read = kotlinx.serialization.json.Json { ignoreUnknownKeys = true }.decodeFromString(ToolOutcome.serializer(), """{"status":"refused_by_tool","counted":false}""")
    assertEquals(false, read.counted)
  }

  // KIFF passes the app's answer through as tool_outcome.message. Only a short, plain, one-line reason is quoted: an app's JSON
  // body, a long one, one over several lines or one holding an address leaves the plain line, which already names the app.
  @Test fun theRecordQuotesOnlyAShortPlainReasonNeverTheAppsRawAnswer() {
    fun refused(message: String?) =
      KiffMapping.executed(ToolOutcome("refused_by_tool", message = message), approved = false, vendor = "Gmail").second
    fun notSent(message: String?) = KiffMapping.executed(ToolOutcome("not_sent", message = message), approved = false).second
    val plain = refused(null)
    val gmail = """Gmail refused it (it answered 400): { "error": { "code": 400, "message": "Mail service not enabled", "status": "FAILED_PRECONDITION" } }"""
    // Gmail's answer on a live taf (16 Nov): JSON, never quoted.
    assertEquals(plain, refused(gmail))
    assertEquals(plain, refused("""[{"reason":"failedPrecondition"}]"""))
    // An address, a long body, or one over several lines: never quoted.
    assertEquals(plain, refused("Gmail refused it (it answered 403): someone@example.com can't read this mailbox."))
    assertEquals(plain, refused("Gmail refused it (it answered 500): " + "x".repeat(KiffMapping.QUOTABLE_MAX)))
    assertEquals(plain, refused("Gmail refused it (it answered 500):\nat com.google.api.Server"))
    // A short, plain reason still is, as before.
    assertEquals("$plain: Agent Mail refused it (it answered 403): Forbidden.", refused("Agent Mail refused it (it answered 403): Forbidden."))
    // Only spaces: the plain line.
    assertEquals(plain, refused("   "))
    // The same for a call that couldn't be sent.
    val notSentPlain = notSent(null)
    assertEquals(notSentPlain, notSent(gmail))
    assertEquals("$notSentPlain: Timed out.", notSent("Timed out."))
    assertNull(KiffMapping.quotable(gmail))
    assertEquals("Forbidden.", KiffMapping.quotable("  Forbidden. "))
  }

  @Test fun aRefusalKiffTypesAsTheConnectionsSaysSoInKiffsWords() {
    fun call(detail: String?, code: String? = "halt_unavailable", by: String? = "connection") = ActivityCall("p", "list_subscriptions", actorId = "a1",
      outcome = "allowed", createdAt = Instant.EPOCH, toolOutcome = ToolOutcome("refused_by_tool", message = "planque: halt unavailable", refusedBy = by, code = code),
      detail = detail)
    val typed = KiffMapping.record(listOf(call("The connection couldn't check whether it was halted, so it sent nothing.")), setOf("a1"), mapOf("list_subscriptions" to "Stripe")).single()
    assertEquals("The connection couldn't check whether it was halted, so it sent nothing.", typed.detail)
    assertEquals("The connection", typed.refusedBy)
    // Typed, with no words from KIFF: the plain fact, never the tool's own message.
    assertEquals("The connection refused it before sending. Nothing was sent.",
      KiffMapping.record(listOf(call(null)), setOf("a1")).single().detail)
    // Not typed as the connection's: the vendor's refusal, as before.
    val vendor = KiffMapping.record(listOf(call(null, code = null, by = null)), setOf("a1"), mapOf("list_subscriptions" to "Stripe")).single()
    assertEquals("Stripe", vendor.refusedBy)
  }

  /** Home's `relevant_now` reaches the taf as tafs cloud sent it, and stays unknown from a tafs cloud before it. */
  @Test fun relevantNowIsReadFromHome() {
    fun one(extra: String) = KiffMapping.taf(KiffClient.json.decodeFromString<bot.tafs.app.kiff.HomeTaf>("""{"id":"taf_1","name":"Bills in","kiff_agent":"bills-in","state":"idle"$extra}"""), "You")
    assertEquals(true, one(""","relevant_now":true""").relevantNow)
    assertEquals(false, one(""","relevant_now":false""").relevantNow)
    assertEquals(null, one("").relevantNow)
  }
}
