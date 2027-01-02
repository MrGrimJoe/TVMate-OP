import Foundation

// Movies and series from Stalker portals, following the Android rules.
// A film or episode command is stored as "type\ncommand\nepisode"; live commands have one line.
extension Stalker {
    private func dict(_ p: [String: String]) async throws -> [String: Any] {
        try await call(p) as? [String: Any] ?? [:]
    }
    private func text(_ v: Any?) -> String { v.map { "\($0)" } ?? "" }
    private func flag(_ v: Any?) -> Bool { ["1", "true"].contains(text(v)) }
    private func poster(_ row: [String: Any]) -> URL? {
        let raw = ["screenshot_uri", "cover_big", "cover"].map { text(row[$0]) }.first { !$0.isEmpty }
        return raw.flatMap { URL(string: $0, relativeTo: endpoint)?.absoluteURL }
    }

    func guide(_ channel: String) async -> [Programme] {
        let rows = (try? await call(["type": "itv", "action": "get_short_epg", "ch_id": channel, "size": "10"])) as? [[String: Any]] ?? []
        return rows.compactMap { row in
            guard let a = Double(text(row["start_timestamp"])), let b = Double(text(row["stop_timestamp"])),
                  b > Date().timeIntervalSince1970 else { return nil }
            return Programme(start: Date(timeIntervalSince1970: a), stop: Date(timeIntervalSince1970: b), title: text(row["name"]))
        }
    }

    func categories(_ type: String) async -> [String: String] {
        let rows = (try? await call(["type": type, "action": "get_categories"])) as? [[String: Any]] ?? []
        return Dictionary(rows.map { (text($0["id"]), text($0["title"])) }) { a, _ in a }
    }

    /// One page of a category, and whether more follow.
    func page(_ type: String, _ category: String, _ p: Int, _ names: [String: String], search: String = "") async throws -> (items: [Channel], more: Bool) {
        var params = ["type": type, "action": "get_ordered_list", "category": category, "sortby": "added", "p": "\(p)"]
        if !search.isEmpty { params["search"] = search }
        let js = try await dict(params)
        let rows = js["data"] as? [[String: Any]] ?? []
        let items: [Channel] = rows.compactMap { row in
            let id = text(row["id"])
            guard !id.isEmpty else { return nil }
            let series = type == "series" || flag(row["is_series"])
            var cmd = text(row["cmd"])
            if cmd.isEmpty { cmd = "/media/\(id).mpg" }
            return Channel(id: 0, name: text(row["name"]), group: names[text(row["category_id"])] ?? "Other",
                           url: URL(string: "stalker://\(type)/\(id)")!, kind: series ? .series : .movie,
                           seriesID: series ? "\(type):\(id)" : nil, cmd: "\(type)\n\(cmd)\n", logo: poster(row),
                           info: ["year", "genres_str", "rating_imdb", "director", "actors", "description"]
                               .map { text(row[$0]) }.filter { !$0.isEmpty && $0 != "<null>" }.joined(separator: "\n"), adult: "\(row["censored"] ?? "")" == "1",
                           rating: ["rating_mpaa", "age"].compactMap { row[$0].map { "\($0)" } }.first { !$0.isEmpty })
        }
        let size = Int(text(js["max_page_items"])) ?? rows.count
        return (items, !rows.isEmpty && p * size < (Int(text(js["total_items"])) ?? 0))
    }

    /// Asks the portal itself. Throws when the session no longer works.
    func search(_ query: String) async throws -> [Channel] {
        var out: [Channel] = []
        for type in ["vod", "series"] {
            let names = await categories(type)
            for p in 1...3 {
                let r: (items: [Channel], more: Bool)
                do { r = try await page(type, "*", p, names, search: query) } catch {
                    // Portals without a series section are normal.
                    if type == "vod" && p == 1 { throw error }
                    break
                }
                // Some portals ignore the search word and send everything.
                out += r.items.filter { $0.name.localizedCaseInsensitiveContains(query) }
                if !r.more { break }
            }
        }
        return out
    }

    private func folder(_ type: String, _ movie: String, _ season: String, _ episode: String) async throws -> [[String: Any]] {
        var all: [[String: Any]] = []
        for p in 1...100 {
            let js = try await dict(["type": type, "action": "get_ordered_list", "movie_id": movie,
                                     "season_id": season, "episode_id": episode, "p": "\(p)"])
            let rows = js["data"] as? [[String: Any]] ?? []
            all += rows
            if rows.isEmpty || all.count >= (Int(text(js["total_items"])) ?? 0) { break }
        }
        return all
    }

    func episodes(_ seriesID: String) async throws -> [Channel] {
        let parts = seriesID.split(separator: ":", maxSplits: 1).map(String.init)
        guard parts.count == 2 else { return [] }
        let (type, show) = (parts[0], parts[1])
        var out: [Channel] = []
        func add(_ name: String, _ season: String, _ key: String, _ cmd: String, _ episode: String) {
            out.append(Channel(id: out.count, name: name, group: season, url: URL(string: "stalker://episode/\(show)-\(key)")!,
                               kind: .series, cmd: "\(type)\n\(cmd)\n\(episode)"))
        }
        for (i, row) in try await folder(type, show, "0", "0").enumerated() {
            let season = text(row["name"]).isEmpty ? "Season \(i + 1)" : text(row["name"])
            let numbers = (row["series"] as? [Any] ?? []).compactMap { Int("\($0)") }.filter { $0 > 0 }
            let shared = text(row["cmd"])
            if !shared.isEmpty && !numbers.isEmpty {
                for n in numbers { add("Episode \(n)", season, "\(i)-\(n)", shared, "\(n)") }
            } else if flag(row["is_season"]) {
                let id = text(row["id"])
                for (j, e) in try await folder(type, show, id, "0").enumerated()
                where !flag(e["is_season"]) && (flag(e["is_episode"]) || e["series_number"] != nil) {
                    let eid = text(e["id"])
                    add(text(e["name"]).isEmpty ? "Episode \(j + 1)" : text(e["name"]), season, eid, "file-of;\(show);\(id);\(eid)", "")
                }
            }
        }
        return out
    }

    /// A play address for a film or episode, falling back to the files inside the title.
    func videoLink(_ stored: String) async throws -> URL {
        let parts = stored.components(separatedBy: "\n")
        let (type, cmd, episode) = (parts[0], parts[1], parts[2])
        func create(_ command: String) async throws -> URL? {
            var p = ["type": type, "action": "create_link", "cmd": command, "forced_storage": "undefined", "disable_ip_check": "0"]
            if !episode.isEmpty { p["series"] = episode }
            let js = try await dict(p)
            return text(js["cmd"]).split(separator: " ").last.flatMap { URL(string: String($0)) }.flatMap { $0.host == nil ? nil : $0 }
        }
        func fromFiles(_ movie: String, _ season: String, _ ep: String) async throws -> URL? {
            let files = try await folder("vod", movie, season, ep).filter { flag($0["is_file"]) || text($0["video_id"]) == movie }
            for file in files.prefix(3) {
                if let url = try await create("/media/file_\(text(file["id"])).mpg") { return url }
                if !text(file["cmd"]).isEmpty, let url = try await create(text(file["cmd"])) { return url }
            }
            return nil
        }
        var url: URL?
        let f = cmd.components(separatedBy: ";")
        if f.count == 4 && f[0] == "file-of" {
            url = try await fromFiles(f[1], f[2], f[3])
        } else {
            url = try await create(cmd)
            if url == nil, type == "vod", episode.isEmpty, cmd.hasPrefix("/media/") {
                url = try await fromFiles(String(cmd.dropFirst(7).prefix { $0.isNumber }), "0", "0")
            }
        }
        guard let url else { throw URLError(.resourceUnavailable) }
        return url
    }
}
