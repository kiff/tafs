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
#   ruby asc-release.rb screenshots IOS|MAC_OS <version> <confirm> - <screenshots folder> - - - <locales> [<devices>]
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
#          then reads all three back. It writes no new localization: a locale with a What's New file that the version has no
#          localization for is left unset and named in the log (adding a language to the listing is `listing`, a step of its
#          own); a version with none of the files' locales stops it before any What's New is set.
# submit   new products go in with the version, subscriptions and in-app purchases (the credit packs) alike: each product id
#          named must have its latest version PREPARE_FOR_SUBMISSION (Apple's version model: the product's own state field
#          is the deprecated one and neither passes nor fails it), with what review needs: a localization with a name and a
#          description on that version, a review screenshot COMPLETE, a price, availability in a territory, and for a subscription its
#          group's localizations. Any read that fails, or a product with any other version state ready but not named, stops
#          the run before anything is written (a version never goes without a product it sells). Each named product's
#          version goes in as a review submission item with the app version, in the one submission.
#          The version must be PREPARE_FOR_SUBMISSION with a build; it sets releaseType MANUAL,
#          reads it back (and stops unless it's MANUAL), then submits the version for review (in a new submission, or an open one holding nothing else) and reads the state back.
#          It fails unless every named product's version reads back WAITING_FOR_REVIEW or IN_REVIEW. If a run stopped after
#          adding items and before submitting, a re-run naming the same products takes the open submission as it is (its
#          versions read READY_FOR_REVIEW) and adds only what's missing.
# screenshots  replaces the version's screenshots, for each locale named, from <folder>/<locale>/<device>/NN.png in file
#          order: iphone (APP_IPHONE_67, 6.9") and ipad (APP_IPAD_PRO_3GEN_129, 13") for IOS, mac (APP_DESKTOP) for MAC_OS.
#          Only the platform's own device folders are read; another platform's beside them are left alone. With devices
#          named (iphone,ipad), only those are replaced, and each must have its folder in every locale.
#          The version must be PREPARE_FOR_SUBMISSION. Every file's PNG size is checked against its display type, at most
#          ten a set, and every locale named must be on the version and have a folder: anything wrong stops it before any
#          write. Then, set by set, the old screenshots are deleted, each file is reserved, uploaded and committed with its
#          MD5, and the set is put in file order. Once every set is uploaded, they're read back together: each one's
#          count, every screenshot COMPLETE, in file order. It writes nothing else.
#
# The steps are in AscRelease.run, which takes the API as a function, so test_asc_release.rb runs them against canned
# answers.
require "openssl"
require "json"
require "base64"
require "net/http"
require "uri"
require_relative "asc_state"

module AscRelease
  BUNDLE_ID = "bot.tafs.app"
  PLATFORMS = { "IOS" => "iPhone and iPad", "MAC_OS" => "macOS" }.freeze
  # A subscription submitted with the version is in one of these once it went in.
  IN_REVIEW = %w[WAITING_FOR_REVIEW IN_REVIEW].freeze
  RELEASABLE = %w[PENDING_DEVELOPER_RELEASE].freeze
  # A version that can be changed and sent to review: new, or taken back out of review by its developer (`withdraw`).
  SUBMITTABLE = %w[PREPARE_FOR_SUBMISSION DEVELOPER_REJECTED].freeze
  # How many times `withdraw` reads the version back while App Store Connect cancels its review (waiting between reads).
  WITHDRAW_READS = 12
  # A screenshot folder per device, its display type and the PNG sizes App Store Connect takes for it (portrait and
  # landscape), by platform.
  SHOT_TYPES = {
    "IOS" => {
      "iphone" => ["APP_IPHONE_67", [[1290, 2796], [1320, 2868]]],
      "ipad" => ["APP_IPAD_PRO_3GEN_129", [[2048, 2732], [2064, 2752]]],
    },
    "MAC_OS" => { "mac" => ["APP_DESKTOP", [[1280, 800], [1440, 900], [2560, 1600], [2880, 1800]]] },
  }.freeze
  SHOTS_MOST = 10

  class Failure < StandardError; end

  module_function

  # api.(method, path, label, body = nil, ok = []) → [status, data]. `label` names the step in words, because a failure is
  # printed to a public log and a path holds ids.
  def run(api, action, platform, version, confirm, build: nil, whats_new: {}, products: [], listing: {}, shots: {}, put: nil,
          wait: ->(_) {}, out: $stdout, rename_to: nil)
    raise Failure, "the action is release, submit, prepare, listing, version-listing, screenshots or withdraw" unless %w[release submit prepare listing version-listing screenshots withdraw].include?(action)
    raise Failure, "the platform is IOS or MAC_OS" unless PLATFORMS.key?(platform)
    raise Failure, "the version reads like 1.0.1" unless version.to_s.match?(/\A\d+(\.\d+){1,2}\z/)
    raise Failure, "the confirmation doesn't match the version: nothing was done" unless confirm.to_s == version.to_s

    app = api.("get", "/v1/apps?filter[bundleId]=#{BUNDLE_ID}", "the app")[1]["data"]&.first or raise Failure, "no app #{BUNDLE_ID}"
    app_id = app["id"]
    versions = api.("get", "/v1/apps/#{app_id}/appStoreVersions?filter[platform]=#{platform}&filter[versionString]=#{version}", "the version")[1]["data"] || []
    return prepare(api, app_id, platform, version, build, whats_new, versions.first, out) if action == "prepare"
    return withdraw(api, app_id, platform, version, rename_to, versions.first, wait, out) if action == "withdraw"
    return screenshots(api, put, wait, platform, version, shots, versions.first, out) if action == "screenshots"
    return write_listing(api, app_id, platform, version, listing, whats_new, versions.first, out) if action == "listing"
    return write_listing(api, app_id, platform, version, listing, whats_new, versions.first, out, version_only: true) if action == "version-listing"
    v = versions.first or raise Failure, "no #{PLATFORMS[platform]} version #{version} in App Store Connect"
    state = AscState.of(v["attributes"])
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
      gaps = preflight_submit(api, app_id, platform, version, v["id"], build)
      raise Failure, "#{label} would be refused, preflight: #{gaps.join("; ")}: nothing was submitted" unless gaps.empty?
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
      held = nil
      if sub
        # App Store Connect sends an item's target only for what include names (all three are in its list for this call).
        items = api.("get", "/v1/reviewSubmissions/#{sub["id"]}/items?include=#{ITEM_TARGETS.join(",")}", "the open submission's items")[1]["data"] || []
        # This version, or a named product's version a run before this one added: anything else stops it.
        ours = [v["id"]] + subs.values.map { |p| p[:version] }
        others = items.reject { |i| ours.include?(item_target(i)) }
        raise Failure, "an open #{PLATFORMS[platform]} submission already holds #{others.size} other item(s): nothing was submitted" unless others.empty?
        held = items.map { |i| item_target(i) }
        has_this = held.include?(v["id"])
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
      # Each named product goes in as its version, in this one submission (Apple's version model: the deprecated
      # inAppPurchaseSubmissions and subscriptionSubmissions are never called).
      subs.each do |product, p|
        next if held&.include?(p[:version])
        rel, type = VERSION_ITEM.fetch(p[:kind])
        api.("post", "/v1/reviewSubmissionItems", "adding #{product}",
             { data: { type: "reviewSubmissionItems", relationships: { reviewSubmission: { data: { type: "reviewSubmissions", id: sub["id"] } },
                                                                      rel.to_sym => { data: { type: type, id: p[:version] } } } } })
      end
      api.("patch", "/v1/reviewSubmissions/#{sub["id"]}", "submitting",
           { data: { type: "reviewSubmissions", id: sub["id"], attributes: { submitted: true } } })
      out.puts "#{label}: submitted for review"
      unless subs.empty?
        states = subs.to_h { |product, p| [product, latest_version(api, p[:kind], p[:id], product)[:state]] }
        states.each { |product, st| out.puts "#{product}: #{st || "unknown"}" }
        missed = states.reject { |_, st| IN_REVIEW.include?(st) }.keys
        raise Failure, "#{label} was submitted, but #{missed.join(", ")} #{missed.size == 1 ? "isn't" : "aren't"} in review (#{IN_REVIEW.join(" or ")}): look at them in App Store Connect" unless missed.empty?
      end
    end
    now = AscState.of(api.("get", "/v1/appStoreVersions/#{v["id"]}", "the state after")[1].dig("data", "attributes"))
    out.puts "#{label}: now #{now.empty? ? "unknown" : now}"
  end

  # The language whose support and privacy policy URLs every other language takes.
  URL_SOURCE = "en-US"

  # The device sets a version's primary language must hold before review, by platform.
  REQUIRED_SHOTS = { "IOS" => %w[APP_IPHONE_67 APP_IPAD_PRO_3GEN_129], "MAC_OS" => %w[APP_DESKTOP] }.freeze
  # The age rating questions every app answers (the declaration's long-standing ones): a nil one is unanswered.
  AGE_RATING_ANSWERS = %w[alcoholTobaccoOrDrugUseOrReferences contests gambling gamblingSimulated horrorOrFearThemes
                          matureOrSuggestiveThemes medicalOrTreatmentInformation profanityOrCrudeHumor
                          sexualContentGraphicAndNudity sexualContentOrNudity unrestrictedWebAccess violenceCartoonOrFantasy
                          violenceRealistic violenceRealisticProlongedGraphicOrSadistic].freeze

  # What App Review would refuse the version for, read before any write and named all at once, so the run stops with
  # the whole list instead of one refusal at a time from Apple. Read only. Each entry names the field and the languages
  # or the item that lack it:
  # - every version localization: a description, keywords and a support URL, and What's New on any version after 1.0;
  # - every localization of the app info going out with this version (editable, else the live one): a name and a privacy
  #   policy URL;
  # - the primary language's screenshots: a set of at least one, all COMPLETE, for each device the platform needs;
  # - the age rating: every long-standing question answered;
  # - App Review's details: a contact's name, email and phone, and a demo account's name and password when one is needed;
  # - the attached build: export compliance answered (usesNonExemptEncryption).
  # The new products' versions are checked apart, with what's named (new_products).
  def preflight_submit(api, app_id, platform, version, vid, build)
    gaps = []
    blank = ->(v) { v.nil? || (v.is_a?(String) && v.strip.empty?) }
    lacking = lambda do |locs, attr|
      locs.select { |l| blank.(l.dig("attributes", attr)) }.map { |l| l.dig("attributes", "locale") }.sort
    end
    say = ->(what, locales) { gaps << "no #{what} in #{locales.join(", ")}" unless locales.empty? }

    vers = api.("get", "/v1/appStoreVersions/#{vid}/appStoreVersionLocalizations?limit=50", "the version's languages")[1]["data"] || []
    gaps << "no version localization" if vers.empty?
    say.("description", lacking.(vers, "description"))
    say.("keywords", lacking.(vers, "keywords"))
    say.("support URL", lacking.(vers, "supportUrl"))
    say.("What's New", lacking.(vers, "whatsNew")) unless version.to_s.match?(/\A1(\.0)*\z/)

    infos = api.("get", "/v1/apps/#{app_id}/appInfos", "the app info")[1]["data"] || []
    state = ->(i) { i.dig("attributes", "state") || i.dig("attributes", "appStoreState") }
    info = infos.find { |i| %w[PREPARE_FOR_SUBMISSION DEVELOPER_REJECTED REJECTED].include?(state.(i)) } || infos.first
    if info
      locs = api.("get", "/v1/appInfos/#{info["id"]}/appInfoLocalizations?limit=50", "the app's languages")[1]["data"] || []
      say.("name", lacking.(locs, "name"))
      say.("privacy policy URL", lacking.(locs, "privacyPolicyUrl"))
      rating = api.("get", "/v1/appInfos/#{info["id"]}/ageRatingDeclaration", "the age rating", nil, [404])[1]["data"]
      if rating.is_a?(Hash)
        open_q = AGE_RATING_ANSWERS.select { |q| rating.dig("attributes", q).nil? }
        gaps << "the age rating unanswered: #{open_q.join(", ")}" unless open_q.empty?
      else
        gaps << "no age rating"
      end
    else
      gaps << "no app info"
    end

    primary = vers.find { |l| l.dig("attributes", "locale") == URL_SOURCE } || vers.first
    if primary
      sets = api.("get", "/v1/appStoreVersionLocalizations/#{primary["id"]}/appScreenshotSets?include=appScreenshots&limit=50&limit[appScreenshots]=50", "the screenshots")[1]
      shots = (sets["included"] || []).select { |x| x["type"] == "appScreenshots" }.to_h { |x| [x["id"], x] }
      by_type = (sets["data"] || []).to_h do |set|
        ids = (set.dig("relationships", "appScreenshots", "data") || []).map { |r| r["id"] }
        [set.dig("attributes", "screenshotDisplayType"), ids.map { |i| shots[i] }]
      end
      REQUIRED_SHOTS.fetch(platform).each do |type|
        list = by_type[type] || []
        if list.empty? then gaps << "no #{type} screenshots in #{primary.dig("attributes", "locale")}"
        elsif list.any? { |x| x.nil? || x.dig("attributes", "assetDeliveryState", "state") != "COMPLETE" }
          gaps << "#{type} screenshots not all COMPLETE in #{primary.dig("attributes", "locale")}"
        end
      end
    end

    review = api.("get", "/v1/appStoreVersions/#{vid}/appStoreReviewDetail", "App Review's details", nil, [404])[1]["data"]
    if review.is_a?(Hash)
      a = review["attributes"] || {}
      who = %w[contactFirstName contactLastName contactEmail contactPhone].select { |k| blank.(a[k]) }
      gaps << "App Review's contact lacks #{who.join(", ")}" unless who.empty?
      demo = %w[demoAccountName demoAccountPassword].select { |k| blank.(a[k]) }
      gaps << "App Review's demo account lacks #{demo.join(", ")}" if a["demoAccountRequired"] && !demo.empty?
    else
      gaps << "no App Review details"
    end

    gaps << "the build's export compliance unanswered" if build.dig("attributes", "usesNonExemptEncryption").nil?
    gaps
  end

  # Where each listing field goes, and App Store Connect's limit for it.
  APP_INFO_FIELDS = { "name" => ["name", 30], "subtitle" => ["subtitle", 30], "privacy_policy_url" => ["privacyPolicyUrl", 255] }.freeze
  # App Store Connect's listing locales: a folder named anything else is refused.
  LOCALES = %w[ar-SA ca cs da de-DE el en-AU en-CA en-GB en-US es-ES es-MX fi fr-CA fr-FR he hi hr hu id it ja ko ms nl-NL no
               pl pt-BR pt-PT ro ru sk sv th tr uk vi zh-Hans zh-Hant].freeze
  # Keywords are limited in UTF-8 bytes, as App Store Connect counts them; the other fields in characters.
  BYTE_LIMITED = %w[keywords].freeze
  VERSION_FIELDS = { "description" => ["description", 4000], "keywords" => ["keywords", 100],
                     "promotional_text" => ["promotionalText", 170], "whats_new" => ["whatsNew", 4000],
                     "support_url" => ["supportUrl", 255] }.freeze
  # Fields that are addresses: each must be https.
  URL_FIELDS = %w[privacy_policy_url support_url].freeze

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
        elsif URL_FIELDS.include?(name) && !text.strip.match?(%r{\Ahttps://\S+\z}) then "#{locale}/#{name} isn't an https address"
        end
      end.compact
    end
    raise Failure, "#{problems.join("; ")}: nothing was written" unless problems.empty?
    raise Failure, "no #{label} in App Store Connect: nothing was written" unless existing
    state = AscState.of(existing["attributes"])
    raise Failure, "#{label} is #{state}, not #{SUBMITTABLE.join(" or ")}: nothing was written" unless SUBMITTABLE.include?(state)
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
    # App Review needs a support URL on every version localization and a privacy policy URL on every app info
    # localization. Each language takes its own (support_url.txt, privacy_policy_url.txt) or else en-US's, read from App
    # Store Connect (or en-US's own file in this run): without an https one there, nothing is written.
    urls = { version: ["supportUrl", "support URL"] }
    urls[:info] = ["privacyPolicyUrl", "privacy policy URL"] unless version_only
    copied = urls.to_h do |kind, (attr, words)|
      file = { "supportUrl" => "support_url", "privacyPolicyUrl" => "privacy_policy_url" }[attr]
      value = (fields.dig(URL_SOURCE, file) || have.(kind).dig(URL_SOURCE, "attributes", attr)).to_s.strip
      raise Failure, "#{URL_SOURCE} has no #{words} (https) for the other languages to take: nothing was written" unless value.match?(%r{\Ahttps://\S+\z})
      [kind, [attr.to_sym, value]]
    end
    kinds = [[:version, VERSION_FIELDS, "appStoreVersionLocalizations", { appStoreVersion: { data: { type: "appStoreVersions", id: vid } } }]]
    kinds.unshift([:info, APP_INFO_FIELDS, "appInfoLocalizations", { appInfo: { data: { type: "appInfos", id: info["id"] } } }]) unless version_only
    kinds.each do |kind, map, type, rel|
      now = have.(kind)
      url_attr, url = copied[kind]
      # Every language the run writes, and every one App Store Connect already has: each takes en-US's URL.
      (fields.keys | now.keys).each do |locale|
        f = fields[locale] || {}
        attrs = f.select { |name, _| map.key?(name) }.to_h { |name, text| [map[name][0].to_sym, text.strip] }
        next if attrs.empty? && !now[locale]
        # A language's own URL file wins; else it takes en-US's.
        want = attrs[url_attr] || url if url_attr
        attrs[url_attr] = want if url_attr && !attrs.key?(url_attr) && now.dig(locale, "attributes", url_attr.to_s).to_s.strip != want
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
      if url_attr
        name = map.find { |_, v| v[0] == url_attr.to_s }[0]
        wrong += back.reject { |l, a| a.dig("attributes", url_attr.to_s).to_s.strip == (fields.dig(l, name) || url).strip }.keys.map { |l| "#{l}/#{url_attr}" }
      end
      raise Failure, "#{wrong.join(", ")} read back differently" unless wrong.empty?
    end
    fields.keys.sort.each { |l| out.puts "#{label} #{l}: #{fields[l].keys.sort.map { |n| "#{n} #{fields[l][n].strip.length}" }.join(", ")}" }
    held.each { |h| out.puts "#{label} held: #{h}" }
    out.puts "#{label}: #{version_only ? "version texts" : "listing"} written for #{fields.size} locale(s), read back; nothing submitted"
  end

  # A review submission item's relationship and type for a product's version, by kind (Apple's ReviewSubmissionItemCreateRequest).
  VERSION_ITEM = { subscription: ["subscriptionVersion", "subscriptionVersions"],
                   in_app_purchase: ["inAppPurchaseVersion", "inAppPurchaseVersions"] }.freeze
  # A version that holds a product's metadata and has never been to review: the state a new product is ready in.
  READY_VERSION = "PREPARE_FOR_SUBMISSION"
  # Also taken for a named product: its version already in the open submission, from a run that stopped before the submit
  # (the open submission may then hold nothing but this app version and the named products' versions).
  ADDED_VERSION = "READY_FOR_REVIEW"

  # What an open submission's item can point at that a run takes as its own.
  ITEM_TARGETS = %w[appStoreVersion inAppPurchaseVersion subscriptionVersion].freeze

  # The id an open submission's item points at: an app version or a product's version; nil for anything else, or an item
  # whose target didn't come back, which then counts as another item and stops the run.
  def item_target(item)
    rels = item["relationships"] || {}
    ITEM_TARGETS.each do |r|
      id = rels.dig(r, "data", "id")
      return id if id
    end
    nil
  end

  # The app's subscriptions by product id: {product => {id:, group:}}.
  # It fails closed: if App Store Connect says there are more groups, or more subscriptions in a group, than came back, a
  # ready one could be missed, so the run stops instead.
  def subscriptions(api, app_id)
    groups = api.("get", "/v1/apps/#{app_id}/subscriptionGroups?include=subscriptions&limit=50&limit[subscriptions]=50", "the subscriptions")[1]
    raise Failure, "more subscription groups than one page: nothing was submitted" if groups.dig("links", "next")
    included = (groups["included"] || []).select { |i| i["type"] == "subscriptions" }
    group_of = {}
    (groups["data"] || []).each do |g|
      rel = g.dig("relationships", "subscriptions") || {}
      total = rel.dig("meta", "paging", "total")
      listed = (rel["data"] || []).size
      raise Failure, "a subscription group lists more subscriptions than came back: nothing was submitted" if rel.dig("links", "next") || (total && total > listed)
      (rel["data"] || []).each { |s| group_of[s["id"]] = g["id"] }
    end
    included.to_h { |i| [i.dig("attributes", "productId"), { id: i["id"], group: group_of[i["id"]] }] }
  end

  # The app's in-app purchases of every type (the credit packs are consumables) by product id: {product => {id:}}. More
  # than one page means some weren't read, and then nothing is submitted.
  def in_app_purchases(api, app_id)
    page = api.("get", "/v1/apps/#{app_id}/inAppPurchasesV2?limit=200", "the in-app purchases")[1]
    raise Failure, "more in-app purchases than one page: nothing was submitted" if page.dig("links", "next")
    (page["data"] || []).to_h { |i| [i.dig("attributes", "productId"), { id: i["id"] }] }
  end

  # A product's latest version: {id:, state:}, the one with the highest version number. A product with no version, more
  # versions than one page, or a version number that doesn't read stops the run: it's never taken as ready.
  def latest_version(api, kind, id, product)
    path = kind == :subscription ? "/v1/subscriptions/#{id}/versions?limit=200" : "/v2/inAppPurchases/#{id}/versions?limit=200"
    page = api.("get", path, "#{product}'s versions")[1]
    raise Failure, "#{product} has more versions than one page: nothing was submitted" if page.dig("links", "next")
    versions = page["data"] || []
    raise Failure, "#{product} has no version: nothing was submitted" if versions.empty?
    numbered = versions.map do |ver|
      n = ver.dig("attributes", "version").to_s
      raise Failure, "#{product} has a version that doesn't read as a number: nothing was submitted" unless n.match?(/\A\d{1,6}\z/)
      [n.to_i, ver]
    end
    top = numbered.max_by(&:first)[1]
    { id: top["id"], state: top.dig("attributes", "state") }
  end

  # What a named product needs before it goes to review, read field by field; the names of what's missing, or none. Any
  # read that fails, or answers something unexpected, counts as missing.
  def missing_fields(api, kind, id, version_id, group, product)
    missing = []
    locs_path = kind == :subscription ? "/v1/subscriptionVersions/#{version_id}/localizations?limit=200" : "/v1/inAppPurchaseVersions/#{version_id}/localizations?limit=200"
    locs = api.("get", locs_path, "#{product}'s localizations")[1]
    rows = locs["data"] || []
    blank = ->(v) { v.to_s.strip.empty? }
    if locs.dig("links", "next") || rows.empty? || rows.any? { |l| blank.(l.dig("attributes", "name")) || blank.(l.dig("attributes", "description")) }
      missing << "a localization with a name and a description"
    end
    shot_path = kind == :subscription ? "/v1/subscriptions/#{id}/appStoreReviewScreenshot" : "/v2/inAppPurchases/#{id}/appStoreReviewScreenshot"
    shot = api.("get", shot_path, "#{product}'s review screenshot", nil, [404])[1]["data"]
    missing << "a review screenshot that's COMPLETE" unless shot.is_a?(Hash) && shot.dig("attributes", "assetDeliveryState", "state") == "COMPLETE"
    if kind == :subscription
      prices = api.("get", "/v1/subscriptions/#{id}/prices?limit=1", "#{product}'s prices")[1]["data"] || []
      missing << "a price" if prices.empty?
      avail = api.("get", "/v1/subscriptions/#{id}/subscriptionAvailability?include=availableTerritories&limit[availableTerritories]=1", "#{product}'s availability", nil, [404])[1]
      missing << "its availability in a territory" unless territories?(avail)
      if group
        names = api.("get", "/v1/subscriptionGroups/#{group}/subscriptionGroupLocalizations?limit=200", "#{product}'s group localizations")[1]["data"] || []
        missing << "a localization of its subscription group" if names.empty?
      else
        missing << "its subscription group"
      end
    else
      # A schedule counts only when it holds a price: one it sets by hand or one Apple works out from it.
      schedule = api.("get", "/v2/inAppPurchases/#{id}/iapPriceSchedule?include=manualPrices,automaticPrices&limit[manualPrices]=1&limit[automaticPrices]=1",
                      "#{product}'s price schedule", nil, [404])[1]
      priced = schedule["data"].is_a?(Hash) && (schedule["included"] || []).any? { |i| i["type"] == "inAppPurchasePrices" }
      missing << "a price schedule with a price" unless priced
      avail = api.("get", "/v2/inAppPurchases/#{id}/inAppPurchaseAvailability?include=availableTerritories&limit[availableTerritories]=1", "#{product}'s availability", nil, [404])[1]
      missing << "its availability in a territory" unless territories?(avail)
    end
    missing
  end

  # Whether an availability read names at least one territory: its object came back and it includes one.
  def territories?(answer)
    answer["data"].is_a?(Hash) && (answer["included"] || []).any? { |i| i["type"] == "territories" }
  end

  # The products named, each {product => {kind:, id:, version:}}. A product is ready when its latest version is
  # PREPARE_FOR_SUBMISSION and nothing it needs is missing (the product's own state field is Apple's older one and neither
  # passes nor fails it). Every named product must be ready, and no other product's latest version may be
  # PREPARE_FOR_SUBMISSION unnamed. Fails closed, writing nothing.
  def new_products(api, app_id, products)
    known = subscriptions(api, app_id).transform_values { |v| v.merge(kind: :subscription) }
                                      .merge(in_app_purchases(api, app_id).transform_values { |v| v.merge(kind: :in_app_purchase) })
    unknown = products.reject { |p| known.key?(p) }
    raise Failure, "no subscription or in-app purchase #{unknown.join(", ")}: nothing was submitted" unless unknown.empty?
    latest = known.to_h { |p, v| [p, latest_version(api, v[:kind], v[:id], p)] }
    not_ready = products.reject { |p| [READY_VERSION, ADDED_VERSION].include?(latest[p][:state]) }
    raise Failure, "#{not_ready.map { |p| "#{p}'s latest version is #{latest[p][:state]}" }.join(", ")}, not #{READY_VERSION}: nothing was submitted" unless not_ready.empty?
    unnamed = latest.select { |p, v| [READY_VERSION, ADDED_VERSION].include?(v[:state]) && !products.include?(p) }.keys
    raise Failure, "#{unnamed.join(", ")} #{unnamed.size == 1 ? "has" : "have"} a version ready to submit but #{unnamed.size == 1 ? "isn't" : "aren't"} named: name it or nothing goes (nothing was submitted)" unless unnamed.empty?
    gaps = products.to_h { |p| [p, missing_fields(api, known[p][:kind], known[p][:id], latest[p][:id], known[p][:group], p)] }.reject { |_, m| m.empty? }
    raise Failure, "#{gaps.map { |p, m| "#{p} lacks #{m.join(", ")}" }.join("; ")}: nothing was submitted" unless gaps.empty?
    products.to_h { |p| [p, { kind: known[p][:kind], id: known[p][:id], version: latest[p][:id] }] }
  end

  # Makes or takes the version, attaches the build, sets What's New, and reads all three back. Prints no id.
  # Takes a version out of App Review so a newer build goes in its place (App Store Connect keeps one open version per
  # platform), as removing it from review and renaming it does in the console. It stops before any write unless the version
  # is WAITING_FOR_REVIEW, the one submission waiting for review holds it alone, and `rename_to` is a later version that
  # doesn't exist yet. Then it cancels that submission, reads the version back until it's DEVELOPER_REJECTED, renames it,
  # and reads the name back. The build, What's New and the rest stay for `prepare`. The cancel can't be undone: the version
  # goes to the back of App Review's queue when it's submitted again.
  def withdraw(api, app_id, platform, version, rename_to, existing, wait, out)
    label = "#{PLATFORMS[platform]} #{version}"
    raise Failure, "withdraw needs the version it becomes, like 1.3.4: nothing was withdrawn" unless rename_to.to_s.match?(/\A\d+(\.\d+){1,2}\z/)
    raise Failure, "#{rename_to} doesn't come after #{version}: nothing was withdrawn" unless Gem::Version.new(rename_to) > Gem::Version.new(version)
    v = existing or raise Failure, "no #{label} in App Store Connect: nothing was withdrawn"
    state = AscState.of(v["attributes"])
    raise Failure, "#{label} is #{state}, not WAITING_FOR_REVIEW: nothing was withdrawn" unless state == "WAITING_FOR_REVIEW"
    taken = api.("get", "/v1/apps/#{app_id}/appStoreVersions?filter[platform]=#{platform}&filter[versionString]=#{rename_to}", "the new version")[1]["data"] || []
    raise Failure, "#{PLATFORMS[platform]} #{rename_to} already exists: nothing was withdrawn" unless taken.empty?
    open = api.("get", "/v1/reviewSubmissions?filter[app]=#{app_id}&filter[platform]=#{platform}&filter[state]=WAITING_FOR_REVIEW", "the submission in review")[1]["data"] || []
    raise Failure, "#{open.size} #{PLATFORMS[platform]} submissions wait for review, not one: nothing was withdrawn" unless open.size == 1
    sub = open.first
    items = api.("get", "/v1/reviewSubmissions/#{sub["id"]}/items?include=#{ITEM_TARGETS.join(",")}", "its items")[1]["data"] || []
    raise Failure, "the submission in review holds #{items.size} item(s), not #{label} alone: nothing was withdrawn" unless items.map { |i| item_target(i) } == [v["id"]]
    api.("patch", "/v1/reviewSubmissions/#{sub["id"]}", "withdrawing",
         { data: { type: "reviewSubmissions", id: sub["id"], attributes: { canceled: true } } })
    out.puts "#{label}: withdrawn from review"
    now = nil
    1.upto(WITHDRAW_READS) do |n|
      now = AscState.of(api.("get", "/v1/appStoreVersions/#{v["id"]}", "the state after")[1].dig("data", "attributes"))
      break if now == "DEVELOPER_REJECTED"
      wait.(n) if n < WITHDRAW_READS
    end
    raise Failure, "#{label} reads #{now.empty? ? "unknown" : now}, not DEVELOPER_REJECTED: not renamed (look at it in App Store Connect)" unless now == "DEVELOPER_REJECTED"
    api.("patch", "/v1/appStoreVersions/#{v["id"]}", "renaming",
         { data: { type: "appStoreVersions", id: v["id"], attributes: { versionString: rename_to } } })
    back = api.("get", "/v1/appStoreVersions/#{v["id"]}", "the name after")[1].dig("data", "attributes", "versionString")
    raise Failure, "#{label} reads #{back.inspect} after the rename, not #{rename_to}" unless back == rename_to
    out.puts "#{label}: now #{PLATFORMS[platform]} #{rename_to}, DEVELOPER_REJECTED, ready for prepare"
  end

  def prepare(api, app_id, platform, version, build, whats_new, existing, out)
    label = "#{PLATFORMS[platform]} #{version}"
    raise Failure, "the build is its number, like 4792" unless build.to_s.match?(/\A\d{1,9}\z/)
    raise Failure, "no What's New for #{version}: nothing was prepared" if whats_new.empty?
    if existing
      state = AscState.of(existing["attributes"])
      raise Failure, "#{label} is #{state}, not #{SUBMITTABLE.join(" or ")}: nothing was changed" unless SUBMITTABLE.include?(state)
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
    whats_new = whats_new.slice(*locs.keys)
    raise Failure, "#{label} has none of the What's New locales as a localization: no What's New was set" if whats_new.empty?
    out.puts "#{label}: What's New left unset in #{missing.sort.join(", ")} (no localization on the version; adding one is a listing write)" unless missing.empty?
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
    out.puts "#{label}: now #{AscState.of(back).empty? ? "unknown" : AscState.of(back)}"
  end

  # The screenshots a run sends, read from <folder>/<locale>/<device>/*.png: {locale => {device => [[name, bytes], …]}}, by
  # file name. Only the platform's own device folders are read, so a Mac run leaves iphone/ and ipad/ beside it alone.
  # With devices named, only those, and each must have its folder in every locale; empty, every one of the platform's
  # that's there. Nothing is sent from here.
  def load_shots(folder, platform, locale_list, device_list)
    raise Failure, "no screenshots folder" unless folder && File.directory?(folder)
    only = locale_list.to_s.split(",").map(&:strip).reject(&:empty?)
    raise Failure, "screenshots needs the locales, comma-separated (en-US,fr-FR)" if only.empty?
    own = SHOT_TYPES.fetch(platform) { raise Failure, "the platform is IOS or MAC_OS" }.keys
    named = device_list.to_s.split(",").map(&:strip).reject(&:empty?)
    stray = named - own
    raise Failure, "#{stray.join(", ")} isn't a #{PLATFORMS[platform]} device (#{own.join(", ")}): nothing was uploaded" unless stray.empty?
    only.to_h do |locale|
      raise Failure, "#{locale} isn't an App Store Connect locale" unless LOCALES.include?(locale)
      dir = File.join(folder, locale)
      raise Failure, "no #{locale} folder: nothing was uploaded" unless File.directory?(dir)
      devices = named.empty? ? own.select { |d| File.directory?(File.join(dir, d)) } : named
      [locale, devices.to_h do |d|
        raise Failure, "no #{locale}/#{d} folder: nothing was uploaded" unless File.directory?(File.join(dir, d))
        [d, Dir.glob(File.join(dir, d, "*.png")).sort.map { |f| [File.basename(f), File.binread(f)] }]
      end]
    end
  end

  # A PNG's width and height from its header, or nil when it isn't a PNG.
  def png_size(bytes)
    return nil unless bytes.bytesize >= 24 && bytes.byteslice(0, 8) == "\x89PNG\r\n\x1A\n".b && bytes.byteslice(12, 4) == "IHDR"
    bytes.byteslice(16, 8).unpack("NN")
  end

  # shots: {locale => {device folder => [[file name, bytes], …] in file order}}. put.(method, url, headers, bytes) sends one
  # upload operation's part to Apple's upload address; wait.(n) pauses before the n-th read-back. Checks every file first,
  # then replaces each set and reads it back. Prints locales, devices and counts: no id, URL or file content.
  def screenshots(api, put, wait, platform, version, shots, existing, out)
    label = "#{PLATFORMS[platform]} #{version}"
    types = SHOT_TYPES.fetch(platform)
    raise Failure, "no locale named: nothing was uploaded" if shots.empty?
    v = existing or raise Failure, "no #{label} in App Store Connect: nothing was uploaded"
    state = AscState.of(v["attributes"])
    raise Failure, "#{label} is #{state}, not #{SUBMITTABLE.join(" or ")}: nothing was uploaded" unless SUBMITTABLE.include?(state)
    shots.each do |locale, devices|
      raise Failure, "#{locale} has no screenshots for #{label}: nothing was uploaded" if devices.empty?
      devices.each do |device, files|
        type = types[device] or raise Failure, "#{locale}/#{device} isn't a #{label} device (#{types.keys.join(", ")}): nothing was uploaded"
        raise Failure, "#{locale}/#{device} has #{files.size} screenshots, not 1 to #{SHOTS_MOST}: nothing was uploaded" unless files.size.between?(1, SHOTS_MOST)
        files.each do |name, bytes|
          size = png_size(bytes) or raise Failure, "#{locale}/#{device}/#{name} isn't a PNG: nothing was uploaded"
          ok = type[1].any? { |w, h| size == [w, h] || size == [h, w] }
          raise Failure, "#{locale}/#{device}/#{name} is #{size.join("x")}, not a size #{type[0]} takes (#{type[1].map { |w, h| "#{w}x#{h}" }.join(", ")}): nothing was uploaded" unless ok
        end
      end
    end
    locs = (api.("get", "/v1/appStoreVersions/#{v["id"]}/appStoreVersionLocalizations?limit=50", "the version's languages")[1]["data"] || [])
             .to_h { |l| [l.dig("attributes", "locale"), l["id"]] }
    missing = shots.keys - locs.keys
    raise Failure, "#{label} has no #{missing.sort.join(", ")} localization: nothing was uploaded" unless missing.empty?

    uploaded = []
    shots.each do |locale, devices|
      sets = (api.("get", "/v1/appStoreVersionLocalizations/#{locs[locale]}/appScreenshotSets?limit=50", "#{locale}'s screenshot sets")[1]["data"] || [])
               .to_h { |s| [s.dig("attributes", "screenshotDisplayType"), s["id"]] }
      devices.each do |device, files|
        type = types[device][0]
        where = "#{locale} #{device}"
        sid = sets[type] || api.("post", "/v1/appScreenshotSets", "making #{where}'s set",
                                 { data: { type: "appScreenshotSets", attributes: { screenshotDisplayType: type },
                                           relationships: { appStoreVersionLocalization: { data: { type: "appStoreVersionLocalizations", id: locs[locale] } } } } })[1].dig("data", "id")
        old = api.("get", "/v1/appScreenshotSets/#{sid}/appScreenshots?limit=50", "#{where}'s screenshots")[1]["data"] || []
        old.each { |s| api.("delete", "/v1/appScreenshots/#{s["id"]}", "removing #{where}'s old screenshots") }
        ids = files.map do |name, bytes|
          made = api.("post", "/v1/appScreenshots", "reserving #{where}/#{name}",
                      { data: { type: "appScreenshots", attributes: { fileName: name, fileSize: bytes.bytesize },
                                relationships: { appScreenshotSet: { data: { type: "appScreenshotSets", id: sid } } } } })[1]["data"]
          (made.dig("attributes", "uploadOperations") || []).each do |op|
            headers = (op["requestHeaders"] || []).to_h { |h| [h["name"], h["value"]] }
            put.(op["method"], op["url"], headers, bytes.byteslice(op["offset"].to_i, op["length"].to_i))
          end
          api.("patch", "/v1/appScreenshots/#{made["id"]}", "committing #{where}/#{name}",
               { data: { type: "appScreenshots", id: made["id"], attributes: { uploaded: true, sourceFileChecksum: OpenSSL::Digest::MD5.hexdigest(bytes) } } })
          made["id"]
        end
        api.("patch", "/v1/appScreenshotSets/#{sid}/relationships/appScreenshots", "ordering #{where}",
             { data: ids.map { |i| { type: "appScreenshots", id: i } } })
        uploaded << [where, sid, ids]
      end
    end

    # Every set is uploaded before any is waited on, so a slow App Store Connect never leaves a set half replaced while
    # the job runs out of time: the sets are then read back together, until each is all COMPLETE, in file order.
    left = uploaded.dup
    1.upto(36) do |n|
      break if left.empty?
      wait.(n)
      left = left.reject do |where, sid, ids|
        back = api.("get", "/v1/appScreenshotSets/#{sid}/appScreenshots?limit=50", "#{where} after")[1]["data"] || []
        states = back.map { |s| s.dig("attributes", "assetDeliveryState", "state") }
        raise Failure, "#{where}: a screenshot reads FAILED in App Store Connect" if states.include?("FAILED")
        next false unless back.size == ids.size && states.all?("COMPLETE")
        raise Failure, "#{where} reads its screenshots in another order than the files'" unless back.map { |s| s["id"] } == ids
        out.puts "#{label} #{where}: #{ids.size} screenshots, COMPLETE"
        true
      end
    end
    return if left.empty?
    raise Failure, "#{left.map(&:first).join(", ")}: not all COMPLETE after the wait; the files are uploaded, so look at them in App Store Connect"
  end

  # Raises for a refusal whose status isn't in `ok`. The message names the step and Apple's error *codes* only: never the
  # path (it holds ids) or Apple's detail (it can echo an id, or the key's issuer).
  def check(status, data, label, ok = [])
    return if status < 400 || ok.include?(status)
    errors = (data["errors"] || []).select { |e| e.is_a?(Hash) }
    codes = errors.map { |e| e["code"] }.compact.map { |c| c.to_s[/\A[A-Z_.a-z0-9]{1,64}\z/] || "?" }.uniq
    # What Apple says it wants, from at most 3 errors: each one's detail and the field it points at, and the code and detail
    # of the reasons it lists under meta.associatedErrors (where a refused submission item names what's missing; never the
    # keys, which are paths with ids, and nothing else of meta, title or links). Each masked (masked_detail), each at most
    # 300 characters.
    said = errors.first(3).flat_map do |e|
      own = [e["detail"], e.dig("source", "pointer")].map { |x| x.is_a?(String) ? x : nil }.compact.reject(&:empty?).join(" at ")
      assoc = e.dig("meta", "associatedErrors")
      nested = (assoc.is_a?(Hash) ? assoc.values.flatten : []).select { |x| x.is_a?(Hash) }.first(3)
                 .map { |x| [x["code"], x["detail"]].select { |v| v.is_a?(String) }.join(": ") }
      [own, *nested]
    end.reject(&:empty?).map { |d| masked_detail(d) }.reject(&:empty?).uniq
    raise Failure, "App Store Connect answered #{status} at #{label}#{codes.empty? ? "" : " (#{codes.join(", ")})"}#{said.empty? ? "" : ": #{said.join("; ")}"}"
  end

  # Apple's words with anything that could be an id, a key, an address or an account taken out, as … (the log is public):
  # control and format characters (bidi overrides) and line breaks first, then in this order an email address, a URL, a
  # phone number (7 or more digits joined by spaces, ., -, ( or ), with a + or ( before), a run of 20 or more letters,
  # digits, _ and - that holds a digit (an id, a UUID, a token; a field's name like contentRightsDeclaration stays, so the
  # refusal says what's missing), a number of 6 or more digits (the app's id, a build's, a
  # product's), and 8 or more capitals and digits mixed (a key's id). Cut at 300 characters, never inside a masked part.
  def masked_detail(text)
    out = text.to_s.gsub(/[[:cntrl:]\p{Cf}]+/, " ").gsub(/\s+/, " ").strip
              .gsub(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/, "…")
              .gsub(%r{https?://\S+}i, "…")
              .gsub(/[+(]?\d[\d .()-]*\d/) { |run| run.count("0-9") >= 7 ? "…" : run }
              .gsub(/[A-Za-z0-9_-]{20,}/) { |run| run.match?(/\d/) ? "…" : run }
              .gsub(/\d{6,}/, "…")
              .gsub(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8,}\b/, "…")
    out.length > 300 ? out[0, 299] + "…" : out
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
  methods = { "get" => Net::HTTP::Get, "post" => Net::HTTP::Post, "patch" => Net::HTTP::Patch, "delete" => Net::HTTP::Delete }
  # One upload operation's part, to the address App Store Connect gave for it: no API token goes there.
  put = lambda do |method, url, headers, bytes|
    uri = URI(url)
    raise AscRelease::Failure, "an upload address isn't https" unless uri.scheme == "https"
    req = { "PUT" => Net::HTTP::Put, "POST" => Net::HTTP::Post }.fetch(method.to_s.upcase) { raise AscRelease::Failure, "an upload operation isn't PUT or POST" }.new(uri)
    headers.each { |k, val| req[k] = val }
    req.body = bytes
    res = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |h| h.request(req) }
    raise AscRelease::Failure, "an upload answered #{res.code}" unless res.code.to_i < 300
  end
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
    action, platform, version, confirm, build, folder, product_list, listing_folder, news_folder, locale_list, device_list, rename_to = ARGV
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
    shots = action == "screenshots" ? AscRelease.load_shots(folder, platform, locale_list, device_list) : {}
    AscRelease.run(api, action, platform, version, confirm, build: build, whats_new: whats_new, products: products, listing: listing,
                   shots: shots, put: put, wait: ->(n) { sleep(n == 1 ? 5 : 10) }, rename_to: rename_to)
  rescue AscRelease::Failure => e
    abort e.message
  rescue StandardError => e
    # Only the kind of error: a message (a bad answer's body, a path) could carry an id into the public log.
    abort "App Store Connect: #{e.class}"
  end
end
