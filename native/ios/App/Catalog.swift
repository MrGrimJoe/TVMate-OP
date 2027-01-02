import Foundation

enum Kind: String, CaseIterable, Codable { case live = "Live TV", movie = "Movies", series = "Series" }

struct Channel: Identifiable, Hashable, Codable {
    var id: Int
    let name: String
    let group: String
    let url: URL
    var kind = Kind.live
    var seriesID: String? = nil
    var cmd: String? = nil
    var logo: URL? = nil
    var epgID: String? = nil
    var info: String? = nil
    var drm: DRM? = nil
    var adult: Bool? = nil
    var rating: String? = nil
    var archiveDays: Int? = nil
    var catchupMode: String? = nil
    var catchupSource: String? = nil
}

enum Catalog {
    static func m3u(_ text: String) -> [Channel] {
        var out: [Channel] = [], name = "", group = "Other", logo: URL?, epgID: String?
        var kodi: [String: String] = [:]
        var mode: String?, template: String?, days = 0
        for raw in text.split(whereSeparator: \.isNewline) {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.hasPrefix("#EXTINF") {
                func attribute(_ key: String) -> String? {
                    guard let r = line.range(of: key + "=\"", options: .caseInsensitive) else { return nil }
                    return String(line[r.upperBound...].prefix { $0 != "\"" })
                }
                mode = attribute("catchup")?.lowercased()
                if mode == "none" || mode == "" { mode = nil }
                template = attribute("catchup-source")
                days = Int(attribute("catchup-days") ?? "") ?? 0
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
            } else if line.hasPrefix("#KODIPROP:") {
                let pair = line.dropFirst(10).split(separator: "=", maxSplits: 1).map(String.init)
                if pair.count == 2 { kodi[pair[0].lowercased()] = pair[1] }
            } else if !line.isEmpty, !line.hasPrefix("#"), let url = URL(string: line) {
                out.append(Channel(id: out.count, name: name.isEmpty ? line : name,
                                   group: group.isEmpty ? "Other" : group, url: url, kind: kind(url), logo: logo, epgID: epgID, drm: DRM.kodi(kodi)))
                if let mode { out[out.count - 1].catchupMode = mode; out[out.count - 1].catchupSource = template; out[out.count - 1].archiveDays = max(1, days) }
                mode = nil; template = nil; days = 0
                kodi = [:]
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

    /// Most panels report days, some hours, as in src/catchup/catchup.ts.
    static func days(_ raw: Any?) -> Int {
        let n = Int("\(raw ?? "")") ?? 0
        return n <= 0 ? 1 : n > 31 ? max(1, Int((Double(n) / 24).rounded())) : n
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
                           logo: (item[kind == .series ? "cover" : "stream_icon"] as? String).flatMap { URL(string: $0) },
                           adult: "\(item["is_adult"] ?? "")" == "1",
                           rating: item["rating"].map { "\($0)" },
                           archiveDays: kind == .live && "\(item["tv_archive"] ?? "")" == "1" ? days(item["tv_archive_duration"]) : nil)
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

/// Playback protection. Apple devices can only use FairPlay.
struct DRM: Codable, Hashable {
    var system = "fairplay"
    var license = ""
    var certificate = ""
    var headers: [String: String] = [:]

    /// Why this can't be played here, or nil if it can be tried.
    var problem: String? {
        guard system == "fairplay" else {
            return "This stream uses \(system) protection. iPhone and Apple TV can only play FairPlay."
        }
        guard URL(string: license)?.scheme == "https", URL(string: certificate)?.scheme == "https" else {
            return "FairPlay needs https addresses for both the licence server and the certificate."
        }
        return nil
    }

    /// The #KODIPROP lines many playlists carry.
    static func kodi(_ props: [String: String]) -> DRM? {
        guard let type = props["inputstream.adaptive.license_type"]?.lowercased() else { return nil }
        let parts = (props["inputstream.adaptive.license_key"] ?? "").components(separatedBy: "|")
        var out = DRM(license: parts[0], certificate: props["inputstream.adaptive.server_certificate"] ?? "")
        if type.contains("widevine") { out.system = "Widevine" }
        else if type.contains("playready") { out.system = "PlayReady" }
        else if type.contains("clearkey") { out.system = "ClearKey" }
        else if (parts.count > 2 && !["", "R{SSM}"].contains(parts[2])) || (parts.count > 3 && !["", "R"].contains(parts[3])) {
            out.system = "a custom licence format of"
        }
        if parts.count > 1 {
            for pair in parts[1].split(separator: "&") {
                let kv = pair.split(separator: "=", maxSplits: 1).map(String.init)
                if kv.count == 2 { out.headers[kv[0]] = kv[1].removingPercentEncoding ?? kv[1] }
            }
        }
        return out
    }
}
