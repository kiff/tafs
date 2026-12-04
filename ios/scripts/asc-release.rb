#!/usr/bin/env ruby
# Releases an App Store version Apple approved and manual release held, or submits a staged version for review with
# manual release set first. One version per run, named by its platform and version string, and confirmed by typing the
# version again: a dispatch that doesn't match does nothing. It prints only versions, build numbers and states: no id,
# key, token, email or account detail (this repository is public, and so are its Actions logs).
#
#   ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH  the API key
#   ruby asc-release.rb release IOS|MAC_OS <version> <confirm>
#   ruby asc-release.rb listing IOS|MAC_OS <version> <confirm> - - - <listing folder> <what's new folder>
#   ruby asc-release.rb version-listing IOS|MAC_OS <version> <confirm> - - - <listing folder> <what's new folder>
#   ruby asc-release.rb submit IOS|MAC_OS <version> <confirm> - - <product ids, comma-separated, or empty>
#   ruby asc-release.rb prepare IOS|MAC_OS <version> <confirm> <build> <what's new folder>
#
# release  the version must be PENDING_DEVELOPER_RELEASE; it sends the release request, then reads the state back.
# listing  writes the store listing for each locale folder: name and subtitle to the app info's localization, the
#          description, keywords, promotional text and What's New to the version's. The version must still be
#          PREPARE_FOR_SUBMISSION; every field is checked against its limit before any is written, then read back. It
#          never submits. With no app info open to edit, it stops before writing anything and names the app infos' states.
# version-listing  the version's fields alone (description, keywords, promotional text, What's New), for when the app's
#          one app info is locked by another version's review: name and subtitle are left as they are, and so is any
#          locale the app has no name in yet (App Store Connect takes a version's text only in a locale the app is named
#          in). Each is said in the log as held. Checked, written and read back as `listing` is; it never submits.
# prepare  makes the version (releaseType MANUAL from the start), or takes it if it's still PREPARE_FOR_SUBMISSION, attaches
#          the TestFlight build named by its number (VALID only), sets What's New in each locale from <folder>/<locale>.txt,
#          then reads all three back; a locale the version has no localization for stops it before any What's New is set.
#          With `locales` named, What's New is set in those alone (each must have its file), and the run says which files
#          it left unset: a version whose store listing has fewer languages than the app goes out in the ones it has,
#          without a listing write. Empty, every file is set, as before.
# submit   new products go in with the version, subscriptions and in-app purchases (the credit packs) alike: each product id
#          named must be READY_TO_SUBMIT, and any subscription or in-app purchase of any type that's READY_TO_SUBMIT but not
#          named stops the run
#          (a version never goes without a product it sells).
#          The version must be PREPARE_FOR_SUBMISSION with a build; it sets releaseType MANUAL,
#          reads it back (and stops unless it's MANUAL), then submits the version for review (in a new submission, or an open one holding nothing else) and reads the state back.
#          It fails unless every named product reads back WAITING_FOR_REVIEW or IN_REVIEW. If one POST failed partway,
#          a re-run naming the same products stops (the first is no longer ready): name only the ones left.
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
  # A subscription submitted with the version is in one of these once it went in.
  IN_REVIEW = %w[WAITING_FOR_REVIEW IN_REVIEW].freeze
  RELEASABLE = %w[PENDING_DEVELOPER_RELEASE].freeze
  SUBMITTABLE = %w[PREPARE_FOR_SUBMISSION].freeze

  class Failure < StandardError; end

  module_function

  # api.(method, path, label, body = nil, ok = []) → [status, data]. `label` names the step in words, because a failure is
  # printed to a public log and a path holds ids.
  def run(api, action, platform, version, confirm, build: nil, whats_new: {}, products: [], listing: {}, only: [], out: $stdout)
    raise Failure, "the action is release, submit, prepare, listing or version-listing" unless %w[release submit prepare listing version-listing].include?(action)
    raise Failure, "the platform is IOS or MAC_OS" unless PLATFORMS.key?(platform)
    raise Failure, "the version reads like 1.0.1" unless version.to_s.match?(/\A\d+(\.\d+){1,2}\z/)
    raise Failure, "the confirmation doesn't match the version: nothing was done" unless confirm.to_s == version.to_s

    app = api.("get", "/v1/apps?filter[bundleId]=#{BUNDLE_ID}", "the app")[1]["data"]&.first or raise Failure, "no app #{BUNDLE_ID}"
    app_id = app["id"]
    versions = api.("get", "/v1/apps/#{app_id}/appStoreVersions?filter[platform]=#{platform}&filter[versionString]=#{version}", "the version")[1]["data"] || []
    return prepare(api, app_id, platform, version, build, whats_new, versions.first, out, only: only) if action == "prepare"
    return write_listing(api, app_id, platform, version, listing, whats_new, versions.first, out) if action == "listing"
    return write_listing(api, app_id, platform, version, listing, whats_new, versions.first, out, version_only: true) if action == "version-listing"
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
      subs = new_products(api, app_id, products)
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
      subs.each do |product, (kind, sid)|
        if kind == :subscription
          api.("post", "/v1/subscriptionSubmissions", "submitting #{product}",
               { data: { type: "subscriptionSubmissions", relationships: { subscription: { data: { type: "subscriptions", id: sid } } } } })
        else
          api.("post", "/v1/inAppPurchaseSubmissions", "submitting #{product}",
               { data: { type: "inAppPurchaseSubmissions", relationships: { inAppPurchaseV2: { data: { type: "inAppPurchases", id: sid } } } } })
        end
      end
      api.("patch", "/v1/reviewSubmissions/#{sub["id"]}", "submitting",
           { data: { type: "reviewSubmissions", id: sub["id"], attributes: { submitted: true } } })
      out.puts "#{label}: submitted for review"
      unless subs.empty?
        states = subscription_states(api, app_id).merge(in_app_purchase_states(api, app_id))
        subs.each_key { |product| out.puts "#{product}: #{states.dig(product, :state) || "unknown"}" }
        missed = subs.keys.reject { |product| IN_REVIEW.include?(states.dig(product, :state)) }
        raise Failure, "#{label} was submitted, but #{missed.join(", ")} #{missed.size == 1 ? "isn't" : "aren't"} in review (#{IN_REVIEW.join(" or ")}): look at them in App Store Connect" unless missed.empty?
      end
    end
    now = api.("get", "/v1/appStoreVersions/#{v["id"]}", "the state after")[1].dig("data", "attributes", "appStoreState")
    out.puts "#{label}: now #{now || "unknown"}"
  end

  # Where each listing field goes, and App Store Connect's limit for it.
  APP_INFO_FIELDS = { "name" => ["name", 30], "subtitle" => ["subtitle", 30] }.freeze
  # App Store Connect's listing locales: a folder named anything else is refused.
  LOCALES = %w[ar-SA ca cs da de-DE el en-AU en-CA en-GB en-US es-ES es-MX fi fr-CA fr-FR he hi hr hu id it ja ko ms nl-NL no
               pl pt-BR pt-PT ro ru sk sv th tr uk vi zh-Hans zh-Hant].freeze
  # Keywords are limited in UTF-8 bytes, as App Store Connect counts them; the other fields in characters.
  BYTE_LIMITED = %w[keywords].freeze
  VERSION_FIELDS = { "description" => ["description", 4000], "keywords" => ["keywords", 100],
                     "promotional_text" => ["promotionalText", 170], "whats_new" => ["whatsNew", 4000] }.freeze

  # Writes each locale's listing to the app info's and the version's localizations, then reads every field back.
  # `listing` is {locale => {field file name => text}}; `whats_new` is {locale => text}, folded in as `whats_new`.
  def write_listing(api, app_id, platform, version, listing, whats_new, existing, out, version_only: false)
    label = "#{PLATFORMS[platform]} #{version}"
    fields = listing.to_h { |l, f| [l, f.dup] }
    whats_new.each { |l, t| (fields[l] ||= {})["whats_new"] = t }
    raise Failure, "no listing for #{version}: nothing was written" if fields.empty?
    problems = fields.flat_map do |locale, f|
      next ["#{locale} isn't an App Store Connect locale"] unless LOCALES.include?(locale)
      f.map do |name, text|
        field = APP_INFO_FIELDS[name] || VERSION_FIELDS[name]
        size, unit = BYTE_LIMITED.include?(name) ? [text.strip.bytesize, "bytes"] : [text.strip.length, "characters"]
        if field.nil? then "#{locale}/#{name} isn't a listing field"
        elsif text.strip.empty? then "#{locale}/#{name} is empty"
        elsif size > field[1] then "#{locale}/#{name} is #{size} #{unit}, over #{field[1]}"
        end
      end.compact
    end
    raise Failure, "#{problems.join("; ")}: nothing was written" unless problems.empty?
    raise Failure, "no #{label} in App Store Connect: nothing was written" unless existing
    state = existing.dig("attributes", "appStoreState").to_s
    raise Failure, "#{label} is #{state}, not PREPARE_FOR_SUBMISSION: nothing was written" unless SUBMITTABLE.include?(state)
    vid = existing["id"]
    infos = api.("get", "/v1/apps/#{app_id}/appInfos", "the app info")[1]["data"] || []
    info_state = ->(i) { i.dig("attributes", "state") || i.dig("attributes", "appStoreState") }
    info = infos.find { |i| %w[PREPARE_FOR_SUBMISSION DEVELOPER_REJECTED REJECTED].include?(info_state.(i)) }
    held = []
    if version_only
      # Name and subtitle stay as they are; a locale the app has no name in yet takes no version text either.
      named = infos.flat_map do |i|
        (api.("get", "/v1/appInfos/#{i["id"]}/appInfoLocalizations?limit=50", "the app's languages")[1]["data"] || []).map { |l| l.dig("attributes", "locale") }
      end.uniq
      fields.each_key do |locale|
        gone = fields[locale].keys.select { |name| APP_INFO_FIELDS.key?(name) }
        gone.each { |name| fields[locale].delete(name) }
        held << "#{locale}/#{gone.sort.join("+")}" unless gone.empty?
      end
      fields.keys.reject { |l| named.include?(l) }.each { |l| held << "#{l} (not named in the app yet)"; fields.delete(l) }
      fields.reject! { |_, f| f.empty? }
      raise Failure, "nothing to write in a locale the app is named in: nothing was written" if fields.empty?
    elsif info.nil?
      states = infos.map { |i| info_state.(i) || "unknown" }
      raise Failure, "no editable app info (name, subtitle): the app's are #{states.empty? ? "none" : states.join(", ")}; nothing was written"
    end

    paths = { info: info && "/v1/appInfos/#{info["id"]}/appInfoLocalizations?limit=50",
              version: "/v1/appStoreVersions/#{vid}/appStoreVersionLocalizations?limit=50" }
    have = ->(kind) { (api.("get", paths[kind], "the #{kind} languages")[1]["data"] || []).to_h { |l| [l.dig("attributes", "locale"), l] } }
    kinds = [[:version, VERSION_FIELDS, "appStoreVersionLocalizations", { appStoreVersion: { data: { type: "appStoreVersions", id: vid } } }]]
    kinds.unshift([:info, APP_INFO_FIELDS, "appInfoLocalizations", { appInfo: { data: { type: "appInfos", id: info["id"] } } }]) unless version_only
    kinds.each do |kind, map, type, rel|
      now = have.(kind)
      fields.each do |locale, f|
        attrs = f.select { |name, _| map.key?(name) }.to_h { |name, text| [map[name][0].to_sym, text.strip] }
        next if attrs.empty?
        if (loc = now[locale])
          api.("patch", "/v1/#{type}/#{loc["id"]}", "#{locale} #{kind}", { data: { type: type, id: loc["id"], attributes: attrs } })
        else
          api.("post", "/v1/#{type}", "#{locale} #{kind} (new)", { data: { type: type, attributes: attrs.merge(locale: locale), relationships: rel } })
        end
      end
      back = have.(kind)
      wrong = fields.flat_map do |locale, f|
        f.select { |name, _| map.key?(name) }.reject { |name, text| back.dig(locale, "attributes", map[name][0]).to_s.strip == text.strip }
         .map { |name, _| "#{locale}/#{name}" }
      end
      raise Failure, "#{wrong.join(", ")} read back differently" unless wrong.empty?
    end
    fields.keys.sort.each { |l| out.puts "#{label} #{l}: #{fields[l].keys.sort.map { |n| "#{n} #{fields[l][n].strip.length}" }.join(", ")}" }
    held.each { |h| out.puts "#{label} held: #{h}" }
    out.puts "#{label}: #{version_only ? "version texts" : "listing"} written for #{fields.size} locale(s), read back; nothing submitted"
  end

  # The app's subscriptions by product id: {product => {id:, state:}}.
  # It fails closed: if App Store Connect says there are more groups, or more subscriptions in a group, than came back, a
  # ready one could be missed, so the run stops instead.
  def subscription_states(api, app_id)
    groups = api.("get", "/v1/apps/#{app_id}/subscriptionGroups?include=subscriptions&limit=50&limit[subscriptions]=50", "the subscriptions")[1]
    raise Failure, "more subscription groups than one page: nothing was submitted" if groups.dig("links", "next")
    included = (groups["included"] || []).select { |i| i["type"] == "subscriptions" }
    (groups["data"] || []).each do |g|
      rel = g.dig("relationships", "subscriptions") || {}
      total = rel.dig("meta", "paging", "total")
      listed = (rel["data"] || []).size
      raise Failure, "a subscription group lists more subscriptions than came back: nothing was submitted" if rel.dig("links", "next") || (total && total > listed)
    end
    included.to_h { |i| [i.dig("attributes", "productId"), { id: i["id"], state: i.dig("attributes", "state") }] }
  end

  # The products named, each {product => [:subscription or :in_app_purchase, id]}: every one READY_TO_SUBMIT, and no
  # subscription or in-app purchase READY_TO_SUBMIT left unnamed. Fails closed, writing nothing.
  def new_products(api, app_id, products)
    subscriptions = subscription_states(api, app_id)
    consumables = in_app_purchase_states(api, app_id)
    states = subscriptions.transform_values { |v| v.merge(kind: :subscription) }
                          .merge(consumables.transform_values { |v| v.merge(kind: :in_app_purchase) })
    unknown = products.reject { |p| states.key?(p) }
    raise Failure, "no subscription or in-app purchase #{unknown.join(", ")}: nothing was submitted" unless unknown.empty?
    not_ready = products.reject { |p| states[p][:state] == "READY_TO_SUBMIT" }
    raise Failure, "#{not_ready.map { |p| "#{p} is #{states[p][:state]}" }.join(", ")}, not READY_TO_SUBMIT: nothing was submitted" unless not_ready.empty?
    unnamed = states.select { |p, v| v[:state] == "READY_TO_SUBMIT" && !products.include?(p) }.keys
    raise Failure, "#{unnamed.join(", ")} #{unnamed.size == 1 ? "is" : "are"} ready to submit but not named: name it or nothing goes (nothing was submitted)" unless unnamed.empty?
    products.to_h { |p| [p, [states[p][:kind], states[p][:id]]] }
  end

  # The app's in-app purchases of every type (the credit packs are consumables) by product id: {product => {id:, state:}}.
  # It fails closed:
  # more than one page means some weren't read, and then nothing is submitted.
  def in_app_purchase_states(api, app_id)
    page = api.("get", "/v1/apps/#{app_id}/inAppPurchasesV2?limit=200", "the in-app purchases")[1]
    raise Failure, "more in-app purchases than one page: nothing was submitted" if page.dig("links", "next")
    (page["data"] || []).to_h { |i| [i.dig("attributes", "productId"), { id: i["id"], state: i.dig("attributes", "state") }] }
  end

  # Makes or takes the version, attaches the build, sets What's New, and reads all three back. Prints no id.
  def prepare(api, app_id, platform, version, build, whats_new, existing, out, only: [])
    label = "#{PLATFORMS[platform]} #{version}"
    raise Failure, "the build is its number, like 4792" unless build.to_s.match?(/\A\d{1,9}\z/)
    raise Failure, "no What's New for #{version}: nothing was prepared" if whats_new.empty?
    unless only.empty?
      # The locales named, each with its What's New file; the other files are said, never set.
      no_file = only - whats_new.keys
      raise Failure, "no What's New file for #{no_file.sort.join(", ")}: nothing was prepared" unless no_file.empty?
      left = whats_new.keys - only
      whats_new = whats_new.slice(*only)
      out.puts "#{label}: What's New left unset in #{left.sort.join(", ")} (not named)" unless left.empty?
    end
    if existing
      state = existing.dig("attributes", "appStoreState").to_s
      raise Failure, "#{label} is #{state}, not PREPARE_FOR_SUBMISSION: nothing was changed" unless SUBMITTABLE.include?(state)
      vid = existing["id"]
      api.("patch", "/v1/appStoreVersions/#{vid}", "setting manual release",
           { data: { type: "appStoreVersions", id: vid, attributes: { releaseType: "MANUAL" } } })
    else
      vid = api.("post", "/v1/appStoreVersions", "making the version",
                 { data: { type: "appStoreVersions", attributes: { platform: platform, versionString: version, releaseType: "MANUAL" },
                           relationships: { app: { data: { type: "apps", id: app_id } } } } })[1].dig("data", "id")
    end
    found = api.("get", "/v1/builds?filter[app]=#{app_id}&filter[version]=#{build}&filter[preReleaseVersion.version]=#{version}" \
                 "&filter[preReleaseVersion.platform]=#{platform}", "the build")[1]["data"] || []
    b = found.first or raise Failure, "no build #{build} of #{label} in TestFlight: no build attached"
    processing = b.dig("attributes", "processingState")
    raise Failure, "build #{build} is #{processing}, not VALID: no build attached" unless processing == "VALID"
    api.("patch", "/v1/appStoreVersions/#{vid}/relationships/build", "attaching the build", { data: { type: "builds", id: b["id"] } })

    locs = (api.("get", "/v1/appStoreVersions/#{vid}/appStoreVersionLocalizations?limit=50", "the version's languages")[1]["data"] || [])
             .to_h { |l| [l.dig("attributes", "locale"), l["id"]] }
    missing = whats_new.keys - locs.keys
    raise Failure, "#{label} has no #{missing.sort.join(", ")} localization: no What's New was set" unless missing.empty?
    whats_new.each do |locale, text|
      api.("patch", "/v1/appStoreVersionLocalizations/#{locs[locale]}", "What's New (#{locale})",
           { data: { type: "appStoreVersionLocalizations", id: locs[locale], attributes: { whatsNew: text } } })
    end

    back = api.("get", "/v1/appStoreVersions/#{vid}", "the version after")[1].dig("data", "attributes") || {}
    raise Failure, "#{label}'s release type reads #{back["releaseType"].inspect}, not MANUAL" unless back["releaseType"] == "MANUAL"
    attached = api.("get", "/v1/appStoreVersions/#{vid}/build", "the build after", nil, [404])[1].dig("data", "attributes", "version")
    raise Failure, "#{label}'s build reads #{attached.inspect}, not #{build}" unless attached.to_s == build.to_s
    now = (api.("get", "/v1/appStoreVersions/#{vid}/appStoreVersionLocalizations?limit=50", "What's New after")[1]["data"] || [])
            .to_h { |l| [l.dig("attributes", "locale"), l.dig("attributes", "whatsNew").to_s] }
    wrong = whats_new.keys.reject { |l| now[l].to_s.strip == whats_new[l].strip }
    raise Failure, "What's New reads differently in #{wrong.sort.join(", ")}" unless wrong.empty?
    out.puts "#{label} (build #{build}): prepared, release type MANUAL, What's New in #{whats_new.keys.sort.join(", ")}"
    out.puts "#{label}: now #{back["appStoreState"] || "unknown"}"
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
    action, platform, version, confirm, build, folder, product_list, listing_folder, news_folder, locale_list = ARGV
    products = product_list.to_s.split(",").map(&:strip).reject(&:empty?)
    raise AscRelease::Failure, "a product id reads like bot.tafs.soloplus.monthly" unless products.all? { |p| p.match?(/\A[a-z0-9][a-z0-9.]{0,99}\z/) }
    whats_new = {}
    if action == "prepare"
      raise AscRelease::Failure, "no What's New folder" unless folder && File.directory?(folder)
      Dir.glob(File.join(folder, "*.txt")).sort.each do |f|
        locale = File.basename(f, ".txt")
        raise AscRelease::Failure, "a What's New file isn't named by its locale" unless locale.match?(/\A[a-z]{2,3}(-[A-Za-z]{2,4})?\z/)
        whats_new[locale] = File.read(f, encoding: "UTF-8").strip
      end
    end
    listing = {}
    if %w[listing version-listing].include?(action)
      raise AscRelease::Failure, "no listing folder" unless listing_folder && File.directory?(listing_folder)
      only = locale_list.to_s.split(",").map(&:strip).reject(&:empty?)
      bad = only.reject { |l| AscRelease::LOCALES.include?(l) && File.directory?(File.join(listing_folder, l)) }
      raise AscRelease::Failure, "#{bad.join(", ")}: not a listing locale with a folder" unless bad.empty?
      Dir.glob(File.join(listing_folder, "*")).select { |d| File.directory?(d) }.sort.each do |dir|
        locale = File.basename(dir)
        next unless only.empty? || only.include?(locale)
        raise AscRelease::Failure, "#{locale} isn't an App Store Connect locale" unless AscRelease::LOCALES.include?(locale)
        listing[locale] = Dir.glob(File.join(dir, "*.txt")).sort.to_h { |f| [File.basename(f, ".txt"), File.read(f, encoding: "UTF-8")] }
      end
      if news_folder && File.directory?(news_folder)
        Dir.glob(File.join(news_folder, "*.txt")).sort.each do |f|
          locale = File.basename(f, ".txt")
          whats_new[locale] = File.read(f, encoding: "UTF-8").strip if only.empty? || only.include?(locale)
        end
      end
    end
    only = action == "prepare" ? locale_list.to_s.split(",").map(&:strip).reject(&:empty?) : []
    AscRelease.run(api, action, platform, version, confirm, build: build, whats_new: whats_new, products: products, listing: listing, only: only)
  rescue AscRelease::Failure => e
    abort e.message
  rescue StandardError => e
    # Only the kind of error: a message (a bad answer's body, a path) could carry an id into the public log.
    abort "App Store Connect: #{e.class}"
  end
end
