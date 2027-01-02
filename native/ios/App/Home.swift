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

    var body: some View {
        let open = store.channels.filter { !store.locked.contains($0.group) }
        NavigationStack {
            List {
                if search.isEmpty {
                    NavigationLink("TV guide") { GuideView() }
                    section("Continue watching", recent.filter { !store.locked.contains($0.group) })
                    section("Favourites", open.filter { store.favourites.contains(store.key($0)) })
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

struct GuideView: View {
    @EnvironmentObject var store: Store
    var body: some View {
        let live = store.channels.filter { $0.kind == .live && !store.locked.contains($0.group) }
        List(live) { c in
            NavigationLink { PlayerView(channel: c, queue: live) } label: { GuideRow(c: c) }
        }
        .navigationTitle("TV guide")
    }
}

/// Loads a channel's programmes only when its row is on screen.
struct GuideRow: View {
    let c: Channel
    @EnvironmentObject var store: Store
    @State private var lines: [String] = []
    var body: some View {
        VStack(alignment: .leading) {
            Text(c.name)
            if let now = lines.first { Text("Now: \(now)").font(.caption) }
            if lines.count > 1 { Text("Next: \(lines[1])").font(.caption).foregroundStyle(.secondary) }
        }
        .task(id: store.epg.count) { lines = await store.guide(for: c) }
    }
}
