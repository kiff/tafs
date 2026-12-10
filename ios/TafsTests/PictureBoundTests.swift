import CoreGraphics
import ImageIO
@testable import Tafs
import XCTest

/// A picture is decoded only when its header declares at most 4096 wide, 8000 tall and 16,777,216 pixels (64 MB at 4
/// bytes), whatever the file weighs, as Android and Linux draw: planque's pictures are small files, and a small file can
/// declare a picture far too large to decode.
final class PictureBoundTests: XCTestCase {
    /// A real JPEG of this size, made here.
    private func jpeg(width: Int, height: Int) throws -> Data {
        let context = try XCTUnwrap(CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                              space: CGColorSpaceCreateDeviceRGB(),
                                              bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        context.setFillColor(CGColor(red: 0.2, green: 0.6, blue: 0.4, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        let out = NSMutableData()
        let destination = try XCTUnwrap(CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil))
        CGImageDestinationAddImage(destination, try XCTUnwrap(context.makeImage()), nil)
        XCTAssertTrue(CGImageDestinationFinalize(destination))
        return out as Data
    }

    /// The same bytes, with the frame header (SOF0 to SOF2) declaring another size: the small file a server could send.
    private func declaring(_ data: Data, width: Int, height: Int) throws -> Data {
        var bytes = [UInt8](data)
        var i = 2
        while i + 9 < bytes.count {
            guard bytes[i] == 0xFF else { i += 1; continue }
            if (0xC0...0xC2).contains(bytes[i + 1]) {
                bytes[i + 5] = UInt8(height >> 8); bytes[i + 6] = UInt8(height & 0xFF)
                bytes[i + 7] = UInt8(width >> 8); bytes[i + 8] = UInt8(width & 0xFF)
                return Data(bytes)
            }
            i += 2 + (Int(bytes[i + 2]) << 8 | Int(bytes[i + 3]))
        }
        throw XCTSkip("no frame header in the made JPEG")
    }

    func testAPictureOfItsDeclaredSizeIsReadAndDrawn() throws {
        let small = try jpeg(width: 4, height: 3)
        XCTAssertEqual(PictureBound.declaredSize(small)?.width, 4)
        XCTAssertEqual(PictureBound.declaredSize(small)?.height, 3)
        XCTAssertTrue(PictureBound.fits(small))
        XCTAssertNotNil(PictureBound.image(small))
    }

    func testTheBoundsAreAndroidsByTheHeaderNotTheFileSize() throws {
        let small = try jpeg(width: 4, height: 3)
        let atTheBound = try declaring(small, width: 4096, height: 4096)
        XCTAssertEqual(atTheBound.count, small.count, "the same small file")
        XCTAssertEqual(PictureBound.declaredSize(atTheBound)?.width, 4096, "the header is read without decoding")
        XCTAssertTrue(PictureBound.fits(atTheBound), "4096 by 4096 is exactly 16,777,216 pixels")
        XCTAssertFalse(PictureBound.fits(try declaring(small, width: 4097, height: 4096)), "one column over")
        XCTAssertFalse(PictureBound.fits(try declaring(small, width: 8192, height: 8192)))
        XCTAssertNil(PictureBound.image(try declaring(small, width: 8192, height: 8192)), "never handed to UIImage")
        XCTAssertFalse(PictureBound.fits(try declaring(small, width: 30000, height: 1)), "a side past 4096 wide, as Android")
        XCTAssertFalse(PictureBound.fits(try declaring(small, width: 4097, height: 10)), "one past the widest")
        XCTAssertTrue(PictureBound.fits(try declaring(small, width: 2000, height: 8000)), "the tallest, under the pixels")
        XCTAssertFalse(PictureBound.fits(try declaring(small, width: 10, height: 8001)), "one past the tallest")
        XCTAssertFalse(PictureBound.fits(try declaring(small, width: 4096, height: 8000)), "both sides in, too many pixels")
    }

    func testAHeaderTooLargeToReadOrNoHeaderIsNeverDrawn() throws {
        // ImageIO reads no properties for 65000 by 65000: no size is a refusal, not a guess.
        XCTAssertFalse(PictureBound.fits(try declaring(try jpeg(width: 4, height: 3), width: 65000, height: 65000)))
        XCTAssertFalse(PictureBound.fits(Data([0xFF, 0xD8, 0xFF, 0xE0]) + Data(repeating: 1, count: 60)), "JPEG magic, no frame")
        XCTAssertFalse(PictureBound.fits(Data()))
        XCTAssertNil(PictureBound.image(Data("<html>".utf8)))
    }

    func testBothPictureViewsDecodeThroughTheBound() throws {
        // The step picture (ChromeShotView) and the run watch (RunWatchView) are the two places planque's pictures are
        // drawn: neither hands bytes to UIImage(data:) directly.
        let views = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Tafs/Views")
        for name in ["ChromeShotView.swift", "RunWatchView.swift"] {
            let source = try String(contentsOf: views.appendingPathComponent(name), encoding: .utf8)
            XCTAssertTrue(source.contains("PictureBound.image("), name)
            XCTAssertFalse(source.contains("UIImage(data:"), name)
        }
    }
}
