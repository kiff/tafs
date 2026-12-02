# Runs asc-release.rb against canned App Store Connect answers.
#   ruby ios/scripts/test_asc_release.rb
require "minitest/autorun"
require "stringio"
require "yaml"
require_relative "asc-release"

class AscReleaseTest < Minitest::Test
  APP = "/v1/apps?filter[bundleId]=bot.tafs.app"
  VERSION = "/v1/apps/SECRET-APP/appStoreVersions?filter[platform]=IOS&filter[versionString]=1.1"

  # A fake App Store Connect: answers by "method path", records every call, and lets a test change a version's state.
  def fake(state:, release_type: "AFTER_APPROVAL", build: true, open_submission: false, open_items: [], keeps_type: true)
    calls = []
    v = { "release" => release_type, "state" => state }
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

  def test_it_prints_no_id
    api, = fake(state: "PREPARE_FOR_SUBMISSION")
    refute_match(/SECRET/, run_it(api, "submit"))
  end

  def test_a_refusal_names_the_step_and_codes_never_the_path
    err = assert_raises(AscRelease::Failure) { AscRelease.check(409, { "errors" => [{ "code" => "STATE_ERROR", "detail" => "SECRET-V" }] }, "submitting") }
    assert_equal "App Store Connect answered 409 at submitting (STATE_ERROR)", err.message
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
