import Foundation

/// Live TV from Stalker / Ministra portals.
struct Stalker {
    static let agent = "Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3"
    let endpoint: URL
    let mac: String
    var token = ""

    static func connect(address: String, mac: String) async throws -> Stalker {
        var root = address
        while root.hasSuffix("/") { root.removeLast() }
        if root.hasSuffix("/c") { root.removeLast(2) }
        var paths = [root + "/portal.php", root + "/server/load.php", root + "/stalker_portal/server/load.php"]
        if root.hasSuffix(".php") { paths = [root] }
        for path in paths {
            guard let url = URL(string: path) else { continue }
            var portal = Stalker(endpoint: url, mac: mac.uppercased())
            guard let js = try? await portal.call(["type": "stb", "action": "handshake", "token": ""]) as? [String: Any],
                  let token = js["token"] as? String else { continue }
            portal.token = token
            _ = try await portal.call(["type": "stb", "action": "get_profile", "stb_type": "MAG250"])
            return portal
        }
        throw URLError(.userAuthenticationRequired)
    }

    func call(_ params: [String: String]) async throws -> Any {
        guard var parts = URLComponents(url: endpoint, resolvingAgainstBaseURL: false) else { throw URLError(.badURL) }
        parts.queryItems = params.merging(["JsHttpRequest": "1-xml"]) { a, _ in a }.map { URLQueryItem(name: $0.key, value: $0.value) }
        var request = URLRequest(url: parts.url!)
        request.httpShouldHandleCookies = false
        let cookieMac = mac.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? mac
        request.setValue("mac=\(cookieMac); stb_lang=en; timezone=\(TimeZone.current.identifier)", forHTTPHeaderField: "Cookie")
        request.setValue(Self.agent, forHTTPHeaderField: "User-Agent")
        request.setValue("Model: MAG250; Link: WiFi", forHTTPHeaderField: "X-User-Agent")
        if !token.isEmpty { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let (data, _) = try await URLSession.shared.data(for: request)
        guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any], let js = root["js"] else {
            throw URLError(.cannotParseResponse)
        }
        return js
    }

    func channels() async throws -> [Channel] {
        let genres = try await call(["type": "itv", "action": "get_genres"]) as? [[String: Any]] ?? []
        var names: [String: String] = [:]
        for g in genres { names["\(g["id"] ?? "")"] = g["title"] as? String }
        let js = try await call(["type": "itv", "action": "get_all_channels"]) as? [String: Any]
        let rows = js?["data"] as? [[String: Any]] ?? []
        return rows.enumerated().compactMap { n, row in
            guard let cmd = row["cmd"] as? String else { return nil }
            return Channel(id: n, name: row["name"] as? String ?? "Channel \(n + 1)",
                           group: names["\(row["tv_genre_id"] ?? "")"] ?? "Other",
                           url: URL(string: "stalker://\(n)/\(row["id"] as? String ?? "\(row["id"] ?? n)")")!, cmd: cmd,
                           logo: (row["logo"] as? String).flatMap { $0.hasPrefix("http") ? URL(string: $0) : nil }, adult: "\(row["censored"] ?? "")" == "1",
                           rating: ["rating_mpaa", "age"].compactMap { row[$0].map { "\($0)" } }.first { !$0.isEmpty })
        }
    }

    /// A fresh play address for one channel.
    func link(_ cmd: String) async throws -> URL {
        let js = try await call(["type": "itv", "action": "create_link", "cmd": cmd]) as? [String: Any]
        guard let text = (js?["cmd"] as? String)?.split(separator: " ").last, let url = URL(string: String(text)) else {
            throw URLError(.resourceUnavailable)
        }
        return url
    }
}
