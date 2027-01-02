#if os(iOS)
import SwiftUI

/// Saves a direct stream (TS, MP4, MKV) to a file while the app is open. HLS playlists cannot be saved this way.
final class Recorder: NSObject, ObservableObject, URLSessionDataDelegate {
    static let shared = Recorder()
    static let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("Recordings", isDirectory: true)

    @Published private(set) var recording: String?
    @Published private(set) var message = ""
    @Published private(set) var files: [URL] = []
    private var session: URLSession?
    private var handle: FileHandle?
    private var file: URL?

    func start(_ name: String, from url: URL, agent: String?) {
        stop()
        guard url.scheme?.hasPrefix("http") == true, url.pathExtension.lowercased() != "m3u8" else {
            message = "This kind of stream can't be recorded."
            return
        }
        try? FileManager.default.createDirectory(at: Self.folder, withIntermediateDirectories: true)
        let safe = name.components(separatedBy: CharacterSet(charactersIn: "/\\:")).joined(separator: " ").prefix(80)
        let ext = ["mp4", "mkv"].contains(url.pathExtension.lowercased()) ? url.pathExtension : "ts"
        let target = Self.folder.appendingPathComponent("\(safe) \(Int(Date().timeIntervalSince1970)).\(ext)")
        FileManager.default.createFile(atPath: target.path, contents: nil)
        guard let opened = try? FileHandle(forWritingTo: target) else { message = "Could not create the file."; return }
        handle = opened
        file = target
        var request = URLRequest(url: url)
        if let agent { request.setValue(agent, forHTTPHeaderField: "User-Agent") }
        // Delegate calls arrive on the main queue, so the state above needs no lock.
        session = URLSession(configuration: .default, delegate: self, delegateQueue: .main)
        session?.dataTask(with: request).resume()
        recording = name
        message = ""
        // A locked screen would suspend the app and end the recording.
        DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = true }
    }

    func stop() {
        session?.invalidateAndCancel()
        session = nil
        try? handle?.close()
        handle = nil
        // An empty file means nothing arrived.
        if let file, (try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) == 0 {
            try? FileManager.default.removeItem(at: file)
        }
        file = nil
        recording = nil
        DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = false }
        reload()
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let ok = (response as? HTTPURLResponse).map { $0.statusCode < 300 && $0.mimeType?.contains("mpegurl") != true } ?? false
        completionHandler(ok ? .allow : .cancel)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard session === self.session else { return }
        do { try handle?.write(contentsOf: data) } catch {
            message = "Recording stopped: the device may be full."
            stop()
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard session === self.session else { return }
        message = error == nil ? "Recording finished." : "Recording stopped: the stream ended or was refused."
        stop()
    }

    func reload() {
        files = ((try? FileManager.default.contentsOfDirectory(at: Self.folder, includingPropertiesForKeys: nil)) ?? [])
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    func delete(_ url: URL) {
        try? FileManager.default.removeItem(at: url)
        reload()
    }
}

struct RecordButton: View {
    let channel: Channel
    @EnvironmentObject var store: Store
    @ObservedObject private var recorder = Recorder.shared

    init(channel: Channel) { self.channel = channel }

    var body: some View {
        Button {
            if recorder.recording != nil { recorder.stop(); return }
            Task {
                guard let url = try? await store.playURL(channel) else { return }
                recorder.start(channel.name, from: url, agent: channel.cmd == nil ? nil : Stalker.agent)
            }
        } label: {
            Image(systemName: recorder.recording == nil ? "record.circle" : "stop.circle.fill")
        }
        .accessibilityLabel(recorder.recording == nil ? "Record" : "Stop recording")
    }
}

struct RecordingsView: View {
    @ObservedObject private var recorder = Recorder.shared

    init() {}

    var body: some View {
        List {
            if let name = recorder.recording {
                Button("Stop recording \(name)") { recorder.stop() }
            }
            if !recorder.message.isEmpty { Text(recorder.message) }
            ForEach(recorder.files, id: \.self) { url in
                NavigationLink(url.deletingPathExtension().lastPathComponent) {
                    PlayerView(channel: Channel(id: -1, name: url.lastPathComponent, group: "", url: url, kind: .movie))
                }
                .swipeActions {
                    Button("Delete", role: .destructive) { recorder.delete(url) }
                }
                .contextMenu { ShareLink("Share", item: url) }
            }
        }
        .navigationTitle("Recordings")
        .onAppear { recorder.reload() }
    }
}
#endif
