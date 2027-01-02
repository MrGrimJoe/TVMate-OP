import Foundation
import Security

struct Source: Codable {
    var address = "", user = "", pass = ""
    var mac: String? = nil
}

@MainActor final class Store: ObservableObject {
    @Published var channels: [Channel] = []
    @Published var error: String?
    @Published var loading = false
    @Published var source: Source? = Keychain.load()

    #if DEBUG
    // Made-up channels, only for the screenshots taken by the build.
    init() {
        guard UserDefaults.standard.bool(forKey: "demo") else { return }
        source = Source(address: "demo")
        channels = Catalog.m3u(["News,City News", "News,World 24", "Sports,Match Day", "Kids,Toon Time"].map {
            let p = $0.split(separator: ",")
            return "#EXTINF:-1 group-title=\"\(p[0])\",\(p[1])\nhttps://example.com/a.m3u8"
        }.joined(separator: "\n"))
    }
    #endif

    func load(_ s: Source) async {
        loading = true; error = nil
        defer { loading = false }
        do {
            var address = s.address.trimmingCharacters(in: .whitespacesAndNewlines)
            if !address.contains("://") { address = "http://" + address }
            if let mac = s.mac, !mac.isEmpty {
                let connection = try await Stalker.connect(address: address, mac: mac)
                channels = try await connection.channels()
                portal = connection
            } else if s.user.isEmpty {
                channels = Catalog.m3u(String(decoding: try await get(address), as: UTF8.self))
            } else {
                while address.hasSuffix("/") { address.removeLast() }
                var server = s; server.address = address
                var all: [Channel] = []
                for (kind, cats, list) in [(Kind.live, "get_live_categories", "get_live_streams"),
                                           (.movie, "get_vod_categories", "get_vod_streams"),
                                           (.series, "get_series_categories", "get_series")] {
                    do {
                        let categories = try await call(server, cats)
                        let items = try await call(server, list)
                        all += try Catalog.xtream(kind, items: items, categories: categories, source: server, firstID: all.count)
                    } catch {
                        // Live TV must work; some accounts have no films or series.
                        if kind == .live { throw error }
                    }
                }
                channels = all
            }
            if channels.isEmpty { error = "No channels found at that address." }
            else { source = s; Keychain.save(s) }
        } catch { self.error = error.localizedDescription }
    }

    func episodes(of series: Channel) async throws -> [Channel] {
        guard var s = source, let sid = series.seriesID else { return [] }
        s.address = s.address.trimmingCharacters(in: .whitespacesAndNewlines)
        if !s.address.contains("://") { s.address = "http://" + s.address }
        while s.address.hasSuffix("/") { s.address.removeLast() }
        return try Catalog.episodes(try await call(s, "get_series_info", ["series_id": sid]), source: s)
    }

    private func call(_ s: Source, _ action: String, _ extra: [String: String] = [:]) async throws -> Data {
        guard var api = URLComponents(string: s.address + "/player_api.php") else { throw URLError(.badURL) }
        api.queryItems = ["username": s.user, "password": s.pass, "action": action]
            .merging(extra) { $1 }.map { URLQueryItem(name: $0.key, value: $0.value) }
        return try await get(api.string ?? "")
    }

    @Published var favourites = Set(UserDefaults.standard.stringArray(
        forKey: "favourites" + (UserDefaults.standard.string(forKey: "profile") ?? "")) ?? [])
    // "" is the first profile, so favourites saved before profiles existed stay with it.
    @Published var profile = UserDefaults.standard.string(forKey: "profile") ?? "" {
        didSet {
            UserDefaults.standard.set(profile, forKey: "profile")
            favourites = Set(UserDefaults.standard.stringArray(forKey: "favourites" + profile) ?? [])
        }
    }
    @Published var profiles = UserDefaults.standard.stringArray(forKey: "profiles") ?? [] {
        didSet { UserDefaults.standard.set(profiles, forKey: "profiles") }
    }
    // Camera addresses can contain passwords, so they live in the Keychain.
    @Published var links = LinkStore.load() { didSet { LinkStore.save(links) } }

    private func resumeKey(_ c: Channel) -> String { "resume\(profile)|\(c.kind.rawValue)|\(c.url.lastPathComponent)" }
    func resumeSeconds(_ c: Channel) -> Int { UserDefaults.standard.integer(forKey: resumeKey(c)) }
    func remember(_ c: Channel, seconds: Int, position: Float) {
        guard c.kind != .live, seconds > 0 else { return }
        UserDefaults.standard.set(position > 0.95 ? 0 : seconds, forKey: resumeKey(c))
    }

    // Keyed by kind and name, so no password-bearing address is stored.
    func key(_ c: Channel) -> String { "\(c.kind.rawValue)|\(c.group)|\(c.name)" }

    func toggleFavourite(_ c: Channel) {
        favourites.formSymmetricDifference([key(c)])
        UserDefaults.standard.set(Array(favourites), forKey: "favourites" + profile)
    }

    /// Now and next programme titles. Xtream only.
    func guide(for c: Channel, full: Bool = false) async -> [String] {
        guard c.kind == .live, c.id >= 0, c.cmd == nil, var s = source, !s.user.isEmpty else { return [] }
        if !s.address.contains("://") { s.address = "http://" + s.address }
        while s.address.hasSuffix("/") { s.address.removeLast() }
        let id = c.url.deletingPathExtension().lastPathComponent
        guard let data = try? await call(s, full ? "get_simple_data_table" : "get_short_epg", ["stream_id": id, "limit": "2"]),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let list = root["epg_listings"] as? [[String: Any]] else { return [] }
        return list.compactMap { item in
            let stop = Double("\(item["stop_timestamp"] ?? "")") ?? .greatestFiniteMagnitude
            guard stop > Date().timeIntervalSince1970,
                  let title = (item["title"] as? String).flatMap({ Data(base64Encoded: $0) }) else { return nil }
            let text = String(decoding: title, as: UTF8.self)
            guard full, let start = item["start"] as? String else { return text }
            return "\(start.dropLast(3))  \(text)"
        }
    }

    private var portal: Stalker?
    @Published var locked = Set(UserDefaults.standard.stringArray(forKey: "locked") ?? []) {
        didSet { UserDefaults.standard.set(Array(locked), forKey: "locked") }
    }

    func playURL(_ c: Channel) async throws -> URL {
        guard let cmd = c.cmd else { return c.url }
        guard let portal else { throw URLError(.userAuthenticationRequired) }
        return try await portal.link(cmd)
    }

    func signOut() { source = nil; channels = []; Keychain.save(nil) }

    private func get(_ address: String) async throws -> Data {
        guard let url = URL(string: address) else { throw URLError(.badURL) }
        let (data, response) = try await URLSession.shared.data(from: url)
        if let http = response as? HTTPURLResponse, http.statusCode >= 400 { throw URLError(.badServerResponse) }
        return data
    }
}

enum Keychain {
    private static let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                               kSecAttrService as String: "tvmate.source"]
    static func save(_ s: Source?) {
        SecItemDelete(query as CFDictionary)
        guard let s, let data = try? JSONEncoder().encode(s) else { return }
        SecItemAdd(query.merging([kSecValueData as String: data]) { $1 } as CFDictionary, nil)
    }
    static func load() -> Source? {
        var item: CFTypeRef?
        let q = query.merging([kSecReturnData as String: true]) { $1 }
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(Source.self, from: data)
    }
}

struct SavedLink: Codable, Identifiable {
    var id = UUID()
    var name: String
    var address: String
}

enum LinkStore {
    private static let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                               kSecAttrService as String: "tvmate.links"]
    static func save(_ links: [SavedLink]) {
        SecItemDelete(query as CFDictionary)
        guard let data = try? JSONEncoder().encode(links) else { return }
        SecItemAdd(query.merging([kSecValueData as String: data]) { $1 } as CFDictionary, nil)
    }
    static func load() -> [SavedLink] {
        var item: CFTypeRef?
        let q = query.merging([kSecReturnData as String: true]) { $1 }
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return [] }
        return (try? JSONDecoder().decode([SavedLink].self, from: data)) ?? []
    }
}
