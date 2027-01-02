import SwiftUI
import CryptoKit
import CommonCrypto
import CoreImage.CIFilterBuiltins

/// The TV side of "sign in with your phone". Same messages as src/pair/pair.ts.
struct Pairing {
    struct Offer: Decodable {
        struct Source: Decodable { let type: String; let url: String?; let username: String?; let macAddress: String? }
        let source: Source
        let secret: String
        let parentalPinHash: String?
    }
    struct Ack: Encodable { let ok: Bool; let message: String }

    let id = hex(16)
    let key = hex(32)
    var text: String { "tvmate-pair:\(id):\(key)" }

    private static func hex(_ n: Int) -> String {
        (0..<n).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
    }
    private var secretKey: SymmetricKey {
        let chars = Array(key)
        return SymmetricKey(data: Data(stride(from: 0, to: chars.count, by: 2).map { UInt8(String(chars[$0...$0 + 1]), radix: 16)! }))
    }
    private func topic(_ kind: String) -> String { "https://ntfy.sh/tvm-\(id)-\(kind)" }

    /// Nil until every part of the phone's message has arrived.
    func poll() async -> Offer? {
        guard let url = URL(string: topic("offer") + "/json?poll=1&since=all"),
              let (data, _) = try? await URLSession.shared.data(from: url) else { return nil }
        var batches: [String: [Int: String]] = [:]
        for line in String(decoding: data, as: UTF8.self).split(separator: "\n") {
            guard let event = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
                  let message = event["message"] as? String else { continue }
            let p = message.split(separator: ".", maxSplits: 3).map(String.init)
            guard p.count == 4, let i = Int(p[1]), let n = Int(p[2]), n <= 20, i >= 0, i < n else { continue }
            batches[p[0], default: [:]][i] = p[3]
            guard let parts = batches[p[0]], parts.count == n,
                  let raw = Data(base64Encoded: (0..<n).compactMap { parts[$0] }.joined()),
                  let box = try? AES.GCM.SealedBox(combined: raw),
                  let plain = try? AES.GCM.open(box, using: secretKey, authenticating: Data("offer".utf8)),
                  let offer = try? JSONDecoder().decode(Offer.self, from: plain) else { continue }
            return offer
        }
        return nil
    }

    func answer(_ ack: Ack) async {
        guard let json = try? JSONEncoder().encode(ack),
              let box = try? AES.GCM.seal(json, using: secretKey, authenticating: Data("ack".utf8)),
              let sealed = box.combined?.base64EncodedString(),
              let url = URL(string: topic("ack") + "?firebase=no") else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.httpBody = Data("\(Self.hex(4)).0.1.\(sealed)".utf8)
        _ = try? await URLSession.shared.data(for: request)
    }
}

/// Checks a PIN against the web app's "v3$iterations$salt$hash" format.
enum PinHash {
    static func matches(_ pin: String, _ stored: String) -> Bool {
        let p = stored.split(separator: "$").map(String.init)
        guard p.count == 4, p[0] == "v3", let rounds = UInt32(p[1]), (1000...5_000_000).contains(rounds),
              let salt = Data(base64Encoded: p[2]), let want = Data(base64Encoded: p[3]) else { return false }
        var out = [UInt8](repeating: 0, count: 32)
        let status = salt.withUnsafeBytes { s in
            CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), pin, pin.utf8.count,
                                 s.bindMemory(to: UInt8.self).baseAddress, salt.count,
                                 CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), rounds, &out, 32)
        }
        return status == kCCSuccess && Data(out) == want
    }
}

struct PairView: View {
    @EnvironmentObject var store: Store
    @AppStorage("pin") private var pin = ""
    @AppStorage("pinHash") private var pinHash = ""
    @State private var pairing = Pairing()
    @State private var message = "In TVMate on your phone, forward a connection to this TV and scan the code."

    var body: some View {
        VStack(spacing: 30) {
            if let image = qr(pairing.text) {
                Image(decorative: image, scale: 1).interpolation(.none).resizable().frame(width: 400, height: 400)
            }
            Text(message)
        }
        .task {
            for _ in 0..<120 {
                if let offer = await pairing.poll() {
                    // Not tied to this screen, which closes as soon as sign-in works.
                    Task { await accept(offer) }
                    return
                }
                try? await Task.sleep(nanoseconds: 5_000_000_000)
                if Task.isCancelled { return }
            }
            message = "The code expired. Go back and open this screen again."
        }
    }

    private func accept(_ offer: Pairing.Offer) async {
        let s = offer.source
        guard ["m3u", "xtream", "stalker"].contains(s.type), let address = s.url, !address.isEmpty else {
            message = "This kind of connection can't be sent to Apple TV yet."
            await pairing.answer(.init(ok: false, message: message))
            return
        }
        var source = Source(address: address)
        if s.type == "xtream" { source.user = s.username ?? ""; source.pass = offer.secret }
        if s.type == "stalker" { source.mac = s.macAddress }
        await store.load(source)
        let ok = store.error == nil && !store.channels.isEmpty
        // A TV that already has a PIN keeps it.
        if ok, pin.isEmpty, pinHash.isEmpty, let hash = offer.parentalPinHash { pinHash = hash }
        message = ok ? "Signed in." : store.error ?? "Could not sign in."
        await pairing.answer(.init(ok: ok, message: message))
    }

    private func qr(_ text: String) -> CGImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        guard let out = filter.outputImage else { return nil }
        return CIContext().createCGImage(out, from: out.extent)
    }
}
