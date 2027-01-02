#if os(tvOS)
import SwiftUI
import TVVLCKit

/// The web app's colours (src/index.css).
private enum Web {
    static let inset = Color(red: 0x14 / 255, green: 0x14 / 255, blue: 0x16 / 255)
    static let surface = Color(red: 0x1c / 255, green: 0x1c / 255, blue: 0x1e / 255)
    static let elevated = Color(red: 0x2c / 255, green: 0x2c / 255, blue: 0x2e / 255)
    static let hover = Color(red: 0x3a / 255, green: 0x3a / 255, blue: 0x3c / 255)
    static let borderSubtle = Color.white.opacity(0.07)
    static let borderStrong = Color.white.opacity(0.14)
    static let label = Color(red: 0xf5 / 255, green: 0xf5 / 255, blue: 0xf7 / 255)
    static let label2 = Color(red: 0xae / 255, green: 0xae / 255, blue: 0xb2 / 255)
    static let label3 = Color(red: 0x98 / 255, green: 0x98 / 255, blue: 0x9f / 255)
    static let accent = Color(red: 0x0a / 255, green: 0x6c / 255, blue: 0xdb / 255)
    static let accentText = Color(red: 0x4d / 255, green: 0xa3 / 255, blue: 0xff / 255)
}

/// Flat rows matching the web app's elevated hover state and 2px accent-text focus ring.
struct RowStyle: ButtonStyle {
    var selected = false
    func makeBody(configuration: Configuration) -> some View { Row(configuration: configuration, selected: selected) }

    private struct Row: View {
        let configuration: Configuration
        let selected: Bool
        @Environment(\.isFocused) private var focused
        var body: some View {
            configuration.label
                .padding(.horizontal, 24).padding(.vertical, 16)
                .foregroundStyle(focused || selected ? Web.label : Web.label2)
                .background(
                    selected ? Web.accent : focused ? Web.elevated : Color.clear,
                    in: RoundedRectangle(cornerRadius: 12)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 12)
                        .strokeBorder(focused ? Web.accentText : .clear, lineWidth: 2)
                )
                .scaleEffect(configuration.isPressed ? 0.98 : focused ? 1.02 : 1.0)
                .animation(.easeOut(duration: 0.12), value: focused)
        }
    }
}

/// A sidebar and a content pane, as the web app has on wide screens.
struct TVRoot: View {
    @EnvironmentObject var store: Store
    @State private var section = UserDefaults.standard.string(forKey: "demoSection") ?? "Home"

    var body: some View {
        NavigationStack {
            HStack(spacing: 0) {
                sidebar.focusSection()
                Group {
                    switch section {
                    case "Live TV": TVLive()
                    #if DEBUG
                    case "Player": if let c = store.channels.first { PlayerView(channel: c, queue: store.channels) }
                    #endif
                    case "Movies": TVCatalogue(kind: .movie)
                    case "Series": TVCatalogue(kind: .series)
                    default: TVHome()
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .overlay {
                    if store.loading && store.channels.isEmpty { ProgressView() }
                    else if let e = store.error, store.channels.isEmpty { Text(e).foregroundStyle(Web.label2) }
                }
                .focusSection()
            }
            .background(Color.black)
            .ignoresSafeArea(edges: [.leading, .vertical])
            .opens { store.neighbours($0) }
        }
        .tint(Web.accent)
        .preferredColorScheme(.dark)
        .task { if store.channels.isEmpty, let s = store.source { await store.load(s) } }
    }

    private var sidebar: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("TVMate").font(.title3.bold()).foregroundStyle(Web.label).padding(.leading, 24).padding(.bottom, 32)
            NavigationLink { TVSearch(section: section) } label: { label("Search", "magnifyingglass") }.buttonStyle(RowStyle())
            item("Home", "house")
            item("Live TV", "tv")
            NavigationLink { GuideView() } label: { label("TV Guide", "calendar") }.buttonStyle(RowStyle())
            NavigationLink { TVCameras() } label: { label("Cameras", "video") }.buttonStyle(RowStyle())
            item("Movies", "film")
            item("Series", "rectangle.stack")
            Spacer()
            NavigationLink { TVHistory() } label: { label("History", "clock") }.buttonStyle(RowStyle())
            NavigationLink { LinkView(embedded: true) } label: { label("Links", "link") }.buttonStyle(RowStyle())
            NavigationLink { SettingsView() } label: { label("Settings", "gearshape") }.buttonStyle(RowStyle())
        }
        .padding(.horizontal, 32).padding(.vertical, 60)
        .frame(width: 360)
        .background(Web.inset)
        .overlay(alignment: .trailing) { Rectangle().fill(Web.borderSubtle).frame(width: 1) }
    }

    private func label(_ text: String, _ icon: String) -> some View {
        Label(text, systemImage: icon).frame(maxWidth: .infinity, alignment: .leading)
    }

    private func item(_ text: String, _ icon: String) -> some View {
        Button { section = text } label: { label(text, icon) }.buttonStyle(RowStyle(selected: section == text))
    }
}

/// The last 20 things watched on this profile.
private struct TVHistory: View {
    @EnvironmentObject var store: Store
    @State private var items: [Channel] = []

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 8) {
                if items.isEmpty { Text("Nothing watched yet.").foregroundStyle(Web.label2) }
                ForEach(items, id: \.self) { TVResult(c: $0) }
                if !items.isEmpty { Button("Clear watch history") { History.clear(); items = [] }.buttonStyle(RowStyle()) }
            }
            .padding(48)
        }
        .background(Color.black)
        .navigationTitle("History")
        .onAppear { items = store.recent().filter { !store.isLocked($0) } }
    }
}

private struct TVResult: View {
    let c: Channel
    var body: some View {
        NavigationLink(value: c) { ChannelLabel(c: c).frame(maxWidth: .infinity, alignment: .leading) }
            .buttonStyle(RowStyle())
    }
}

private struct TVSearch: View {
    @EnvironmentObject var store: Store
    @State private var text = ""
    let section: String

    private var kind: Kind? {
        switch section {
        case "Live TV": return .live
        case "Movies": return .movie
        case "Series": return .series
        default: return nil
        }
    }

    var body: some View {
        let found = store.results(text).filter { kind == nil || $0.kind == kind }
        ScrollView {
            LazyVStack(spacing: 8) {
                ForEach(found, id: \.self) { TVResult(c: $0) }
                if !text.isEmpty && found.isEmpty { Text("Nothing found.").foregroundStyle(Web.label2) }
            }
            .padding(48)
        }
        .background(Color.black)
        .searchable(text: $text, prompt: kind == nil ? "Search everything" : "Search \(section)")
        .task(id: text) { await store.searchPortal(text) }
    }
}

/// Up to four saved links at once, muted. Selecting one opens it full screen.
private struct TVCameras: View {
    @EnvironmentObject var store: Store

    private var feeds: [(id: UUID, name: String, url: URL)] {
        store.links.compactMap { link in
            guard link.drm == nil, let url = URL(string: link.address), embedURL(url) == nil, !isWHEP(url) else { return nil }
            return (link.id, link.name, url)
        }
    }

    var body: some View {
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 32) {
            ForEach(Array(feeds.prefix(4)), id: \.id) { feed in
                NavigationLink {
                    if isSnapshot(feed.url) { SnapshotView(url: feed.url) }
                    else { PlayerView(channel: Channel(id: -1, name: feed.name, group: "", url: feed.url)) }
                } label: {
                    VStack {
                        if isSnapshot(feed.url) { SnapshotView(url: feed.url) } else { TVFeed(url: feed.url) }
                        Text(feed.name).lineLimit(1)
                    }
                    .frame(height: 440)
                }
                .buttonStyle(.card)
            }
        }
        .padding(48)
        .overlay { if feeds.isEmpty { Text("Add camera addresses under Links.").foregroundStyle(Web.label2) } }
        .navigationTitle("Cameras")
    }
}

private struct TVFeed: View {
    let url: URL
    @State private var player = VLCMediaPlayer()

    var body: some View {
        VideoSurface(player: player)
            .onAppear {
                player.media = VLCMedia(url: url)
                player.play()
                player.audio?.isMuted = true
            }
            .onDisappear { player.stop() }
    }
}

private struct TVHome: View {
    @EnvironmentObject var store: Store
    @State private var recent: [Channel] = []
    @State private var featured: Channel?
    @AppStorage("showRecent") private var showRecent = true
    @AppStorage("showFavourites") private var showFavourites = true
    @AppStorage("favouritesFirst") private var favouritesFirst = false

    var body: some View {
        let open = store.open
        let resume = showRecent ? recent.filter { !store.isLocked($0) } : []
        let starred = showFavourites ? open.filter { store.favourites.contains(store.key($0)) } : []
        // Groups the person has watched or starred come first, matching the web app.
        let liked = Set((recent + starred).map(\.group))
        let movies = sortedRows(open, .movie, liked)
        let shows = sortedRows(open, .series, liked)
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 48) {
                if let f = featured, !store.isLocked(f) { hero(f) }
                if favouritesFirst { PosterRow(title: "Favourites", items: starred) }
                PosterRow(title: "Continue watching", items: resume)
                if !favouritesFirst { PosterRow(title: "Favourites", items: starred) }
                ForEach(movies, id: \.name) { PosterRow(title: $0.name, items: $0.items) }
                ForEach(shows, id: \.name) { PosterRow(title: $0.name, items: $0.items) }
            }
            .padding(.bottom, 48)
        }
        .onAppear { recent = store.recent(); pick() }
        .onChange(of: store.channels.count) { pick() }
    }

    private func sortedRows(_ items: [Channel], _ kind: Kind, _ liked: Set<String>) -> [(name: String, items: [Channel])] {
        let all = grouped(items.filter { $0.kind == kind })
        return Array((all.filter { liked.contains($0.name) } + all.filter { !liked.contains($0.name) }).prefix(4))
    }

    private func pick() {
        if let f = featured, store.channels.contains(f) { return }
        featured = store.open.filter { $0.kind != .live && $0.logo != nil }.randomElement()
    }

    private func hero(_ f: Channel) -> some View {
        ZStack(alignment: .bottomLeading) {
            AsyncImage(url: f.logo) { $0.resizable().scaledToFill() } placeholder: { Web.surface }
                .frame(maxWidth: .infinity)
                .frame(height: 540)
                .clipped()
            LinearGradient(colors: [.clear, Color.black.opacity(0.6), Color.black], startPoint: .top, endPoint: .bottom)
            LinearGradient(colors: [Color.black.opacity(0.85), Color.black.opacity(0.3), .clear], startPoint: .leading, endPoint: .trailing)
            VStack(alignment: .leading, spacing: 16) {
                Text(f.group.uppercased())
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Web.accentText)
                    .padding(.horizontal, 12).padding(.vertical, 6)
                    .background(Web.surface.opacity(0.85), in: Capsule())
                    .overlay(Capsule().strokeBorder(Web.borderStrong, lineWidth: 1))
                Text(f.name).font(.largeTitle.bold()).foregroundStyle(Web.label).lineLimit(2)
                HStack(spacing: 40) {
                    if f.seriesID == nil {
                        NavigationLink { PlayerView(channel: f) } label: { Label("Play", systemImage: "play.fill") }
                            .buttonStyle(RowStyle(selected: true))
                    }
                    NavigationLink("Details", value: f)
                        .buttonStyle(RowStyle())
                }
            }
            .padding(48)
        }
        .frame(height: 540)
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .padding(.horizontal, 48)
        .padding(.top, 32)
        .focusSection()
    }
}

private struct TVCatalogue: View {
    let kind: Kind
    @EnvironmentObject var store: Store

    var body: some View {
        let mine = store.open.filter { $0.kind == kind }
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 48) {
                Text(kind.rawValue).font(.title2.bold()).foregroundStyle(Web.label).padding(.horizontal)
                PosterRow(title: "Favourites", items: mine.filter { store.favourites.contains(store.key($0)) })
                ForEach(grouped(mine), id: \.name) { PosterRow(title: $0.name, items: $0.items) }
            }
            .padding(.vertical, 48)
        }
    }
}

/// Categories beside the channel rows.
private struct TVLive: View {
    @EnvironmentObject var store: Store
    @State private var group = "All"

    var body: some View {
        let mine = store.open.filter { $0.kind == .live }
        let names = ["All"] + Set(mine.map(\.group)).sorted()
        let shown = mine.filter { group == "All" || $0.group == group }
        let ordered = shown.filter { store.favourites.contains(store.key($0)) }
            + shown.filter { !store.favourites.contains(store.key($0)) }
        HStack(alignment: .top, spacing: 32) {
            ScrollView {
                LazyVStack(spacing: 8) {
                    ForEach(names, id: \.self) { name in
                        Button { group = name } label: {
                            Text(name).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .buttonStyle(RowStyle(selected: group == name))
                    }
                }
            }
            .frame(width: 340)
            .focusSection()
            ScrollView {
                LazyVStack(spacing: 8) {
                    ForEach(Array(ordered.enumerated()), id: \.element.id) { idx, c in
                        NavigationLink(value: c) {
                            HStack(spacing: 20) {
                                Text("\(idx + 1)")
                                    .font(.callout.monospacedDigit())
                                    .foregroundStyle(Web.label3)
                                    .frame(width: 52, alignment: .trailing)
                                Logo(url: c.logo, tall: false)
                                Text(c.name).lineLimit(1)
                                Spacer()
                                if store.favourites.contains(store.key(c)) {
                                    Image(systemName: "star.fill").foregroundStyle(Web.accentText)
                                }
                            }
                        }
                        .buttonStyle(RowStyle())
                        .contextMenu { Button("Add or remove favourite") { store.toggleFavourite(c) } }
                    }
                }
            }
            .focusSection()
        }
        .padding(48)
    }
}
#endif
