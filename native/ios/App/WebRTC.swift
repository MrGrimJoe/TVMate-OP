import SwiftUI
#if os(iOS)
import WebKit
#endif

/// WHEP addresses, as given by go2rtc, MediaMTX and similar gateways.
func isWHEP(_ url: URL) -> Bool {
    url.scheme == "webrtc" || url.path.lowercased().contains("/whep") || url.path.lowercased().hasSuffix("/webrtc")
}

#if os(iOS)
/// WebKit has WebRTC built in, so no extra library is needed.
struct WebRTCView: UIViewRepresentable {
    let url: URL

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let view = WKWebView(frame: .zero, configuration: config)
        view.isOpaque = false
        view.backgroundColor = .black
        guard var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return view }
        if parts.scheme == "webrtc" { parts.scheme = "http" }
        var auth = ""
        if let user = parts.user {
            auth = "Basic " + Data("\(user):\(parts.password ?? "")".utf8).base64EncodedString()
            parts.user = nil
            parts.password = nil
        }
        func js(_ s: String) -> String { String(decoding: (try? JSONEncoder().encode(s)) ?? Data("\"\"".utf8), as: UTF8.self) }
        let page = """
        <meta name=viewport content='width=device-width'>
        <body style='margin:0;background:#000;color:#fff;font:15px -apple-system'>
        <video id=v autoplay playsinline muted controls style='width:100vw;height:90vh'></video><p id=m></p>
        <script>
        const address = \(js(parts.string ?? "")), auth = \(js(auth));
        const fail = () => m.textContent = 'The camera is not answering.';
        (async () => {
          const pc = new RTCPeerConnection(), stream = new MediaStream();
          pc.ontrack = e => { stream.addTrack(e.track); v.srcObject = stream; };
          pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') fail(); };
          pc.addTransceiver('video', { direction: 'recvonly' });
          pc.addTransceiver('audio', { direction: 'recvonly' });
          await pc.setLocalDescription(await pc.createOffer());
          await new Promise(done => {
            if (pc.iceGatheringState === 'complete') return done();
            pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && done();
            setTimeout(done, 2000);
          });
          const headers = { 'Content-Type': 'application/sdp' };
          if (auth) headers.Authorization = auth;
          const reply = await fetch(address, { method: 'POST', headers, body: pc.localDescription.sdp });
          if (!reply.ok) throw new Error();
          await pc.setRemoteDescription({ type: 'answer', sdp: await reply.text() });
        })().catch(fail);
        </script>
        """
        parts.path = "/"
        parts.query = nil
        // Loaded as if from the gateway itself, so no cross-origin permission is needed.
        view.loadHTMLString(page, baseURL: parts.url)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}
    static func dismantleUIView(_ view: WKWebView, coordinator: ()) { view.loadHTMLString("", baseURL: nil) }
}
#endif
