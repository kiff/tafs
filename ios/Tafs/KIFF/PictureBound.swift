import Foundation
import ImageIO
import UIKit

/// A picture from planque, decoded only when its header declares a size the phone can hold. The pictures are small files
/// (120 KB for a step, 300 KB for a watch frame), but a small file can declare a picture far too large to decode, and
/// UIImage(data:) would try. The header is read without decoding. The bounds are Android's and Linux's (`shotFits`): a side
/// at most 4096 wide and 8000 tall, the sizes the extension and planque keep, and 64 MB at 4 bytes a pixel, Windows' cap.
enum PictureBound {
    /// 16,777,216 pixels: 64 MB once decoded at 4 bytes each.
    static let mostPixels = 16_777_216
    /// The widest and tallest picture drawn.
    static let widest = 4096
    static let tallest = 8000

    /// The width and height the header declares, or nil when ImageIO reads no header.
    static func declaredSize(_ data: Data) -> (width: Int, height: Int)? {
        let options = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, options), CGImageSourceGetCount(source) > 0,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, options) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int,
              width > 0, height > 0 else { return nil }
        return (width, height)
    }

    /// True when the header reads, and declares no side past `widest` or `tallest` and no more than `mostPixels`.
    static func fits(_ data: Data) -> Bool {
        guard let size = declaredSize(data), size.width <= widest, size.height <= tallest else { return false }
        let (pixels, overflow) = size.width.multipliedReportingOverflow(by: size.height)
        return !overflow && pixels <= mostPixels
    }

    /// The decoded picture, or nil when it doesn't fit or doesn't decode: nothing is drawn, as for a picture that fails.
    static func image(_ data: Data) -> UIImage? {
        fits(data) ? UIImage(data: data) : nil
    }
}
