import SwiftUI

/// Channels down the side, a two-hour window of programmes across.
struct GuideView: View {
    init() {}
    @EnvironmentObject var store: Store
    @State private var from = GuideView.halfHour()
    static func halfHour() -> Date { Date(timeIntervalSince1970: (Date().timeIntervalSince1970 / 1800).rounded(.down) * 1800) }
    private let span: TimeInterval = 7200

    var body: some View {
        let live = store.channels.filter { $0.kind == .live && !store.isLocked($0) }
        List {
            HStack {
                Button("Earlier") { from.addTimeInterval(-span) }.disabled(from <= GuideView.halfHour())
                Spacer()
                Text("\(from.formatted(date: .abbreviated, time: .shortened)) – \(from.addingTimeInterval(span).formatted(date: .omitted, time: .shortened))")
                    .font(.caption)
                Spacer()
                Button("Later") { from.addTimeInterval(span) }
            }
            .buttonStyle(.bordered)
            ForEach(live) { c in
                NavigationLink { PlayerView(channel: c, queue: live) } label: { GuideRow(c: c, from: from, span: span) }
            }
        }
        .listStyle(.plain)
        .navigationTitle("TV guide")
        .webStyle()
    }
}

/// Loads a channel's programmes only when its row is on screen.
struct GuideRow: View {
    let c: Channel
    let from: Date
    let span: TimeInterval
    @EnvironmentObject var store: Store
    @State private var list: [Programme] = []

    var body: some View {
        HStack {
            Text(c.name).font(.caption).lineLimit(2).frame(width: 90, alignment: .leading)
            GeometryReader { g in
                let end = from.addingTimeInterval(span)
                let shown = list.filter { $0.stop > from && $0.start < end }
                ZStack(alignment: .leading) {
                    if shown.isEmpty { Text("No information").font(.caption2).foregroundStyle(.secondary) }
                    ForEach(shown, id: \.start) { p in
                        let x = max(0, p.start.timeIntervalSince(from)) / span * g.size.width
                        let width = (min(p.stop, end).timeIntervalSince(max(p.start, from))) / span * g.size.width
                        Text(p.title).font(.caption2).lineLimit(2).padding(.horizontal, 4)
                            .frame(width: max(0, width - 2), height: g.size.height, alignment: .leading)
                            .background((p.start <= Date() && p.stop > Date() ? Color.accentColor : .gray).opacity(0.25))
                            .clipShape(RoundedRectangle(cornerRadius: 4))
                            .offset(x: x)
                    }
                }
                .frame(width: g.size.width, height: g.size.height, alignment: .leading)
            }
            .frame(height: 44)
        }
        .task(id: store.epg.count) { list = await store.programmes(for: c) }
    }
}
