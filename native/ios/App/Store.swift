import Foundation
import Security

struct Source: Codable, Hashable {
    var address = "", user = "", pass = ""
    var mac: String? = nil
    var connection: String? = nil
    var name: String? = nil
    /// An XMLTV address for a playlist, and hours to move the guide by.
    var guide: String? = nil
    var offset: Int? = nil

    var title: String {
        let host = URL(string: address.contains("://") ? address : "http://" + address)?.host ?? address
        return user.isEmpty ? host : "\(user) at \(host)"
    }
    func sameAccount(_ o: Source) -> Bool { address == o.address && user == o.user && mac == o.mac }
}

enum SourceList {
    private static let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                               kSecAttrService as String: "tvmate.sources"]
    static func save(_ list: [Source]) {
        SecItemDelete(query as CFDictionary)
        guard let data = try? JSONEncoder().encode(list) else { return }
        SecItemAdd(query.merging([kSecValueData as String: data]) { $1 } as CFDictionary, nil)
    }
    static func load() -> [Source] {
        var item: CFTypeRef?
        let q = query.merging([kSecReturnData as String: true]) { $1 }
        if SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data,
           let list = try? JSONDecoder().decode([Source].self, from: data) { return list }
        // Carries over the single connection saved by earlier builds.
        return Keychain.load().map { [$0] } ?? []
    }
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
        }.joined(separator: "\n") + "\n" + ["The Long Harbour.mp4", "Night Ferry.mp4", "Harbour Lights S01E01.mp4", "Harbour Lights S01E02.mp4"].map {
            "#EXTINF:-1 group-title=\"Demo\",\($0.dropLast(4))\nhttps://example.com/\($0.replacingOccurrences(of: " ", with: "-"))"
        }.joined(separator: "\n"))
    }
    #endif

    @Published var sources = SourceList.load() { didSet { SourceList.save(sources) } }

    func use(_ s: Source) async {
        source = s; Keychain.save(s); channels = []
        await load(s)
    }

    func remove(_ s: Source) async {
        sources.removeAll { $0.sameAccount(s) }
        guard source?.sameAccount(s) == true else { return }
        if let next = sources.first { await use(next) } else { signOut() }
    }

    func load(_ s: Source) async {
        let previous = channels
        epg = [:]
        loading = true; error = nil
        defer { loading = false }
        do {
            var address = s.address.trimmingCharacters(in: .whitespacesAndNewlines)
            if !address.contains("://") { address = "http://" + address }
            if let mac = s.mac, !mac.isEmpty {
                let connection = try await Stalker.connect(address: address, mac: mac)
                channels = try await connection.channels()
                portal = connection
                Task { await loadLibrary(connection, s) }
            } else if s.user.isEmpty {
                let text = String(decoding: try await get(address), as: UTF8.self)
                channels = Catalog.m3u(text)
                if let guide = s.guide.flatMap({ $0.isEmpty ? nil : $0 }) ?? Catalog.guideURL(text) {
                    // In the background, so a large guide does not hold up the channels.
                    Task {
                        guard let data = try? await get(guide) else { return }
                        let parsed = await Task.detached { XMLTV.parse(data) }.value
                        if source?.address == s.address { epg = parsed.mapValues { shifted($0) } }
                    }
                }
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
            if channels.isEmpty {
                channels = previous
                error = "No channels found at that address."
            } else {
                source = s; Keychain.save(s)
                if let i = sources.firstIndex(where: { $0.sameAccount(s) }) { sources[i] = s } else { sources.append(s) }
            }
        } catch { self.error = error.localizedDescription }
    }

    /// Films and series arrive after live TV, so channels are usable at once.
    private var libraryRun = 0
    private func loadLibrary(_ p: Stalker, _ s: Source) async {
        libraryRun += 1
        let run = libraryRun
        var seen = Set<URL>()
        for type in ["vod", "series"] {
            let names = await p.categories(type)
            var pending: [Channel] = []
            var queue = ["*"]
            while !queue.isEmpty {
                let category = queue.removeFirst()
                for n in 1...2000 {
                    guard let r = try? await p.page(type, category, n, names), source == s, run == libraryRun else { break }
                    for var c in r.items where seen.insert(c.url).inserted {
                        c = Channel(id: channels.count + pending.count, name: c.name, group: c.group, url: c.url,
                                    kind: c.kind, seriesID: c.seriesID, cmd: c.cmd, logo: c.logo, info: c.info, adult: c.adult, rating: c.rating)
                        pending.append(c)
                    }
                    if n % 10 == 0 || !r.more { channels += pending; pending = [] }
                    if !r.more { break }
                }
                channels += pending; pending = []
                guard source == s, run == libraryRun else { return }
                // Some portals return nothing for "all" and list only by category.
                if category == "*" && !channels.contains(where: { $0.url.host == type }) {
                    queue = names.keys.filter { $0 != "*" }
                }
            }
        }
    }

    /// Xtream details, plus the episodes of a series. Other sources have no movie details.
    func details(of item: Channel) async throws -> (details: Details, episodes: [Channel]) {
        let series = item.seriesID != nil
        if item.cmd != nil, series, let portal, let id = item.seriesID {
            return (Details(), try await portal.episodes(id))
        }
        guard var s = source, !s.user.isEmpty, item.cmd == nil, item.id >= 0 else { return (Details(), []) }
        s.address = s.address.trimmingCharacters(in: .whitespacesAndNewlines)
        if !s.address.contains("://") { s.address = "http://" + s.address }
        while s.address.hasSuffix("/") { s.address.removeLast() }
        let id = item.seriesID ?? item.url.deletingPathExtension().lastPathComponent
        let data = try await call(s, series ? "get_series_info" : "get_vod_info", [series ? "series_id" : "vod_id": id])
        return (Details.parse(data), series ? try Catalog.episodes(data, source: s) : [])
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
    func resumeSeconds(_ c: Channel) -> Int { c.id < 0 && c.name.contains(": ") ? 0 : UserDefaults.standard.integer(forKey: resumeKey(c)) }
    func forgetResume(_ c: Channel) { UserDefaults.standard.removeObject(forKey: resumeKey(c)) }
    func remember(_ c: Channel, seconds: Int, position: Float) {
        guard c.kind != .live, seconds > 0, !(c.id < 0 && c.name.contains(": ")) else { return }
        UserDefaults.standard.set(position > 0.95 ? 0 : seconds, forKey: resumeKey(c))
    }

    // Keyed by kind and name, so no password-bearing address is stored.
    func key(_ c: Channel) -> String { "\(c.kind.rawValue)|\(c.group)|\(c.name)" }

    func addFavourite(_ key: String) {
        favourites.insert(key)
        UserDefaults.standard.set(Array(favourites), forKey: "favourites" + profile)
    }

    func toggleFavourite(_ c: Channel) {
        favourites.formSymmetricDifference([key(c)])
        UserDefaults.standard.set(Array(favourites), forKey: "favourites" + profile)
    }

    /// Timed programmes for the guide grid, from XMLTV or Xtream.
    func programmes(for c: Channel) async -> [Programme] {
        if c.cmd != nil { return shifted(await portal?.guide(c.url.lastPathComponent) ?? []) }
        guard var s = source else { return [] }
        if s.user.isEmpty { return (epg[c.epgID ?? ""] ?? []).filter { $0.stop > Date() } }
        if !s.address.contains("://") { s.address = "http://" + s.address }
        while s.address.hasSuffix("/") { s.address.removeLast() }
        return shifted(await listings(for: c).filter { $0.stop > Date() })
    }

    private func shifted(_ list: [Programme]) -> [Programme] {
        let hours = Double(source?.offset ?? 0) * 3600
        return list.map { Programme(start: $0.start.addingTimeInterval(hours), stop: $0.stop.addingTimeInterval(hours), title: $0.title) }
    }

    /// Every programme an Xtream server lists for a channel, past ones included.
    func listings(for c: Channel) async -> [Programme] {
        guard var s = source, !s.user.isEmpty else { return [] }
        if !s.address.contains("://") { s.address = "http://" + s.address }
        while s.address.hasSuffix("/") { s.address.removeLast() }
        let id = c.url.deletingPathExtension().lastPathComponent
        guard let data = try? await call(s, "get_simple_data_table", ["stream_id": id]),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let list = root["epg_listings"] as? [[String: Any]] else { return [] }
        return list.compactMap { item in
            guard let start = Double("\(item["start_timestamp"] ?? "")"),
                  let stop = Double("\(item["stop_timestamp"] ?? "")"),
                  let title = (item["title"] as? String).flatMap({ Data(base64Encoded: $0) }) else { return nil }
            return Programme(start: Date(timeIntervalSince1970: start), stop: Date(timeIntervalSince1970: stop),
                             title: String(decoding: title, as: UTF8.self))
        }
    }

    /// Now and next programme titles. Xtream only.
    func guide(for c: Channel, full: Bool = false) async -> [String] {
        if c.kind == .live, c.cmd != nil {
            let list = await programmes(for: c)
            return (full ? list : Array(list.prefix(2))).map {
                full ? "\($0.start.formatted(date: .omitted, time: .shortened))  \($0.title)" : $0.title
            }
        }
        guard c.kind == .live, c.id >= 0, var s = source else { return [] }
        if s.user.isEmpty {
            let list = (epg[c.epgID ?? ""] ?? []).filter { $0.stop > Date() }
            return (full ? list : Array(list.prefix(2))).map {
                full ? "\($0.start.formatted(date: .omitted, time: .shortened))  \($0.title)" : $0.title
            }
        }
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

    /// Titles the portal found that have not been downloaded.
    @Published private var portalHits: (query: String, items: [Channel]) = ("", [])

    func searchPortal(_ text: String) async {
        let query = text.trimmingCharacters(in: .whitespaces)
        guard query.count >= 2, let s = source, let mac = s.mac, !mac.isEmpty else { return }
        try? await Task.sleep(nanoseconds: 600_000_000)
        guard !Task.isCancelled else { return }
        var found: [Channel]?
        if let portal { found = try? await portal.search(query) }
        if found == nil && !Task.isCancelled {
            let address = s.address.contains("://") ? s.address : "http://" + s.address
            if let fresh = try? await Stalker.connect(address: address, mac: mac), source == s {
                portal = fresh
                found = try? await fresh.search(query)
            }
        }
        guard !Task.isCancelled, source == s, var items = found else { return }
        let known = Set(channels.map(\.url))
        items = items.filter { !known.contains($0.url) }
        for i in items.indices { items[i].id = 10_000_000 + i }
        portalHits = (query, items)
    }

    /// Set in Parental lock after the PIN, and forgotten when the app closes.
    @Published var showRestricted = false

    func isLocked(_ c: Channel) -> Bool {
        if locked.contains(c.group) { return true }
        let d = UserDefaults.standard
        let hasPin = !(d.string(forKey: "pin") ?? "").isEmpty || !(d.string(forKey: "pinHash") ?? "").isEmpty
        return hasPin && !showRestricted && isAgeRestricted(c)
    }

    func results(_ text: String) -> [Channel] {
        let query = text.trimmingCharacters(in: .whitespaces)
        guard !query.isEmpty else { return [] }
        let local = channels.filter { $0.name.localizedCaseInsensitiveContains(query) }
        let remote = portalHits.query == query ? portalHits.items : []
        return Array((local + remote).filter { !isLocked($0) }.prefix(300))
    }
    @Published var locked = Set(UserDefaults.standard.stringArray(forKey: "locked") ?? []) {
        didSet {
            UserDefaults.standard.set(Array(locked), forKey: "locked")
            // History is cleared so a newly locked title cannot be replayed from Home.
            if !locked.subtracting(oldValue).isEmpty { History.clear() }
        }
    }

    func playURL(_ c: Channel) async throws -> URL {
        guard let cmd = c.cmd else { return c.url }
        func link(_ p: Stalker) async throws -> URL {
            try await cmd.contains("\n") ? p.videoLink(cmd) : p.link(cmd)
        }
        if let portal, let url = try? await link(portal) { return url }
        // The session may have expired: sign in again once.
        guard let s = source, let mac = s.mac else { throw URLError(.userAuthenticationRequired) }
        let address = s.address.contains("://") ? s.address : "http://" + s.address
        let fresh = try await Stalker.connect(address: address, mac: mac)
        portal = fresh
        return try await link(fresh)
    }

    @Published var epg: [String: [Programme]] = [:]

    private var historyAccount: String { "\(profile)|\(source?.title ?? "")" }
    func recent() -> [Channel] { History.load(historyAccount) }
    func record(_ c: Channel) {
        guard c.id >= 0 else { return }
        var list = recent()
        list.removeAll { $0.url == c.url }
        list.insert(c, at: 0)
        History.save(Array(list.prefix(20)), historyAccount)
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
    var drm: DRM? = nil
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

/// Recently watched. In the Keychain because play addresses can contain the password.
enum History {
    private static let service: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                                 kSecAttrService as String: "tvmate.recent"]
    private static func query(_ account: String) -> [String: Any] {
        service.merging([kSecAttrAccount as String: account]) { $1 }
    }
    static func save(_ list: [Channel], _ account: String) {
        SecItemDelete(query(account) as CFDictionary)
        guard let data = try? JSONEncoder().encode(list) else { return }
        SecItemAdd(query(account).merging([kSecValueData as String: data]) { $1 } as CFDictionary, nil)
    }
    static func load(_ account: String) -> [Channel] {
        var item: CFTypeRef?
        let q = query(account).merging([kSecReturnData as String: true]) { $1 }
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return [] }
        return (try? JSONDecoder().decode([Channel].self, from: data)) ?? []
    }
    static func clear() { SecItemDelete(service as CFDictionary) }
}
