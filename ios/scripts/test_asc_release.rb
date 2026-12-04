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
  def fake(state:, release_type: "AFTER_APPROVAL", build: true, open_submission: false, open_items: [], keeps_type: true, subs: {}, hidden: 0, sub_after: "WAITING_FOR_REVIEW", iaps: {}, iap_more: false)
    calls = []
    v = { "release" => release_type, "state" => state }
    subs = subs.dup
    iaps = iaps.dup
    api = lambda do |method, path, _label = nil, body = nil, _ok = []|
      calls << [method, path, body]
      case "#{method} #{path}"
      when "get #{APP}" then [200, { "data" => [{ "id" => "SECRET-APP" }] }]
      when "get #{VERSION}" then [200, { "data" => [{ "id" => "SECRET-V", "attributes" => { "appStoreState" => v["state"] } }] }]
      when "get /v1/appStoreVersions/SECRET-V/build"
        build ? [200, { "data" => { "id" => "SECRET-B", "attributes" => { "version" => "4792" } } }] : [200, { "data" => nil }]
      when "patch /v1/appStoreVersions/SECRET-V"
        v["release"] = body[:data][:attributes][:releaseType] if keeps_type
        [200, {}]
      when "get /v1/appStoreVersions/SECRET-V"
        [200, { "data" => { "attributes" => { "releaseType" => v["release"], "appStoreState" => v["state"] } } }]
      when "post /v1/appStoreVersionReleaseRequests" then v["state"] = "PROCESSING_FOR_APP_STORE"; [201, {}]
      when "get /v1/reviewSubmissions?filter[app]=SECRET-APP&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW"
        [200, { "data" => open_submission ? [{ "id" => "SECRET-OPEN" }] : [] }]
      when "get /v1/reviewSubmissions/SECRET-OPEN/items?include=appStoreVersion"
        [200, { "data" => open_items.map { |vid| { "relationships" => { "appStoreVersion" => { "data" => vid && { "id" => vid } } } } } }]
      when "get /v1/apps/SECRET-APP/subscriptionGroups?include=subscriptions&limit=50&limit[subscriptions]=50"
        group = { "id" => "SECRET-G", "relationships" => { "subscriptions" => {
          "data" => subs.keys.map { |pid| { "type" => "subscriptions", "id" => "SECRET-#{pid}" } },
          "meta" => { "paging" => { "total" => subs.size + hidden } } } } }
        [200, { "data" => [group], "included" => subs.map { |pid, st| { "type" => "subscriptions", "id" => "SECRET-#{pid}", "attributes" => { "productId" => pid, "state" => st } } } }]
      when "get /v1/apps/SECRET-APP/inAppPurchasesV2?limit=200"
        [200, { "data" => iaps.map { |pid, st| { "type" => "inAppPurchases", "id" => "SECRET-#{pid}", "attributes" => { "productId" => pid, "state" => st } } },
                "links" => iap_more ? { "next" => "https://api.example/next" } : {} }]
      when "post /v1/inAppPurchaseSubmissions"
        pid = body[:data][:relationships][:inAppPurchaseV2][:data][:id].sub("SECRET-", ""); iaps[pid] = sub_after; [201, {}]
      when "post /v1/subscriptionSubmissions"
        pid = body[:data][:relationships][:subscription][:data][:id].sub("SECRET-", ""); subs[pid] = sub_after; [201, {}]
      when "post /v1/reviewSubmissions" then [201, { "data" => { "id" => "SECRET-S" } }]
      when "post /v1/reviewSubmissionItems" then [201, {}]
      when "patch /v1/reviewSubmissions/SECRET-S", "patch /v1/reviewSubmissions/SECRET-OPEN" then v["state"] = "WAITING_FOR_REVIEW"; [200, {}]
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

  def test_submit_sends_the_named_new_subscriptions_before_the_version_and_reads_them_back
    ready = { "bot.tafs.soloplus.monthly" => "READY_TO_SUBMIT", "bot.tafs.solomax.monthly" => "READY_TO_SUBMIT", "bot.tafs.solo.monthly" => "APPROVED" }
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", subs: ready)
    text = run_with(api, %w[bot.tafs.soloplus.monthly bot.tafs.solomax.monthly])
    order = calls.map { |m, p, _| "#{m} #{p}" }
    sent = order.each_index.select { |i| order[i] == "post /v1/subscriptionSubmissions" }
    assert_equal 2, sent.size
    assert_operator sent.max, :<, order.index("patch /v1/reviewSubmissions/SECRET-S")
    assert_includes text, "bot.tafs.soloplus.monthly: WAITING_FOR_REVIEW"
    assert_includes text, "bot.tafs.solomax.monthly: WAITING_FOR_REVIEW"
    refute_match(/SECRET/, text)
  end

  def test_submit_fails_when_a_submitted_subscription_didnt_go_into_review
    ready = { "bot.tafs.soloplus.monthly" => "READY_TO_SUBMIT", "bot.tafs.solomax.monthly" => "READY_TO_SUBMIT" }
    api, = fake(state: "PREPARE_FOR_SUBMISSION", subs: ready, sub_after: "READY_TO_SUBMIT")
    err = assert_raises(AscRelease::Failure) { run_with(api, %w[bot.tafs.soloplus.monthly bot.tafs.solomax.monthly]) }
    assert_match(/bot.tafs.soloplus.monthly, bot.tafs.solomax.monthly aren't in review/, err.message)
    refute_match(/SECRET/, err.message)
  end

  def test_submit_stops_when_a_ready_subscription_isnt_named_and_writes_nothing
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", subs: { "bot.tafs.soloplus.monthly" => "READY_TO_SUBMIT", "bot.tafs.solomax.monthly" => "READY_TO_SUBMIT" })
    err = assert_raises(AscRelease::Failure) { run_with(api, %w[bot.tafs.soloplus.monthly]) }
    assert_match(/bot.tafs.solomax.monthly is ready to submit but not named/, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_submit_stops_when_a_group_holds_more_subscriptions_than_came_back
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", subs: { "bot.tafs.soloplus.monthly" => "READY_TO_SUBMIT" }, hidden: 1)
    err = assert_raises(AscRelease::Failure) { run_with(api, %w[bot.tafs.soloplus.monthly]) }
    assert_match(/more subscriptions than came back/, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_submit_refuses_a_named_product_that_isnt_ready_or_doesnt_exist
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", subs: { "bot.tafs.soloplus.monthly" => "APPROVED" })
    assert_raises(AscRelease::Failure) { run_with(api, %w[bot.tafs.soloplus.monthly]) }
    assert_raises(AscRelease::Failure) { run_with(api, %w[bot.tafs.nothing]) }
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_it_prints_no_id
    api, = fake(state: "PREPARE_FOR_SUBMISSION")
    refute_match(/SECRET/, run_it(api, "submit"))
  end

  def test_a_refusal_names_the_step_and_codes_never_the_path
    err = assert_raises(AscRelease::Failure) { AscRelease.check(409, { "errors" => [{ "code" => "STATE_ERROR", "detail" => "SECRET-V" }] }, "submitting") }
    assert_equal "App Store Connect answered 409 at submitting (STATE_ERROR)", err.message
  end

  def test_submit_sends_the_named_credit_packs_with_the_subscriptions_and_reads_them_back
    subs = { "bot.tafs.soloplus.monthly" => "READY_TO_SUBMIT" }
    packs = { "bot.tafs.credits.1000" => "READY_TO_SUBMIT", "bot.tafs.credits.3000" => "READY_TO_SUBMIT", "bot.tafs.credits.500" => "APPROVED" }
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", subs: subs, iaps: packs)
    text = run_with(api, %w[bot.tafs.soloplus.monthly bot.tafs.credits.1000 bot.tafs.credits.3000])
    order = calls.map { |m, p, _| "#{m} #{p}" }
    sent = order.each_index.select { |i| order[i] == "post /v1/inAppPurchaseSubmissions" }
    assert_equal 2, sent.size
    assert_operator sent.max, :<, order.index("patch /v1/reviewSubmissions/SECRET-S")
    assert_includes text, "bot.tafs.credits.1000: WAITING_FOR_REVIEW"
    assert_includes text, "bot.tafs.credits.3000: WAITING_FOR_REVIEW"
    assert_includes text, "bot.tafs.soloplus.monthly: WAITING_FOR_REVIEW"
    refute_match(/SECRET/, text)
  end

  def test_submit_stops_when_a_ready_credit_pack_isnt_named_and_writes_nothing
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", iaps: { "bot.tafs.credits.1000" => "READY_TO_SUBMIT", "bot.tafs.credits.12000" => "READY_TO_SUBMIT" })
    err = assert_raises(AscRelease::Failure) { run_with(api, %w[bot.tafs.credits.1000]) }
    assert_match(/bot.tafs.credits.12000 is ready to submit but not named/, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_submit_stops_when_a_named_credit_pack_isnt_ready_and_writes_nothing
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", iaps: { "bot.tafs.credits.1000" => "MISSING_METADATA" })
    err = assert_raises(AscRelease::Failure) { run_with(api, %w[bot.tafs.credits.1000]) }
    assert_match(/bot.tafs.credits.1000 is MISSING_METADATA, not READY_TO_SUBMIT/, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_submit_stops_when_the_in_app_purchases_dont_fit_one_page
    api, calls = fake(state: "PREPARE_FOR_SUBMISSION", iaps: { "bot.tafs.credits.1000" => "READY_TO_SUBMIT" }, iap_more: true)
    err = assert_raises(AscRelease::Failure) { run_with(api, %w[bot.tafs.credits.1000]) }
    assert_match(/more in-app purchases than one page/, err.message)
    assert_equal ["get"], calls.map(&:first).uniq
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

class AscListingTest < Minitest::Test
  APP = "/v1/apps?filter[bundleId]=bot.tafs.app"
  VERSION = "/v1/apps/SECRET-APP/appStoreVersions?filter[platform]=IOS&filter[versionString]=1.1"

  # A fake App Store Connect that keeps each localization's fields: en-US exists on both sides; any other locale is new.
  def fake(state: "PREPARE_FOR_SUBMISSION", info_state: "PREPARE_FOR_SUBMISSION", keeps: true, named: ["en-US"])
    calls = []
    info = named.to_h { |l| [l, { "name" => "tafs", "subtitle" => "old" }] }
    vers = { "en-US" => { "description" => "old" } }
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
    assert_equal({ "name" => "tafs", "subtitle" => "Vos tâches, vos règles" }, info["fr-FR"])
    assert_equal "Des tafs qui travaillent pour vous.", vers["fr-FR"]["description"]
    assert_equal "Plus et Max arrivent.", vers["fr-FR"]["promotionalText"]
    assert_equal "Nouveau : Plus et Max", vers["fr-FR"]["whatsNew"]
    refute(calls.any? { |m, p, _| p.include?("reviewSubmission") }, "never submits")
    assert_includes text, "listing written for 2 locale(s), read back; nothing submitted"
    refute_match(/SECRET/, text)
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
