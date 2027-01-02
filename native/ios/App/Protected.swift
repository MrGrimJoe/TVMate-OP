import SwiftUI
import AVKit
import Combine

/// FairPlay: the key request is POSTed to the licence server as raw bytes, and the reply is the raw key.
/// This does not work in the simulator.
final class FairPlay: NSObject, ObservableObject, AVContentKeySessionDelegate {
    @Published var message: String?
    let player = AVPlayer()
    private var session: AVContentKeySession?
    private var drm = DRM()
    private var watch: AnyCancellable?

    func start(_ url: URL, _ drm: DRM) {
        if let problem = drm.problem { message = problem; return }
        self.drm = drm
        message = nil
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        let session = AVContentKeySession(keySystem: .fairPlayStreaming)
        session.setDelegate(self, queue: .main)
        let asset = AVURLAsset(url: url)
        session.addContentKeyRecipient(asset)
        self.session = session
        let item = AVPlayerItem(asset: asset)
        watch = item.publisher(for: \.status).receive(on: DispatchQueue.main).sink { [weak self] status in
            if status == .failed && self?.message == nil { self?.message = "This protected stream is not playing." }
        }
        player.replaceCurrentItem(with: item)
        player.play()
    }

    func contentKeySession(_ session: AVContentKeySession, didProvide keyRequest: AVContentKeyRequest) { answer(keyRequest) }
    func contentKeySession(_ session: AVContentKeySession, didProvideRenewingContentKeyRequest keyRequest: AVContentKeyRequest) { answer(keyRequest) }
    func contentKeySession(_ session: AVContentKeySession, contentKeyRequest keyRequest: AVContentKeyRequest, didFailWithError err: Error) {
        message = "The licence server refused this stream."
    }

    private func fetch(_ address: String, _ body: Data? = nil, _ headers: [String: String] = [:]) async throws -> Data {
        guard let url = URL(string: address) else { throw URLError(.badURL) }
        var request = URLRequest(url: url)
        if let body {
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        }
        headers.forEach { request.setValue($0.value, forHTTPHeaderField: $0.key) }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.userAuthenticationRequired) }
        return data
    }

    private func answer(_ request: AVContentKeyRequest) {
        let drm = drm
        let fail: (Error) -> Void = { [weak self] error in
            request.processContentKeyResponseError(error)
            DispatchQueue.main.async { self?.message = "Could not get a licence for this stream." }
        }
        let id = request.identifier as? String ?? ""
        let asset = URL(string: id)?.host ?? id
        Task {
            do {
                let certificate = try await fetch(drm.certificate)
                request.makeStreamingContentKeyRequestData(forApp: certificate, contentIdentifier: Data(asset.utf8),
                                                           options: [AVContentKeyRequestProtocolVersionsKey: [1]]) { spc, error in
                    guard let spc else { fail(error ?? URLError(.unknown)); return }
                    Task {
                        do {
                            let key = try await self.fetch(drm.license, spc, drm.headers)
                            request.processContentKeyResponse(AVContentKeyResponse(fairPlayStreamingKeyResponseData: key))
                        } catch { fail(error) }
                    }
                }
            } catch { fail(error) }
        }
    }
}

private struct PlayerController: UIViewControllerRepresentable {
    let player: AVPlayer
    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let controller = AVPlayerViewController()
        controller.player = player
        return controller
    }
    func updateUIViewController(_ controller: AVPlayerViewController, context: Context) {}
}

struct ProtectedPlayer: View {
    let url: URL
    let drm: DRM
    @StateObject private var key = FairPlay()

    var body: some View {
        ZStack {
            PlayerController(player: key.player)
            if let message = key.message { Text(message).foregroundStyle(.white).padding() }
        }
        .onAppear { key.start(url, drm) }
        .onDisappear { key.player.pause() }
    }
}
