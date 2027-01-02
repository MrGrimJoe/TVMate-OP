import SwiftUI

#if os(tvOS)
let posterWidth: CGFloat = 220
#else
let posterWidth: CGFloat = 112
#endif

extension View {
    /// One destination for every card and row in a stack.
    func opens(_ queue: @escaping (Channel) -> [Channel]) -> some View {
        navigationDestination(for: Channel.self) { c in
            if c.kind == .live || (c.kind == .series && c.seriesID == nil) { PlayerView(channel: c, queue: queue(c)) }
            else { DetailsView(item: c, queue: queue(c)) }
        }
    }

    /// Search and Settings sit top right on every tab, as on Android.
    func appBar() -> some View {
        toolbar {
            ToolbarItemGroup(placement: .navigationBarTrailing) {
                NavigationLink { SearchView() } label: { Image(systemName: "magnifyingglass") }.accessibilityLabel("Search")
                NavigationLink { SettingsView() } label: { Image(systemName: "gearshape") }.accessibilityLabel("Settings")
            }
        }
    }
}

extension Store {
    var open: [Channel] { channels.filter { !locked.contains($0.group) } }
    func neighbours(_ c: Channel) -> [Channel] { open.filter { $0.kind == c.kind && $0.group == c.group } }
}

/// Groups in the order the provider lists them.
func grouped(_ items: [Channel]) -> [(name: String, items: [Channel])] {
    var order: [String] = [], map: [String: [Channel]] = [:]
    for c in items {
        if map[c.group] == nil { order.append(c.group) }
        map[c.group, default: []].append(c)
    }
    return order.map { ($0, map[$0] ?? []) }
}

struct PosterCard: View {
    let c: Channel
    @EnvironmentObject var store: Store
    var body: some View {
        NavigationLink(value: c) {
            VStack(alignment: .leading, spacing: 6) {
                Color.gray.opacity(0.18)
                    .overlay {
                        AsyncImage(url: c.logo) { image in
                            image.resizable().aspectRatio(contentMode: c.kind == .live ? .fit : .fill)
                        } placeholder: { EmptyView() }
                    }
                    .frame(width: posterWidth, height: posterWidth * 1.5)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                Text(c.name).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            .frame(width: posterWidth)
        }
        #if os(tvOS)
        .buttonStyle(.card)
        #else
        .buttonStyle(.plain)
        #endif
        .contextMenu { Button("Add or remove favourite") { store.toggleFavourite(c) } }
    }
}

struct PosterRow: View {
    let title: String
    let items: [Channel]
    var body: some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(title).font(.headline).lineLimit(1)
                    Spacer()
                    if items.count > 8 {
                        NavigationLink("See all \(items.count)") { PosterGrid(title: title, items: items) }.font(.caption)
                    }
                }
                .padding(.horizontal)
                ScrollView(.horizontal, showsIndicators: false) {
                    LazyHStack(alignment: .top, spacing: 12) {
                        ForEach(items.prefix(40), id: \.self) { PosterCard(c: $0) }
                    }
                    .padding(.horizontal)
                }
            }
        }
    }
}

struct PosterGrid: View {
    let title: String
    let items: [Channel]
    var body: some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: posterWidth), spacing: 12)], spacing: 16) {
                ForEach(items, id: \.self) { PosterCard(c: $0) }
            }
            .padding(.horizontal)
        }
        .navigationTitle(title)
    }
}

/// Movies and Series: a row per group instead of a group picker.
struct CatalogueView: View {
    let kind: Kind
    @EnvironmentObject var store: Store
    var body: some View {
        let mine = store.open.filter { $0.kind == kind }
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 24) {
                    PosterRow(title: "Favourites", items: mine.filter { store.favourites.contains(store.key($0)) })
                    ForEach(grouped(mine), id: \.name) { PosterRow(title: $0.name, items: $0.items) }
                }
                .padding(.vertical)
            }
            .overlay { if mine.isEmpty { Text(store.loading ? "Loading…" : "Nothing here yet.").foregroundStyle(.secondary) } }
            .navigationTitle(kind.rawValue)
            .opens { store.neighbours($0) }
            .appBar()
            .refreshable { if let s = store.source { await store.load(s) } }
        }
    }
}

struct SearchView: View {
    @EnvironmentObject var store: Store
    @State private var search = ""
    var body: some View {
        let found = store.results(search)
        List {
            ForEach(found, id: \.self) { c in NavigationLink(value: c) { ChannelLabel(c: c) } }
            if !search.isEmpty && found.isEmpty { Text("Nothing found.").foregroundStyle(.secondary) }
        }
        .listStyle(.plain)
        .searchable(text: $search, prompt: "Search everything")
        .navigationTitle("Search")
        .task(id: search) { await store.searchPortal(search) }
    }
}
