# A version's state at the App Store, by the names asc-status.rb and asc-release.rb know, from whichever of Apple's two
# fields the answer carries. appStoreState is deprecated since App Store Connect API 3.7, and appVersionState takes its
# place with the same names but two. The older one is read first while Apple still sends it: it alone says that a
# version was removed from sale, where the newer says READY_FOR_DISTRIBUTION of it as of one on sale.
module AscState
  RENAMED = { "READY_FOR_DISTRIBUTION" => "READY_FOR_SALE", "PROCESSING_FOR_DISTRIBUTION" => "PROCESSING_FOR_APP_STORE" }.freeze

  module_function

  # attributes: a version's, as Apple answers them. "" where they carry neither field.
  def of(attributes)
    a = attributes || {}
    older, newer = a["appStoreState"].to_s, a["appVersionState"].to_s
    older.empty? ? RENAMED.fetch(newer, newer) : older
  end
end
