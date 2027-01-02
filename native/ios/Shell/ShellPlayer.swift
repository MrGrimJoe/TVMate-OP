import SwiftUI
import AVKit
import MobileVLCKit

/// VLC cannot do picture-in-picture, so HLS and MP4 streams are handed to Apple's player for it
/// and handed back when the small window closes.
@MainActor final class PictureInPicture: NSObject, ObservableObject, AVPictureInPictureControllerDelegate {
    @Published private(set) var player: AVPlayer?
    private var controller: AVPictureInPictureController?
    private var ended: ((Double?) -> Void)?

    /// Nil when Apple's player cannot open the stream. Xtream live channels also exist as HLS.
    static func address(_ r: PlayRequest) -> URL? {
        guard AVPictureInPictureController.isPictureInPictureSupported(), r.referrer == nil else { return nil }
        let ext = r.url.pathExtension.lowercased()
        if ["m3u8", "mp4", "m4v", "mov"].contains(ext) { return r.url }
        if ext == "ts" && r.url.path.contains("/live/") { return r.url.deletingPathExtension().appendingPathExtension("m3u8") }
        return nil
    }

    func start(_ url: URL, agent: String?, at seconds: Double, ended: @escaping (Double?) -> Void) {
        var options: [String: Any] = [:]
        if let agent { options[AVURLAssetHTTPUserAgentKey] = agent }
        let next = AVPlayer(playerItem: AVPlayerItem(asset: AVURLAsset(url: url, options: options)))
        if seconds > 0 { next.seek(to: CMTime(seconds: seconds, preferredTimescale: 600)) }
        self.ended = ended
        player = next
        next.play()
    }

    /// Called once the layer exists; the window can only open after the first frames arrive.
    func attach(_ layer: AVPlayerLayer) {
        controller = AVPictureInPictureController(playerLayer: layer)
        controller?.delegate = self
        Task {
            for _ in 0..<40 {
                if controller?.isPictureInPicturePossible == true { controller?.startPictureInPicture(); return }
                try? await Task.sleep(nanoseconds: 250_000_000)
            }
            finish()
        }
    }

    func finish() {
        guard let old = player else { return }
        let at = old.currentTime().seconds
        old.pause()
        player = nil
        controller = nil
        ended?(at.isFinite && at > 0 ? at : nil)
        ended = nil
    }

    nonisolated func pictureInPictureControllerDidStopPictureInPicture(_ c: AVPictureInPictureController) {
        Task { @MainActor in self.finish() }
    }
    nonisolated func pictureInPictureController(_ c: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
        Task { @MainActor in self.finish() }
    }
}

private struct PiPSurface: UIViewRepresentable {
    let pip: PictureInPicture
    let player: AVPlayer
    final class Surface: UIView {
        override static var layerClass: AnyClass { AVPlayerLayer.self }
    }
    func makeUIView(context: Context) -> Surface {
        let view = Surface()
        let layer = view.layer as! AVPlayerLayer
        layer.player = player
        pip.attach(layer)
        return view
    }
    func updateUIView(_ view: Surface, context: Context) {}
}

/// On iPhone the player is landscape only; the rest of the app turns freely.
/// An iPad window cannot be turned by the app.
final class Orientation: NSObject, UIApplicationDelegate {
    static var playing = false
    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        Self.playing ? .landscape : .all
    }
}

@MainActor func lockLandscape(_ on: Bool) {
    guard UIDevice.current.userInterfaceIdiom == .phone,
          let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene else { return }
    Orientation.playing = on
    var top = scene.windows.first?.rootViewController
    while let controller = top {
        controller.setNeedsUpdateOfSupportedInterfaceOrientations()
        top = controller.presentedViewController
    }
    scene.requestGeometryUpdate(.iOS(interfaceOrientations: on ? .landscape : .portrait))
}

/// "url|User-Agent=x&Referer=y" is the usual IPTV way of attaching headers (as PlayerActivity.kt reads it).
struct StreamAddress {
    let url: URL
    var agent: String? = nil
    var referrer: String? = nil
    init?(_ text: String) {
        let parts = text.split(separator: "|", maxSplits: 1).map(String.init)
        guard let first = parts.first, let url = URL(string: first),
              ["http", "https", "rtsp", "rtsps", "rtp", "udp", "rtmp", "rtmps", "srt", "mms"].contains(url.scheme?.lowercased() ?? "")
        else { return nil }
        self.url = url
        for pair in parts.count > 1 ? parts[1].split(separator: "&") : [] {
            let kv = pair.split(separator: "=", maxSplits: 1).map(String.init)
            guard kv.count == 2 else { continue }
            let value = kv[1].removingPercentEncoding ?? kv[1]
            if kv[0].lowercased() == "user-agent" { agent = value }
            if ["referer", "referrer"].contains(kv[0].lowercased()) { referrer = value }
        }
    }
}

struct PlayRequest: Equatable {
    let id: Int
    let url: URL
    var agent: String? = nil
    var referrer: String? = nil
    let title: String
    let live: Bool
    let start: Double
    let hasNext: Bool
    let canSearch: Bool
}

@MainActor final class Playing: ObservableObject {
    @Published var request: PlayRequest
    @Published var status = ""
    @Published var results: [(id: Int, label: String)] = []
    @Published var choosing = false
    @Published var time = 0.0
    @Published var length = 0.0
    @Published var paused = false
    @Published var rate: Float = 1
    @Published var textSize = 16
    let player = VLCMediaPlayer()
    var zap: (String) -> Void = { _ in }
    var search: (Int?) -> Void = { _ in }
    var done: ([String: Any]) -> Void = { _ in }
    private var attempts = 0
    private var wait = 0
    private var position = 0.0
    private var subtitle: URL?

    init(_ request: PlayRequest) { self.request = request }

    #if DEBUG
    static var demo: Playing {
        let p = Playing(PlayRequest(id: 0, url: URL(string: "http://localhost:8099/demo.mp4")!, title: "Demo Film",
                                    live: false, start: 0, hasNext: true, canSearch: true))
        p.length = 5400; p.time = 1260
        return p
    }
    #endif

    func start() {
        status = ""; results = []; choosing = false; paused = false
        attempts = 0; wait = 0; position = request.start; subtitle = nil
        load(at: request.start)
    }

    private func load(at seconds: Double) {
        let media = VLCMedia(url: request.url)
        if let agent = request.agent { media.addOption(":http-user-agent=\(agent)") }
        if let referrer = request.referrer { media.addOption(":http-referrer=\(referrer)") }
        media.addOption(":network-caching=\(request.live ? 800 : 1500)")
        media.addOption(":freetype-rel-fontsize=\(textSize)")
        if seconds > 3 { media.addOption(":start-time=\(Int(seconds))") }
        player.media = media
        player.play()
        player.rate = rate
        if let subtitle { player.addPlaybackSlave(subtitle, type: .subtitle, enforce: true) }
    }

    /// Once a second: progress, and three more tries for a stream that drops.
    func tick() {
        let now = Double(player.time.intValue) / 1000
        let total = Double(player.media?.length.intValue ?? 0) / 1000
        if total > 0 { length = total }
        if now > 0 && now != time { time = now; position = now; attempts = 0; wait = 0; status = "" }
        let finished = !request.live && length > 0 && position > length * 0.95
        if player.state == .ended && finished {
            // The next episode starts by itself, as on Android.
            if request.hasNext { close(zap: "next", finished: true) }
            return
        }
        guard player.state == .error || player.state == .ended else { return }
        if wait > 0 {
            wait -= 1
            if wait == 0 { load(at: request.live ? 0 : position) }
        } else if attempts < 3 {
            attempts += 1
            wait = attempts * 2
            status = "Trying again (\(attempts) of 3)…"
        } else { status = "This stream could not be played after 3 tries." }
    }

    func suspend() { player.stop() }
    func resume(at seconds: Double?) {
        if let seconds, !request.live { position = seconds; time = seconds }
        paused = false
        load(at: request.live ? 0 : position)
    }

    func toggle() { paused ? player.play() : player.pause(); paused.toggle() }
    func seek(_ seconds: Double) {
        guard !request.live else { return }
        let target = max(0, length > 0 ? min(seconds, length - 1) : seconds)
        player.time = VLCTime(int: Int32(target * 1000))
        time = target; position = target
    }
    func speed(_ value: Float) { rate = value; player.rate = value }
    /// VLC only reads the text size when a stream opens, so it reopens where it was.
    func size(_ value: Int) { textSize = value; load(at: request.live ? 0 : position) }

    func close(zap: String? = nil, finished: Bool = false) {
        let end = finished ? length : position
        player.stop()
        var data: [String: Any] = ["positionSeconds": end, "durationSeconds": length]
        if let zap { data["zap"] = zap }
        done(data)
    }

    func show(_ items: [[String: Any]]) {
        results = items.compactMap { item in
            guard let id = item["id"] as? Int, let label = item["label"] as? String else { return nil }
            return (id, label)
        }
        status = results.isEmpty ? "No subtitles found for this title." : ""
        choosing = !results.isEmpty
    }

    func use(_ text: String) {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("online-\(UUID().uuidString).srt")
        guard (try? text.write(to: file, atomically: true, encoding: .utf8)) != nil else {
            status = "That subtitle could not be loaded."
            return
        }
        subtitle = file
        player.addPlaybackSlave(file, type: .subtitle, enforce: true)
        status = ""
    }
}

struct ShellPlayer: View {
    @ObservedObject var model: Playing
    @ObservedObject private var recorder = Recorder.shared
    @State private var shown = true
    @State private var idle = 0
    @State private var tracks = false
    @State private var zoom: CGFloat = 1
    @State private var fill = false
    @State private var dragging: Double?
    @StateObject private var pip = PictureInPicture()
    private let clock = Timer.publish(every: 1, on: .main, in: .common).autoconnect()
    private var request: PlayRequest { model.request }

    var body: some View {
        GeometryReader { space in
            ZStack {
                Color.black
                VideoSurface(player: model.player).scaleEffect(fill ? fillScale(space.size) : zoom)
                #if DEBUG
                if request.id == 0 && !request.url.isFileURL {
                    LinearGradient(colors: [.indigo, .teal], startPoint: .topLeading, endPoint: .bottomTrailing)
                }
                #endif
                if let small = pip.player { PiPSurface(pip: pip, player: small) }
                Color.clear.contentShape(Rectangle())
                    .gesture(SpatialTapGesture(count: 2).onEnded { tap in
                        model.seek(model.time + (tap.location.x > space.size.width / 2 ? 10 : -10))
                    }.exclusively(before: TapGesture().onEnded { shown.toggle(); idle = 0 }))
                if !model.status.isEmpty {
                    Text(model.status).font(.callout).padding(12).background(.ultraThinMaterial, in: Capsule())
                        .offset(y: -90)
                }
                if shown { controls }
            }
        }
        .ignoresSafeArea(edges: shown ? [] : .all)
        .background(Color.black.ignoresSafeArea())
        .foregroundStyle(.white).tint(.white)
        .statusBarHidden(!shown)
        .sheet(isPresented: $tracks) { NavigationStack { TracksView(player: model.player, title: request.title) } }
        .confirmationDialog("Subtitles online", isPresented: $model.choosing) {
            ForEach(model.results, id: \.id) { r in
                Button(r.label) { model.status = "Downloading…"; model.search(r.id) }
            }
        }
        .onAppear { lockLandscape(true); if request.id != 0 || request.url.isFileURL { model.start() } }
        .onChange(of: model.request) { _ in pip.finish(); shown = true; idle = 0; model.start() }
        .onDisappear { pip.finish(); model.player.stop(); lockLandscape(false) }
        .onReceive(clock) { _ in
            if pip.player == nil && (request.id != 0 || request.url.isFileURL) { model.tick() }
            idle += 1
            if idle >= 5 && !model.paused && dragging == nil && (request.id != 0 || request.url.isFileURL) { shown = false }
        }
    }

    private func fillScale(_ box: CGSize) -> CGFloat {
        let video = model.player.videoSize
        guard video.width > 0, video.height > 0, box.width > 0, box.height > 0 else { return 1 }
        let ratio = (video.width / video.height) / (box.width / box.height)
        return max(ratio, 1 / ratio)
    }

    private func icon(_ name: String, _ label: String, size: CGFloat = 20, action: @escaping () -> Void) -> some View {
        Button { idle = 0; action() } label: {
            Image(systemName: name).font(.system(size: size, weight: .semibold)).frame(minWidth: 44, minHeight: 44)
        }.accessibilityLabel(label)
    }

    private var controls: some View {
        VStack {
            HStack {
                icon("chevron.down", "Close") { model.close() }
                Text(request.title).font(.headline).lineLimit(1)
                Spacer()
                if recorder.recording != nil { Image(systemName: "record.circle.fill").foregroundStyle(.red) }
                if let url = PictureInPicture.address(request) {
                    icon("pip.enter", "Picture in picture") {
                        let at = request.live ? 0 : model.time
                        model.suspend()
                        pip.start(url, agent: request.agent, at: at) { model.resume(at: $0) }
                    }
                }
                icon("captions.bubble", "Audio and subtitles") { tracks = true }
                menu
            }
            if !recorder.message.isEmpty { Text(recorder.message).font(.caption) }
            Spacer()
            HStack(spacing: 44) {
                if request.live { icon("backward.end.fill", "Previous channel", size: 28) { model.zap("prev") } }
                else { icon("gobackward.10", "Back 10 seconds", size: 30) { model.seek(model.time - 10) } }
                icon(model.paused ? "play.fill" : "pause.fill", model.paused ? "Play" : "Pause", size: 44) { model.toggle() }
                if request.live { icon("forward.end.fill", "Next channel", size: 28) { model.zap("next") } }
                else { icon("goforward.10", "Forward 10 seconds", size: 30) { model.seek(model.time + 10) } }
            }
            Spacer()
            if !request.live {
                Slider(value: Binding(get: { dragging ?? model.time }, set: { dragging = $0 }), in: 0...max(model.length, 1)) { editing in
                    idle = 0
                    if !editing, let to = dragging { model.seek(to); dragging = nil }
                }.tint(.red).accessibilityLabel("Seek")
            }
            HStack {
                if request.live {
                    Label("LIVE", systemImage: "dot.radiowaves.left.and.right").font(.caption.bold()).foregroundStyle(.red)
                } else {
                    Text(clockText(dragging ?? model.time) + " / " + clockText(model.length)).font(.caption.monospacedDigit())
                }
                Spacer()
                if request.hasNext { Button("Next episode") { model.close(zap: "next") }.font(.callout.bold()) }
                // Always last in the row, so a narrow or sideways screen never pushes it off.
                icon(fill ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right",
                     fill ? "Exit full screen" : "Full screen") { fill.toggle() }
            }
        }
        .padding()
        .background(LinearGradient(colors: [.black.opacity(0.7), .clear, .clear, .black.opacity(0.8)],
                                   startPoint: .top, endPoint: .bottom).allowsHitTesting(false))
    }

    private var menu: some View {
        Menu {
            if !request.live {
                Menu("Playback speed") {
                    ForEach([0.5, 0.75, 1, 1.25, 1.5, 2] as [Float], id: \.self) { v in
                        Button("\(v == model.rate ? "✓ " : "")\(v.formatted())×") { model.speed(v) }
                    }
                }
            }
            if request.canSearch { Button("Find subtitles online") { model.status = "Searching…"; model.search(nil) } }
            if !request.url.isFileURL {
                Button(recorder.recording == nil ? "Record" : "Stop recording") {
                    if recorder.recording != nil { recorder.stop() }
                    else { recorder.start(request.title, from: request.url, agent: request.agent, referrer: request.referrer) }
                }
            }
            Menu("Screen") {
                Button("Fit") { fill = false; zoom = 1 }
                Button("Fill") { fill = true }
                Button("Zoom") { fill = false; zoom = 1.25 }
            }
            Menu("Subtitle size") {
                ForEach([("Small", 20), ("Normal", 16), ("Large", 12), ("Extra large", 9)], id: \.1) { name, v in
                    Button((v == model.textSize ? "✓ " : "") + name) { model.size(v) }
                }
            }
        } label: { Image(systemName: "ellipsis.circle").font(.system(size: 20)).frame(minWidth: 44, minHeight: 44) }
        .accessibilityLabel("More")
    }

    private func clockText(_ s: Double) -> String {
        let t = Int(s)
        return t >= 3600 ? String(format: "%d:%02d:%02d", t / 3600, t / 60 % 60, t % 60) : String(format: "%d:%02d", t / 60, t % 60)
    }
}

struct RecordingsList: View {
    @ObservedObject private var recorder = Recorder.shared
    @State private var playing: URL?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if let name = recorder.recording { Button("Stop recording \(name)") { recorder.stop() } }
                if !recorder.message.isEmpty { Text(recorder.message) }
                if recorder.files.isEmpty { Text("No recordings yet. Press the record button while watching.") }
                ForEach(recorder.files, id: \.self) { url in
                    Button(url.deletingPathExtension().lastPathComponent) { playing = url }
                        .swipeActions { Button("Delete", role: .destructive) { recorder.delete(url) } }
                        .contextMenu { ShareLink("Share", item: url) }
                }
            }
            .navigationTitle("Recordings")
            .toolbar { Button("Done") { dismiss() } }
            .onAppear { recorder.reload() }
            .fullScreenCover(isPresented: Binding(get: { playing != nil }, set: { if !$0 { playing = nil } })) {
                if let url = playing { LocalPlayer(url: url) { playing = nil } }
            }
        }
    }
}

private struct LocalPlayer: View {
    @StateObject private var model: Playing
    let close: () -> Void
    init(url: URL, close: @escaping () -> Void) {
        _model = StateObject(wrappedValue: Playing(PlayRequest(id: 0, url: url, title: url.deletingPathExtension().lastPathComponent,
                                                               live: false, start: 0, hasNext: false, canSearch: false)))
        self.close = close
    }
    var body: some View { ShellPlayer(model: model).onAppear { model.done = { _ in close() } } }
}
