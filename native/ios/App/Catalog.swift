import Foundation

enum Kind: String, CaseIterable, Codable { case live = "Live TV", movie = "Movies", series = "Series" }

struct Channel: Identifiable, Hashable, Codable {
    let id: Int
    let name: String
    let group: String
    let url: URL
    var kind = Kind.live
    var seriesID: String? = nil
    var cmd: String? = nil
    var logo: URL? = nil
    var epgID: String? = nil
    var info: String? = nil
}

enum Catalog {
    static func m3u(_ text: String) -> [Channel] {
        var out: [Channel] = [], name = "", group = "Other", logo: URL?, epgID: String?
        for raw in text.split(whereSeparator: \.isNewline) {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.hasPrefix("#EXTINF") {
                // The title follows the first comma that is outside quotes.
                var quoted = false
                if let i = line.indices.first(where: { j in
                    if line[j] == "\"" { quoted.toggle() }
                    return line[j] == "," && !quoted
                }) { name = String(line[line.index(after: i)...]) }
                if let r = line.range(of: "tvg-id=\"") {
                    epgID = String(line[r.upperBound...].prefix { $0 != "\"" })
                }
                if let r = line.range(of: "tvg-logo=\"") {
                    logo = URL(string: String(line[r.upperBound...].prefix { $0 != "\"" }))
                }
                if let r = line.range(of: "group-title=\"") {
                    group = String(line[r.upperBound...].prefix { $0 != "\"" })
                }
            } else if !line.isEmpty, !line.hasPrefix("#"), let url = URL(string: line) {
                out.append(Channel(id: out.count, name: name.isEmpty ? line : name,
                                   group: group.isEmpty ? "Other" : group, url: url, kind: kind(url), logo: logo, epgID: epgID))
                name = ""; group = "Other"; logo = nil; epgID = nil
            }
        }
        return out
    }

    /// The guide address a playlist names in its first line.
    static func guideURL(_ text: String) -> String? {
        let head = text.prefix { !$0.isNewline }
        for tag in ["url-tvg=\"", "x-tvg-url=\""] {
            if let r = head.range(of: tag) {
                return head[r.upperBound...].prefix { $0 != "\"" && $0 != "," }.description
            }
        }
        return nil
    }

    static func kind(_ url: URL) -> Kind {
        if url.path.contains("/series/") { return .series }
        if url.path.contains("/movie/") || ["mkv", "mp4", "avi"].contains(url.pathExtension.lowercased()) { return .movie }
        return .live
    }

    static func rows(_ d: Data) throws -> [[String: Any]] {
        guard let r = try JSONSerialization.jsonObject(with: d) as? [[String: Any]] else {
            throw URLError(.userAuthenticationRequired)
        }
        return r
    }

    static func link(_ s: Source, _ folder: String, _ file: String) -> URL? {
        func enc(_ t: String) -> String { t.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? t }
        return URL(string: "\(s.address)/\(folder)/\(enc(s.user))/\(enc(s.pass))/\(file)")
    }

    static func xtream(_ kind: Kind, items: Data, categories: Data, source: Source, firstID: Int) throws -> [Channel] {
        var groups: [String: String] = [:]
        for c in try rows(categories) {
            groups["\(c["category_id"] ?? "")"] = c["category_name"] as? String
        }
        return try rows(items).enumerated().compactMap { n, item in
            guard let raw = item[kind == .series ? "series_id" : "stream_id"] else { return nil }
            let sid = "\(raw)"
            let file = kind == .movie ? "\(sid).\(item["container_extension"] as? String ?? "mp4")" : "\(sid).ts"
            guard let url = link(source, kind == .live ? "live" : kind == .movie ? "movie" : "series", file) else { return nil }
            return Channel(id: firstID + n, name: item["name"] as? String ?? sid,
                           group: groups["\(item["category_id"] ?? "")"] ?? "Other", url: url,
                           kind: kind, seriesID: kind == .series ? sid : nil,
                           logo: (item[kind == .series ? "cover" : "stream_icon"] as? String).flatMap { URL(string: $0) })
        }
    }

    static func episodes(_ data: Data, source: Source) throws -> [Channel] {
        let root = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        // Servers send seasons either as a dictionary or as a list of lists.
        var seasons: [[[String: Any]]] = []
        if let d = root?["episodes"] as? [String: [[String: Any]]] {
            seasons = d.sorted { (Int($0.key) ?? 0) < (Int($1.key) ?? 0) }.map(\.value)
        } else if let l = root?["episodes"] as? [[[String: Any]]] { seasons = l }
        var out: [Channel] = []
        for (n, season) in seasons.enumerated() {
            for e in season {
                guard let eid = e["id"],
                      let url = link(source, "series", "\(eid).\(e["container_extension"] as? String ?? "mp4")") else { continue }
                out.append(Channel(id: out.count, name: e["title"] as? String ?? "Episode \(eid)",
                                   group: "Season \(e["season"] ?? n + 1)", url: url, kind: .series))
            }
        }
        return out
    }
}
