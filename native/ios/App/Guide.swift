import Foundation

struct Programme {
    let start: Date
    let stop: Date
    let title: String
}

/// Reads an XMLTV guide, keeping the last week and the next day.
final class XMLTV: NSObject, XMLParserDelegate {
    private var out: [String: [Programme]] = [:]
    private var channel = "", title = "", text = ""
    private var start: Date?, stop: Date?
    private let format: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyyMMddHHmmss Z"
        return f
    }()

    static func parse(_ data: Data) -> [String: [Programme]] {
        let reader = XMLTV()
        let parser = XMLParser(data: data)
        parser.delegate = reader
        parser.parse()
        return reader.out.mapValues { $0.sorted { $0.start < $1.start } }
    }

    func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?,
                qualifiedName: String?, attributes a: [String: String]) {
        text = ""
        guard name == "programme" else { return }
        channel = a["channel"] ?? ""
        title = ""
        start = a["start"].flatMap(format.date(from:))
        stop = a["stop"].flatMap(format.date(from:))
    }
    func parser(_ parser: XMLParser, foundCharacters string: String) { text += string }
    func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
        if name == "title", title.isEmpty { title = text.trimmingCharacters(in: .whitespacesAndNewlines) }
        guard name == "programme", let start, let stop, stop > Date().addingTimeInterval(-7 * 86_400), start < Date().addingTimeInterval(86_400) else { return }
        out[channel, default: []].append(Programme(start: start, stop: stop, title: title))
    }
}
