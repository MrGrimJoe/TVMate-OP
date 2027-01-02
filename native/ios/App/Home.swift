import SwiftUI

struct ChannelLabel: View {
    let c: Channel
    var body: some View {
        HStack {
            Logo(url: c.logo, tall: c.kind != .live)
            VStack(alignment: .leading) {
                Text(c.name)
                Text(c.kind.rawValue).font(.caption).foregroundStyle(.secondary)
            }
        }
    }
}

struct HomeView: View {
    @EnvironmentObject var store: Store
    @State private var search = ""
    @State private var recent: [Channel] = []
    @AppStorage("favouritesFirst") private var favouritesFirst = false
    @AppStorage("showRecent") private var showRecent = true
    @AppStorage("showFavourites") private var showFavourites = true

    var body: some View {
        let open = store.channels.filter { !store.locked.contains($0.group) }
        NavigationStack {
            List {
                if search.isEmpty {
                    NavigationLink("TV guide") { GuideView() }
                    let resumeList = showRecent ? recent.filter { !store.locked.contains($0.group) } : []
                    let starred = !showFavourites ? [] : open.filter { store.favourites.contains(store.key($0)) }
                    if favouritesFirst { section("Favourites", starred) }
                    section("Continue watching", resumeList)
                    if !favouritesFirst { section("Favourites", starred) }
                } else {
                    section("Results", Array(open.filter { $0.name.localizedCaseInsensitiveContains(search) }.prefix(200)))
                }
            }
            .searchable(text: $search, prompt: "Search everything")
            .navigationTitle("Home")
            .navigationDestination(for: Channel.self) { c in
                if c.kind == .live || (c.kind == .series && c.seriesID == nil) { PlayerView(channel: c) } else { DetailsView(item: c) }
            }
            .onAppear { recent = store.recent() }
        }
    }

    @ViewBuilder private func section(_ title: String, _ items: [Channel]) -> some View {
        if !items.isEmpty {
            Section(title) {
                ForEach(items, id: \.self) { c in NavigationLink(value: c) { ChannelLabel(c: c) } }
            }
        }
    }
}

