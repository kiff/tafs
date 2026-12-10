import XCTest
@testable import Tafs

/// Solo Plus and Solo Max in Plan & usage, as KIFF's contract pins them (contracts/kiff-usage-plans.json, copied byte for
/// byte from kiff/cloud's `TestUsagePlansContract`): the plans in KIFF's words, the one the account is on as KIFF marks it,
/// nothing bought here, and nothing shown while KIFF's tiers are off. As the Mac's Plan & usage.
@MainActor
final class PlansTests: XCTestCase {
    /// The contract's `answer` (`store` as `GET /v1/me/usage` sends it), read into Plan & usage's read.
    private func contractUsage(billing: String) throws -> KIFFClient.Usage {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("contracts/kiff-usage-plans.json")
        let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        let store = try XCTUnwrap(root?["answer"], "the plans contract has no answer")
        let usage: [String: Any] = ["plan": "solo", "billing": ["source": billing], "store": store]
        return try KIFFClient.decoder.decode(KIFFClient.Usage.self, from: JSONSerialization.data(withJSONObject: usage))
    }

    private func store(_ json: String) throws -> KIFFClient.Usage.Store {
        try KIFFClient.decoder.decode(KIFFClient.Usage.Store.self, from: Data(json.utf8))
    }

    func testThePlansReadAsKIFFsContractPinsThem() throws {
        let store = try XCTUnwrap(try contractUsage(billing: "google").store)
        XCTAssertEqual(store.soloProduct, "bot.tafs.solo.monthly", "Solo's product stays beside the plans, for the builds from before")
        XCTAssertEqual(store.plans.map(\.id), ["solo", "plus", "max"])
        XCTAssertEqual(store.plans.map(\.name), ["Solo", "Solo Plus", "Solo Max"])
        XCTAssertEqual(store.plans.map(\.line), ["500 credits a month", "3,000 credits a month", "12,000 credits a month"])
        XCTAssertEqual(store.plans.map(\.current), [true, false, false])
        XCTAssertNil(store.plans[0].changeNote)
        XCTAssertEqual(store.plans[1].changeNote, "Your new monthly credits start now, in place of what's left of your current ones. Packs stay.")
        XCTAssertEqual(store.plansWords?.noRollover, "Unused monthly credits end with the month. Packs never expire.")
        XCTAssertEqual(store.plansWords?.billedElsewhere, "Your plan is billed by Google Play. Change it in the tafs app on Android.")
        XCTAssertEqual(store.tiers.map(\.id), ["solo", "plus", "max"])
        // The App Store is asked for each plan's product once, for a first-hand purchase from no plan (TierPurchaseTests).
        XCTAssertEqual(store.products, ["bot.tafs.solo.monthly", "bot.tafs.soloplus.monthly", "bot.tafs.solomax.monthly"])
    }

    /// While KIFF's tiers are off (Solo alone, or no plans), or before KIFF marks exactly one plan as the account's, or
    /// with an id twice, no plans are shown: Plan & usage reads as it did before tiers. A store from before plans reads.
    func testNoPlansAreShownUnlessKIFFListsTiersAndMarksOne() throws {
        let before = try store(#"{"solo_product":"bot.tafs.solo.monthly"}"#)
        XCTAssertEqual(before.plans, [])
        XCTAssertEqual(before.tiers, [])
        XCTAssertNil(before.plansWords)
        let soloAlone = try store(#"{"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"500 credits a month","current":true}]}"#)
        XCTAssertEqual(soloAlone.plans.count, 1)
        XCTAssertEqual(soloAlone.tiers, [], "the switch off: Solo alone")
        let unmarked = try store(#"{"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"a"},{"id":"plus","name":"Solo Plus","line":"b"}]}"#)
        XCTAssertEqual(unmarked.tiers, [], "no plan the account is on (no plan, or a Company account)")
        let twoMarked = try store(#"{"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"a","current":true},{"id":"plus","name":"Solo Plus","line":"b","current":true}]}"#)
        XCTAssertEqual(twoMarked.tiers, [], "two marked: the app never picks one")
        let twice = try store(#"{"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"a","current":true},{"id":"solo","name":"Solo","line":"b"}]}"#)
        XCTAssertEqual(twice.tiers, [], "an id twice")
    }

    /// A plan row that doesn't read is left out, never the store; a field of another type reads as none; KIFF's words are
    /// drawn with no direction character, and a line with nothing visible left is none.
    func testAPlanRowThatDoesntReadIsLeftOutNeverTheStore() throws {
        let s = try store(#"""
        {"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"500","current":true},{"id":"plus","line":"no name"},
          {"id":"max","name":"Solo\u202E Max","line":"12,000","current":"yes","change_note":7}],
         "plans_words":{"no_rollover":"\u200F ","billed_elsewhere":7}}
        """#)
        XCTAssertEqual(s.plans.map(\.id), ["solo", "max"])
        XCTAssertEqual(s.plans[1].name, "Solo Max")
        XCTAssertFalse(s.plans[1].current, "a current that isn't a bool isn't current")
        XCTAssertNil(s.plans[1].changeNote)
        XCTAssertNil(s.plansWords?.noRollover)
        XCTAssertNil(s.plansWords?.billedElsewhere)
        XCTAssertEqual(s.tiers.map(\.id), ["solo", "max"])
        // A plan whose name or line is blank once its direction characters are out is no row, never a blank one.
        let blank = try store(#"""
        {"solo_product":"s","plans":[{"id":"solo","name":"Solo","line":"500","current":true},{"id":"plus","name":"\u200f\u202e ","line":"3,000"},
          {"id":"max","name":"Solo Max","line":"  "},{"id":"mid","name":"Solo Mid","line":"1,000"}]}
        """#)
        XCTAssertEqual(blank.plans.map(\.id), ["solo", "mid"])
        // The store's own parts still read beside a plans part that doesn't.
        let broken = try store(#"{"solo_product":"s","plans":"no","plans_words":[1]}"#)
        XCTAssertEqual(broken.soloProduct, "s")
        XCTAssertEqual(broken.plans, [])
        XCTAssertNil(broken.plansWords)
    }

    /// Where a plan is changed: on Apple's own Subscriptions page, for someone who manages billing, on a plan the App Store
    /// bills. KIFF sends `billed_elsewhere` for every plan a store bills, whichever app reads it (kiff/cloud's `addPlans`
    /// sets it from the billing source alone), so on an App Store plan the iPhone still gets the App Store's line; Manage
    /// stands in its place for whoever manages billing. A plan Google Play bills says so in KIFF's words, with no control;
    /// someone who doesn't manage billing gets no control either. KIFF's line for what a change does is drawn only beside
    /// that control, never on the current plan.
    func testAPlanIsChangedOnlyOnApplesPageAndItsChangeNoteOnlyBesideIt() throws {
        // An App Store plan, as KIFF sends it: with the App Store's own billed_elsewhere line.
        let google = try contractUsage(billing: "google")
        var appleStore = try XCTUnwrap(google.store)
        appleStore.plansWords?.billedElsewhere = "Your plan is billed by the App Store. Change it in the tafs app on your iPhone or iPad."
        let appleBilled = KIFFClient.Usage(plan: "solo", billing: .init(source: "apple"), store: appleStore)
        XCTAssertTrue(UsageView.changesPlanHere(appleBilled, managesBilling: true), "Manage, even with KIFF's line for this store")
        XCTAssertFalse(UsageView.changesPlanHere(appleBilled, managesBilling: false), "someone who doesn't manage billing")
        XCTAssertEqual(UsageView.changeNote(appleStore.plans[1], changesHere: true), "Your new monthly credits start now, in place of what's left of your current ones. Packs stay.")
        XCTAssertNil(UsageView.changeNote(appleStore.plans[0], changesHere: true), "the current plan says no change")
        XCTAssertNil(UsageView.changeNote(appleStore.plans[1], changesHere: false), "no control here: it would read as done")
        // KIFF's line names this very app on an App Store plan: never drawn, for a billing manager (Manage stands in) or
        // anyone else (nothing to press here). A plan Google Play bills says where it's changed.
        XCTAssertNil(UsageView.billedElsewhere(appleBilled))
        XCTAssertEqual(UsageView.billedElsewhere(google), "Your plan is billed by Google Play. Change it in the tafs app on Android.")
        // An App Store plan with no line from KIFF (a KIFF from before it) is changed here all the same.
        appleStore.plansWords?.billedElsewhere = nil
        XCTAssertTrue(UsageView.changesPlanHere(KIFFClient.Usage(plan: "solo", billing: .init(source: "apple"), store: appleStore), managesBilling: true))

        XCTAssertFalse(UsageView.changesPlanHere(google, managesBilling: true), "Google Play bills it: changed on Android")
        for source in ["stripe", "contract", ""] {
            let other = KIFFClient.Usage(plan: "solo", billing: .init(source: source), store: appleStore)
            XCTAssertFalse(UsageView.changesPlanHere(other, managesBilling: true), source)
        }
    }
}
