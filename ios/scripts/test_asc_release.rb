# Runs asc-release.rb against canned App Store Connect answers.
#   ruby ios/scripts/test_asc_release.rb
require "minitest/autorun"
require "stringio"
require "yaml"
require "tmpdir"
require "fileutils"
require_relative "asc-release"

class AscReleaseTest < Minitest::Test
  APP = "/v1/apps?filter[bundleId]=bot.tafs.app"
  VERSION = "/v1/apps/SECRET-APP/appStoreVersions?filter[platform]=IOS&filter[versionString]=1.1"

  # A fake App Store Connect: answers by "method path", records every call, and lets a test change a version's state.
  # subs and iaps: {product id => its latest version's state}; the product's own state reads MISSING_METADATA throughout, as
  # Apple's does for a complete new product (the deprecated field). gaps: {product id => [what its reads leave out]}.
  def fake(state:, release_type: "AFTER_APPROVAL", build: true, open_submission: false, open_items: [], keeps_type: true, subs: {}, hidden: 0, sub_after: "WAITING_FOR_REVIEW", iaps: {}, iap_more: false, gaps: {}, versions: {}, url_gaps: {}, pre: {})
    calls = []
    v = { "release" => release_type, "state" => state }
    vstate = subs.merge(iaps)
    added = []
    moved = []
    kind_of = subs.keys.to_h { |p| [p, :sub] }.merge(iaps.keys.to_h { |p| [p, :iap] })
    version_page = lambda do |pid, type|
      list = versions[pid] || [{ "type" => type, "id" => "SECRET-V-#{pid}", "attributes" => { "version" => 1, "state" => vstate[pid] },
                                 "relationships" => { "image" => {}, "images" => {}, "localizations" => {} } }]
      # A version that went into a submission moves on, whichever list holds it.
      list = list.map { |x| x["id"] == "SECRET-V-#{pid}" && moved.include?(pid) ? x.merge("attributes" => x["attributes"].merge("state" => vstate[pid])) : x }
      [200, { "data" => list }]
    end
    locs = lambda do |pid, type|
      return [200, { "data" => [] }] if gaps.fetch(pid, []).include?(:locs)
      blank = gaps.fetch(pid, []).include?(:description)
      [200, { "data" => [{ "type" => type, "id" => "SECRET-L1", "attributes" => { "name" => "1000 kredytów", "locale" => "pl", "description" => blank ? " " : "Kredyty, które nigdy nie wygasają" } },
                         { "type" => type, "id" => "SECRET-L2", "attributes" => { "name" => "1.000 credits", "locale" => "nl-NL", "description" => "Credits die nooit verlopen" } }] }]
    end
    shot = lambda do |pid, type|
      return [404, { "errors" => [{ "code" => "NOT_FOUND" }] }] if gaps.fetch(pid, []).include?(:shot)
      st = gaps.fetch(pid, []).include?(:shot_processing) ? "UPLOAD_COMPLETE" : "COMPLETE"
      [200, { "data" => { "type" => type, "id" => "SECRET-21", "attributes" => { "fileSize" => 221_020, "fileName" => "SOURCE", "assetType" => "IAP_REVIEW_SCREENSHOT",
                                                                              "uploadOperations" => [], "assetDeliveryState" => { "errors" => nil, "warnings" => nil, "state" => st } } } }]
    end
    territories = lambda do |pid, type|
      next [404, { "errors" => [{ "code" => "NOT_FOUND" }] }] if gaps.fetch(pid, []).include?(:avail)
      [200, { "data" => { "type" => type, "id" => "SECRET-AV", "attributes" => { "availableInNewTerritories" => false } },
              "included" => gaps.fetch(pid, []).include?(:no_territory) ? [] : [{ "type" => "territories", "id" => "FRA", "attributes" => { "currency" => "EUR" } }] }]
    end
    present = ->(pid, gap, type) { gaps.fetch(pid, []).include?(gap) ? [404, { "errors" => [{ "code" => "NOT_FOUND" }] }] : [200, { "data" => { "type" => type, "id" => "SECRET-X" } }] }
    api = lambda do |method, path, _label = nil, body = nil, _ok = []|
      calls << [method, path, body]
      case "#{method} #{path}"
      when "get #{APP}" then [200, { "data" => [{ "id" => "SECRET-APP" }] }]
      when "get #{VERSION}" then [200, { "data" => [{ "id" => "SECRET-V", "attributes" => { "appStoreState" => v["state"] } }] }]
      when "get /v1/appStoreVersions/SECRET-V/appStoreVersionLocalizations?limit=50"
        [200, { "data" => %w[en-US de-DE fr-FR].map do |l|
          a = { "locale" => l, "supportUrl" => url_gaps.fetch(:support, []).include?(l) ? nil : "https://kiff.dev/tafs/support",
                "description" => "Tafs work for you.", "keywords" => "tasks,agents", "whatsNew" => "Plus and Max." }
          pre.fetch(:version_blank, {}).each { |attr, locs| a[attr] = "" if locs.include?(l) }
          { "id" => "SECRET-VL-#{l}", "attributes" => a }
        end }]
      when "get /v1/apps/SECRET-APP/appInfos"
        [200, { "data" => [{ "id" => "SECRET-I0", "attributes" => { "state" => "READY_FOR_DISTRIBUTION" } }, { "id" => "SECRET-I", "attributes" => { "state" => "PREPARE_FOR_SUBMISSION" } }] }]
      when "get /v1/appInfos/SECRET-I/appInfoLocalizations?limit=50"
        [200, { "data" => %w[en-US de-DE fr-FR].map do |l|
          a = { "locale" => l, "name" => "tafs", "privacyPolicyUrl" => url_gaps.fetch(:privacy, []).include?(l) ? "" : "https://kiff.dev/tafs/privacy" }
          a["name"] = nil if pre.fetch(:no_name, []).include?(l)
          { "id" => "SECRET-IL-#{l}", "attributes" => a }
        end }]
      when "get /v1/appInfos/SECRET-I/ageRatingDeclaration"
        next [404, { "errors" => [{ "code" => "NOT_FOUND" }] }] if pre[:no_rating]
        # 1.1's own declaration as App Store Connect answered it on 4 Dec (the newer questions included).
        answers = { "advertising" => false, "alcoholTobaccoOrDrugUseOrReferences" => "NONE", "contests" => "NONE", "datingAndRelationships" => false,
                    "gambling" => false, "gamblingSimulated" => "NONE", "gunsOrOtherWeapons" => "NONE", "healthOrWellnessTopics" => false,
                    "kidsAgeBand" => nil, "lootBox" => false, "medicalOrTreatmentInformation" => "NONE", "messagingAndChat" => false,
                    "parentalControls" => false, "profanityOrCrudeHumor" => "NONE", "ageAssurance" => false, "sexualContentGraphicAndNudity" => "NONE",
                    "sexualContentOrNudity" => "NONE", "sharedLocation" => false, "socialMedia" => false, "socialMediaAgeRestricted" => false,
                    "horrorOrFearThemes" => "NONE", "matureOrSuggestiveThemes" => "NONE", "unrestrictedWebAccess" => false,
                    "userGeneratedContent" => false, "violenceCartoonOrFantasy" => "NONE", "violenceRealisticProlongedGraphicOrSadistic" => "NONE",
                    "violenceRealistic" => "NONE", "ageRatingOverride" => "SIXTEEN_PLUS", "ageRatingOverrideV2" => "SIXTEEN_PLUS",
                    "koreaAgeRatingOverride" => "NONE", "gracRatingClassificationNumber" => nil, "developerAgeRatingInfoUrl" => nil }
        (pre[:unanswered] || []).each { |q| answers[q] = nil }
        [200, { "data" => { "type" => "ageRatingDeclarations", "id" => "SECRET-AR", "attributes" => answers } }]
      when "get /v1/appStoreVersionLocalizations/SECRET-VL-en-US/appScreenshotSets?include=appScreenshots&limit=50&limit[appScreenshots]=50"
        types = %w[APP_IPHONE_67 APP_IPAD_PRO_3GEN_129] - (pre[:no_shots] || [])
        sets = types.map { |t| { "type" => "appScreenshotSets", "id" => "SECRET-SS-#{t}", "attributes" => { "screenshotDisplayType" => t },
                                 "relationships" => { "appScreenshots" => { "data" => [{ "type" => "appScreenshots", "id" => "SECRET-SH-#{t}" }] } } } }
        inc = types.map { |t| { "type" => "appScreenshots", "id" => "SECRET-SH-#{t}", "attributes" => { "assetDeliveryState" => { "state" => pre[:processing] == t ? "UPLOAD_COMPLETE" : "COMPLETE" } } } }
        [200, { "data" => sets, "included" => inc }]
      when "get /v1/appStoreVersions/SECRET-V/appStoreReviewDetail"
        next [404, { "errors" => [{ "code" => "NOT_FOUND" }] }] if pre[:no_review]
        a = { "contactFirstName" => "Alex", "contactLastName" => "Doe", "contactEmail" => "review@example.com", "contactPhone" => "+33 1 23 45 67 89",
              "demoAccountRequired" => true, "demoAccountName" => "apple@example.com", "demoAccountPassword" => "x", "notes" => "Sign in." }
        (pre[:review_blank] || []).each { |k| a[k] = "" }
        [200, { "data" => { "type" => "appStoreReviewDetails", "id" => "SECRET-RD", "attributes" => a } }]
      when "get /v1/appStoreVersions/SECRET-V/build"
        build ? [200, { "data" => { "id" => "SECRET-B", "attributes" => { "version" => "4792", "usesNonExemptEncryption" => pre[:no_export] ? nil : false } } }] : [200, { "data" => nil }]
      when "patch /v1/appStoreVersions/SECRET-V"
        v["release"] = body[:data][:attributes][:releaseType] if keeps_type
        [200, {}]
      when "get /v1/appStoreVersions/SECRET-V"
        [200, { "data" => { "attributes" => { "releaseType" => v["release"], "appStoreState" => v["state"] } } }]
      when "post /v1/appStoreVersionReleaseRequests" then v["state"] = "PROCESSING_FOR_APP_STORE"; [201, {}]
      when "get /v1/reviewSubmissions?filter[app]=SECRET-APP&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW"
        [200, { "data" => open_submission ? [{ "id" => "SECRET-OPEN" }] : [] }]
      when %r{\Aget /v1/reviewSubmissions/SECRET-OPEN/items(\?include=(.*))?\z}
        # As App Store Connect: a relationship's data comes back only when include names it.
        named = (Regexp.last_match(2) || "").split(",")
        [200, { "data" => open_items.map do |vid|
          rel = vid.to_s.start_with?("SECRET-V-") ? (kind_of[vid.sub("SECRET-V-", "")] == :sub ? "subscriptionVersion" : "inAppPurchaseVersion") : "appStoreVersion"
          { "type" => "reviewSubmissionItems", "id" => "SECRET-I", "relationships" => { rel => named.include?(rel) && vid ? { "data" => { "type" => "x", "id" => vid } } : {} } }
        end }]
      when "get /v1/apps/SECRET-APP/subscriptionGroups?include=subscriptions&limit=50&limit[subscriptions]=50"
        group = { "id" => "SECRET-G", "relationships" => { "subscriptions" => {
          "data" => subs.keys.map { |pid| { "type" => "subscriptions", "id" => "SECRET-#{pid}" } },
          "meta" => { "paging" => { "total" => subs.size + hidden } } } } }
        [200, { "data" => [group], "included" => subs.keys.map { |pid| { "type" => "subscriptions", "id" => "SECRET-#{pid}", "attributes" => { "productId" => pid, "state" => "MISSING_METADATA" } } } }]
      when "get /v1/apps/SECRET-APP/inAppPurchasesV2?limit=200"
        [200, { "data" => iaps.keys.map { |pid| { "type" => "inAppPurchases", "id" => "SECRET-#{pid}", "attributes" => { "productId" => pid, "state" => "MISSING_METADATA" } } },
                "links" => iap_more ? { "next" => "https://api.example/next" } : {} }]
      when %r{\Aget /v2/inAppPurchases/SECRET-(.+)/versions\?limit=200\z} then version_page.(Regexp.last_match(1), "inAppPurchaseVersions")
      when %r{\Aget /v1/subscriptions/SECRET-(.+)/versions\?limit=200\z} then version_page.(Regexp.last_match(1), "subscriptionVersions")
      when %r{\Aget /v1/inAppPurchaseVersions/SECRET-V-(.+)/localizations\?limit=200\z} then locs.(Regexp.last_match(1), "inAppPurchaseLocalizations")
      when %r{\Aget /v1/subscriptionVersions/SECRET-V-(.+)/localizations\?limit=200\z} then locs.(Regexp.last_match(1), "subscriptionLocalizations")
      when %r{\Aget /v2/inAppPurchases/SECRET-(.+)/appStoreReviewScreenshot\z} then shot.(Regexp.last_match(1), "inAppPurchaseAppStoreReviewScreenshots")
      when %r{\Aget /v1/subscriptions/SECRET-(.+)/appStoreReviewScreenshot\z} then shot.(Regexp.last_match(1), "subscriptionAppStoreReviewScreenshots")
      when %r{\Aget /v2/inAppPurchases/SECRET-(.+)/iapPriceSchedule\?include=manualPrices,automaticPrices&limit\[manualPrices\]=1&limit\[automaticPrices\]=1\z}
        pid = Regexp.last_match(1)
        next present.(pid, :price, "inAppPurchasePriceSchedules") if gaps.fetch(pid, []).include?(:price)
        [200, { "data" => { "type" => "inAppPurchasePriceSchedules", "id" => "SECRET-PS" },
                "included" => gaps.fetch(pid, []).include?(:no_price) ? [] : [{ "type" => "inAppPurchasePrices", "id" => "SECRET-PR", "attributes" => { "manual" => true } }] }]
      when %r{\Aget /v2/inAppPurchases/SECRET-(.+)/inAppPurchaseAvailability\?include=availableTerritories&limit\[availableTerritories\]=1\z}
        territories.(Regexp.last_match(1), "inAppPurchaseAvailabilities")
      when %r{\Aget /v1/subscriptions/SECRET-(.+)/prices\?limit=1\z}
        gaps.fetch(Regexp.last_match(1), []).include?(:price) ? [200, { "data" => [] }] : [200, { "data" => [{ "type" => "subscriptionPrices", "id" => "SECRET-P" }] }]
      when %r{\Aget /v1/subscriptions/SECRET-(.+)/subscriptionAvailability\?include=availableTerritories&limit\[availableTerritories\]=1\z}
        territories.(Regexp.last_match(1), "subscriptionAvailabilities")
      when "get /v1/subscriptionGroups/SECRET-G/subscriptionGroupLocalizations?limit=200"
        [200, { "data" => gaps.values.flatten.include?(:group) ? [] : [{ "type" => "subscriptionGroupLocalizations", "id" => "SECRET-GL", "attributes" => { "locale" => "en-US", "name" => "tafs", "state" => "APPROVED" } }] }]
      when "post /v1/reviewSubmissions" then [201, { "data" => { "id" => "SECRET-S" } }]
      when "post /v1/reviewSubmissionItems"
        rels = body[:data][:relationships]
        target = (rels[:inAppPurchaseVersion] || rels[:subscriptionVersion])&.dig(:data, :id)
        if target
          pid = target.sub("SECRET-V-", "")
          vstate[pid] = "READY_FOR_REVIEW"
          added << pid
        end
        [201, {}]
      when "patch /v1/reviewSubmissions/SECRET-S", "patch /v1/reviewSubmissions/SECRET-OPEN"
        v["state"] = "WAITING_FOR_REVIEW"
        held = open_submission ? open_items.compact.select { |i| i.start_with?("SECRET-V-") }.map { |i| i.sub("SECRET-V-", "") } : []
        (added + held).each { |pid| vstate[pid] = sub_after; moved << pid }
        [200, {}]
      else raise "unexpected #{method} #{path}"
      end
    end
    [api, calls]
  end

  def run_it(api, action, confirm: "1.1")
    out = StringIO.new
    AscRelease.run(api, action, "IOS", "1.1", confirm, out: out)
    out.string
  end

  def test_release_sends_the_request_for_an_approved_held_version_and_reads_back
    api, calls = fake(state: "PENDING_DEVELOPER_RELEASE")
    text = run_it(api, "release")
    assert_includes text, "iPhone and iPad 1.1: release requested"
    assert_includes text, "now PROCESSING_FOR_APP_STORE"
    assert_equal 1, calls.count { |m, p, _| m == "post" && p == "/v1/appStoreVersionReleaseRequests" }
  end

  def test_release_refuses_a_version_that_isnt_held_and_writes_nothing
    api, calls = fake(state: "WAITING_FOR_REVIEW")
    err = assert_raises(AscRelease::Failure) { run_it(api, "release") }
    assert_match(/not approved and held/, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_a_confirmation_that_doesnt_match_does_nothing_at_all
    api, calls = fake(state: "PENDING_DEVELOPER_RELEASE")
    assert_raises(AscRelease::Failure) { run_it(api, "release", confirm: "1.0.1") }
    assert_empty calls
  end

  def test_submit_names_each_language_missing_a_url_before_any_write
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", url_gaps: { support: %w[fr-FR de-DE], privacy: %w[de-DE] })
    err = assert_raises(AscRelease::Failure) { run_it(api, "submit") }
    assert_equal "iPhone and iPad 1.1 would be refused, preflight: no support URL in de-DE, fr-FR; no privacy policy URL in de-DE: nothing was submitted", err.message
    assert_equal ["get"], calls.map(&:first).uniq
  end

  # The preflight names, all at once and before any write, everything App Review would refuse 1.1 for.
  def test_the_preflight_names_each_gap_before_any_write
    { { version_blank: { "description" => %w[fr-FR], "keywords" => %w[de-DE fr-FR] } } => "no description in fr-FR; no keywords in de-DE, fr-FR",
      { version_blank: { "whatsNew" => %w[de-DE] } } => "no What's New in de-DE",
      { no_name: %w[fr-FR] } => "no name in fr-FR",
      { no_rating: true } => "no age rating",
      { unanswered: %w[gambling violenceRealistic] } => "the age rating unanswered: gambling, violenceRealistic",
      { no_shots: %w[APP_IPAD_PRO_3GEN_129] } => "no APP_IPAD_PRO_3GEN_129 screenshots in en-US",
      { processing: "APP_IPHONE_67" } => "APP_IPHONE_67 screenshots not all COMPLETE in en-US",
      { no_review: true } => "no App Review details",
      { review_blank: %w[contactPhone] } => "App Review's contact lacks contactPhone",
      { review_blank: %w[demoAccountPassword] } => "App Review's demo account lacks demoAccountPassword",
      { no_export: true } => "the build's export compliance unanswered" }.each do |pre, said|
      api, calls = fake(state: "PREPARE_FOR_SUBMISSION", pre: pre)
      err = assert_raises(AscRelease::Failure) { run_it(api, "submit") }
      assert_equal "iPhone and iPad 1.1 would be refused, preflight: #{said}: nothing was submitted", err.message, pre.inspect
      assert_equal ["get"], calls.map(&:first).uniq, "nothing written for #{pre.inspect}"
      refute_match(/SECRET|review@example|apple@example/, err.message)
    end
  end

  def test_the_preflight_names_every_gap_in_one_line
    api, = fake(state: "PREPARE_FOR_SUBMISSION", pre: { no_rating: true, no_export: true, no_name: %w[de-DE] }, url_gaps: { support: %w[fr-FR] })
    err = assert_raises(AscRelease::Failure) { run_it(api, "submit") }
    assert_equal "iPhone and iPad 1.1 would be refused, preflight: no support URL in fr-FR; no name in de-DE; no age rating; the build's export compliance unanswered: nothing was submitted", err.message
  end

  def test_a_first_version_needs_no_whats_new
    api, = fake(state: "PREPARE_FOR_SUBMISSION", pre: { version_blank: { "whatsNew" => %w[en-US de-DE fr-FR] } })
    gaps = AscRelease.preflight_submit(api, "SECRET-APP", "IOS", "1.0", "SECRET-V", { "attributes" => { "usesNonExemptEncryption" => false } })
    assert_empty gaps
  end

  def test_a_demo_account_isnt_asked_for_when_none_is_needed
    api, = fake(state: "PREPARE_FOR_SUBMISSION", pre: { review_blank: %w[demoAccountName demoAccountPassword] })
    review = api.("get", "/v1/appStoreVersions/SECRET-V/appStoreReviewDetail")[1]
    review["data"]["attributes"]["demoAccountRequired"] = false
    patched = lambda do |m, path, l = nil, b = nil, ok = []|
      path == "/v1/appStoreVersions/SECRET-V/appStoreReviewDetail" ? [200, review] : api.(m, path, l, b, ok)
    end
    assert_empty AscRelease.preflight_submit(patched, "SECRET-APP", "IOS", "1.1", "SECRET-V", { "attributes" => { "usesNonExemptEncryption" => false } })
  end

  def test_submit_sets_manual_reads_it_back_then_submits
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION")
    text = run_it(api, "submit")
    assert_includes text, "(build 4792): release type MANUAL"
    assert_includes text, "submitted for review"
    assert_includes text, "now WAITING_FOR_REVIEW"
    order = calls.map { |m, p, _| "#{m} #{p}" }
    assert_operator order.index("patch /v1/appStoreVersions/SECRET-V"), :<, order.index("post /v1/reviewSubmissionItems")
    assert_operator order.index("get /v1/appStoreVersions/SECRET-V"), :<, order.index("post /v1/reviewSubmissionItems")
  end

  def test_submit_stops_if_manual_doesnt_read_back
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", keeps_type: false)
    err = assert_raises(AscRelease::Failure) { run_it(api, "submit") }
    assert_match(/not MANUAL: nothing was submitted/, err.message)
    refute(calls.any? { |m, p, _| p.start_with?("/v1/reviewSubmission") && m != "get" })
  end

  def test_submit_refuses_a_version_without_a_build
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", build: false)
    assert_raises(AscRelease::Failure) { run_it(api, "submit") }
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_submit_reuses_an_empty_open_submission
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", open_submission: true)
    run_it(api, "submit")
    refute(calls.any? { |m, p, _| m == "post" && p == "/v1/reviewSubmissions" })
    assert(calls.any? { |m, p, _| m == "post" && p == "/v1/reviewSubmissionItems" })
    assert(calls.any? { |m, p, _| m == "patch" && p == "/v1/reviewSubmissions/SECRET-OPEN" })
  end

  def test_submit_reuses_an_open_submission_holding_this_version_without_adding_it_again
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", open_submission: true, open_items: ["SECRET-V"])
    run_it(api, "submit")
    refute(calls.any? { |m, p, _| m == "post" && p == "/v1/reviewSubmissionItems" })
    assert(calls.any? { |m, p, _| m == "patch" && p == "/v1/reviewSubmissions/SECRET-OPEN" })
  end

  def test_submit_stops_when_the_open_submission_holds_anything_else
    [["OTHER-V"], ["SECRET-V", "OTHER-V"], [nil]].each do |items|
      api, calls = fake(state: "PREPARE_FOR_SUBMISSION", open_submission: true, open_items: items)
      err = assert_raises(AscRelease::Failure) { run_it(api, "submit") }
      assert_match(/already holds \d+ other item\(s\): nothing was submitted/, err.message)
      refute(calls.any? { |m, p, _| p.start_with?("/v1/reviewSubmission") && m != "get" }, "nothing added or submitted for #{items.inspect}")
    end
  end

  def run_with(api, products)
    out = StringIO.new
    AscRelease.run(api, "submit", "IOS", "1.1", "1.1", products: products, out: out)
    out.string
  end

  ALL5 = %w[bot.tafs.soloplus.monthly bot.tafs.solomax.monthly bot.tafs.credits.1000 bot.tafs.credits.3000 bot.tafs.credits.12000].freeze

  def today(more = {})
    subs = { "bot.tafs.soloplus.monthly" => "PREPARE_FOR_SUBMISSION", "bot.tafs.solomax.monthly" => "PREPARE_FOR_SUBMISSION", "bot.tafs.solo.monthly" => "APPROVED" }
    iaps = { "bot.tafs.credits.1000" => "PREPARE_FOR_SUBMISSION", "bot.tafs.credits.3000" => "PREPARE_FOR_SUBMISSION",
             "bot.tafs.credits.12000" => "PREPARE_FOR_SUBMISSION", "bot.tafs.credits.500" => "APPROVED" }
    fake(**{ state: "PREPARE_FOR_SUBMISSION", subs: subs, iaps: iaps }.merge(more))
  end

  # Today's App Store Connect (read 4 Dec): every new product's own state reads MISSING_METADATA, its version
  # PREPARE_FOR_SUBMISSION, with localizations, a review screenshot COMPLETE, a price and availability. They go in.
  def test_submit_sends_todays_five_new_products_as_versions_with_the_app_version_and_reads_them_back
    api, calls = today
    text = run_with(api, ALL5)
    items = calls.select { |m, p, _| m == "post" && p == "/v1/reviewSubmissionItems" }.map { |_, _, b| b[:data][:relationships] }
    assert_equal 1, items.count { |r| r[:appStoreVersion] }
    assert_equal %w[SECRET-V-bot.tafs.soloplus.monthly SECRET-V-bot.tafs.solomax.monthly], items.map { |r| r.dig(:subscriptionVersion, :data, :id) }.compact
    assert(items.select { |r| r[:subscriptionVersion] }.all? { |r| r.dig(:subscriptionVersion, :data, :type) == "subscriptionVersions" })
    assert_equal 3, items.count { |r| r.dig(:inAppPurchaseVersion, :data, :type) == "inAppPurchaseVersions" }
    assert(items.all? { |r| r.dig(:reviewSubmission, :data, :id) == "SECRET-S" }, "every item in the one submission")
    order = calls.map { |m, p, _| "#{m} #{p}" }
    assert_operator order.rindex("post /v1/reviewSubmissionItems"), :<, order.index("patch /v1/reviewSubmissions/SECRET-S")
    refute(order.any? { |c| c.include?("inAppPurchaseSubmissions") || c.include?("subscriptionSubmissions") }, "the deprecated endpoints are never called")
    ALL5.each { |p| assert_includes text, "#{p}: WAITING_FOR_REVIEW" }
    refute_match(/SECRET/, text)
    # Reads only before the submit: nothing written to a product.
    refute(calls.any? { |m, p, _| m != "get" && (p.include?("inAppPurchase") || p.include?("subscription")) && !p.include?("reviewSubmission") })
  end

  def test_the_products_own_state_neither_passes_nor_fails_it
    api, = today(versions: { "bot.tafs.credits.1000" => [{ "type" => "inAppPurchaseVersions", "id" => "SECRET-V-bot.tafs.credits.1000", "attributes" => { "version" => 1, "state" => "APPROVED" } }] })
    err = assert_raises(AscRelease::Failure) { run_with(api, ALL5) }
    assert_match(/bot.tafs.credits.1000's latest version is APPROVED, not PREPARE_FOR_SUBMISSION: nothing was submitted/, err.message)
  end

  def test_the_latest_version_is_the_highest_number
    two = [{ "type" => "inAppPurchaseVersions", "id" => "SECRET-V-old", "attributes" => { "version" => 1, "state" => "APPROVED" } },
           { "type" => "inAppPurchaseVersions", "id" => "SECRET-V-bot.tafs.credits.1000", "attributes" => { "version" => 2, "state" => "PREPARE_FOR_SUBMISSION" } }]
    api, calls = today(versions: { "bot.tafs.credits.1000" => two })
    run_with(api, ALL5)
    ids = calls.select { |m, p, _| m == "post" && p == "/v1/reviewSubmissionItems" }.map { |_, _, b| b.dig(:data, :relationships, :inAppPurchaseVersion, :data, :id) }.compact
    assert_includes ids, "SECRET-V-bot.tafs.credits.1000"
    refute_includes ids, "SECRET-V-old"
  end

  def test_a_missing_field_stops_it_before_any_write_and_names_it
    { [:locs] => /a localization with a name and a description/, [:description] => /a localization with a name and a description/,
      [:shot] => /a review screenshot that's COMPLETE/, [:shot_processing] => /a review screenshot that's COMPLETE/,
      [:price] => /a price schedule with a price/, [:no_price] => /a price schedule with a price/,
      [:avail] => /its availability in a territory/, [:no_territory] => /its availability in a territory/ }.each do |gap, message|
      api, calls = today(gaps: { "bot.tafs.credits.3000" => gap })
      err = assert_raises(AscRelease::Failure) { run_with(api, ALL5) }
      assert_match(/bot.tafs.credits.3000 lacks /, err.message, gap.inspect)
      assert_match(message, err.message, gap.inspect)
      assert_equal ["get"], calls.map(&:first).uniq, "nothing written for #{gap.inspect}"
    end
    { [:price] => /bot.tafs.solomax.monthly lacks a price/, [:avail] => /its availability in a territory/, [:no_territory] => /its availability in a territory/,
      [:group] => /a localization of its subscription group/ }.each do |gap, message|
      api, calls = today(gaps: { "bot.tafs.solomax.monthly" => gap })
      err = assert_raises(AscRelease::Failure) { run_with(api, ALL5) }
      assert_match(message, err.message, gap.inspect)
      assert_equal ["get"], calls.map(&:first).uniq
    end
  end

  def test_a_version_ready_but_not_named_stops_it
    api, calls = today
    err = assert_raises(AscRelease::Failure) { run_with(api, ALL5 - %w[bot.tafs.credits.12000]) }
    assert_match(/bot.tafs.credits.12000 has a version ready to submit but isn't named/, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_a_product_with_no_version_or_a_version_that_doesnt_read_stops_it
    [[], [{ "type" => "subscriptionVersions", "id" => "SECRET-V-bot.tafs.soloplus.monthly", "attributes" => { "version" => "beta", "state" => "PREPARE_FOR_SUBMISSION" } }]].each do |list|
      api, calls = today(versions: { "bot.tafs.soloplus.monthly" => list })
      assert_raises(AscRelease::Failure) { run_with(api, ALL5) }
      assert_equal ["get"], calls.map(&:first).uniq
    end
  end

  def test_a_named_product_that_doesnt_exist_stops_it
    api, calls = today
    err = assert_raises(AscRelease::Failure) { run_with(api, ALL5 + %w[bot.tafs.nothing]) }
    assert_match(/no subscription or in-app purchase bot.tafs.nothing/, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_it_fails_when_a_product_isnt_in_review_after_the_submit
    api, = today(sub_after: "READY_FOR_REVIEW")
    err = assert_raises(AscRelease::Failure) { run_with(api, ALL5) }
    assert_match(/aren't in review \(WAITING_FOR_REVIEW or IN_REVIEW\)/, err.message)
    refute_match(/SECRET/, err.message)
  end

  def test_an_open_submission_holding_this_version_and_named_product_versions_is_reused_without_adding_them_again
    api, calls = today(open_submission: true, open_items: %w[SECRET-V SECRET-V-bot.tafs.credits.1000])
    run_with(api, ALL5)
    added = calls.select { |m, p, _| m == "post" && p == "/v1/reviewSubmissionItems" }.map { |_, _, b| b[:data][:relationships] }
    refute(added.any? { |r| r[:appStoreVersion] })
    refute(added.any? { |r| r.dig(:inAppPurchaseVersion, :data, :id) == "SECRET-V-bot.tafs.credits.1000" })
    assert_equal 4, added.size
  end

  def test_a_rerun_after_a_stop_before_the_submit_takes_the_versions_already_added
    added = { "bot.tafs.credits.1000" => "READY_FOR_REVIEW", "bot.tafs.soloplus.monthly" => "READY_FOR_REVIEW" }
    api, calls = today(open_submission: true, open_items: %w[SECRET-V SECRET-V-bot.tafs.credits.1000 SECRET-V-bot.tafs.soloplus.monthly],
                       versions: added.to_h { |pid, st| [pid, [{ "type" => "x", "id" => "SECRET-V-#{pid}", "attributes" => { "version" => 1, "state" => st } }]] })
    text = run_with(api, ALL5)
    added_now = calls.select { |m, p, _| m == "post" && p == "/v1/reviewSubmissionItems" }.size
    assert_equal 3, added_now, "only the three not yet in the submission"
    ALL5.each { |p| assert_includes text, "#{p}: WAITING_FOR_REVIEW" }
  end

  def test_an_open_submission_item_whose_target_didnt_come_back_counts_as_other_and_stops_it
    api, calls = today(open_submission: true, open_items: [nil])
    err = assert_raises(AscRelease::Failure) { run_with(api, ALL5) }
    assert_match(/already holds 1 other item/, err.message)
    refute(calls.any? { |m, p, _| m != "get" && p.start_with?("/v1/reviewSubmission") })
    read = calls.find { |m, p, _| m == "get" && p.start_with?("/v1/reviewSubmissions/SECRET-OPEN/items") }
    assert_equal "/v1/reviewSubmissions/SECRET-OPEN/items?include=appStoreVersion,inAppPurchaseVersion,subscriptionVersion", read[1]
  end

  def test_an_open_submission_holding_another_products_version_stops_it
    api, calls = today(open_submission: true, open_items: %w[SECRET-V SECRET-V-bot.tafs.credits.500])
    err = assert_raises(AscRelease::Failure) { run_with(api, ALL5) }
    assert_match(/already holds 1 other item/, err.message)
    refute(calls.any? { |m, p, _| p.start_with?("/v1/reviewSubmission") && m != "get" })
  end

  def test_submit_stops_when_a_group_holds_more_subscriptions_than_came_back
    api, calls = today(hidden: 1)
    err = assert_raises(AscRelease::Failure) { run_with(api, ALL5) }
    assert_match(/more subscriptions than came back/, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_submit_stops_when_the_in_app_purchases_dont_fit_one_page
    api, calls = today(iap_more: true)
    err = assert_raises(AscRelease::Failure) { run_with(api, ALL5) }
    assert_match(/more in-app purchases than one page/, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_it_prints_no_id
    api, = fake(state: "PREPARE_FOR_SUBMISSION")
    refute_match(/SECRET/, run_it(api, "submit"))
  end

  def test_a_refusal_names_the_step_and_codes_never_the_path
    err = assert_raises(AscRelease::Failure) { AscRelease.check(409, { "errors" => [{ "code" => "STATE_ERROR" }] }, "submitting") }
    assert_equal "App Store Connect answered 409 at submitting (STATE_ERROR)", err.message
  end

  # Apple's detail, the field it points at, and the reasons it lists under meta.associatedErrors are said, so a refusal
  # names what's missing, with every id, number, address, URL and key taken out, in the shape Apple answers a 409 in.
  def test_a_refusal_says_apples_detail_with_ids_masked
    data = { "errors" => [{ "id" => "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0", "status" => "409", "code" => "STATE_ERROR.ENTITY_STATE_INVALID",
                            "title" => "The request entity is not in a valid state.",
                            "detail" => "appStoreVersions with id '6a1f0c2e-9b7d-4c1a-8e2f-3d4b5c6a7e8f' of app 6822760338 is not in valid state.",
                            "source" => { "pointer" => "/data/relationships/appStoreVersion" },
                            "links" => { "see" => "https://appstoreconnect.apple.com/apps/6822760338/appstore" },
                            "meta" => { "associatedErrors" => { "/v1/appStoreVersions/6a1f0c2e-9b7d-4c1a-8e2f-3d4b5c6a7e8f" => [
                              { "code" => "ENTITY_ERROR.ATTRIBUTE.REQUIRED", "detail" => "contentRightsDeclaration is required" },
                              { "code" => "ENTITY_ERROR.RELATIONSHIP.INVALID", "detail" => "Contact dev@example.com, see https://example.com/x?id=1 (key 2X9R4T6Y8U)" },
                            ] }, "secret" => "hidden-meta" } }] }
    err = assert_raises(AscRelease::Failure) { AscRelease.check(409, data, "adding the version") }
    m = err.message
    assert_match(/\AApp Store Connect answered 409 at adding the version \(STATE_ERROR.ENTITY_STATE_INVALID\): /, m)
    assert_includes m, "appStoreVersions with id '…' of app … is not in valid state. at /data/relationships/appStoreVersion"
    assert_includes m, "ENTITY_ERROR.ATTRIBUTE.REQUIRED: contentRightsDeclaration is required"
    assert_includes m, "ENTITY_ERROR.RELATIONSHIP.INVALID: Contact …, see … (key …)"
    refute_match(/6a1f0c2e|6822760338|0f1e2d3c|2X9R4T6Y8U|dev@example|https?:|hidden-meta|valid state\.\z.*title|request entity/, m)
  end

  def test_a_pointer_is_kept_and_line_breaks_go
    data = { "errors" => [{ "code" => "ENTITY_ERROR.ATTRIBUTE.INVALID", "detail" => "releaseType\ncan't be\tset\u0007 now", "source" => { "pointer" => "/data/attributes/releaseType" } }] }
    err = assert_raises(AscRelease::Failure) { AscRelease.check(409, data, "setting manual release") }
    assert_equal "App Store Connect answered 409 at setting manual release (ENTITY_ERROR.ATTRIBUTE.INVALID): releaseType can't be set now at /data/attributes/releaseType", err.message
  end

  def test_a_phone_number_is_masked_and_a_version_or_build_is_kept
    assert_equal "Contact phone … is invalid", AscRelease.masked_detail("Contact phone +33 6 12 34 56 78 is invalid")
    assert_equal "phone … for review", AscRelease.masked_detail("phone (415) 555-0132 for review")
    assert_equal "version 1.1 (build 5178) is not valid", AscRelease.masked_detail("version 1.1 (build 5178) is not valid")
  end

  def test_format_characters_go_so_a_detail_cant_reorder_the_line
    out = AscRelease.masked_detail("evil \u202Etxet\u202C and \u200Bzero")
    refute_match(/[\u202E\u202C\u200B]/, out)
    assert_equal "evil txet and zero", out
  end

  def test_a_long_detail_is_cut_at_300_characters_quickly_and_only_three_errors_are_read
    long = ("word " * 300) + ("x" * 1000)
    data = { "errors" => Array.new(5) { |n| { "code" => "X#{n}", "detail" => "#{n} #{long}" } } }
    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    err = assert_raises(AscRelease::Failure) { AscRelease.check(400, data, "a step") }
    assert_operator Process.clock_gettime(Process::CLOCK_MONOTONIC) - started, :<, 0.5
    parts = err.message.split(": ", 2)[1].split("; ")
    assert_equal 3, parts.size
    parts.each { |p| assert_operator p.length, :<=, 300 }
    assert(parts.all? { |p| p.end_with?("…") })
  end

end

class AscPrepareTest < Minitest::Test
  APP = "/v1/apps?filter[bundleId]=bot.tafs.app"
  VERSION = "/v1/apps/SECRET-APP/appStoreVersions?filter[platform]=IOS&filter[versionString]=1.1"
  BUILD = "/v1/builds?filter[app]=SECRET-APP&filter[version]=4792&filter[preReleaseVersion.version]=1.1&filter[preReleaseVersion.platform]=IOS"
  NEWS = { "en-US" => "Plus and Max", "fr-FR" => "Plus et Max" }.freeze

  # A fake App Store Connect for prepare: an existing version (or none), a build, and the version's localizations.
  def fake(existing: nil, processing: "VALID", locales: %w[en-US fr-FR de-DE], keeps: true)
    calls = []
    v = { "release" => existing ? "AFTER_APPROVAL" : nil, "build" => nil, "news" => {} }
    api = lambda do |method, path, _label = nil, body = nil, _ok = []|
      calls << [method, path, body]
      case "#{method} #{path}"
      when "get #{APP}" then [200, { "data" => [{ "id" => "SECRET-APP" }] }]
      when "get #{VERSION}" then [200, { "data" => existing ? [{ "id" => "SECRET-V", "attributes" => { "appStoreState" => existing } }] : [] }]
      when "post /v1/appStoreVersions" then v["release"] = body[:data][:attributes][:releaseType]; [201, { "data" => { "id" => "SECRET-V" } }]
      when "patch /v1/appStoreVersions/SECRET-V" then v["release"] = body[:data][:attributes][:releaseType] if keeps; [200, {}]
      when "get #{BUILD}" then [200, { "data" => processing ? [{ "id" => "SECRET-B", "attributes" => { "processingState" => processing } }] : [] }]
      when "patch /v1/appStoreVersions/SECRET-V/relationships/build" then v["build"] = "4792"; [204, {}]
      when "get /v1/appStoreVersions/SECRET-V/appStoreVersionLocalizations?limit=50"
        [200, { "data" => locales.map { |l| { "id" => "SECRET-L-#{l}", "attributes" => { "locale" => l, "whatsNew" => v["news"][l] } } } }]
      when %r{\Apatch /v1/appStoreVersionLocalizations/SECRET-L-(.+)\z}
        v["news"][Regexp.last_match(1)] = body[:data][:attributes][:whatsNew] if keeps; [200, {}]
      when "get /v1/appStoreVersions/SECRET-V"
        [200, { "data" => { "attributes" => { "releaseType" => v["release"], "appStoreState" => "PREPARE_FOR_SUBMISSION" } } }]
      when "get /v1/appStoreVersions/SECRET-V/build"
        [200, { "data" => v["build"] && { "attributes" => { "version" => v["build"] } } }]
      else raise "unexpected #{method} #{path}"
      end
    end
    [api, calls]
  end

  def prep(api, build: "4792", news: NEWS)
    out = StringIO.new
    AscRelease.run(api, "prepare", "IOS", "1.1", "1.1", build: build, whats_new: news, out: out)
    out.string
  end

  def writes(calls)
    calls.reject { |m, _, _| m == "get" }.map { |m, p, _| "#{m} #{p}" }
  end

  def test_prepare_makes_the_version_manual_attaches_the_build_and_sets_whats_new
    api, calls = fake
    text = prep(api)
    assert_includes text, "iPhone and iPad 1.1 (build 4792): prepared, release type MANUAL, What's New in en-US, fr-FR"
    assert_includes text, "iPhone and iPad 1.1: now PREPARE_FOR_SUBMISSION\n"
    made = calls.find { |m, p, _| m == "post" && p == "/v1/appStoreVersions" }
    assert_equal "MANUAL", made[2][:data][:attributes][:releaseType]
    assert_includes writes(calls), "patch /v1/appStoreVersionLocalizations/SECRET-L-fr-FR"
    refute_includes writes(calls), "patch /v1/appStoreVersionLocalizations/SECRET-L-de-DE"
  end

  def test_prepare_takes_a_version_still_being_prepared_and_sets_it_manual
    api, calls = fake(existing: "PREPARE_FOR_SUBMISSION")
    prep(api)
    refute_includes writes(calls), "post /v1/appStoreVersions"
    assert_includes writes(calls), "patch /v1/appStoreVersions/SECRET-V"
  end

  def test_prepare_never_touches_a_version_past_preparation
    api, calls = fake(existing: "WAITING_FOR_REVIEW")
    assert_raises(AscRelease::Failure) { prep(api) }
    assert_empty writes(calls)
  end

  def test_prepare_attaches_only_a_valid_build
    [nil, "PROCESSING"].each do |state|
      api, calls = fake(processing: state)
      assert_raises(AscRelease::Failure) { prep(api) }
      refute(writes(calls).any? { |w| w.include?("relationships/build") || w.include?("Localizations") })
    end
  end

  def test_prepare_sets_whats_new_where_the_version_has_the_locale_and_names_the_rest
    api, calls = fake(locales: %w[en-US])
    text = prep(api)
    assert_includes text, "What's New left unset in fr-FR (no localization on the version; adding one is a listing write)"
    assert_includes text, "What's New in en-US"
    assert_includes writes(calls), "patch /v1/appStoreVersionLocalizations/SECRET-L-en-US"
    refute(writes(calls).any? { |w| w.include?("fr-FR") || w.start_with?("post /v1/appStoreVersionLocalizations") })
  end

  def test_prepare_stops_before_any_whats_new_when_the_version_has_none_of_the_locales
    api, calls = fake(locales: %w[ja])
    err = assert_raises(AscRelease::Failure) { prep(api) }
    assert_match(/has none of the What's New locales as a localization: no What's New was set/, err.message)
    refute(writes(calls).any? { |w| w.include?("Localizations") })
  end

  def test_prepare_fails_when_its_writes_dont_read_back
    api, = fake(keeps: false)
    assert_raises(AscRelease::Failure) { prep(api) }
  end

  def test_prepare_needs_a_build_number_and_some_whats_new
    api, calls = fake
    assert_raises(AscRelease::Failure) { prep(api, build: "latest") }
    assert_raises(AscRelease::Failure) { prep(api, news: {}) }
    assert_empty writes(calls)
  end

  def test_prepare_prints_no_id
    api, = fake
    refute_match(/SECRET/, prep(api))
  end
end

# The listing's URLs as the repository holds them: each language's privacy policy URL is the privacy page its own
# description links, and its support URL is its own language's support page where kiff.dev serves one, else English's.
class StoreListingUrlsTest < Minitest::Test
  ROOT = File.expand_path("../store/listing", __dir__)
  # kiff.dev's support pages that answer: every other language takes English's.
  SUPPORT_PAGES = %w[de es fr it nl pl pt].freeze

  def test_each_language_links_the_privacy_page_its_description_links_and_a_support_page_kiff_dev_serves
    locales = Dir.children(ROOT).select { |l| File.directory?(File.join(ROOT, l)) }.sort
    assert_operator locales.size, :>=, 30
    locales.each do |l|
      privacy = File.read(File.join(ROOT, l, "privacy_policy_url.txt")).strip
      support = File.read(File.join(ROOT, l, "support_url.txt")).strip
      linked = File.read(File.join(ROOT, l, "description.txt")).scan(%r{https://kiff\.dev/(?:[a-z]{2}/)?privacy}).uniq
      assert_equal [privacy], linked, "#{l}: the privacy policy URL is the page the description links"
      code = privacy[%r{\Ahttps://kiff\.dev/([a-z]{2})/privacy\z}, 1]
      want = SUPPORT_PAGES.include?(code) ? "https://kiff.dev/#{code}/support" : "https://kiff.dev/support"
      assert_equal want, support, "#{l}: the support URL"
    end
  end
end

class AscListingTest < Minitest::Test
  APP = "/v1/apps?filter[bundleId]=bot.tafs.app"
  VERSION = "/v1/apps/SECRET-APP/appStoreVersions?filter[platform]=IOS&filter[versionString]=1.1"

  # A fake App Store Connect that keeps each localization's fields: en-US exists on both sides; any other locale is new.
  URLS = { support: "https://kiff.dev/tafs/support", privacy: "https://kiff.dev/tafs/privacy" }.freeze

  def fake(state: "PREPARE_FOR_SUBMISSION", info_state: "PREPARE_FOR_SUBMISSION", keeps: true, named: ["en-US"], urls: URLS)
    calls = []
    info = named.to_h { |l| [l, { "name" => "tafs", "subtitle" => "old" }] }
    vers = { "en-US" => { "description" => "old" } }
    info["en-US"]["privacyPolicyUrl"] = urls[:privacy] if info["en-US"] && urls[:privacy]
    vers["en-US"]["supportUrl"] = urls[:support] if urls[:support]
    loc = ->(h, kind) { h.map { |l, a| { "id" => "SECRET-#{kind}-#{l}", "attributes" => a.merge("locale" => l) } } }
    api = lambda do |method, path, _label = nil, body = nil, _ok = []|
      calls << [method, path, body]
      case "#{method} #{path}"
      when "get #{APP}" then [200, { "data" => [{ "id" => "SECRET-APP" }] }]
      when "get #{VERSION}" then [200, { "data" => [{ "id" => "SECRET-V", "attributes" => { "appStoreState" => state } }] }]
      when "get /v1/apps/SECRET-APP/appInfos"
        [200, { "data" => [{ "id" => "SECRET-I0", "attributes" => { "state" => "READY_FOR_DISTRIBUTION" } }, { "id" => "SECRET-I", "attributes" => { "state" => info_state } }] }]
      when "get /v1/appInfos/SECRET-I/appInfoLocalizations?limit=50", "get /v1/appInfos/SECRET-I0/appInfoLocalizations?limit=50"
        [200, { "data" => loc.(info, "info") }]
      when "get /v1/appStoreVersions/SECRET-V/appStoreVersionLocalizations?limit=50" then [200, { "data" => loc.(vers, "ver") }]
      when %r{\Apatch /v1/appInfoLocalizations/SECRET-info-(.+)\z} then info[$1].merge!(body[:data][:attributes].transform_keys(&:to_s)) if keeps; [200, {}]
      when %r{\Apatch /v1/appStoreVersionLocalizations/SECRET-ver-(.+)\z} then vers[$1].merge!(body[:data][:attributes].transform_keys(&:to_s)) if keeps; [200, {}]
      when "post /v1/appInfoLocalizations"
        a = body[:data][:attributes].transform_keys(&:to_s); info[a.delete("locale")] = a if keeps; [201, {}]
      when "post /v1/appStoreVersionLocalizations"
        a = body[:data][:attributes].transform_keys(&:to_s); vers[a.delete("locale")] = a if keeps; [201, {}]
      else raise "unexpected #{method} #{path}"
      end
    end
    [api, calls, info, vers]
  end

  def listing(api, listing, news = {}, action: "listing")
    out = StringIO.new
    AscRelease.run(api, action, "IOS", "1.1", "1.1", listing: listing, whats_new: news, out: out)
    out.string
  end

  FR = { "name" => "tafs", "subtitle" => "Vos tâches, vos règles", "description" => "Des tafs qui travaillent pour vous.",
         "keywords" => "tâches,agents", "promotional_text" => "Plus et Max arrivent." }.freeze

  def test_listing_writes_each_field_to_its_localization_creating_new_locales_and_reads_back
    api, calls, info, vers = fake
    text = listing(api, { "en-US" => { "subtitle" => "Your work, your rules" }, "fr-FR" => FR }, { "fr-FR" => "Nouveau : Plus et Max" })
    assert_equal "Your work, your rules", info["en-US"]["subtitle"]
    assert_equal({ "name" => "tafs", "subtitle" => "Vos tâches, vos règles", "privacyPolicyUrl" => URLS[:privacy] }, info["fr-FR"])
    assert_equal "Des tafs qui travaillent pour vous.", vers["fr-FR"]["description"]
    assert_equal "Plus et Max arrivent.", vers["fr-FR"]["promotionalText"]
    assert_equal "Nouveau : Plus et Max", vers["fr-FR"]["whatsNew"]
    refute(calls.any? { |m, p, _| p.include?("reviewSubmission") }, "never submits")
    assert_includes text, "listing written for 2 locale(s), read back; nothing submitted"
    refute_match(/SECRET/, text)
  end

  # App Review needs a support URL on every version localization and a privacy policy URL on every app info localization:
  # each language takes en-US's, those the run writes and those App Store Connect already holds alike.
  def test_listing_gives_every_language_en_uss_support_and_privacy_urls_and_reads_them_back
    api, _calls, info, vers = fake(named: %w[en-US de-DE])
    info["de-DE"]["privacyPolicyUrl"] = "https://old.example/privacy"
    vers["de-DE"] = { "description" => "alt" }
    listing(api, { "fr-FR" => FR })
    %w[en-US de-DE fr-FR].each do |l|
      assert_equal URLS[:privacy], info[l]["privacyPolicyUrl"], "#{l}'s privacy policy URL"
      assert_equal URLS[:support], vers[l]["supportUrl"], "#{l}'s support URL"
    end
    assert_equal "alt", vers["de-DE"]["description"], "a language not in the run keeps its text"
  end

  def test_version_listing_gives_the_support_url_and_leaves_the_app_info_alone
    api, calls, info, vers = fake(named: %w[en-US fr-FR])
    listing(api, { "fr-FR" => FR }, action: "version-listing")
    assert_equal URLS[:support], vers["fr-FR"]["supportUrl"]
    refute(calls.any? { |m, p, _| m != "get" && p.include?("appInfoLocalizations") }, "no app info write")
    assert_nil info["fr-FR"]["privacyPolicyUrl"]
  end

  def test_with_no_https_url_in_en_us_nothing_is_written
    [{ support: nil, privacy: URLS[:privacy] }, { support: URLS[:support], privacy: "" }, { support: "http://kiff.dev/s", privacy: URLS[:privacy] }].each do |u|
      api, calls, = fake(urls: u)
      err = assert_raises(AscRelease::Failure) { listing(api, { "fr-FR" => FR }) }
      assert_match(/en-US has no (support|privacy policy) URL \(https\)/, err.message)
      assert_equal ["get"], calls.map(&:first).uniq, u.inspect
    end
  end

  def test_a_languages_own_url_file_wins_and_must_be_https
    api, _calls, info, vers = fake(named: %w[en-US de-DE])
    listing(api, { "fr-FR" => FR.merge("privacy_policy_url" => "https://kiff.dev/fr/tafs/privacy\n", "support_url" => "https://kiff.dev/fr/aide") })
    assert_equal "https://kiff.dev/fr/tafs/privacy", info["fr-FR"]["privacyPolicyUrl"]
    assert_equal "https://kiff.dev/fr/aide", vers["fr-FR"]["supportUrl"]
    assert_equal URLS[:privacy], info["de-DE"]["privacyPolicyUrl"], "the others still take en-US's"
    api, calls, = fake
    err = assert_raises(AscRelease::Failure) { listing(api, { "fr-FR" => FR.merge("support_url" => "kiff.dev/aide") }) }
    assert_match(%r{fr-FR/support_url isn't an https address}, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_a_url_that_doesnt_read_back_fails_the_run
    api, = fake(keeps: false)
    assert_raises(AscRelease::Failure) { listing(api, { "fr-FR" => FR }) }
  end

  def test_a_field_over_its_limit_empty_or_unknown_stops_everything_before_any_write
    [{ "fr-FR" => FR.merge("name" => "x" * 31) }, { "fr-FR" => FR.merge("keywords" => "k" * 101) },
     { "fr-FR" => FR.merge("subtitle" => "  ") }, { "fr-FR" => FR.merge("price" => "free") },
     { "ja" => { "keywords" => "タスク" * 12 } }, { "xx-YY" => { "name" => "tafs" } }].each do |l|
      api, calls, = fake
      assert_raises(AscRelease::Failure) { listing(api, l) }
      assert_equal ["get"], calls.map(&:first).uniq
    end
  end

  def test_keywords_count_bytes_the_rest_characters
    api, = fake
    # 33 CJK characters are 99 bytes: within keywords' 100. A 30-character Japanese name is within its 30 characters.
    listing(api, { "ja" => { "keywords" => "タ" * 33, "name" => "タ" * 30 } })
  end

  def test_listing_only_touches_a_version_still_being_prepared
    api, calls, = fake(state: "WAITING_FOR_REVIEW")
    assert_raises(AscRelease::Failure) { listing(api, { "fr-FR" => FR }) }
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_listing_with_the_app_info_locked_stops_before_any_write_and_names_its_states
    api, calls, = fake(info_state: "IN_REVIEW")
    err = assert_raises(AscRelease::Failure) { listing(api, { "fr-FR" => FR }) }
    assert_match(/no editable app info \(name, subtitle\): the app's are READY_FOR_DISTRIBUTION, IN_REVIEW; nothing was written/, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_version_listing_writes_only_the_version_texts_in_named_locales_and_says_what_it_held
    api, calls, info, vers = fake(info_state: "IN_REVIEW", named: %w[en-US fr-FR])
    ja = { "name" => "tafs", "description" => "タスク", "keywords" => "タスク" }
    text = listing(api, { "en-US" => { "subtitle" => "new", "description" => "Your tafs" }, "fr-FR" => FR, "ja" => ja },
                   { "fr-FR" => "Nouveau", "ja" => "新しい" }, action: "version-listing")
    assert_equal "Your tafs", vers["en-US"]["description"]
    assert_equal "Plus et Max arrivent.", vers["fr-FR"]["promotionalText"]
    assert_equal "Nouveau", vers["fr-FR"]["whatsNew"]
    refute vers.key?("ja"), "a locale the app isn't named in takes no version text"
    assert_equal "old", info["en-US"]["subtitle"], "name and subtitle are left as they are"
    refute(calls.any? { |m, p, _| m != "get" && p.include?("appInfoLocalizations") }, "the app info is never written")
    refute(calls.any? { |_, p, _| p.include?("reviewSubmission") }, "never submits")
    assert_includes text, "held: en-US/subtitle"
    assert_includes text, "held: fr-FR/name+subtitle"
    assert_includes text, "held: ja (not named in the app yet)"
    assert_includes text, "version texts written for 2 locale(s), read back; nothing submitted"
    refute_match(/SECRET/, text)
  end

  def test_version_listing_with_nothing_in_a_named_locale_writes_nothing
    api, calls, = fake(info_state: "IN_REVIEW")
    assert_raises(AscRelease::Failure) { listing(api, { "ja" => { "description" => "タスク" } }, action: "version-listing") }
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_listing_fails_when_a_field_reads_back_differently
    api, = fake(keeps: false)
    assert_raises(AscRelease::Failure) { listing(api, { "fr-FR" => FR }) }
  end
end

class StoreReleaseWorkflowTest < Minitest::Test
  WORKFLOW = File.expand_path("../../.github/workflows/store-release.yml", __dir__)

  # A step that pipes the script's output must fail when the script does: bash with pipefail, never `sh` or bare `bash -e`.
  def test_every_piped_step_fails_with_the_command_it_pipes
    flow = YAML.safe_load(File.read(WORKFLOW), aliases: true)
    flow["jobs"].each do |name, job|
      default = job.dig("defaults", "run", "shell")
      (job["steps"] || []).each do |step|
        run = step["run"].to_s
        next unless run.gsub("||", "").include?("|")
        shell = step["shell"] || default
        assert_equal "bash", shell, "#{name} / #{step["name"]}: a piped step runs in bash (GitHub adds -o pipefail)"
        assert_includes run, "set -o pipefail", "#{name} / #{step["name"]}: says pipefail itself too"
      end
    end
  end
end

class AscScreenshotsTest < Minitest::Test
  APP = "/v1/apps?filter[bundleId]=bot.tafs.app"

  def self.png(w, h)
    "\x89PNG\r\n\x1A\n".b + [13].pack("N") + "IHDR".b + [w, h].pack("NN") + "\x08\x06\x00\x00\x00".b + "rest".b
  end
  IPHONE = png(1320, 2868)
  IPAD = png(2064, 2752)
  MAC = png(1440, 900)

  # A fake App Store Connect for screenshots: sets per locale, screenshots per set, each COMPLETE after `polls` reads.
  def fake(platform: "IOS", state: "PREPARE_FOR_SUBMISSION", locales: %w[en-US fr-FR], sets: {}, polls: 1, fail_state: nil)
    calls = []
    puts_ = []
    shots = Hash.new { |h, k| h[k] = [] }
    sets = sets.dup
    reads = Hash.new(0)
    n = 0
    vpath = "/v1/apps/SECRET-APP/appStoreVersions?filter[platform]=#{platform}&filter[versionString]=1.1"
    api = lambda do |method, path, _label, body = nil, _ok = []|
      calls << [method, path, body]
      case "#{method} #{path}"
      when "get #{APP}" then [200, { "data" => [{ "id" => "SECRET-APP" }] }]
      when "get #{vpath}" then [200, { "data" => [{ "id" => "SECRET-V", "attributes" => { "appStoreState" => state } }] }]
      when "get /v1/appStoreVersions/SECRET-V/appStoreVersionLocalizations?limit=50"
        [200, { "data" => locales.map { |l| { "id" => "SECRET-L-#{l}", "attributes" => { "locale" => l } } } }]
      when %r{\Aget /v1/appStoreVersionLocalizations/SECRET-L-(.+)/appScreenshotSets}
        loc = Regexp.last_match(1)
        [200, { "data" => sets.select { |k, _| k[0] == loc }.map { |(l, t), id| { "id" => id, "attributes" => { "screenshotDisplayType" => t } } } }]
      when "post /v1/appScreenshotSets"
        loc = body[:data][:relationships][:appStoreVersionLocalization][:data][:id].sub("SECRET-L-", "")
        id = "SECRET-SET-#{loc}-#{body[:data][:attributes][:screenshotDisplayType]}"
        sets[[loc, body[:data][:attributes][:screenshotDisplayType]]] = id
        [201, { "data" => { "id" => id } }]
      when %r{\Aget /v1/appScreenshotSets/(.+)/appScreenshots}
        sid = Regexp.last_match(1)
        reads[sid] += 1
        done = reads[sid] > polls
        [200, { "data" => shots[sid].map { |i| { "id" => i, "attributes" => { "assetDeliveryState" => { "state" => fail_state || (done ? "COMPLETE" : "UPLOAD_COMPLETE") } } } } }]
      when %r{\Adelete /v1/appScreenshots/(.+)}
        gone = Regexp.last_match(1)
        shots.each_value { |l| l.delete(gone) }
        [204, {}]
      when "post /v1/appScreenshots"
        sid = body[:data][:relationships][:appScreenshotSet][:data][:id]
        id = "SECRET-SHOT-#{n += 1}"
        shots[sid] << id
        reads[sid] = 0
        [201, { "data" => { "id" => id, "attributes" => { "uploadOperations" => [
          { "method" => "PUT", "url" => "https://upload.example/SECRET-#{id}", "offset" => 0, "length" => 8,
            "requestHeaders" => [{ "name" => "Content-Type", "value" => "image/png" }] },
          { "method" => "PUT", "url" => "https://upload.example/SECRET-#{id}-2", "offset" => 8, "length" => body[:data][:attributes][:fileSize] - 8,
            "requestHeaders" => [] },
        ] } } }]
      when %r{\Apatch /v1/appScreenshots/}, %r{\Apatch /v1/appScreenshotSets/.+/relationships/appScreenshots}
        [200, {}]
      else
        raise "unexpected #{method} #{path}"
      end
    end
    put = ->(m, url, h, bytes) { puts_ << [m, url, h, bytes] }
    [api, put, calls, puts_, shots]
  end

  def shoot(api, put, shots, platform: "IOS")
    out = StringIO.new
    AscRelease.run(api, "screenshots", platform, "1.1", "1.1", shots: shots, put: put, out: out)
    out.string
  end

  def writes(calls)
    calls.reject { |m, _, _| m == "get" }.map { |m, p, _| "#{m} #{p}" }
  end

  def files(bytes, n = 2)
    (1..n).map { |i| [format("%02d.png", i), bytes] }
  end

  def test_screenshots_replace_each_set_in_file_order_and_read_back_complete
    api, put, calls, puts_, shots = fake(sets: { ["en-US", "APP_IPHONE_67"] => "SECRET-OLDSET" }, polls: 2)
    # The old iPhone set holds one screenshot, which goes.
    api.("post", "/v1/appScreenshots", "seed", { data: { attributes: { fileSize: 30 }, relationships: { appScreenshotSet: { data: { id: "SECRET-OLDSET" } } } } })
    calls.clear
    text = shoot(api, put, { "en-US" => { "iphone" => files(IPHONE), "ipad" => files(IPAD, 1) }, "fr-FR" => { "iphone" => files(IPHONE, 3) } })
    assert_includes writes(calls), "delete /v1/appScreenshots/SECRET-SHOT-1"
    assert_equal 2, writes(calls).count("post /v1/appScreenshotSets"), "en-US's iPad and fr-FR's iPhone sets are made; en-US's iPhone set is kept"
    assert_equal 6, writes(calls).count("post /v1/appScreenshots")
    assert_equal 12, puts_.size
    assert_equal IPHONE.byteslice(0, 8), puts_.first[3]
    assert_equal({ "Content-Type" => "image/png" }, puts_.first[2])
    committed = calls.select { |m, p, _| m == "patch" && p.start_with?("/v1/appScreenshots/") }
    assert_equal OpenSSL::Digest::MD5.hexdigest(IPHONE), committed.first[2][:data][:attributes][:sourceFileChecksum]
    assert(committed.all? { |_, _, b| b[:data][:attributes][:uploaded] == true })
    order = calls.find { |m, p, _| m == "patch" && p == "/v1/appScreenshotSets/SECRET-OLDSET/relationships/appScreenshots" }
    assert_equal %w[SECRET-SHOT-2 SECRET-SHOT-3], order[2][:data].map { |d| d[:id] }
    assert_equal ["SECRET-SHOT-2", "SECRET-SHOT-3"], shots["SECRET-OLDSET"]
    assert_includes text, "iPhone and iPad 1.1 en-US iphone: 2 screenshots, COMPLETE"
    assert_includes text, "iPhone and iPad 1.1 fr-FR iphone: 3 screenshots, COMPLETE"
    refute_match(/SECRET|upload\.example/, text)
  end

  def test_the_mac_takes_its_own_folder_and_sizes
    api, put, calls, = fake(platform: "MAC_OS", locales: %w[en-US])
    text = shoot(api, put, { "en-US" => { "mac" => files(MAC) } }, platform: "MAC_OS")
    assert_includes text, "macOS 1.1 en-US mac: 2 screenshots, COMPLETE"
    made = calls.find { |m, p, _| m == "post" && p == "/v1/appScreenshotSets" }
    assert_equal "APP_DESKTOP", made[2][:data][:attributes][:screenshotDisplayType]
    api, put, calls, = fake(platform: "MAC_OS", locales: %w[en-US])
    err = assert_raises(AscRelease::Failure) { shoot(api, put, { "en-US" => { "iphone" => files(IPHONE) } }, platform: "MAC_OS") }
    assert_match(/isn't a macOS 1.1 device/, err.message)
    assert_empty writes(calls)
  end

  def test_a_wrong_size_or_a_non_png_stops_before_any_write
    [[files(IPAD), /01.png is 2064x2752, not a size APP_IPHONE_67 takes/], [[["01.png", "not a png"]], /isn't a PNG/]].each do |list, message|
      api, put, calls, puts_ = fake
      err = assert_raises(AscRelease::Failure) { shoot(api, put, { "en-US" => { "ipad" => files(IPAD, 1), "iphone" => list } }) }
      assert_match(message, err.message)
      assert_empty writes(calls)
      assert_empty puts_
    end
  end

  def test_a_landscape_screenshot_of_a_size_it_takes_passes
    api, put, = fake
    assert_includes shoot(api, put, { "en-US" => { "ipad" => [["01.png", self.class.png(2752, 2064)]] } }), "en-US ipad: 1 screenshots, COMPLETE"
  end

  def test_more_than_ten_or_none_stops_before_any_write
    [files(IPHONE, 11), []].each do |list|
      api, put, calls, = fake
      err = assert_raises(AscRelease::Failure) { shoot(api, put, { "en-US" => { "iphone" => list } }) }
      assert_match(/not 1 to 10: nothing was uploaded/, err.message)
      assert_empty writes(calls)
    end
  end

  def test_a_locale_the_version_lacks_stops_before_any_write
    api, put, calls, = fake(locales: %w[en-US])
    err = assert_raises(AscRelease::Failure) { shoot(api, put, { "en-US" => { "iphone" => files(IPHONE) }, "de-DE" => { "iphone" => files(IPHONE) } }) }
    assert_match(/has no de-DE localization: nothing was uploaded/, err.message)
    assert_empty writes(calls)
  end

  def test_a_version_past_preparation_is_never_touched
    api, put, calls, = fake(state: "WAITING_FOR_REVIEW")
    err = assert_raises(AscRelease::Failure) { shoot(api, put, { "en-US" => { "iphone" => files(IPHONE) } }) }
    assert_match(/is WAITING_FOR_REVIEW, not PREPARE_FOR_SUBMISSION/, err.message)
    assert_empty writes(calls)
  end

  def test_every_set_is_uploaded_before_any_is_waited_on
    api, put, calls, = fake(polls: 3)
    shoot(api, put, { "en-US" => { "iphone" => files(IPHONE), "ipad" => files(IPAD, 1) } })
    order = calls.map { |m, p, _| "#{m} #{p}" }
    ordered = order.each_index.select { |i| order[i].match?(%r{\Apatch /v1/appScreenshotSets/.+/relationships/appScreenshots}) }
    assert_equal 2, ordered.size
    iphone = "get /v1/appScreenshotSets/SECRET-SET-en-US-APP_IPHONE_67/appScreenshots?limit=50"
    # The iPhone set, once uploaded, isn't read again until the iPad set is uploaded too.
    refute(order[ordered[0]..ordered[1]].include?(iphone), "the first set was waited on before the second was uploaded")
    assert_operator order[ordered[1]..].count(iphone), :>=, 2
  end

  def test_a_set_read_back_in_another_order_stops_the_run
    api, put, _calls, _puts, shots = fake
    reorder = lambda do |method, path, label, body = nil, ok = []|
      r = api.(method, path, label, body, ok)
      r[1]["data"] = r[1]["data"].reverse if method == "get" && path.match?(%r{/appScreenshotSets/.+/appScreenshots}) && r[1]["data"].is_a?(Array)
      r
    end
    err = assert_raises(AscRelease::Failure) { shoot(reorder, put, { "en-US" => { "iphone" => files(IPHONE) } }) }
    assert_match(/in another order than the files'/, err.message)
  end

  def tree(layout)
    root = Dir.mktmpdir
    layout.each do |locale, devices|
      devices.each do |device, (bytes, n)|
        FileUtils.mkdir_p(File.join(root, locale, device))
        n.times { |i| File.binwrite(File.join(root, locale, device, format("%02d.png", i + 1)), bytes) }
      end
    end
    root
  end

  def test_a_mac_run_reads_only_the_mac_folder_beside_the_ios_ones
    root = tree("en-US" => { "iphone" => [IPHONE, 3], "ipad" => [IPAD, 5], "mac" => [MAC, 5] })
    shots = AscRelease.load_shots(root, "MAC_OS", "en-US", "")
    assert_equal ["mac"], shots["en-US"].keys
    assert_equal %w[01.png 02.png 03.png 04.png 05.png], shots["en-US"]["mac"].map(&:first)
    api, put, = fake(platform: "MAC_OS", locales: %w[en-US])
    assert_includes shoot(api, put, shots, platform: "MAC_OS"), "macOS 1.1 en-US mac: 5 screenshots, COMPLETE"
  ensure
    FileUtils.rm_rf(root) if root
  end

  def test_an_ios_run_can_replace_the_ipad_alone
    root = tree("en-US" => { "iphone" => [IPHONE, 3], "ipad" => [IPAD, 5], "mac" => [MAC, 5] },
                "fr-FR" => { "iphone" => [IPHONE, 3], "ipad" => [IPAD, 5] })
    shots = AscRelease.load_shots(root, "IOS", "en-US,fr-FR", "ipad")
    assert_equal [["ipad"], ["ipad"]], shots.values.map(&:keys)
    api, put, calls, = fake
    shoot(api, put, shots)
    made = calls.select { |m, p, _| m == "post" && p == "/v1/appScreenshotSets" }.map { |_, _, b| b[:data][:attributes][:screenshotDisplayType] }
    assert_equal %w[APP_IPAD_PRO_3GEN_129 APP_IPAD_PRO_3GEN_129], made
    # Empty: both of the platform's own folders, never the Mac's.
    assert_equal %w[iphone ipad], AscRelease.load_shots(root, "IOS", "en-US", "").fetch("en-US").keys
  ensure
    FileUtils.rm_rf(root) if root
  end

  def test_a_device_named_that_isnt_the_platforms_or_has_no_folder_stops
    root = tree("en-US" => { "ipad" => [IPAD, 1] })
    err = assert_raises(AscRelease::Failure) { AscRelease.load_shots(root, "IOS", "en-US", "mac") }
    assert_match(/mac isn't a iPhone and iPad device/, err.message)
    err = assert_raises(AscRelease::Failure) { AscRelease.load_shots(root, "IOS", "en-US", "iphone") }
    assert_match(/no en-US\/iphone folder: nothing was uploaded/, err.message)
    err = assert_raises(AscRelease::Failure) { AscRelease.load_shots(root, "IOS", "", "") }
    assert_match(/needs the locales/, err.message)
  ensure
    FileUtils.rm_rf(root) if root
  end

  def test_a_set_that_never_completes_or_fails_stops_the_run
    api, put, = fake(polls: 99)
    err = assert_raises(AscRelease::Failure) { shoot(api, put, { "en-US" => { "iphone" => files(IPHONE) } }) }
    assert_match(/en-US iphone: not all COMPLETE after the wait/, err.message)
    api, put, = fake(fail_state: "FAILED")
    err = assert_raises(AscRelease::Failure) { shoot(api, put, { "en-US" => { "iphone" => files(IPHONE) } }) }
    assert_match(/a screenshot reads FAILED/, err.message)
  end
end

class AscWithdrawTest < Minitest::Test
  APP = "/v1/apps?filter[bundleId]=bot.tafs.app"
  OLD = "/v1/apps/SECRET-APP/appStoreVersions?filter[platform]=IOS&filter[versionString]=1.3.3"
  NEW = "/v1/apps/SECRET-APP/appStoreVersions?filter[platform]=IOS&filter[versionString]=1.3.4"
  OPEN = "/v1/reviewSubmissions?filter[app]=SECRET-APP&filter[platform]=IOS&filter[state]=WAITING_FOR_REVIEW"
  ITEMS = "/v1/reviewSubmissions/SECRET-S/items?include=appStoreVersion,inAppPurchaseVersion,subscriptionVersion"

  # A fake App Store Connect for withdraw: the version reads WAITING_FOR_REVIEW until its submission is cancelled, then
  # DEVELOPER_REJECTED after `settles` reads; a rename sticks unless `keeps_name`.
  def fake(state: "WAITING_FOR_REVIEW", subs: 1, items: ["SECRET-V"], new_exists: false, settles: 1, keeps_name: false)
    calls = []
    v = { "state" => state, "name" => "1.3.3", "cancelled" => false, "reads" => 0 }
    api = lambda do |method, path, _label = nil, body = nil, _ok = []|
      calls << [method, path, body]
      case "#{method} #{path}"
      when "get #{APP}" then [200, { "data" => [{ "id" => "SECRET-APP" }] }]
      when "get #{OLD}" then [200, { "data" => [{ "id" => "SECRET-V", "attributes" => { "appStoreState" => v["state"] } }] }]
      when "get #{NEW}" then [200, { "data" => new_exists ? [{ "id" => "SECRET-V2" }] : [] }]
      when "get #{OPEN}" then [200, { "data" => Array.new(subs) { |i| { "id" => i.zero? ? "SECRET-S" : "SECRET-S#{i}" } } }]
      when "get #{ITEMS}"
        [200, { "data" => items.map { |id| { "relationships" => { "appStoreVersion" => { "data" => { "id" => id } } } } } }]
      when "patch /v1/reviewSubmissions/SECRET-S" then v["cancelled"] = true; [200, { "data" => {} }]
      when "get /v1/appStoreVersions/SECRET-V"
        if v["cancelled"]
          v["reads"] += 1
          v["state"] = "DEVELOPER_REJECTED" if v["reads"] >= settles
        end
        [200, { "data" => { "attributes" => { "appStoreState" => v["state"], "versionString" => v["name"] } } }]
      when "patch /v1/appStoreVersions/SECRET-V"
        v["name"] = body.dig(:data, :attributes, :versionString) unless keeps_name
        [200, { "data" => {} }]
      else raise "unexpected #{method} #{path}"
      end
    end
    [api, calls]
  end

  def withdraw(api, rename_to: "1.3.4", out: StringIO.new)
    AscRelease.run(api, "withdraw", "IOS", "1.3.3", "1.3.3", rename_to: rename_to, out: out)
  end

  def writes(calls)
    calls.reject { |m, _| m == "get" }
  end

  def test_withdraw_cancels_the_review_then_renames_the_version_and_reads_both_back
    api, calls = fake(settles: 2)
    out = StringIO.new
    withdraw(api, out: out)
    assert_equal [["patch", "/v1/reviewSubmissions/SECRET-S", { data: { type: "reviewSubmissions", id: "SECRET-S", attributes: { canceled: true } } }],
                  ["patch", "/v1/appStoreVersions/SECRET-V", { data: { type: "appStoreVersions", id: "SECRET-V", attributes: { versionString: "1.3.4" } } }]],
                 writes(calls)
    assert_includes out.string, "iPhone and iPad 1.3.3: withdrawn from review"
    assert_includes out.string, "now iPhone and iPad 1.3.4, DEVELOPER_REJECTED"
    refute_match(/SECRET/, out.string)
  end

  def test_withdraw_writes_nothing_unless_the_version_waits_for_review_alone
    [[{ state: "PREPARE_FOR_SUBMISSION" }, /not WAITING_FOR_REVIEW/],
     [{ state: "IN_REVIEW" }, /not WAITING_FOR_REVIEW/],
     [{ subs: 0 }, /0 iPhone and iPad submissions wait for review, not one/],
     [{ subs: 2 }, /2 iPhone and iPad submissions/],
     [{ items: ["SECRET-V", "SECRET-IAP"] }, /holds 2 item\(s\), not iPhone and iPad 1.3.3 alone/],
     [{ items: ["SECRET-OTHER"] }, /holds 1 item\(s\)/],
     [{ new_exists: true }, /1.3.4 already exists/]].each do |args, message|
      api, calls = fake(**args)
      e = assert_raises(AscRelease::Failure) { withdraw(api) }
      assert_match message, e.message
      assert_empty writes(calls), "#{args}: wrote before refusing"
    end
  end

  def test_withdraw_needs_a_later_version_to_become
    [nil, "", "1.3", "1.3.3", "1.2.9", "1.3.4 ", "v1.3.4"].each do |to|
      api, calls = fake
      assert_raises(AscRelease::Failure) { withdraw(api, rename_to: to) }
      assert_empty writes(calls), "#{to.inspect}: wrote"
    end
  end

  def test_a_version_that_never_reads_developer_rejected_isnt_renamed
    api, calls = fake(settles: AscRelease::WITHDRAW_READS + 1)
    e = assert_raises(AscRelease::Failure) { withdraw(api) }
    assert_match(/reads WAITING_FOR_REVIEW, not DEVELOPER_REJECTED: not renamed/, e.message)
    assert_equal ["/v1/reviewSubmissions/SECRET-S"], writes(calls).map { |_, p| p }
  end

  def test_a_rename_that_doesnt_read_back_stops_the_run
    api, = fake(keeps_name: true)
    e = assert_raises(AscRelease::Failure) { withdraw(api) }
    assert_match(/reads "1.3.3" after the rename, not 1.3.4/, e.message)
  end

  def test_prepare_and_submit_take_a_version_its_developer_took_out_of_review
    assert_includes AscRelease::SUBMITTABLE, "DEVELOPER_REJECTED"
    assert_includes AscRelease::SUBMITTABLE, "PREPARE_FOR_SUBMISSION"
    refute_includes AscRelease::SUBMITTABLE, "WAITING_FOR_REVIEW"
  end

  def test_the_workflow_offers_withdraw_and_checks_rename_to_before_the_key
    flow = YAML.safe_load(File.read(File.expand_path("../../.github/workflows/store-release.yml", __dir__)), aliases: true)
    on = flow["on"] || flow[true]
    assert_includes on.dig("workflow_dispatch", "inputs", "mode", "options"), "withdraw"
    steps = flow.dig("jobs", "release", "steps")
    check = steps.index { |s| s["run"].to_s.include?("withdraw needs rename_to") }
    key = steps.index { |s| s["name"] == "Write the App Store Connect key" }
    assert check && key && check < key, "rename_to is checked before the key is written"
    assert_includes steps.find { |s| s["name"] == "Release or submit" }["run"], %("$DEVICES" "$RENAME_TO")
  end
end

# Every case above once more, with Apple's answers carrying the newer field alone.
module NewerField
  class << self
    attr_accessor :on, :answers
  end

  def self.of(value)
    case value
    when Array then value.map { |v| of(v) }
    when Hash
      value.to_h do |k, v|
        next [k, of(v)] unless k == "appStoreState"
        NewerField.answers = NewerField.answers.to_i + 1
        ["appVersionState", AscState::RENAMED.key(v) || v]
      end
    else value
    end
  end

  def run(api, *args, **named)
    return super unless NewerField.on
    super(->(*a) { status, data = api.(*a); [status, NewerField.of(data)] }, *args, **named)
  end
end
AscRelease.singleton_class.prepend(NewerField)

Minitest::Runnable.runnables.select { |c| c < Minitest::Test && c.name.to_s.start_with?("Asc") }.each do |cases|
  again = Class.new(cases) do
    def setup
      super
      NewerField.on = true
    end

    def teardown
      NewerField.on = false
      super
    end
  end
  Object.const_set("#{cases.name}OnTheNewerField", again)
end
Minitest.after_run { abort "no answer carried the newer field: the second pass read nothing" if NewerField.answers.to_i.zero? }
