#!/usr/bin/env ruby
# Says where the App Store stands, read only: for each platform of the app, its newest App Store versions with Apple's
# review state, and the latest TestFlight builds with their processing, internal and external states. It never writes,
# uploads or submits, and prints only versions, build numbers and states: no id, key, token, email or account detail
# (this repository is public, and so are its Actions logs).
#
#   ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH  the API key
#   ruby asc-status.rb           the board, in words
#   ruby asc-status.rb --json    what the site's download pages show (store-state.yml): for the iPhone and iPad app and the
#                                Mac App Store's, whether a version is on sale and which; nothing else
#
# The steps are in AscStatus.run, which takes the API as a function, so test_asc_status.rb runs them against canned
# answers.
require "openssl"
require "json"
require "base64"
require "net/http"
require "uri"
require_relative "asc_state"

module AscStatus
  BUNDLE_ID = "bot.tafs.app"
  PLATFORMS = { "IOS" => "iPhone and iPad", "MAC_OS" => "macOS" }.freeze
  # App Store states in which Apple has asked the developer for something, or has said no.
  ASKS = %w[REJECTED METADATA_REJECTED INVALID_BINARY DEVELOPER_REJECTED].freeze
  # How many versions per platform and how many builds are listed.
  VERSIONS = 2
  BUILDS = 6

  class Failure < StandardError; end

  module_function

  # api.(method, path, label, ok = []) → [status, data]; only "get" is ever called. `label` names the step in words
  # ("the versions"), because a failure is printed to a public log and a path holds ids.
  def run(api, out: $stdout)
    app = api.("get", "/v1/apps?filter[bundleId]=#{BUNDLE_ID}", "the app")[1]["data"].first or raise Failure, "no app #{BUNDLE_ID}"
    app_id = app["id"]
    asked = false

    versions = api.("get", "/v1/apps/#{app_id}/appStoreVersions?limit=30", "the versions")[1]["data"] || []
    out.puts "App Store"
    PLATFORMS.each do |platform, label|
      mine = versions.select { |v| v.dig("attributes", "platform") == platform }
                     .sort_by { |v| v.dig("attributes", "createdDate").to_s }.reverse.first(VERSIONS)
      if mine.empty?
        out.puts "  #{label}: no version"
        next
      end
      mine.each do |v|
        state = AscState.of(v["attributes"])
        asked ||= ASKS.include?(state)
        build = version_build(api, v["id"])
        out.puts "  #{label} #{v.dig("attributes", "versionString")}: #{state.empty? ? "unknown" : state}#{build ? " (build #{build})" : ""}"
      end
    end
    out.puts "  Apple has asked for something: #{asked ? "yes (a version was rejected)" : "no"}"

    builds = api.("get", "/v1/builds?filter[app]=#{app_id}&sort=-uploadedDate&limit=#{BUILDS}&include=preReleaseVersion", "the builds")
    pre = (builds[1]["included"] || []).select { |i| i["type"] == "preReleaseVersions" }.to_h { |i| [i["id"], i["attributes"] || {}] }
    out.puts "TestFlight"
    list = builds[1]["data"] || []
    out.puts "  no builds" if list.empty?
    list.each do |b|
      a = b["attributes"] || {}
      release = pre[b.dig("relationships", "preReleaseVersion", "data", "id")] || {}
      beta = api.("get", "/v1/builds/#{b["id"]}/buildBetaDetail", "a build's beta state", [404])[1]["data"]
      beta = beta.is_a?(Hash) ? beta["attributes"] || {} : {}
      label = PLATFORMS[release["platform"]] || release["platform"] || "?"
      out.puts "  #{label} #{release["version"]} (build #{a["version"]}): #{a["processingState"]}#{a["expired"] ? ", expired" : ""}, " \
               "internal #{beta["internalBuildState"] || "-"}, external #{beta["externalBuildState"] || "-"}, " \
               "uploaded #{a["uploadedDate"].to_s[0, 10]}"
    end
    out.puts "Read at #{Time.now.utc.strftime("%Y-%m-%d %H:%M")} UTC"
  end

  # What a newer version than the one on sale waits for, by Apple's state for it: Apple's review, or our release once
  # Apple said yes, or us since Apple said no. IDLE is with nobody: not sent, taken back by us, on its way to the store
  # or off it. A state in none of them is one we don't know, and it's said as that.
  WAITS = {
    "WAITING_FOR_REVIEW" => "in_review", "IN_REVIEW" => "in_review", "WAITING_FOR_EXPORT_COMPLIANCE" => "in_review",
    "PENDING_DEVELOPER_RELEASE" => "approved",
    "REJECTED" => "refused", "METADATA_REJECTED" => "refused", "INVALID_BINARY" => "refused",
  }.freeze
  IDLE = %w[PREPARE_FOR_SUBMISSION READY_FOR_REVIEW DEVELOPER_REJECTED PENDING_APPLE_RELEASE PROCESSING_FOR_APP_STORE
            PREORDER_READY_FOR_SALE READY_FOR_SALE REPLACED_WITH_NEW_VERSION DEVELOPER_REMOVED_FROM_SALE
            REMOVED_FROM_SALE].freeze

  # What stores.json says: per store app, whether a version is on sale (READY_FOR_SALE) and the newest such version's
  # string; and in "next", the newest version where that's another one, with what it waits for. Only those, so the file
  # carries nothing else of the account.
  STORE_KEYS = { "IOS" => "iphone", "MAC_OS" => "mac" }.freeze
  VERSION = /\A[0-9A-Za-z][0-9A-Za-z.() -]{0,31}\z/

  def store(api)
    app = api.("get", "/v1/apps?filter[bundleId]=#{BUNDLE_ID}", "the app")[1]["data"].first or raise Failure, "no app #{BUNDLE_ID}"
    versions = api.("get", "/v1/apps/#{app["id"]}/appStoreVersions?limit=30", "the versions")[1]["data"] || []
    STORE_KEYS.to_h do |platform, key|
      mine = versions.select { |v| v.dig("attributes", "platform") == platform }.sort_by { |v| v.dig("attributes", "createdDate").to_s }
      on_sale = mine.reverse.find { |v| AscState.of(v["attributes"]) == "READY_FOR_SALE" }
      version = on_sale&.dig("attributes", "versionString").to_s
      raise Failure, "a version on sale has no plain version string" if on_sale && !VERSION.match?(version)
      said = on_sale ? { "live" => true, "version" => version } : { "live" => false }
      newer = waits(mine.last)
      [key, newer ? said.merge("next" => newer) : said]
    end
  end

  # What the newest version waits for, or nil where it waits for nobody.
  def waits(newest)
    return nil if newest.nil?
    state = AscState.of(newest["attributes"])
    return nil if IDLE.include?(state)
    version = newest.dig("attributes", "versionString").to_s
    raise Failure, "a version that waits has no plain version string" unless VERSION.match?(version)
    { "version" => version, "state" => WAITS.fetch(state, "unknown") }
  end

  # The build a version is made of, by its number: which build is on sale, or in review. Nil with no build chosen yet
  # (404 or none), or a number of another shape, which is never printed.
  def version_build(api, id)
    return nil unless id.is_a?(String) && !id.empty?
    status, data = api.("get", "/v1/appStoreVersions/#{id}/build", "a version's build", [404])
    return nil if status >= 400
    number = data.is_a?(Hash) && data["data"].is_a?(Hash) ? data["data"].dig("attributes", "version").to_s : ""
    number.match?(/\A[0-9]{1,9}\z/) ? number : nil
  end

  # Raises for a refusal whose status isn't in `ok`. The message names the step and Apple's error *codes* only: never the
  # path (it holds the app's and the builds' ids) or Apple's detail (it can echo an id, or the key's issuer).
  def check(status, data, label, ok = [])
    return if status < 400 || ok.include?(status)
    codes = (data["errors"] || []).map { |e| e["code"] }.compact.map { |c| c.to_s[/\A[A-Z_.a-z0-9]{1,64}\z/] || "?" }.uniq
    raise Failure, "App Store Connect answered #{status} reading #{label}#{codes.empty? ? "" : " (#{codes.join(", ")})"}"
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
  api = lambda do |method, path, label, ok = []|
    raise AscStatus::Failure, "only reads" unless method == "get"
    uri = URI("https://api.appstoreconnect.apple.com#{path}")
    req = Net::HTTP::Get.new(uri)
    req["Authorization"] = "Bearer #{token}"
    res = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |h| h.request(req) }
    data = res.body.to_s.empty? ? {} : JSON.parse(res.body)
    status = res.code.to_i
    AscStatus.check(status, data, label, ok)
    [status, data]
  end
  begin
    if ARGV == ["--json"]
      puts JSON.generate(AscStatus.store(api))
    else
      AscStatus.run(api)
    end
  rescue AscStatus::Failure => e
    abort e.message
  rescue StandardError => e
    # Only the kind of error: a message (a bad answer's body, a path) could carry an id into the public log.
    abort "App Store Connect: #{e.class}"
  end
end
