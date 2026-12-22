#if canImport(UIKit)
    import UIKit

    extension UIColor {
        /// A color of a spec: `#RRGGBB` or `#RRGGBBAA`. `nil` for anything else.
        public convenience init?(hex: String) {
            let digits = hex.dropFirst()
            guard hex.hasPrefix("#"), digits.allSatisfy(\.isHexDigit),
                let value = UInt32(digits, radix: 16)
            else { return nil }
            let rgba: UInt32
            switch digits.count {
            case 6: rgba = value << 8 | 0xff
            case 8: rgba = value
            default: return nil
            }
            let part = { (shift: UInt32) in CGFloat(rgba >> shift & 0xff) / 255 }
            self.init(red: part(24), green: part(16), blue: part(8), alpha: part(0))
        }
    }
#endif
