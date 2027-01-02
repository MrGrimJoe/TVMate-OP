import SwiftUI

extension View {
    /// Black background and flat rows on Apple TV. Nothing changes elsewhere.
    @ViewBuilder func webStyle() -> some View {
        #if os(tvOS)
        buttonStyle(RowStyle()).background(Color.black)
        #else
        self
        #endif
    }
}
