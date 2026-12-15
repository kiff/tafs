import XCTest

/// The iPad's sidebar marks the open screen the same way on every row: the brand row ("tafs", Overview) takes the
/// grey fill of a selected row, never a clear row's outline, which reads as keyboard focus (the store shots' landscape).
final class SidebarSelectionTests: XCTestCase {
    func testTheBrandRowIsMarkedAsEveryOtherSelectedRow() throws {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views/HomeSplitView.swift")
        let source = try String(contentsOf: file, encoding: .utf8)
        let brand = "NavigationLink(value: HomeSelection.overview) { brand.modifier(drives(Words.App.name, .overview)) }\n"
        let at = try XCTUnwrap(source.range(of: brand), "the brand row")
        XCTAssertFalse(source[at.upperBound...].hasPrefix("                    .listRowBackground(Color.clear)"),
                       "no clear background: the selection's fill shows")
    }
}
