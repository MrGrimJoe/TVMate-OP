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
    @State private var recent: [Channel] = []
    @State private var featured: Channel?
    @AppStorage("favouritesFirst") private var favouritesFirst = false
    @AppStorage("showRecent") private var showRecent = true
    @AppStorage("showFavourites") private var showFavourites = true

    var body: some View {
        let open = store.open
        let resume = showRecent ? recent.filter { !store.locked.contains($0.group) } : []
        let starred = showFavourites ? open.filter { store.favourites.contains(store.key($0)) } : []
        // Groups the person has watched or starred come first.
        let liked = Set((recent + starred).map(\.group))
        let movies = rows(open, .movie, liked)
        let shows = rows(open, .series, liked)
        NavigationStack {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 24) {
                    if let f = featured, !store.locked.contains(f.group) { hero(f) }
                    if favouritesFirst { PosterRow(title: "Favourites", items: starred) }
                    PosterRow(title: "Continue watching", items: resume)
                    if !favouritesFirst { PosterRow(title: "Favourites", items: starred) }
                    NavigationLink("TV guide") { GuideView() }.padding(.horizontal)
                    ForEach(movies, id: \.name) { PosterRow(title: $0.name, items: $0.items) }
                    ForEach(shows, id: \.name) { PosterRow(title: $0.name, items: $0.items) }
                }
                .padding(.bottom)
            }
            .navigationTitle("Home")
            .opens { store.neighbours($0) }
            .appBar()
            .onAppear { recent = store.recent(); pick() }
            .onChange(of: store.channels.count) { _ in pick() }
        }
    }

    private func rows(_ items: [Channel], _ kind: Kind, _ liked: Set<String>) -> [(name: String, items: [Channel])] {
        let all = grouped(items.filter { $0.kind == kind })
        return Array((all.filter { liked.contains($0.name) } + all.filter { !liked.contains($0.name) }).prefix(4))
    }

    private func pick() {
        if let f = featured, store.channels.contains(f) { return }
        featured = store.open.filter { $0.kind != .live && $0.logo != nil }.randomElement()
    }

    private func hero(_ f: Channel) -> some View {
        Color.gray.opacity(0.18)
            .frame(height: posterWidth * 3)
            .overlay { AsyncImage(url: f.logo) { $0.resizable().scaledToFill() } placeholder: { EmptyView() } }
            .clipped()
            .overlay { LinearGradient(colors: [.clear, .black.opacity(0.9)], startPoint: .center, endPoint: .bottom) }
            .overlay(alignment: .bottomLeading) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(f.group).font(.caption)
                    Text(f.name).font(.title2.bold()).lineLimit(2)
                    HStack {
                        if f.seriesID == nil {
                            NavigationLink { PlayerView(channel: f) } label: { Label("Play", systemImage: "play.fill") }
                                .buttonStyle(.borderedProminent)
                        }
                        NavigationLink("Details", value: f).buttonStyle(.bordered)
                    }
                }
                .foregroundStyle(.white)
                .padding()
            }
    }
}
