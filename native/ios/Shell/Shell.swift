import SwiftUI
import WebKit
import UniformTypeIdentifiers
import LocalAuthentication
import MobileVLCKit

@main struct ShellApp: App {
    var body: some Scene {
        WindowGroup { Web().ignoresSafeArea(.keyboard).background(.black).preferredColorScheme(.dark) }
    }
}

struct Web: UIViewRepresentable {
    func makeCoordinator() -> Host { Host() }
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

@MainActor final class Host: NSObject, WKScriptMessageHandler {
    weak var web: WKWebView?
    private var playing: (id: Int, screen: UIViewController)?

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
        if let old = playing { reply(old.id, [:]); old.screen.dismiss(animated: false) }
        let view = ShellPlayer(url: url, title: msg["title"] as? String ?? "", live: msg["isLive"] as? Bool ?? false,
                               start: msg["startSeconds"] as? Double ?? 0) { [weak self] position, duration in
            guard let self, let current = self.playing, current.id == id else { return }
            self.playing = nil
            current.screen.dismiss(animated: true)
            self.reply(id, ["positionSeconds": position, "durationSeconds": duration])
        }
        let screen = UIHostingController(rootView: view)
        screen.modalPresentationStyle = .fullScreen
        playing = (id, screen)
        DispatchQueue.main.async { top.present(screen, animated: true) }
    }

    private func reply(_ id: Int, _ data: [String: Any]) { send(["id": id, "ok": true, "data": data]) }

    private func send(_ object: [String: Any]) {
        guard let json = try? JSONSerialization.data(withJSONObject: object) else { return }
        web?.callAsyncJavaScript("window.tvmateNative.onmessage({data: d})",
                                 arguments: ["d": String(decoding: json, as: UTF8.self)], in: nil, in: .page, completionHandler: nil)
    }
}

struct ShellPlayer: View {
    let url: URL
    let title: String
    let live: Bool
    let start: Double
    let done: (Double, Double) -> Void
    @State private var player = VLCMediaPlayer()
    @State private var paused = false
    @State private var tracks = false
    var body: some View {
        VStack {
            HStack {
                Button {
                    let position = Double(player.time.intValue) / 1000
                    let length = Double(player.media?.length.intValue ?? 0) / 1000
                    player.stop()
                    done(position, length)
                } label: { Image(systemName: "chevron.left") }
                Text(title).lineLimit(1)
                Spacer()
                Button { tracks = true } label: { Image(systemName: "captions.bubble") }
            }.padding()
            VideoSurface(player: player)
            HStack(spacing: 40) {
                if !live { Button { player.jumpBackward(10) } label: { Image(systemName: "gobackward.10") } }
                Button { paused ? player.play() : player.pause(); paused.toggle() } label: {
                    Image(systemName: paused ? "play.fill" : "pause.fill")
                }
                if !live { Button { player.jumpForward(10) } label: { Image(systemName: "goforward.10") } }
            }.font(.title2).padding()
        }
        .background(.black)
        .sheet(isPresented: $tracks) { TracksView(player: player) }
        .onAppear {
            let media = VLCMedia(url: url)
            if start > 0 { media.addOption(":start-time=\(Int(start))") }
            player.media = media
            player.play()
        }
    }
}
