import SwiftUI
import UniformTypeIdentifiers
#if os(tvOS)
import TVVLCKit
#else
import MobileVLCKit
#endif

struct TracksView: View {
    init(player: VLCMediaPlayer, title: String = "") { self.player = player; self.title = title }
    let player: VLCMediaPlayer
    var title = ""
    @State private var subtitle: Int32 = -1
    @State private var audio: Int32 = -1
    @State private var delay = 0.0
    @State private var importing = false

    private func list(_ ids: [Any], _ names: [Any]) -> [(id: Int32, name: String)] {
        zip(ids, names).compactMap { i, n in
            guard let i = i as? NSNumber, let n = n as? String else { return nil }
            return (i.int32Value, n)
        }
    }

    var body: some View {
        Form {
            if !SubtitleSearch.key.isEmpty {
                NavigationLink("Find subtitles online") {
                    SubtitleSearch(onPick: { player.addPlaybackSlave($0, type: .subtitle, enforce: true) }, query: title)
                }
            }
            Picker("Subtitles", selection: $subtitle) {
                ForEach(list(player.videoSubTitlesIndexes, player.videoSubTitlesNames), id: \.id) { Text($0.name).tag($0.id) }
            }.pickerStyle(.inline)
            #if !os(tvOS)
            Button("Add subtitle file…") { importing = true }
            Stepper("Subtitle delay: \(delay, specifier: "%.1f") s", value: $delay, in: -30...30, step: 0.5)
            #endif
            Picker("Audio", selection: $audio) {
                ForEach(list(player.audioTrackIndexes, player.audioTrackNames), id: \.id) { Text($0.name).tag($0.id) }
            }.pickerStyle(.inline)
        }
        .onAppear {
            subtitle = player.currentVideoSubTitleIndex
            audio = player.currentAudioTrackIndex
            delay = Double(player.currentVideoSubTitleDelay) / 1_000_000
        }
        .onChange(of: subtitle) { player.currentVideoSubTitleIndex = $0; TrackMemory.save(player.videoSubTitlesIndexes, player.videoSubTitlesNames, $0, "subtitleTrack") }
        .onChange(of: audio) { player.currentAudioTrackIndex = $0; TrackMemory.save(player.audioTrackIndexes, player.audioTrackNames, $0, "audioTrack") }
        .onChange(of: delay) { player.currentVideoSubTitleDelay = Int($0 * 1_000_000) }
        #if !os(tvOS)
        .fileImporter(isPresented: $importing, allowedContentTypes: [.data]) { result in
            guard let file = try? result.get(), file.startAccessingSecurityScopedResource() else { return }
            defer { file.stopAccessingSecurityScopedResource() }
            // VLC reads the file later, so keep our own copy.
            let copy = FileManager.default.temporaryDirectory.appendingPathComponent(file.lastPathComponent)
            try? FileManager.default.removeItem(at: copy)
            guard (try? FileManager.default.copyItem(at: file, to: copy)) != nil else { return }
            player.addPlaybackSlave(copy, type: .subtitle, enforce: true)
        }
        #endif
    }
}

/// "Track 2 - [English]" is remembered as "English", which other files also use.
enum TrackMemory {
    private static func language(_ name: String) -> String {
        String(name.split(separator: "[").last?.split(separator: "]").first ?? "")
    }
    static func save(_ ids: [Any], _ names: [Any], _ chosen: Int32, _ key: String) {
        for (id, name) in zip(ids, names) where (id as? NSNumber)?.int32Value == chosen {
            UserDefaults.standard.set(language("\(name)"), forKey: key)
        }
    }
    static func match(_ ids: [Any], _ names: [Any], _ key: String) -> Int32? {
        guard let wanted = UserDefaults.standard.string(forKey: key) else { return nil }
        for (id, name) in zip(ids, names) where language("\(name)") == wanted { return (id as? NSNumber)?.int32Value }
        return nil
    }
}

struct VideoSurface: UIViewRepresentable {
    let player: VLCMediaPlayer
    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        player.drawable = view
        return view
    }
    func updateUIView(_ view: UIView, context: Context) {}
}
