#!/usr/bin/env ruby
# Releases an App Store version Apple approved and manual release held, or submits a staged version for review with
# manual release set first. One version per run, named by its platform and version string, and confirmed by typing the
# version again: a dispatch that doesn't match does nothing. It prints only versions, build numbers and states: no id,
# key, token, email or account detail (this repository is public, and so are its Actions logs).
#
#   ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH  the API key
#   ruby asc-release.rb release|submit IOS|MAC_OS <version> <confirm>
#
# release  the version must be PENDING_DEVELOPER_RELEASE; it sends the release request, then reads the state back.
# submit   the version must be PREPARE_FOR_SUBMISSION with a build; it sets releaseType MANUAL,
#          reads it back (and stops unless it's MANUAL), then submits the version for review (in a new submission, or an open one holding nothing else) and reads the state back.
#
# The steps are in AscRelease.run, which takes the API as a function, so test_asc_release.rb runs them against canned
# answers.
require "openssl"
require "json"
require "base64"
require "net/http"
require "uri"

module AscRelease
  BUNDLE_ID = "bot.tafs.app"
  PLATFORMS = { "IOS" => "iPhone and iPad", "MAC_OS" => "macOS" }.freeze
  RELEASABLE = %w[PENDING_DEVELOPER_RELEASE].freeze
  SUBMITTABLE = %w[PREPARE_FOR_SUBMISSION].freeze

  class Failure < StandardError; end

  module_function

  # api.(method, path, label, body = nil, ok = []) → [status, data]. `label` names the step in words, because a failure is
  # printed to a public log and a path holds ids.
  def run(api, action, platform, version, confirm, out: $stdout)
    raise Failure, "the action is release or submit" unless %w[release submit].include?(action)
    raise Failure, "the platform is IOS or MAC_OS" unless PLATFORMS.key?(platform)
    raise Failure, "the version reads like 1.0.1" unless version.to_s.match?(/\A\d+(\.\d+){1,2}\z/)
    raise Failure, "the confirmation doesn't match the version: nothing was done" unless confirm.to_s == version.to_s

    app = api.("get", "/v1/apps?filter[bundleId]=#{BUNDLE_ID}", "the app")[1]["data"]&.first or raise Failure, "no app #{BUNDLE_ID}"
    app_id = app["id"]
    versions = api.("get", "/v1/apps/#{app_id}/appStoreVersions?filter[platform]=#{platform}&filter[versionString]=#{version}", "the version")[1]["data"] || []
    v = versions.first or raise Failure, "no #{PLATFORMS[platform]} version #{version} in App Store Connect"
    state = v.dig("attributes", "appStoreState").to_s
    label = "#{PLATFORMS[platform]} #{version}"

    if action == "release"
      raise Failure, "#{label} is #{state}, not approved and held (PENDING_DEVELOPER_RELEASE): nothing was released" unless RELEASABLE.include?(state)
      api.("post", "/v1/appStoreVersionReleaseRequests", "the release request",
           { data: { type: "appStoreVersionReleaseRequests", relationships: { appStoreVersion: { data: { type: "appStoreVersions", id: v["id"] } } } } })
      out.puts "#{label}: release requested"
    else
      raise Failure, "#{label} is #{state}, not ready to submit (#{SUBMITTABLE.join(" or ")}): nothing was submitted" unless SUBMITTABLE.include?(state)
      build = api.("get", "/v1/appStoreVersions/#{v["id"]}/build", "the version's build", nil, [404])[1]["data"]
      raise Failure, "#{label} has no build attached: nothing was submitted" unless build.is_a?(Hash)
      api.("patch", "/v1/appStoreVersions/#{v["id"]}", "setting manual release",
           { data: { type: "appStoreVersions", id: v["id"], attributes: { releaseType: "MANUAL" } } })
      back = api.("get", "/v1/appStoreVersions/#{v["id"]}", "the release type")[1].dig("data", "attributes", "releaseType")
      raise Failure, "#{label}'s release type reads #{back.inspect}, not MANUAL: nothing was submitted" unless back == "MANUAL"
      out.puts "#{label} (build #{build.dig("attributes", "version")}): release type MANUAL"
      # Apple keeps one open submission per platform. One is reused only when it holds nothing, or this version alone: anything
      # else in it (another version, an in-app event, a page) would go to review unchecked, so the run stops instead.
      open = api.("get", "/v1/reviewSubmissions?filter[app]=#{app_id}&filter[platform]=#{platform}&filter[state]=READY_FOR_REVIEW", "an open submission")[1]["data"] || []
      sub = open.first
      has_this = false
      if sub
        items = api.("get", "/v1/reviewSubmissions/#{sub["id"]}/items?include=appStoreVersion", "the open submission's items")[1]["data"] || []
        others = items.reject { |i| i.dig("relationships", "appStoreVersion", "data", "id") == v["id"] }
        raise Failure, "an open #{PLATFORMS[platform]} submission already holds #{others.size} other item(s): nothing was submitted" unless others.empty?
        has_this = !items.empty?
      else
        sub = api.("post", "/v1/reviewSubmissions", "a new submission",
                   { data: { type: "reviewSubmissions", attributes: { platform: platform },
                             relationships: { app: { data: { type: "apps", id: app_id } } } } })[1]["data"]
      end
      unless has_this
        api.("post", "/v1/reviewSubmissionItems", "adding the version",
             { data: { type: "reviewSubmissionItems", relationships: { reviewSubmission: { data: { type: "reviewSubmissions", id: sub["id"] } },
                                                                      appStoreVersion: { data: { type: "appStoreVersions", id: v["id"] } } } } })
      end
      api.("patch", "/v1/reviewSubmissions/#{sub["id"]}", "submitting",
           { data: { type: "reviewSubmissions", id: sub["id"], attributes: { submitted: true } } })
      out.puts "#{label}: submitted for review"
    end
    now = api.("get", "/v1/appStoreVersions/#{v["id"]}", "the state after")[1].dig("data", "attributes", "appStoreState")
    out.puts "#{label}: now #{now || "unknown"}"
  end

  # Raises for a refusal whose status isn't in `ok`. The message names the step and Apple's error *codes* only: never the
  # path (it holds ids) or Apple's detail (it can echo an id, or the key's issuer).
  def check(status, data, label, ok = [])
    return if status < 400 || ok.include?(status)
    codes = (data["errors"] || []).map { |e| e["code"] }.compact.map { |c| c.to_s[/\A[A-Z_.a-z0-9]{1,64}\z/] || "?" }.uniq
    raise Failure, "App Store Connect answered #{status} at #{label}#{codes.empty? ? "" : " (#{codes.join(", ")})"}"
  end
end

if $PROGRAM_NAME == __FILE__
  jwt = lambda do
    b64 = ->(s) { Base64.urlsafe_encode64(s, padding: false) }
    key = OpenSSL::PKey::EC.new(File.read(ENV.fetch("ASC_KEY_PATH")))
    now = Time.now.to_i
    head = b64.(JSON.generate(alg: "ES256", kid: ENV.fetch("ASC_KEY_ID"), typ: "JWT"))
    body = b64.(JSON.generate(iss: ENV.fetch("ASC_ISSUER_ID"), iat: now, exp: now + 600, aud: "appstoreconnect-v1"))
    asn = OpenSSL::ASN1.decode(key.sign(OpenSSL::Digest::SHA256.new, "#{head}.#{body}"))
    sig = asn.value.map { |i| i.value.to_s(2).rjust(32, "\x00".b)[-32, 32] }.join
    "#{head}.#{body}.#{b64.(sig)}"
  end
  token = jwt.()
  methods = { "get" => Net::HTTP::Get, "post" => Net::HTTP::Post, "patch" => Net::HTTP::Patch }
  api = lambda do |method, path, label, body = nil, ok = []|
    uri = URI("https://api.appstoreconnect.apple.com#{path}")
    req = methods.fetch(method).new(uri)
    req["Authorization"] = "Bearer #{token}"
    if body
      req["Content-Type"] = "application/json"
      req.body = JSON.generate(body)
    end
    res = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |h| h.request(req) }
    data = res.body.to_s.empty? ? {} : JSON.parse(res.body)
    status = res.code.to_i
    AscRelease.check(status, data, label, ok)
    [status, data]
  end
  begin
    AscRelease.run(api, *ARGV.first(4))
  rescue AscRelease::Failure => e
    abort e.message
  rescue StandardError => e
    # Only the kind of error: a message (a bad answer's body, a path) could carry an id into the public log.
    abort "App Store Connect: #{e.class}"
  end
end
