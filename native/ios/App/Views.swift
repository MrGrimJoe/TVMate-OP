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
    @AppStorage("theme") private var theme = "dark"
    var body: some Scene {
        WindowGroup {
            Group { if store.source == nil { SignInView() } else { LibraryView() } }
                .environmentObject(store)
                .preferredColorScheme(theme == "system" ? nil : theme == "light" ? .light : .dark)
        }
    }
}

struct SignInView: View {
    @EnvironmentObject var store: Store
    @State private var s = Source()
    @State private var provider = false
    var adding = false
    @Environment(\.dismiss) private var dismiss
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
                    Button { Task {
                        await store.load(s)
                        if adding && store.error == nil { dismiss() }
                    } } label: {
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
    // The screenshot build opens on the channel list.
    @State private var tab = UserDefaults.standard.bool(forKey: "demo") ? "Live TV" : "Home"
    var body: some View {
        TabView(selection: $tab) {
            HomeView().tabItem { Label("Home", systemImage: "house") }.tag("Home")
            ForEach(Kind.allCases, id: \.self) { kind in
                ChannelsView(kind: kind).tabItem {
                    Label(kind.rawValue, systemImage: kind == .live ? "tv" : kind == .movie ? "film" : "rectangle.stack")
                }.tag(kind.rawValue)
            }
            LinkView().tabItem { Label("Link", systemImage: "link") }.tag("Link")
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
    @State private var sources = false
    @State private var settings = false
    var body: some View {
        let mine = store.channels.filter { $0.kind == kind && !store.locked.contains($0.group) }
        let shown = mine.filter {
            (group == "All" || $0.group == group) && (search.isEmpty || $0.name.localizedCaseInsensitiveContains(search))
        }
        let ordered = shown.sorted { store.favourites.contains(store.key($0)) && !store.favourites.contains(store.key($1)) }
        NavigationStack {
            List(ordered) { c in
                NavigationLink(value: c) {
                    HStack {
                        Logo(url: c.logo, tall: kind != .live)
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
                    if c.kind == .live || (c.kind == .series && c.seriesID == nil) { PlayerView(channel: c, queue: ordered) } else { DetailsView(item: c, queue: ordered) }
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
                        Button("Settings") { settings = true }
                        Button("Profiles") { people = true }
                        Button("Parental lock") { lock = true }
                        Button("About") { about = true }
                        Button("Sources") { sources = true }
                    } label: { Image(systemName: "ellipsis.circle") }
                }
                .sheet(isPresented: $sources) { SourcesView() }
                .sheet(isPresented: $settings) { SettingsView() }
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

struct SettingsView: View {
    @AppStorage("theme") private var theme = "dark"
    @AppStorage("subtitleSize") private var size = 100
    @AppStorage("showRecent") private var recent = true
    @AppStorage("showFavourites") private var favourites = true
    @AppStorage("favouritesFirst") private var favouritesFirst = false
    var body: some View {
        NavigationStack {
            Form {
                Picker("Appearance", selection: $theme) {
                    Text("System").tag("system")
                    Text("Light").tag("light")
                    Text("Dark").tag("dark")
                }
                Picker("Subtitle size", selection: $size) {
                    Text("Small").tag(75)
                    Text("Normal").tag(100)
                    Text("Large").tag(150)
                    Text("Extra large").tag(200)
                }
                Section("Home") {
                    Toggle("Continue watching", isOn: $recent)
                    Toggle("Favourites", isOn: $favourites)
                    Toggle("Favourites first", isOn: $favouritesFirst)
                }
                if !ProviderAPI.base.isEmpty { NavigationLink("Add from a provider invitation") { InvitationView() } }
                #if os(iOS)
                TransferSections()
                #endif
            }
            .navigationTitle("Settings")
        }
    }
}

struct Logo: View {
    let url: URL?
    let tall: Bool
    var body: some View {
        if let url {
            AsyncImage(url: url) { $0.resizable().scaledToFit() } placeholder: { Color.gray.opacity(0.2) }
                .frame(width: 48, height: tall ? 68 : 36)
        }
    }
}

struct SourcesView: View {
    @EnvironmentObject var store: Store
    @State private var adding = false
    var body: some View {
        Form {
            ForEach(store.sources, id: \.self) { s in
                Button { Task { await store.use(s) } } label: {
                    HStack {
                        Text(s.title)
                        Spacer()
                        if store.source?.sameAccount(s) == true { Image(systemName: "checkmark") }
                    }
                }
                .contextMenu { Button("Remove") { Task { await store.remove(s) } } }
            }
            Button("Add a source") { adding = true }
            if store.loading { ProgressView() }
            if let e = store.error { Text(e).foregroundStyle(.red) }
        }
        .sheet(isPresented: $adding) { SignInView(adding: true) }
    }
}

struct PlayerView: View {
    let channel: Channel
    let queue: [Channel]
    init(channel: Channel, queue: [Channel] = []) {
        self.channel = channel
        self.queue = queue
    }
    @EnvironmentObject var store: Store
    @State private var picked: Channel?
    @State private var guide: [String] = []
    @State private var player = VLCMediaPlayer()
    @State private var paused = false
    @State private var tracks = false
    @State private var schedule: [String] = []
    @State private var showSchedule = false
    @State private var position = 0.0
    @State private var seeking = false
    @State private var speed: Float = 1
    @State private var ratio = ""
    @State private var sleepMinutes = 0
    @State private var sleepAt: Date?
    private let clock = Timer.publish(every: 1, on: .main, in: .common).autoconnect()
    @State private var visible = true
    @State private var attempts = 0
    @State private var stalled = 0
    @State private var lastTime: Int32 = -1
    @State private var failure: String?
    private var now: Channel { picked ?? channel }

    var body: some View {
        VStack {
            VideoSurface(player: player)
            if let failure {
                Text(failure).foregroundStyle(.white)
                Button("Try again") { attempts = 0; Task { await start(now) } }
            }
            if !guide.isEmpty { Text(guide.joined(separator: "  •  next: ")).font(.caption) }
            #if !os(tvOS)
            if now.kind != .live {
                Slider(value: $position) { editing in
                    seeking = editing
                    if !editing { player.position = Float(position) }
                }.padding(.horizontal)
            }
            #endif
            controls.padding()
        }
        .background(.black)
        .navigationTitle(now.name)
        #if os(tvOS)
        .onPlayPauseCommand { toggle() }
        #else
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .task(id: now) { await start(now) }
        .sheet(isPresented: $showSchedule) { List(schedule, id: \.self) { Text($0) } }
        .sheet(isPresented: $tracks) { NavigationStack { TracksView(player: player, title: now.name) } }
        .onChange(of: speed) { player.rate = $0 }
        .onChange(of: ratio) { player.videoAspectRatio = $0.isEmpty ? nil : strdup($0) }
        .onChange(of: sleepMinutes) { sleepAt = $0 == 0 ? nil : Date().addingTimeInterval(Double($0) * 60) }
        .onReceive(clock) { _ in tick() }
        .onAppear { visible = true }
        .onDisappear { visible = false; failure = nil; save(); player.stop() }
    }

    private var controls: some View {
        HStack(spacing: 30) {
            if queue.count > 1 { Button { step(-1) } label: { Image(systemName: "backward.end.fill") } }
            if now.kind != .live { Button { player.jumpBackward(10) } label: { Image(systemName: "gobackward.10") } }
            Button { toggle() } label: { Image(systemName: paused ? "play.fill" : "pause.fill") }
            if now.kind != .live { Button { player.jumpForward(10) } label: { Image(systemName: "goforward.10") } }
            if queue.count > 1 { Button { step(1) } label: { Image(systemName: "forward.end.fill") } }
            if !guide.isEmpty {
                Button { Task { schedule = await store.guide(for: now, full: true); showSchedule = true } } label: {
                    Image(systemName: "list.bullet")
                }
            }
            if let url = NativePlayer.address(now) {
                NavigationLink { NativePlayer(url: url).ignoresSafeArea() } label: { Image(systemName: "pip.enter") }
            }
            Button { tracks = true } label: { Image(systemName: "captions.bubble") }
            options
        }
    }

    private var options: some View {
        Menu {
            if now.kind != .live {
                Picker("Speed", selection: $speed) {
                    ForEach([Float(0.5), 1, 1.25, 1.5, 2], id: \.self) { Text("\($0.formatted())x").tag($0) }
                }.pickerStyle(.menu)
            }
            Picker("Aspect ratio", selection: $ratio) {
                Text("Original").tag("")
                Text("16:9").tag("16:9")
                Text("4:3").tag("4:3")
            }.pickerStyle(.menu)
            Picker("Sleep timer", selection: $sleepMinutes) {
                ForEach([0, 15, 30, 60, 90], id: \.self) { Text($0 == 0 ? "Off" : "\($0) minutes").tag($0) }
            }.pickerStyle(.menu)
        } label: { Image(systemName: "gearshape") }
    }

    private func start(_ c: Channel) async {
        guide = []
        guide = await store.guide(for: c)
        stalled = 0; lastTime = -1; failure = nil
        let url: URL
        do { url = try await store.playURL(c) } catch {
            if !Task.isCancelled { retry(error.localizedDescription) }
            return
        }
        guard !Task.isCancelled else { return }
        let media = VLCMedia(url: url)
        let size = UserDefaults.standard.integer(forKey: "subtitleSize")
        if size > 0 { media.addOption(":sub-text-scale=\(size)") }
        if c.cmd != nil { media.addOption(":http-user-agent=\(Stalker.agent)") }
        let from = c.kind == .live ? 0 : store.resumeSeconds(c)
        if from > 0 { media.addOption(":start-time=\(from)") }
        player.media = media
        player.play()
        player.rate = c.kind == .live ? 1 : speed
        paused = false
        store.record(c)
    }

    private func save() { store.remember(now, seconds: Int(player.time.intValue) / 1000, position: player.position) }

    /// Channel up and down, or the previous and next episode.
    private func step(_ by: Int) {
        guard let i = queue.firstIndex(of: now) else { return }
        var j = i + by
        if now.kind == .live { j = (j + queue.count) % queue.count }
        guard queue.indices.contains(j), queue[j].seriesID == nil else { return }
        save()
        player.stop()
        position = 0
        attempts = 0; failure = nil
        picked = queue[j]
    }

    private func tick() {
        // Nothing is retried while another screen covers this one.
        guard visible else { return }
        if !seeking && player.isPlaying { position = Double(player.position) }
        let time = player.time.intValue
        if time != lastTime { stalled = 0; lastTime = time } else if !paused { stalled += 1 }
        if player.isPlaying && stalled == 0 && time > 30_000 { attempts = 0 }
        // Errors, dropped streams and 20 seconds without progress are retried.
        let dropped = player.state == .ended && (now.kind == .live || position < 0.9)
        if failure == nil && !paused && (player.state == .error || dropped || stalled >= 20) {
            retry("This stream is not playing.")
            return
        }
        if player.isPlaying { save() }
        if let end = sleepAt, Date() > end {
            player.pause(); paused = true; sleepMinutes = 0; sleepAt = nil
        }
        if now.kind == .series && player.state == .ended && position >= 0.9 { step(1) }
    }

    private func retry(_ reason: String) {
        stalled = 0
        guard attempts < 3 else { failure = reason; player.stop(); return }
        attempts += 1
        failure = "Reconnecting (\(attempts) of 3)…"
        let c = now
        Task {
            player.stop()
            try? await Task.sleep(nanoseconds: UInt64(attempts) * 2_000_000_000)
            if c == now && failure != nil { await start(c) }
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
                                if let page = embedURL(url) {
                                    #if os(iOS)
                                    EmbedView(address: page)
                                    #else
                                    Text("Apple TV has no web player for this site.")
                                    #endif
                                } else if isSnapshot(url) {
                                    SnapshotView(url: url)
                                } else {
                                    PlayerView(channel: Channel(id: -1, name: link.name, group: "", url: url))
                                }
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

