# Runs asc-status.rb against canned App Store Connect answers.
#   ruby ios/scripts/test_asc_status.rb
require "minitest/autorun"
require "stringio"
require_relative "asc-status"

class AscStatusTest < Minitest::Test
  def api(routes, calls = [])
    lambda do |method, path, _label = nil, _ok = []|
      calls << [method, path]
      routes.fetch(path) { raise "unexpected #{method} #{path}" }
    end
  end

  def routes(rejected: false)
    {
      "/v1/apps?filter[bundleId]=bot.tafs.app" => [200, { "data" => [{ "id" => "SECRET-APP-ID" }] }],
      "/v1/apps/SECRET-APP-ID/appStoreVersions?limit=30" => [200, { "data" => [
        { "id" => "SECRET-V-IOS", "attributes" => { "platform" => "IOS", "versionString" => "1.0", "appStoreState" => rejected ? "REJECTED" : "WAITING_FOR_REVIEW", "createdDate" => "2026-11-20T10:00:00Z" } },
        { "id" => "SECRET-V-MAC", "attributes" => { "platform" => "MAC_OS", "versionString" => "1.0", "appStoreState" => "IN_REVIEW", "createdDate" => "2026-11-21T10:00:00Z" } },
      ] }],
      "/v1/appStoreVersions/SECRET-V-IOS/build" => [200, { "data" => { "id" => "SECRET-B", "attributes" => { "version" => "170" } } }],
      "/v1/appStoreVersions/SECRET-V-MAC/build" => [404, { "errors" => [{ "code" => "NOT_FOUND" }] }],
      "/v1/builds?filter[app]=SECRET-APP-ID&sort=-uploadedDate&limit=6&include=preReleaseVersion" => [200, {
        "data" => [{ "id" => "b-175", "attributes" => { "version" => "175", "processingState" => "VALID", "expired" => false, "uploadedDate" => "2026-11-22T09:00:00Z" },
                     "relationships" => { "preReleaseVersion" => { "data" => { "id" => "p1" } } } }],
        "included" => [{ "type" => "preReleaseVersions", "id" => "p1", "attributes" => { "version" => "1.0", "platform" => "IOS" } }],
      }],
      "/v1/builds/b-175/buildBetaDetail" => [200, { "data" => { "attributes" => { "internalBuildState" => "IN_BETA_TESTING", "externalBuildState" => "READY_FOR_BETA_SUBMISSION" } } }],
    }
  end

  def report(routes, calls = [])
    out = StringIO.new
    AscStatus.run(api(routes, calls), out: out)
    out.string
  end

  def test_it_says_each_platforms_state_and_the_builds
    text = report(routes)
    # Each version says the build it's made of, when one is chosen: which build is on sale, or in review.
    assert_includes text, "iPhone and iPad 1.0: WAITING_FOR_REVIEW (build 170)\n"
    assert_includes text, "macOS 1.0: IN_REVIEW\n"
    assert_includes text, "Apple has asked for something: no"
    assert_includes text, "iPhone and iPad 1.0 (build 175): VALID, internal IN_BETA_TESTING, external READY_FOR_BETA_SUBMISSION, uploaded 2026-11-22"
  end

  def test_a_rejected_version_says_apple_asked
    assert_includes report(routes(rejected: true)), "Apple has asked for something: yes"
  end

  def test_the_board_reads_apples_newer_field_too
    r = routes(rejected: true)
    r["/v1/apps/SECRET-APP-ID/appStoreVersions?limit=30"][1]["data"].each { |v| v["attributes"]["appVersionState"] = v["attributes"].delete("appStoreState") }
    assert_includes report(r), "iPhone and iPad 1.0: REJECTED (build 170)\n"
    assert_includes report(r), "Apple has asked for something: yes"
  end

  def test_a_build_number_of_another_shape_is_not_printed
    r = routes
    r["/v1/appStoreVersions/SECRET-V-IOS/build"] = [200, { "data" => { "attributes" => { "version" => "170 SECRET" } } }]
    assert_includes report(r), "iPhone and iPad 1.0: WAITING_FOR_REVIEW\n"
  end

  def test_it_prints_no_id
    text = report(routes)
    refute_match(/SECRET|b-175|\bp1\b/, text)
  end

  def test_it_only_reads
    calls = []
    report(routes, calls)
    assert_equal ["get"], calls.map(&:first).uniq
  end

  def test_a_platform_with_no_version_says_so
    r = routes
    r["/v1/apps/SECRET-APP-ID/appStoreVersions?limit=30"] = [200, { "data" => [] }]
    assert_includes report(r), "macOS: no version"
  end

  # A failure is printed to a public log: it names the step and Apple's error code, never the path or Apple's detail.
  def test_a_failure_prints_no_id_and_no_detail
    data = { "errors" => [{ "code" => "FORBIDDEN_ERROR", "detail" => "The app SECRET-APP-ID is not allowed for issuer SECRET-ISSUER" }] }
    e = assert_raises(AscStatus::Failure) { AscStatus.check(403, data, "the versions") }
    assert_equal "App Store Connect answered 403 reading the versions (FORBIDDEN_ERROR)", e.message
    refute_match(/SECRET/, e.message)
    e = assert_raises(AscStatus::Failure) { AscStatus.check(500, {}, "the builds") }
    assert_equal "App Store Connect answered 500 reading the builds", e.message
  end

  def test_a_code_that_isnt_a_plain_code_is_not_printed
    data = { "errors" => [{ "code" => "secret id 12345 with spaces", "detail" => "x" }] }
    e = assert_raises(AscStatus::Failure) { AscStatus.check(401, data, "the app") }
    refute_match(/12345|secret/, e.message)
  end

  def test_only_the_beta_state_may_be_missing
    AscStatus.check(404, {}, "a build's beta state", [404])
    assert_raises(AscStatus::Failure) { AscStatus.check(404, {}, "the app") }
    AscStatus.check(200, {}, "the app")
  end

  def test_store_says_only_whats_on_sale
    r = routes
    r["/v1/apps/SECRET-APP-ID/appStoreVersions?limit=30"] = [200, { "data" => [
      { "attributes" => { "platform" => "IOS", "versionString" => "1.3.1", "appStoreState" => "WAITING_FOR_REVIEW", "createdDate" => "2026-12-12T10:00:00Z" } },
      { "attributes" => { "platform" => "IOS", "versionString" => "1.3", "appStoreState" => "READY_FOR_SALE", "createdDate" => "2026-12-10T10:00:00Z" } },
      { "attributes" => { "platform" => "IOS", "versionString" => "1.2", "appStoreState" => "READY_FOR_SALE", "createdDate" => "2026-12-01T10:00:00Z" } },
      { "attributes" => { "platform" => "MAC_OS", "versionString" => "1.0", "appStoreState" => "IN_REVIEW", "createdDate" => "2026-11-21T10:00:00Z" } },
    ] }]
    calls = []
    out = AscStatus.store(api(r, calls))
    assert_equal({ "iphone" => { "live" => true, "version" => "1.3", "next" => { "version" => "1.3.1", "state" => "in_review" } },
                   "mac" => { "live" => false, "next" => { "version" => "1.0", "state" => "in_review" } } }, out)
    refute_includes JSON.generate(out), "SECRET"
    assert(calls.all? { |m, _| m == "get" })
  end

  # The newest version, with one on sale before it: what each of Apple's states says of it.
  def next_of(state, version: "1.3.5")
    r = routes
    r["/v1/apps/SECRET-APP-ID/appStoreVersions?limit=30"] = [200, { "data" => [
      { "attributes" => { "platform" => "IOS", "versionString" => version, "appStoreState" => state, "createdDate" => "2026-12-18T10:00:00Z" } },
      { "attributes" => { "platform" => "IOS", "versionString" => "1.3.1", "appStoreState" => "READY_FOR_SALE", "createdDate" => "2026-12-12T10:00:00Z" } },
    ] }]
    AscStatus.store(api(r))["iphone"]["next"]
  end

  def test_store_says_what_the_next_version_waits_for
    { "WAITING_FOR_REVIEW" => "in_review", "IN_REVIEW" => "in_review", "PENDING_DEVELOPER_RELEASE" => "approved",
      "REJECTED" => "refused", "METADATA_REJECTED" => "refused", "INVALID_BINARY" => "refused",
      "A_STATE_OF_TOMORROW" => "unknown", nil => "unknown" }.each do |state, said|
      assert_equal({ "version" => "1.3.5", "state" => said }, next_of(state), state.inspect)
    end
  end

  def test_store_says_nothing_of_a_next_version_that_waits_for_nobody
    AscStatus::IDLE.each { |state| assert_nil next_of(state), state }
  end

  # Apple's newer field alone, with every name its documentation lists.
  def test_a_version_is_read_by_apples_newer_field_too
    r = routes
    { "ACCEPTED" => "unknown", "DEVELOPER_REJECTED" => nil, "IN_REVIEW" => "in_review", "INVALID_BINARY" => "refused",
      "METADATA_REJECTED" => "refused", "PENDING_APPLE_RELEASE" => nil, "PENDING_DEVELOPER_RELEASE" => "approved",
      "PREPARE_FOR_SUBMISSION" => nil, "PROCESSING_FOR_DISTRIBUTION" => nil, "READY_FOR_REVIEW" => nil,
      "REJECTED" => "refused", "REPLACED_WITH_NEW_VERSION" => nil, "WAITING_FOR_EXPORT_COMPLIANCE" => "in_review",
      "WAITING_FOR_REVIEW" => "in_review" }.each do |state, said|
      r["/v1/apps/SECRET-APP-ID/appStoreVersions?limit=30"] = [200, { "data" => [
        { "attributes" => { "platform" => "IOS", "versionString" => "1.3.5", "appVersionState" => state, "createdDate" => "2026-12-18T10:00:00Z" } },
        { "attributes" => { "platform" => "IOS", "versionString" => "1.3.1", "appVersionState" => "READY_FOR_DISTRIBUTION", "createdDate" => "2026-12-12T10:00:00Z" } },
      ] }]
      want = { "live" => true, "version" => "1.3.1" }
      want["next"] = { "version" => "1.3.5", "state" => said } if said
      assert_equal want, AscStatus.store(api(r))["iphone"], state
    end
  end

  # The newer field can't say that a version was removed from sale, so the older one is believed while it's there.
  def test_a_version_removed_from_sale_isnt_said_to_be_on_sale
    r = routes
    r["/v1/apps/SECRET-APP-ID/appStoreVersions?limit=30"] = [200, { "data" => [
      { "attributes" => { "platform" => "IOS", "versionString" => "1.3.1", "appStoreState" => "DEVELOPER_REMOVED_FROM_SALE",
                          "appVersionState" => "READY_FOR_DISTRIBUTION", "createdDate" => "2026-12-12T10:00:00Z" } },
    ] }]
    assert_equal({ "live" => false }, AscStatus.store(api(r))["iphone"])
  end

  def test_store_refuses_a_next_version_that_isnt_a_plain_string
    assert_raises(AscStatus::Failure) { next_of("IN_REVIEW", version: "<b>1</b>") }
  end

  def test_store_refuses_a_version_string_that_isnt_one
    r = routes
    r["/v1/apps/SECRET-APP-ID/appStoreVersions?limit=30"] = [200, { "data" => [
      { "attributes" => { "platform" => "IOS", "versionString" => "<b>1</b>", "appStoreState" => "READY_FOR_SALE", "createdDate" => "2026-12-10T10:00:00Z" } },
    ] }]
    assert_raises(AscStatus::Failure) { AscStatus.store(api(r)) }
  end
end
