import SwiftUI

struct Details {
    var plot = "", facts = "", cast = "", director = ""
    var poster: URL?

    /// Reads the "info" object of get_vod_info and get_series_info. Servers vary in key names and types.
    static func parse(_ data: Data) -> Details {
        let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        let info = root?["info"] as? [String: Any] ?? [:]
        func first(_ keys: String...) -> String {
            for k in keys {
                if let v = info[k], !(v is NSNull), !"\(v)".isEmpty, "\(v)" != "0" { return "\(v)" }
            }
            return ""
        }
        let rating = first("rating")
        return Details(
            plot: first("plot", "description"),
            facts: [String(first("releasedate", "releaseDate", "release_date").prefix(4)), first("genre"),
                    first("duration"), rating.isEmpty ? "" : "★ " + rating]
                .filter { !$0.isEmpty }.joined(separator: " · "),
            cast: first("cast", "actors"), director: first("director"),
            poster: URL(string: first("movie_image", "cover_big", "cover")))
    }
}

struct DetailsView: View {
    init(item: Channel, queue: [Channel] = []) { self.item = item; self.queue = queue }
    let item: Channel
    var queue: [Channel] = []
    @EnvironmentObject var store: Store
    @State private var details = Details()
    @State private var episodes: [Channel] = []
    @State private var loading = true
    @State private var message: String?
    @State private var resume = 0

    private var isSeries: Bool { item.seriesID != nil }
    private var seasons: [String] {
        episodes.reduce(into: []) { if !$0.contains($1.group) { $0.append($1.group) } }
    }

    var body: some View {
        List {
            Section {
                Logo(url: details.poster ?? item.logo, tall: true)
                if !details.facts.isEmpty { Text(details.facts).foregroundStyle(.secondary) }
                if let info = item.info, !info.isEmpty { Text(info) }
                if !details.plot.isEmpty { Text(details.plot) }
                if !details.director.isEmpty { Text("Director: " + details.director).font(.caption) }
                if !details.cast.isEmpty { Text("Cast: " + details.cast).font(.caption) }
            }
            Section {
                if !isSeries {
                    NavigationLink(resume > 0 ? "Resume from \(resume / 60) min" : "Play") {
                        PlayerView(channel: item, queue: queue)
                    }
                    if resume > 0 {
                        Button("Forget my place") { store.forgetResume(item); resume = 0 }
                    }
                }
                Button(store.favourites.contains(store.key(item)) ? "Remove from favourites" : "Add to favourites") {
                    store.toggleFavourite(item)
                }
            }
            ForEach(seasons, id: \.self) { season in
                Section(season) {
                    ForEach(episodes.filter { $0.group == season }) { e in
                        NavigationLink(e.name) { PlayerView(channel: e, queue: episodes) }
                    }
                }
            }
            if isSeries && loading { ProgressView() }
            if let message {
                Text(message)
                Button("Try again") { Task { await load() } }
            }
        }
        .navigationTitle(item.name)
        .webStyle()
        .onAppear { resume = store.resumeSeconds(item) }
        .task { await load() }
    }

    private func load() async {
        message = nil
        loading = true
        defer { loading = false }
        do {
            let result = try await store.details(of: item)
            details = result.details
            episodes = result.episodes
            if isSeries && episodes.isEmpty { message = "No episodes found." }
        } catch { message = error.localizedDescription }
    }
}
