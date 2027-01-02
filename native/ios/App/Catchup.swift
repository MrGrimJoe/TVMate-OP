import Foundation

extension Store {
    /// Finished programmes inside the provider's archive, newest first.
    func pastProgrammes(for c: Channel) async -> [Programme] {
        guard let days = c.archiveDays else { return [] }
        let now = Date()
        let earliest = now.addingTimeInterval(Double(-days) * 86_400)
        let all = source?.user.isEmpty == true && c.cmd == nil ? epg[c.epgID ?? ""] ?? [] : await listings(for: c)
        return Array(all.filter { $0.stop <= now && $0.start >= earliest }.sorted { $0.start > $1.start }.prefix(12))
    }

    /// The same timeshift address as the web app. The time is the viewer's local time.
    func catchup(_ c: Channel, _ p: Programme) -> Channel? {
        if let mode = c.catchupMode, mode != "xc" {
            guard let url = m3uCatchup(c.url.absoluteString, mode, c.catchupSource, p) else { return nil }
            return replay(c, p, url)
        }
        guard c.url.path.contains("/live/") else { return nil }
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyyy-MM-dd:HH-mm"
        var parts = c.url.absoluteString.replacingOccurrences(of: "/live/", with: "/timeshift/").components(separatedBy: "/")
        let file = parts.removeLast()
        parts += ["\(Int((p.stop.timeIntervalSince(p.start) / 60).rounded(.up)))", format.string(from: p.start), file]
        guard let url = URL(string: parts.joined(separator: "/")) else { return nil }
        return replay(c, p, url)
    }

    // The kind is movie so the player can seek. Programme times in the address keep resume from mixing them up.
    private func replay(_ c: Channel, _ p: Programme, _ url: URL) -> Channel {
        Channel(id: -1, name: "\(c.name): \(p.title)", group: c.group, url: url, kind: .movie, adult: c.adult, rating: c.rating)
    }

    /// The port of m3uCatchupUrl in src/catchup/templates.ts.
    private func m3uCatchup(_ live: String, _ mode: String, _ template: String?, _ p: Programme) -> URL? {
        let start = Int(p.start.timeIntervalSince1970), end = Int(p.stop.timeIntervalSince1970)
        let now = Int(Date().timeIntervalSince1970)
        let values = ["utc": start, "start": start, "utcend": end, "end": end, "lutc": now, "now": now,
                      "timestamp": now, "duration": end - start, "offset": now - start]
        func fill(_ template: String) -> String {
            var text = template
            let format = DateFormatter()
            format.locale = Locale(identifier: "en_US_POSIX")
            for (token, pattern) in ["Y": "yyyy", "m": "MM", "d": "dd", "H": "HH", "M": "mm", "S": "ss"] {
                format.dateFormat = pattern
                text = text.replacingOccurrences(of: "{\(token)}", with: format.string(from: p.start))
            }
            for key in ["duration", "offset"] {
                while let r = text.range(of: "\\$?\\{\(key):[0-9]+\\}", options: .regularExpression) {
                    let n = Int(text[r].split(separator: ":")[1].dropLast()) ?? 1
                    text.replaceSubrange(r, with: "\((values[key] ?? 0) / max(1, n))")
                }
            }
            for (key, value) in values {
                text = text.replacingOccurrences(of: "${\(key)}", with: "\(value)").replacingOccurrences(of: "{\(key)}", with: "\(value)")
            }
            return text
        }
        func join(_ query: String) -> String {
            live + (live.contains("?") ? "&" : "?") + query.drop { $0 == "?" || $0 == "&" }
        }
        var address: String?
        if mode == "shift" { address = join("utc=\(start)&lutc=\(now)") }
        else if mode == "append", let template { address = live + fill(template) }
        else if mode == "default", let template, template.lowercased().hasPrefix("http") { address = fill(template) }
        else if mode == "flussonic" || mode == "fs", let url = URL(string: live) {
            let file = url.lastPathComponent
            let name = (file as NSString).deletingPathExtension
            if ["index", "mpegts", "video"].contains(name) {
                let new = name == "mpegts" ? "timeshift_abs-\(start).ts" : "\(name)-\(start)-\(end - start).m3u8"
                address = live.replacingOccurrences(of: "/" + file, with: "/" + new)
            }
        }
        return address.flatMap { URL(string: $0) }
    }
}
