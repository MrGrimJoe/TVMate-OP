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
    @State private var invitation: String?
    var body: some Scene {
        WindowGroup {
            Group { if store.source == nil { SignInView() } else {
                #if os(tvOS)
                TVRoot()
                #else
                LibraryView()
                #endif
            } }
                .task { await Providers.refresh(store) }
                .onOpenURL { url in
                    if url.scheme == "tvmate", ProviderAPI.token(url.absoluteString) != nil { invitation = url.absoluteString }
                }
                .fullScreenCover(isPresented: Binding(get: { invitation != nil }, set: { if !$0 { invitation = nil } })) {
                    NavigationStack {
                        InvitationView(link: invitation ?? "")
                            .toolbar { Button("Close") { invitation = nil } }
                    }
                    .environmentObject(store)
                }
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
    var editing: Source? = nil
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        if adding { form } else { NavigationStack { form } }
    }

    private var form: some View {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("What do you want to watch?").font(.title3.bold()).padding(.top, 30)
                    TextField("Playlist, provider or stream address", text: $s.address).keyboardType(.URL)
                    if provider {
                        TextField("Username (Xtream)", text: $s.user)
                        SecureField("Password", text: $s.pass)
                        TextField("Name (optional)", text: Binding(get: { s.name ?? "" }, set: { s.name = $0.isEmpty ? nil : $0 }))
                    TextField("XMLTV guide address (playlists)", text: Binding(get: { s.guide ?? "" }, set: { s.guide = $0.isEmpty ? nil : $0 }))
                    GuideOffsetPicker(hours: Binding(get: { s.offset ?? 0 }, set: { s.offset = $0 }))
                    TextField("MAC address (Stalker)", text: Binding(get: { s.mac ?? "" }, set: { s.mac = $0 }))
                    }
                    Button { Task {
                        await store.load(s)
                        if adding && store.error == nil {
                            if let old = editing, !old.sameAccount(s) { store.sources.removeAll { $0.sameAccount(old) } }
                            dismiss()
                        }
                    } } label: {
                        Text(store.loading ? "Loading…" : "Continue").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(s.address.isEmpty || store.loading)
                    Button("Sign in to a provider") { provider.toggle() }.padding(.top, 20)
                    if !ProviderAPI.base.isEmpty { NavigationLink("I have a provider invitation") { InvitationView() } }
                    #if os(tvOS)
                    NavigationLink("Sign in with your phone") { PairView() }
                    #else
                    if !adding { NavigationLink("Restore a backup") { Form { TransferSections() }.navigationTitle("Restore") } }
                    #endif
                    if let e = store.error { Text(e).foregroundStyle(.red) }
                }
                .padding()
                .onAppear { if let editing, s == Source() { s = editing; provider = true } }
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                #if !os(tvOS)
                .textFieldStyle(.roundedBorder)
                #endif
            }
            .background(.black)
    }
}

/// Hours to move the guide by. tvOS has no Stepper.
struct GuideOffsetPicker: View {
    @Binding var hours: Int
    var body: some View {
        Picker("Guide time correction", selection: $hours) {
            ForEach(-12...12, id: \.self) { Text("\($0) h").tag($0) }
        }.pickerStyle(.menu)
    }
}

struct LibraryView: View {
    @EnvironmentObject var store: Store
    // The screenshot build opens on the channel list.
    @State private var tab = UserDefaults.standard.bool(forKey: "demo") ? "Live TV" : "Home"
    var body: some View {
        TabView(selection: $tab) {
            HomeView().tabItem { Label("Home", systemImage: "house") }.tag("Home")
            ChannelsView().tabItem { Label("Live TV", systemImage: "tv") }.tag("Live TV")
            CatalogueView(kind: .movie).tabItem { Label("Movies", systemImage: "film") }.tag("Movies")
            CatalogueView(kind: .series).tabItem { Label("Series", systemImage: "rectangle.stack") }.tag("Series")
            LinkView().tabItem { Label("Link", systemImage: "link") }.tag("Link")
        }
        .task { if store.channels.isEmpty, let s = store.source { await store.load(s) } }
    }
}

struct ChannelsView: View {
    @EnvironmentObject var store: Store
    @State private var group = "All"
    var body: some View {
        let mine = store.open.filter { $0.kind == .live }
        let shown = mine.filter { group == "All" || $0.group == group }
        let ordered = shown.filter { store.favourites.contains(store.key($0)) }
            + shown.filter { !store.favourites.contains(store.key($0)) }
        NavigationStack {
            List(ordered) { c in
                NavigationLink(value: c) {
                    HStack {
                        Logo(url: c.logo, tall: false)
                        Text(c.name)
                        if store.favourites.contains(store.key(c)) { Spacer(); Image(systemName: "star.fill") }
                    }
                }
                .contextMenu { Button("Add or remove favourite") { store.toggleFavourite(c) } }
            }
            .listStyle(.plain)
            .navigationTitle(group == "All" ? "Live TV" : group)
            .opens { _ in ordered }
            .overlay {
                if store.loading { ProgressView() } else if let e = store.error { Text(e).padding() }
            }
            .toolbar {
                Menu("Groups") {
                    Picker("Group", selection: $group) {
                        ForEach(["All"] + Set(mine.map(\.group)).sorted(), id: \.self) { Text($0) }
                    }
                }
            }
            .appBar()
            .refreshable { if let s = store.source { await store.load(s) } }
        }
    }
}

struct AboutView: View {
    var body: some View {
        VStack(spacing: 16) {
            Text("TVMate").font(.headline)
            Text("Playback uses VLCKit by VideoLAN, licensed under the GNU LGPL 2.1 or later.")
            Text("Source: code.videolan.org/videolan/VLCKit")
            Text("Licence: gnu.org/licenses/old-licenses/lgpl-2.1.html")
        }
        .padding()
        .navigationTitle("About")
    }
}

struct SettingsView: View {
    @AppStorage("theme") private var theme = "dark"
    @AppStorage("subtitleSize") private var size = 100
    @AppStorage("subtitleKey") private var subtitleKey = ""
    @AppStorage("showRecent") private var recent = true
    @AppStorage("showFavourites") private var favourites = true
    @AppStorage("favouritesFirst") private var favouritesFirst = false
    var body: some View {
            Form {
                Section {
                    NavigationLink("Connections") { SourcesView() }
                    NavigationLink("Providers") { ProvidersView() }
                    NavigationLink("Profiles") { ProfilesView() }
                    NavigationLink("Parental lock") { LockView() }
                    #if os(iOS)
                    NavigationLink("Recordings") { RecordingsView() }
                    #endif
                }
                Picker("Appearance", selection: $theme) {
                    Text("System").tag("system")
                    Text("Light").tag("light")
                    Text("Dark").tag("dark")
                }
                Button("Clear watch history") { History.clear() }
                TextField("OpenSubtitles key (optional)", text: $subtitleKey)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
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
                #if os(iOS)
                TransferSections()
                #endif
                NavigationLink("About") { AboutView() }
            }
            .navigationTitle("Settings")
        .webStyle()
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
    var body: some View {
        Form {
            ForEach(store.sources, id: \.self) { s in
                Button { Task { await store.use(s) } } label: {
                    HStack {
                        Text(s.name ?? s.title)
                        Spacer()
                        if store.source?.sameAccount(s) == true { Image(systemName: "checkmark") }
                    }
                }
                .contextMenu {
                    NavigationLink("Edit") { SignInView(adding: true, editing: s) }
                    Button("Remove") { Task { await store.remove(s) } }
                }
            }
            NavigationLink("Add a source") { SignInView(adding: true) }
            if store.loading { ProgressView() }
            if let e = store.error { Text(e).foregroundStyle(.red) }
        }
        .navigationTitle("Connections")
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
    @State private var previous: Channel?
    @State private var guide: [String] = []
    @State private var player = VLCMediaPlayer()
    @State private var paused = false
    @State private var tracks = false
    @State private var schedule: [String] = []
    @State private var showSchedule = false
    @State private var past: [Programme] = []
    @State private var showPast = false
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
    @State private var restored = false
    @State private var failure: String?
    private var now: Channel { picked ?? channel }

    @State private var shown = true
    @State private var idle = 0

    var body: some View {
        ZStack {
            if let drm = now.drm {
                VStack {
                    ProtectedPlayer(url: now.url, drm: drm).id(now)
                    if queue.count > 1 {
                        HStack(spacing: 30) {
                            Button { step(-1) } label: { Image(systemName: "backward.end.fill") }
                            Button { step(1) } label: { Image(systemName: "forward.end.fill") }
                        }
                    }
                }
            } else {
                VideoSurface(player: player).ignoresSafeArea()
                if let failure {
                    VStack(spacing: 30) {
                        Text(failure).foregroundStyle(.white)
                        Button("Try again") { attempts = 0; Task { await start(now) } }
                    }
                }
                if shown { overlay } else {
                    // Takes the remote while the controls are away.
                    Button { reveal() } label: { Color.clear.frame(maxWidth: .infinity, maxHeight: .infinity) }
                        .buttonStyle(.plain).focusEffectDisabled()
                        .onMoveCommand { move in
                            if now.kind == .live && move == .up { step(1) }
                            else if now.kind == .live && move == .down { step(-1) }
                            else if now.kind != .live && move == .left { player.jumpBackward(10); reveal() }
                            else if now.kind != .live && move == .right { player.jumpForward(10); reveal() }
                            else { reveal() }
                        }
                }
            }
        }
        .onExitCommand(perform: shown && now.drm == nil ? { shown = false } : nil)
        .toolbar(.hidden, for: .navigationBar)
        .background(.black)
        .onPlayPauseCommand { toggle(); reveal() }
        .task(id: now) { await start(now) }
        .sheet(isPresented: $showSchedule) { List(schedule, id: \.self) { Text($0) } }
        .sheet(isPresented: $showPast) {
            List {
                if past.isEmpty { Text("The provider lists no earlier programmes.") }
                ForEach(past, id: \.start) { p in
                    Button("\(p.start.formatted(date: .abbreviated, time: .shortened))  \(p.title)") {
                        showPast = false
                        if let replay = store.catchup(now, p) { position = 0; attempts = 0; picked = replay }
                    }
                }
            }
        }
        .sheet(isPresented: $tracks) { NavigationStack { TracksView(player: player, title: now.name) } }
        .onChange(of: speed) { player.rate = $0 }
        .onChange(of: ratio) { player.videoAspectRatio = $0.isEmpty || $0 == "fill" ? nil : strdup($0); player.videoCropGeometry = $0 == "fill" ? strdup("16:9") : nil }
        .onChange(of: sleepMinutes) { sleepAt = $0 == 0 ? nil : Date().addingTimeInterval(Double($0) * 60) }
        .onReceive(clock) { _ in
            tick()
            idle += 1
            if idle >= 6 && !paused && failure == nil { shown = false }
        }
        .onAppear { visible = true }
        .onDisappear { visible = false; failure = nil; save(); player.stop() }
    }

    private func reveal() { idle = 0; shown = true }

    /// Title at the top; progress and one row of buttons at the bottom.
    private var overlay: some View {
        VStack(alignment: .leading, spacing: 24) {
            Text(now.name).font(.title3.bold())
            if !guide.isEmpty { Text(guide.joined(separator: "  •  next: ")).font(.caption) }
            Spacer()
            if now.kind == .live {
                Label("LIVE", systemImage: "dot.radiowaves.left.and.right").font(.caption.bold()).foregroundStyle(.red)
            } else {
                ProgressView(value: min(max(position, 0), 1)).tint(.red)
            }
            controls
        }
        .padding(60)
        .foregroundStyle(.white)
        .background(LinearGradient(colors: [.black.opacity(0.7), .clear, .black.opacity(0.85)], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
    }

    private func control(_ icon: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button { idle = 0; action() } label: { Image(systemName: icon) }.accessibilityLabel(label)
    }

    private var controls: some View {
        HStack(spacing: 48) {
            if queue.count > 1 { control("backward.end.fill", "Previous") { step(-1) } }
            if now.kind != .live { control("gobackward.10", "Back 10 seconds") { player.jumpBackward(10) } }
            control(paused ? "play.fill" : "pause.fill", paused ? "Play" : "Pause") { toggle() }
            if now.kind != .live { control("goforward.10", "Forward 10 seconds") { player.jumpForward(10) } }
            if queue.count > 1 { control("forward.end.fill", "Next") { step(1) } }
            Spacer()
            if let url = NativePlayer.address(now) {
                NavigationLink { NativePlayer(url: url).ignoresSafeArea() } label: { Image(systemName: "pip.enter") }
                    .accessibilityLabel("Picture in picture")
            }
            control("captions.bubble", "Audio and subtitles") { tracks = true }
            options
        }
        .focusSection()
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
                Text("Fill (crop to 16:9)").tag("fill")
            }.pickerStyle(.menu)
            if now.kind == .live, let last = previous {
                Button("Last channel") { save(); previous = now; attempts = 0; failure = nil; picked = last }
            }
            if now.archiveDays != nil {
                Button("Catch-up") { Task { past = await store.pastProgrammes(for: now); showPast = true } }
            }
            if !guide.isEmpty {
                Button("Schedule") { Task { schedule = await store.guide(for: now, full: true); showSchedule = true } }
            }
            Picker("Sleep timer", selection: $sleepMinutes) {
                ForEach([0, 15, 30, 60, 90], id: \.self) { Text($0 == 0 ? "Off" : "\($0) minutes").tag($0) }
            }.pickerStyle(.menu)
        } label: { Image(systemName: "gearshape") }
    }

    private func start(_ c: Channel) async {
        guide = []
        guide = await store.guide(for: c)
        stalled = 0; lastTime = -1; failure = nil; restored = false
        // Protected streams use Apple's player instead of VLC.
        if c.drm != nil { player.stop(); store.record(c); return }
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

    private func save() { guard now.drm == nil else { return }; store.remember(now, seconds: Int(player.time.intValue) / 1000, position: player.position) }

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
        previous = now
        picked = queue[j]
    }

    private func tick() {
        // Nothing is retried while another screen covers this one.
        guard visible, now.drm == nil else { return }
        if !seeking && player.isPlaying { position = Double(player.position) }
        // Tracks are listed only once playback has started.
        if player.isPlaying && !restored && !player.audioTrackIndexes.isEmpty {
            restored = true
            if let a = TrackMemory.match(player.audioTrackIndexes, player.audioTrackNames, "audioTrack") { player.currentAudioTrackIndex = a }
            if let s = TrackMemory.match(player.videoSubTitlesIndexes, player.videoSubTitlesNames, "subtitleTrack") { player.currentVideoSubTitleIndex = s }
        }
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
    /// True inside a stack that already exists, as on Apple TV.
    var embedded = false
    @EnvironmentObject var store: Store
    @State private var name = ""
    @State private var address = ""
    @State private var protected = false
    @State private var license = ""
    @State private var certificate = ""
    @State private var header = ""
    private var drm: DRM? {
        guard protected else { return nil }
        let pair = header.split(separator: ":", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces) }
        return DRM(license: license, certificate: certificate, headers: pair.count == 2 ? [pair[0]: pair[1]] : [:])
    }
    var body: some View {
        if embedded { content } else { NavigationStack { content } }
    }

    private var content: some View {
            Form {
                Section("Add a camera or link") {
                    TextField("Name", text: $name)
                    TextField("Address (rtsp, http…)", text: $address)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Toggle("Protected stream (FairPlay)", isOn: $protected)
                    if protected {
                        TextField("Licence server (https)", text: $license).textInputAutocapitalization(.never).autocorrectionDisabled()
                        TextField("Certificate address (https)", text: $certificate).textInputAutocapitalization(.never).autocorrectionDisabled()
                        TextField("Licence header, Name: value (optional)", text: $header).textInputAutocapitalization(.never).autocorrectionDisabled()
                    }
                    Button("Save") {
                        store.links.append(SavedLink(name: name.isEmpty ? "Camera" : name, address: address, drm: drm))
                        name = ""; address = ""; protected = false; license = ""; certificate = ""; header = ""
                    }.disabled(URL(string: address)?.scheme == nil || drm?.problem != nil)
                }
                Section("Saved") {
                    ForEach(store.links) { link in
                        if let url = URL(string: link.address) {
                            NavigationLink(link.name) {
                                if let drm = link.drm {
                                    PlayerView(channel: Channel(id: -1, name: link.name, group: "", url: url, drm: drm))
                                } else if let page = embedURL(url) {
                                    #if os(iOS)
                                    EmbedView(address: page)
                                    #else
                                    Text("Apple TV has no web player for this site.")
                                    #endif
                                } else if isWHEP(url) {
                                    #if os(iOS)
                                    WebRTCView(url: url)
                                    #else
                                    Text("Apple TV cannot play WebRTC. Use the camera's HLS address.")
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
                Toggle("Show adult titles until the app closes", isOn: $store.showRestricted)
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

