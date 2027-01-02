import SwiftUI
import AVKit

/// Apple's own player, for picture-in-picture and AirPlay. It handles HLS and MP4 only.
struct NativePlayer: UIViewControllerRepresentable {
    let url: URL

    /// Nil when Apple's player cannot open the stream. Xtream live channels also exist as HLS.
    static func address(_ c: Channel) -> URL? {
        guard c.cmd == nil else { return nil }
        let ext = c.url.pathExtension.lowercased()
        if ["m3u8", "mp4", "m4v", "mov"].contains(ext) { return c.url }
        if ext == "ts" && c.url.path.contains("/live/") {
            return c.url.deletingPathExtension().appendingPathExtension("m3u8")
        }
        return nil
    }

    func makeUIViewController(context: Context) -> AVPlayerViewController {
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        let controller = AVPlayerViewController()
        controller.player = AVPlayer(url: url)
        controller.allowsPictureInPicturePlayback = true
        controller.player?.play()
        return controller
    }

    func updateUIViewController(_ controller: AVPlayerViewController, context: Context) {}
}
