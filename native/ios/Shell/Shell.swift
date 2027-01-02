import SwiftUI
import WebKit
import UniformTypeIdentifiers
import LocalAuthentication
import AVFoundation
import MobileVLCKit

@main struct ShellApp: App {
    @StateObject private var host = Host()
    // Lets sound carry on, and web video stay in picture-in-picture, outside the app.
    init() { try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback) }
    var body: some Scene {
        WindowGroup {
            Web(host: host).ignoresSafeArea(.keyboard).background(.black).preferredColorScheme(.dark)
                .statusBarHidden(host.immersive)
                .persistentSystemOverlays(host.immersive ? .hidden : .automatic)
        }
    }
}

struct Web: UIViewRepresentable {
    let host: Host
    func makeCoordinator() -> Host { host }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.setURLSchemeHandler(Files(), forURLScheme: "tvmate")
        config.userContentController.add(context.coordinator, name: "tvmate")
        // The same object the Android app injects (src/platform/host.ts).
        config.userContentController.addUserScript(WKUserScript(
            source: "window.tvmateNative={postMessage:function(m){webkit.messageHandlers.tvmate.postMessage(m)},onmessage:null};",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .black
        context.coordinator.web = web
        web.load(URLRequest(url: URL(string: "tvmate://localhost/index.html")!))
        return web
    }
    func updateUIView(_ view: WKWebView, context: Context) {}
}

/// Serves the built web app from inside the bundle.
final class Files: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let root = Bundle.main.resourceURL?.appendingPathComponent("web") else { return }
        let file = root.appendingPathComponent(url.path.count > 1 ? url.path : "index.html").standardizedFileURL
        let data = file.path.hasPrefix(root.standardizedFileURL.path) ? try? Data(contentsOf: file) : nil
        let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        task.didReceive(HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: nil,
                                        headerFields: ["Content-Type": type, "Access-Control-Allow-Origin": "*"])!)
        task.didReceive(data ?? Data())
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

@MainActor final class Host: NSObject, ObservableObject, WKScriptMessageHandler {
    @Published var immersive = false
    weak var web: WKWebView?
    private var playing: (model: Playing, screen: UIViewController)?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let text = message.body as? String,
              let msg = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
              let type = msg["type"] as? String else { return }
        let id = msg["id"] as? Int ?? 0
        switch type {
        case "hello":
            reply(id, ["isTv": false, "deviceLock": LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)])
        case "deviceAuth":
            Task {
                let ok = (try? await LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock parental controls")) ?? false
                reply(id, ["ok": ok])
            }
        case "fetch":
            Task {
                do { reply(id, try await fetch(msg)) }
                // The error text can hold the address and its password, so it is not passed on.
                catch { send(["id": id, "ok": false, "error": "Network request failed"]) }
            }
        case "play": play(id, msg)
        case "immersive": immersive = msg["on"] as? Bool ?? false
        case "playerError": playing?.model.status = msg["text"] as? String ?? ""
        case "subResults": playing?.model.show(msg["items"] as? [[String: Any]] ?? [])
        case "subText": playing?.model.use(msg["text"] as? String ?? "")
        default: break
        }
    }

    private func fetch(_ msg: [String: Any]) async throws -> [String: Any] {
        guard let address = msg["url"] as? String, let url = URL(string: address),
              ["http", "https"].contains(url.scheme) else { throw URLError(.badURL) }
        var request = URLRequest(url: url, timeoutInterval: 60)
        request.httpMethod = msg["method"] as? String
        request.httpShouldHandleCookies = false
        request.setValue("VLC/3.0.20 LibVLC/3.0.20", forHTTPHeaderField: "User-Agent")
        for (k, v) in msg["headers"] as? [String: String] ?? [:] { request.setValue(v, forHTTPHeaderField: k) }
        request.httpBody = (msg["body"] as? String).map { Data($0.utf8) }
        let data: Data, response: URLResponse
        if let limit = msg["limit"] as? Int, limit > 0 {
            let (stream, head) = try await URLSession.shared.bytes(for: request)
            var first = Data()
            for try await byte in stream { first.append(byte); if first.count >= limit { break } }
            stream.task.cancel()
            (data, response) = (first, head)
        } else {
            (data, response) = try await URLSession.shared.data(for: request)
        }
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        var headers: [String: String] = [:]
        for (k, v) in http.allHeaderFields { headers["\(k)".lowercased()] = "\(v)" }
        return ["status": http.statusCode, "headers": headers, "body": data.base64EncodedString(),
                "url": http.url?.absoluteString ?? address]
    }

    private func play(_ id: Int, _ msg: [String: Any]) {
        guard let url = (msg["url"] as? String).flatMap(URL.init(string:)),
              let top = web?.window?.rootViewController else { return reply(id, [:]) }
        let request = PlayRequest(id: id, url: url, title: msg["title"] as? String ?? "",
                                  live: msg["isLive"] as? Bool ?? false, start: msg["startSeconds"] as? Double ?? 0,
                                  hasNext: msg["hasNext"] as? Bool ?? false, canSearch: msg["canSearch"] as? Bool ?? false)
        // A channel change swaps the stream in the open player.
        if let open = playing {
            reply(open.model.request.id, [:])
            open.model.request = request
            return
        }
        let model = Playing(request)
        model.zap = { [weak self] to in self?.send(["event": "zap", "to": to]) }
        model.search = { [weak self] file in
            self?.send(file.map { ["event": "subpick", "fileId": $0] } ?? ["event": "subsearch"])
        }
        model.done = { [weak self] data in
            guard let self, let current = self.playing else { return }
            self.playing = nil
            // Replying after the dismissal lets the web app open the next episode straight away.
            current.screen.dismiss(animated: true) { self.reply(current.model.request.id, data) }
        }
        let screen = UIHostingController(rootView: ShellPlayer(model: model))
        screen.modalPresentationStyle = .fullScreen
        playing = (model, screen)
        DispatchQueue.main.async { top.present(screen, animated: true) }
    }

    private func reply(_ id: Int, _ data: [String: Any]) { send(["id": id, "ok": true, "data": data]) }

    private func send(_ object: [String: Any]) {
        guard let json = try? JSONSerialization.data(withJSONObject: object) else { return }
        web?.callAsyncJavaScript("window.tvmateNative.onmessage({data: d})",
                                 arguments: ["d": String(decoding: json, as: UTF8.self)], in: nil, in: .page, completionHandler: nil)
    }
}

struct PlayRequest: Equatable {
    let id: Int
    let url: URL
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
    let player = VLCMediaPlayer()
    var zap: (String) -> Void = { _ in }
    var search: (Int?) -> Void = { _ in }
    var done: ([String: Any]) -> Void = { _ in }

    init(_ request: PlayRequest) { self.request = request }

    func start() {
        status = ""; results = []; choosing = false
        let media = VLCMedia(url: request.url)
        if request.start > 0 { media.addOption(":start-time=\(Int(request.start))") }
        player.media = media
        player.play()
    }

    func close(zap: String? = nil, finished: Bool = false) {
        let length = Double(player.media?.length.intValue ?? 0) / 1000
        let position = finished ? length : Double(player.time.intValue) / 1000
        player.stop()
        var data: [String: Any] = ["positionSeconds": position, "durationSeconds": length]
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
        player.addPlaybackSlave(file, type: .subtitle, enforce: true)
        status = ""
    }
}

struct ShellPlayer: View {
    @ObservedObject var model: Playing
    @State private var paused = false
    @State private var tracks = false
    @State private var ended = false
    private let clock = Timer.publish(every: 1, on: .main, in: .common).autoconnect()
    private var player: VLCMediaPlayer { model.player }
    private var request: PlayRequest { model.request }

    var body: some View {
        VStack {
            HStack {
                Button { model.close() } label: { Image(systemName: "chevron.left") }
                Text(request.title).lineLimit(1)
                Spacer()
                if request.canSearch {
                    Button { model.status = "Searching…"; model.search(nil) } label: { Image(systemName: "magnifyingglass") }
                        .accessibilityLabel("Find subtitles online")
                }
                Button { tracks = true } label: { Image(systemName: "captions.bubble") }
            }.padding()
            VideoSurface(player: player)
            if !model.status.isEmpty { Text(model.status).font(.caption) }
            HStack(spacing: 40) {
                if request.live { Button { model.zap("prev") } label: { Image(systemName: "backward.end.fill") } }
                if !request.live { Button { player.jumpBackward(10) } label: { Image(systemName: "gobackward.10") } }
                Button { paused ? player.play() : player.pause(); paused.toggle() } label: {
                    Image(systemName: paused ? "play.fill" : "pause.fill")
                }
                if !request.live { Button { player.jumpForward(10) } label: { Image(systemName: "goforward.10") } }
                if request.live { Button { model.zap("next") } label: { Image(systemName: "forward.end.fill") } }
                if request.hasNext { Button { model.close(zap: "next") } label: { Image(systemName: "forward.end.fill") } }
            }.font(.title2).padding()
        }
        .background(.black)
        .sheet(isPresented: $tracks) { TracksView(player: player) }
        .confirmationDialog("Subtitles online", isPresented: $model.choosing) {
            ForEach(model.results, id: \.id) { r in
                Button(r.label) { model.status = "Downloading…"; model.search(r.id) }
            }
        }
        .onAppear { model.start() }
        .onChange(of: model.request) { _ in paused = false; ended = false; model.start() }
        .onReceive(clock) { _ in
            if player.isPlaying { ended = false }
            // The next episode starts by itself, as on Android.
            else if request.hasNext && !ended && player.state == .ended && player.position > 0.9 {
                ended = true
                model.close(zap: "next", finished: true)
            }
        }
    }
}
