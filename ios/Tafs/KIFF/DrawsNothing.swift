import Foundation

/// Table B's words that show nothing, in one file the iPhone and iPad app and the Watch app both build. A consent's
/// no-blank-sheet guard (`VoiceConsentRead.drawable`, in VoiceCall.swift, which the Watch builds too) reads the same set
/// on the wrist as on the phone, never a weaker copy. KIFFMapping.swift extends this enum with the rest of the mapping.
enum KIFFMapping {
    /// A line from KIFF, a vendor or a taf as the approval and the record draw it: no direction
    /// character (U+202A–U+202E, U+2066–U+2069, U+200E, U+200F, U+061C, `DrawnScalar.isDirection`), so a payee name
    /// can't reorder how an amount or an IBAN beside it looks; any other control character becomes a space.
    static func visible(_ text: String) -> String {
        var kept = String.UnicodeScalarView()
        for scalar in text.unicodeScalars where !DrawnScalar.isDirection(scalar) {
            // A control, or a Unicode line or paragraph separator (U+2028, U+2029), is a space on one line (table B, B1g).
            kept.append(DrawnScalar.isControl(scalar) || scalar.value == 0x2028 || scalar.value == 0x2029 ? " " : scalar)
        }
        return String(kept)
    }

    /// Words that show nothing once drawn: blank, or only direction marks, controls, line separators and the characters
    /// that draw nothing (`DrawnScalar.hidden`, as `TafsCloud.Handling.hidden`: U+00AD, U+180E, U+200B–U+200D, U+2060–U+2064, U+FEFF, U+206A–U+206F,
    /// tags), and B2i's (`drawsNothingAlone`). They are no words (table B's B2 rows, B2g, B2i). One of those inside real
    /// words is drawn as sent (B1h).
    static func showsNothing(_ text: String) -> Bool {
        visible(text).unicodeScalars.allSatisfy { DrawnScalar.hidden($0) || drawsNothingAlone($0) || $0.properties.isWhitespace }
    }

    /// Table B's B2i: the other characters that draw nothing, as tafs cloud's own check counts them (its `HIDDEN`), the
    /// list in B2i's own words: U+034F, U+0600–U+0605, U+061C, U+06DD, U+070F, U+0890, U+0891, U+08E2, the Hangul fillers
    /// U+115F, U+1160, U+3164 and U+FFA0, U+17B4, U+17B5, U+180B–U+180D, U+180F, the blank braille cell U+2800, the
    /// variation selectors U+FE00–U+FE0F, U+FFF9–U+FFFB, U+110BD, U+110CD, U+13430–U+1343F, U+1BCA0–U+1BCA3 and
    /// U+1D173–U+1D17A. They only decide whether words show: nothing drops them from what's drawn (`Handling.shown`
    /// keeps them), so an emoji keeps its variation selector.
    static func drawsNothingAlone(_ s: Unicode.Scalar) -> Bool {
        switch s.value {
        case 0x034F, 0x0600...0x0605, 0x061C, 0x06DD, 0x070F, 0x0890, 0x0891, 0x08E2, 0x115F, 0x1160, 0x3164, 0xFFA0,
             0x17B4, 0x17B5, 0x180B...0x180D, 0x180F, 0x2800, 0xFE00...0xFE0F, 0xFFF9...0xFFFB, 0x110BD, 0x110CD,
             0x13430...0x1343F, 0x1BCA0...0x1BCA3, 0x1D173...0x1D17A:
            return true
        default:
            return false
        }
    }
}

/// The characters behind them, one set: `FileText.isDirection`, `FileText.isControl` and `TafsCloud.Handling.hidden`
/// answer from here.
enum DrawnScalar {
    /// U+202A–U+202E (embeddings and overrides), U+2066–U+2069 (isolates), and the marks U+200E, U+200F and U+061C.
    static func isDirection(_ s: Unicode.Scalar) -> Bool {
        (0x202A...0x202E).contains(s.value) || (0x2066...0x2069).contains(s.value) || [0x200E, 0x200F, 0x061C].contains(s.value)
    }

    static func isControl(_ s: Unicode.Scalar) -> Bool {
        s.properties.generalCategory == .control
    }

    /// Zero-width and invisible characters, deprecated format characters and tags: U+00AD, U+180E, U+200B–U+200D,
    /// U+2060–U+2064, U+FEFF, U+206A–U+206F, U+E0000–U+E007F.
    static func hidden(_ s: Unicode.Scalar) -> Bool {
        let v = s.value
        return v == 0xAD || v == 0x180E || (0x200B...0x200D).contains(v) || (0x2060...0x2064).contains(v) || v == 0xFEFF
            || (0x206A...0x206F).contains(v) || (0xE0000...0xE007F).contains(v)
    }
}
