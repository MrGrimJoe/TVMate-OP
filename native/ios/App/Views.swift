import SwiftUI
#if !os(tvOS)
import LocalAuthentication
#endif
import UniformTypeIdentifiers
#if os(tvOS)
import TVVLCKit
#else
import MobileVLCKit
#endif

@main struct TVMateApp: App {
    @StateObject private var store = Store()
    var body: some Scene {
        WindowGroup {
            Group { if store.source == nil { SignInView() } else { LibraryView() } }
                .environmentObject(store)
                .preferredColorScheme(.dark)
        }
    }
}

struct SignInView: View {
    @EnvironmentObject var store: Store
    @State private var s = Source()
    @State private var provider = false
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("What do you\nwant to watch?").font(.largeTitle.bold()).padding(.top, 30)
                    TextField("Playlist, provider or stream address", text: $s.address).keyboardType(.URL)
                    if provider {
                        TextField("Username (Xtream)", text: $s.user)
                        SecureField("Password", text: $s.pass)
                        TextField("MAC address (Stalker)", text: Binding(get: { s.mac ?? "" }, set: { s.mac = $0 }))
                    }
                    Button { Task { await store.load(s) } } label: {
                        Text(store.loading ? "Loading…" : "Continue").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(s.address.isEmpty || store.loading)
                    Button("Sign in to a provider") { provider.toggle() }.padding(.top, 20)
                    #if os(tvOS)
                    NavigationLink("Sign in with your phone") { PairView() }
                    #endif
                    if let e = store.error { Text(e).foregroundStyle(.red) }
                }
                .padding()
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                #if !os(tvOS)
                .textFieldStyle(.roundedBorder)
                #endif
            }
            .background(.black)
        }
    }
}

struct LibraryView: View {
    @EnvironmentObject var store: Store
    var body: some View {
        TabView {
            ForEach(Kind.allCases, id: \.self) { kind in
                ChannelsView(kind: kind).tabItem {
                    Label(kind.rawValue, systemImage: kind == .live ? "tv" : kind == .movie ? "film" : "rectangle.stack")
                }
            }
            LinkView().tabItem { Label("Link", systemImage: "link") }
        }
        .task { if store.channels.isEmpty, let s = store.source { await store.load(s) } }
    }
}

struct ChannelsView: View {
    let kind: Kind
    @EnvironmentObject var store: Store
    @State private var search = ""
    @State private var group = "All"
    @State private var about = false
    @State private var lock = false
    @State private var people = false
    var body: some View {
        let mine = store.channels.filter { $0.kind == kind && !store.locked.contains($0.group) }
        let shown = mine.filter {
            (group == "All" || $0.group == group) && (search.isEmpty || $0.name.localizedCaseInsensitiveContains(search))
        }
        NavigationStack {
            List(shown.sorted { store.favourites.contains(store.key($0)) && !store.favourites.contains(store.key($1)) }) { c in
                NavigationLink(value: c) {
                    HStack {
                        Text(c.name)
                        if store.favourites.contains(store.key(c)) { Spacer(); Image(systemName: "star.fill") }
                    }
                }
                .contextMenu { Button("Add or remove favourite") { store.toggleFavourite(c) } }
            }
                .listStyle(.plain)
                .searchable(text: $search)
                .navigationTitle(group == "All" ? kind.rawValue : group)
                .navigationDestination(for: Channel.self) { c in
                    if c.seriesID == nil { PlayerView(channel: c) } else { EpisodesView(series: c) }
                }
                .overlay {
                    if store.loading { ProgressView() } else if let e = store.error { Text(e).padding() }
                }
                .toolbar {
                    Menu("Groups") {
                        Picker("Group", selection: $group) {
                            ForEach(["All"] + Set(mine.map(\.group)).sorted(), id: \.self) { Text($0) }
                        }
                    }
                    Menu {
                        Button("Profiles") { people = true }
                        Button("Parental lock") { lock = true }
                        Button("About") { about = true }
                        Button("Sign out") { store.signOut() }
                    } label: { Image(systemName: "ellipsis.circle") }
                }
                .sheet(isPresented: $lock) { LockView() }
                .sheet(isPresented: $people) { ProfilesView() }
                .sheet(isPresented: $about) {
                    VStack(spacing: 16) {
                        Text("TVMate").font(.title)
                        Text("Playback uses VLCKit by VideoLAN, licensed under the GNU LGPL 2.1 or later.")
                        Text("Source: code.videolan.org/videolan/VLCKit")
                        Text("Licence: gnu.org/licenses/old-licenses/lgpl-2.1.html")
                    }.padding()
                }
                .refreshable { if let s = store.source { await store.load(s) } }
        }
    }
}

struct EpisodesView: View {
    let series: Channel
    @EnvironmentObject var store: Store
    @State private var episodes: [Channel] = []
    @State private var message: String? = "Loading…"
    var body: some View {
        List(episodes) { e in
            NavigationLink { PlayerView(channel: e) } label: {
                VStack(alignment: .leading) {
                    Text(e.name)
                    Text(e.group).font(.caption).foregroundStyle(.secondary)
                }
            }
        }
        .overlay { if let message { Text(message).padding() } }
        .navigationTitle(series.name)
        .task {
            do {
                episodes = try await store.episodes(of: series)
                message = episodes.isEmpty ? "No episodes found." : nil
            } catch { message = error.localizedDescription }
        }
    }
}

struct PlayerView: View {
    let channel: Channel
    @EnvironmentObject var store: Store
    @State private var guide: [String] = []
    @State private var player = VLCMediaPlayer()
    @State private var paused = false
    @State private var tracks = false
    @State private var schedule: [String] = []
    @State private var showSchedule = false
    @State private var position = 0.0
    @State private var seeking = false
    private let clock = Timer.publish(every: 1, on: .main, in: .common).autoconnect()
    var body: some View {
        VStack {
            VideoSurface(player: player)
            if !guide.isEmpty { Text(guide.joined(separator: "  •  next: ")).font(.caption) }
            #if !os(tvOS)
            if channel.kind != .live {
                Slider(value: $position) { editing in
                    seeking = editing
                    if !editing { player.position = Float(position) }
                }.padding(.horizontal)
            }
            #endif
            HStack(spacing: 40) {
                if channel.kind != .live { Button { player.jumpBackward(10) } label: { Image(systemName: "gobackward.10") } }
                Button { toggle() } label: { Image(systemName: paused ? "play.fill" : "pause.fill") }
                if channel.kind != .live { Button { player.jumpForward(10) } label: { Image(systemName: "goforward.10") } }
                if !guide.isEmpty {
                    Button { Task { schedule = await store.guide(for: channel, full: true); showSchedule = true } } label: {
                        Image(systemName: "list.bullet")
                    }
                }
                Button { tracks = true } label: { Image(systemName: "captions.bubble") }
            }.padding()
        }
        .background(.black)
        .navigationTitle(channel.name)
        #if os(tvOS)
        .onPlayPauseCommand { toggle() }
        #else
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .task { guide = await store.guide(for: channel) }
        .sheet(isPresented: $showSchedule) { List(schedule, id: \.self) { Text($0) } }
        .sheet(isPresented: $tracks) { TracksView(player: player) }
        .onReceive(clock) { _ in
            if !seeking { position = Double(player.position) }
            // Saved as it plays, so closing the app keeps the place.
            if player.isPlaying { store.remember(channel, seconds: Int(player.time.intValue) / 1000, position: player.position) }
        }
        .task {
            guard let url = try? await store.playURL(channel), !Task.isCancelled else { return }
            let media = VLCMedia(url: url)
            if channel.cmd != nil { media.addOption(":http-user-agent=\(Stalker.agent)") }
            let start = channel.kind == .live ? 0 : store.resumeSeconds(channel)
            if start > 0 { media.addOption(":start-time=\(start)") }
            player.media = media
            player.play()
            paused = false
        }
        .onDisappear {
            store.remember(channel, seconds: Int(player.time.intValue) / 1000, position: player.position)
            player.stop()
        }
    }

    private func toggle() { paused ? player.play() : player.pause(); paused.toggle() }
}

struct LinkView: View {
    @EnvironmentObject var store: Store
    @State private var name = ""
    @State private var address = ""
    var body: some View {
        NavigationStack {
            Form {
                Section("Add a camera or link") {
                    TextField("Name", text: $name)
                    TextField("Address (rtsp, http…)", text: $address)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button("Save") {
                        store.links.append(SavedLink(name: name.isEmpty ? "Camera" : name, address: address))
                        name = ""; address = ""
                    }.disabled(URL(string: address)?.scheme == nil)
                }
                Section("Saved") {
                    ForEach(store.links) { link in
                        if let url = URL(string: link.address) {
                            NavigationLink(link.name) {
                                PlayerView(channel: Channel(id: -1, name: link.name, group: "", url: url))
                            }
                            .contextMenu { Button("Remove") { store.links.removeAll { $0.id == link.id } } }
                        }
                    }
                }
            }.navigationTitle("Links")
        }
    }
}

struct ProfilesView: View {
    @EnvironmentObject var store: Store
    @State private var name = ""
    var body: some View {
        Form {
            Picker("Profile", selection: $store.profile) {
                Text("Main").tag("")
                ForEach(store.profiles, id: \.self) { Text($0).tag($0) }
            }.pickerStyle(.inline)
            TextField("New profile name", text: $name)
            Button("Add") { store.profiles.append(name); store.profile = name; name = "" }
                .disabled(name.isEmpty || name == "Main" || store.profiles.contains(name))
        }
    }
}

struct LockView: View {
    @EnvironmentObject var store: Store
    @AppStorage("pin") private var pin = ""
    // Set when the PIN came from a phone.
    @AppStorage("pinHash") private var pinHash = ""
    private var hasPin: Bool { !pin.isEmpty || !pinHash.isEmpty }
    private func right(_ entry: String) -> Bool { pin.isEmpty ? PinHash.matches(entry, pinHash) : entry == pin }
    @State private var entry = ""
    @State private var open = false
    #if os(tvOS)
    @State private var unlocked = true
    #else
    // A device with no passcode has nothing to ask for, the same as on Android.
    @State private var unlocked = !LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)

    private func unlock() async -> Bool {
        (try? await LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Set up the parental lock")) ?? false
    }
    #endif
    var body: some View {
        Form {
            if open {
                ForEach(Set(store.channels.map(\.group)).sorted(), id: \.self) { g in
                    Toggle(g, isOn: Binding(get: { store.locked.contains(g) },
                                            set: { if $0 { store.locked.insert(g) } else { store.locked.remove(g) } }))
                }
            } else {
                SecureField(!hasPin ? "Choose a PIN (4 digits or more)" : "PIN", text: $entry).keyboardType(.numberPad)
                Button("Continue") {
                    if hasPin { open = right(entry) }
                    else if entry.count >= 4 { pin = entry; open = true }
                    entry = ""
                }.disabled(!hasPin && !unlocked)
                #if !os(tvOS)
                if hasPin { Button("Use this device's passcode or Face ID") { Task { open = await unlock() } } }
                else if !unlocked { Button("Unlock this device to make a PIN") { Task { unlocked = await unlock() } } }
                #endif
            }
        }
    }
}

