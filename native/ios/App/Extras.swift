import SwiftUI
#if os(iOS)
import WebKit
#endif

/// YouTube, Twitch and Vimeo addresses turned into their official embed players.
func embedURL(_ url: URL) -> String? {
    let host = (url.host ?? "").replacingOccurrences(of: "www.", with: "")
    let parts = url.pathComponents.filter { $0 != "/" }
    let v = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "v" }?.value
    func safe(_ s: String?) -> String? {
        s.flatMap { $0.range(of: "^[A-Za-z0-9_-]+$", options: .regularExpression) == nil ? nil : $0 }
    }
    switch host {
    case "youtu.be", "youtube.com", "m.youtube.com":
        let id = host == "youtu.be" ? parts.first : v ?? (["live", "shorts", "embed"].contains(parts.first ?? "") ? parts.last : nil)
        return safe(id).map { "https://www.youtube-nocookie.com/embed/\($0)?playsinline=1&rel=0" }
    case "twitch.tv":
        if parts.first == "videos" { return safe(parts.last).map { "https://player.twitch.tv/?video=v\($0)&parent=localhost" } }
        return safe(parts.first).map { "https://player.twitch.tv/?channel=\($0)&parent=localhost" }
    case "vimeo.com":
        return safe(parts.last).map { "https://player.vimeo.com/video/\($0)" }
    default: return nil
    }
}

#if os(iOS)
struct EmbedView: UIViewRepresentable {
    let address: String
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        let view = WKWebView(frame: .zero, configuration: config)
        view.loadHTMLString("<meta name=viewport content='width=device-width'><body style='margin:0;background:#000'><iframe src='\(address)' style='border:0;width:100vw;height:100vh' allow='autoplay;fullscreen' allowfullscreen></iframe>",
                            baseURL: URL(string: "https://localhost"))
        return view
    }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
#endif

func isSnapshot(_ url: URL) -> Bool {
    url.scheme?.hasPrefix("http") == true && (["jpg", "jpeg", "png"].contains(url.pathExtension.lowercased())
        || url.absoluteString.lowercased().contains("snapshot"))
}

/// A still-picture camera, fetched again every two seconds.
struct SnapshotView: View {
    init(url: URL) { self.url = url }
    let url: URL
    @State private var image: UIImage?
    @State private var message = "Loading…"
    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable().scaledToFit() } else { Text(message) }
        }
        .task {
            var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
            if let user = url.user, let pass = url.password {
                request.setValue("Basic " + Data("\(user):\(pass)".utf8).base64EncodedString(), forHTTPHeaderField: "Authorization")
            }
            while !Task.isCancelled {
                if let (data, _) = try? await URLSession.shared.data(for: request), let next = UIImage(data: data) {
                    image = next
                } else { message = "The camera is not answering." }
                try? await Task.sleep(nanoseconds: 2_000_000_000)
            }
        }
    }
}

/// OpenSubtitles search, as in src/media/onlineSubtitles.ts.
struct SubtitleSearch: View {
    init(onPick: @escaping (URL) -> Void, query: String) {
        self.onPick = onPick
        _query = State(initialValue: query)
    }
    static var key: String { let typed = UserDefaults.standard.string(forKey: "subtitleKey") ?? ""
        return typed.isEmpty ? Bundle.main.object(forInfoDictionaryKey: "TVMateSubtitleKey") as? String ?? "" : typed }
    let onPick: (URL) -> Void
    @State var query: String
    @State private var results: [(id: Int, label: String)] = []
    @State private var message = ""

    private func call(_ path: String, _ body: [String: Any]? = nil) async throws -> [String: Any] {
        var r = URLRequest(url: URL(string: "https://api.opensubtitles.com/api/v1" + path)!)
        r.setValue(Self.key, forHTTPHeaderField: "Api-Key")
        r.setValue("TVMate v1.0", forHTTPHeaderField: "User-Agent")
        if let body {
            r.httpMethod = "POST"
            r.httpBody = try JSONSerialization.data(withJSONObject: body)
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, _) = try await URLSession.shared.data(for: r)
        return try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
    }

    var body: some View {
        List {
            TextField("Title", text: $query)
            Button("Search") { Task { await search() } }
            if !message.isEmpty { Text(message) }
            ForEach(results, id: \.id) { r in Button(r.label) { Task { await download(r.id) } } }
        }
        .navigationTitle("Find subtitles")
    }

    private func search() async {
        var c = URLComponents()
        c.queryItems = [URLQueryItem(name: "query", value: query.lowercased())]
        let reply = try? await call("/subtitles?" + (c.percentEncodedQuery ?? ""))
        results = (reply?["data"] as? [[String: Any]] ?? []).compactMap { item in
            let a = item["attributes"] as? [String: Any]
            guard let id = (a?["files"] as? [[String: Any]])?.first?["file_id"] as? Int else { return nil }
            return (id, "\(a?["language"] as? String ?? "?")  \(a?["release"] as? String ?? "")")
        }
        message = results.isEmpty ? "Nothing found." : ""
    }

    private func download(_ id: Int) async {
        do {
            let reply = try await call("/download", ["file_id": id, "sub_format": "srt"])
            guard let link = (reply["link"] as? String).flatMap(URL.init(string:)) else { throw URLError(.resourceUnavailable) }
            let (data, _) = try await URLSession.shared.data(from: link)
            let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(id).srt")
            try data.write(to: file)
            onPick(file)
            message = "Subtitles added."
        } catch { message = "Download failed. The daily limit may be used up." }
    }
}
