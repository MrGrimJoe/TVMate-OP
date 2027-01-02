#if os(iOS)
import SwiftUI
import CryptoKit
import CommonCrypto
import VisionKit
import UniformTypeIdentifiers

/// The MediaSource shape the web and Android apps read.
struct SharedSource: Codable {
    var id: String, name: String, type: String
    // Optional, so a backup from another platform still opens if one is missing.
    var enabled: Bool? = true, isDefault: Bool? = false, profileIds: [String]? = []
    var url: String?, username: String?, macAddress: String?

    init(_ s: Source) {
        id = UUID().uuidString
        name = s.title
        type = s.mac?.isEmpty == false ? "stalker" : s.user.isEmpty ? "m3u" : "xtream"
        url = s.address
        username = s.user.isEmpty ? nil : s.user
        macAddress = s.mac
    }
}

/// Phone side of "sign in with your phone". Same messages as src/pair/pair.ts.
enum Sender {
    private struct Offer: Encodable {
        let source: SharedSource
        let secret: String
        let favorites: [String] = []
        let parentalPinHash: String?
    }

    static func send(_ s: Source, code: String, pinHash: String) async throws {
        let c = code.trimmingCharacters(in: .whitespacesAndNewlines).split(separator: ":").map(String.init)
        guard c.count == 3, c[0] == "tvmate-pair", c[1].count == 32, c[2].count == 64,
              c[1].allSatisfy(\.isHexDigit), c[2].allSatisfy(\.isHexDigit) else { throw URLError(.badURL) }
        let h = Array(c[2])
        let key = SymmetricKey(data: Data(stride(from: 0, to: 64, by: 2).map { UInt8(String(h[$0...$0 + 1]), radix: 16)! }))
        let json = try JSONEncoder().encode(Offer(source: SharedSource(s), secret: s.pass,
                                                  parentalPinHash: pinHash.isEmpty ? nil : pinHash))
        guard let sealed = try AES.GCM.seal(json, using: key, authenticating: Data("offer".utf8)).combined?.base64EncodedString(),
              let url = URL(string: "https://ntfy.sh/tvm-\(c[1])-offer?firebase=no") else { throw URLError(.cannotCreateFile) }
        let chars = Array(sealed)
        let n = (chars.count + 3899) / 3900
        let batch = String(UInt32.random(in: .min ... .max), radix: 16)
        for i in 0..<n {
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.httpBody = Data("\(batch).\(i).\(n).\(String(chars[i * 3900 ..< min((i + 1) * 3900, chars.count)]))".utf8)
            let (_, response) = try await URLSession.shared.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        }
    }
}

/// The envelope of src/security/backup.ts. Apple passwords and favourites travel in extra fields.
enum Backup {
    private struct File: Codable { var app = "tvmate", version = 1; let salt: String; let iterations: Int; let iv: String; let data: String }
    private struct Body: Codable {
        var sources: [SharedSource]
        var applePasswords: [String]?
        var appleFavourites: [String]?
        var appleLinks: [SavedLink]?
    }

    private static func key(_ pass: String, _ salt: Data, _ rounds: Int) -> SymmetricKey {
        var out = [UInt8](repeating: 0, count: 32)
        _ = salt.withUnsafeBytes { s in
            CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), pass, pass.utf8.count,
                                 s.bindMemory(to: UInt8.self).baseAddress, salt.count,
                                 CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), UInt32(rounds), &out, 32)
        }
        return SymmetricKey(data: Data(out))
    }

    static func make(_ sources: [Source], _ favourites: [String], _ links: [SavedLink], _ pass: String) throws -> URL {
        let salt = Data((0..<16).map { _ in UInt8.random(in: 0...255) })
        let body = Body(sources: sources.map(SharedSource.init), applePasswords: sources.map(\.pass), appleFavourites: favourites, appleLinks: links)
        let box = try AES.GCM.seal(JSONEncoder().encode(body), using: key(pass, salt, 600_000))
        let file = File(salt: salt.base64EncodedString(), iterations: 600_000,
                        iv: Data(box.nonce).base64EncodedString(), data: (box.ciphertext + box.tag).base64EncodedString())
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("tvmate-backup.json")
        try JSONEncoder().encode(file).write(to: url, options: .completeFileProtection)
        return url
    }

    static func read(_ url: URL, _ pass: String) throws -> (sources: [Source], favourites: [String], links: [SavedLink]) {
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        let f = try JSONDecoder().decode(File.self, from: Data(contentsOf: url))
        guard f.app == "tvmate", f.version == 1, (1...1_200_000).contains(f.iterations),
              let salt = Data(base64Encoded: f.salt), let iv = Data(base64Encoded: f.iv),
              let data = Data(base64Encoded: f.data), data.count > 16 else { throw URLError(.cannotParseResponse) }
        let box = try AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: iv), ciphertext: data.dropLast(16), tag: data.suffix(16))
        let body = try JSONDecoder().decode(Body.self, from: AES.GCM.open(box, using: key(pass, salt, f.iterations)))
        let sources = body.sources.enumerated().compactMap { i, s -> Source? in
            guard ["m3u", "xtream", "stalker"].contains(s.type), let address = s.url else { return nil }
            var out = Source(address: address)
            out.user = s.username ?? ""
            if let p = body.applePasswords, p.indices.contains(i) { out.pass = p[i] }
            if s.type == "stalker" { out.mac = s.macAddress }
            return out
        }
        return (sources, body.appleFavourites ?? [], body.appleLinks ?? [])
    }
}

private struct Scanner: UIViewControllerRepresentable {
    let found: (String) -> Void
    func makeUIViewController(context: Context) -> DataScannerViewController {
        let v = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])])
        v.delegate = context.coordinator
        try? v.startScanning()
        return v
    }
    func updateUIViewController(_ v: DataScannerViewController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(found: found) }
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let found: (String) -> Void
        init(found: @escaping (String) -> Void) { self.found = found }
        func dataScanner(_ s: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            for case .barcode(let b) in items {
                if let text = b.payloadStringValue, text.hasPrefix("tvmate-pair:") { s.stopScanning(); found(text); return }
            }
        }
    }
}

struct TransferSections: View {
    init() {}
    @EnvironmentObject var store: Store
    @AppStorage("pinHash") private var pinHash = ""
    @State private var scanning = false
    @State private var passphrase = ""
    @State private var file: URL?
    @State private var importing = false
    @State private var message = ""

    var body: some View {
        Section("Send this connection to a TV") {
            Button("Scan the TV's code") { scanning = true }
                .disabled(store.source == nil || !(DataScannerViewController.isSupported && DataScannerViewController.isAvailable))
                .sheet(isPresented: $scanning) { Scanner { code in scanning = false; send(code) } }
        }
        Section("Backup") {
            SecureField("Passphrase (8 characters or more)", text: $passphrase)
                .onChange(of: passphrase) { _ in file = nil }
            Button("Create backup") {
                do { file = try Backup.make(store.sources, Array(store.favourites), store.links, passphrase) }
                catch { message = "Could not create the backup." }
            }.disabled(passphrase.count < 8)
            if let file { ShareLink("Save or share backup", item: file) }
            Button("Restore backup…") { importing = true }.disabled(passphrase.isEmpty)
                .fileImporter(isPresented: $importing, allowedContentTypes: [.json, .data]) { restore($0) }
            if !message.isEmpty { Text(message) }
        }
    }

    private func send(_ code: String) {
        guard let s = store.source else { return }
        message = "Sending…"
        Task {
            do {
                try await Sender.send(s, code: code, pinHash: pinHash)
                message = "Sent. Check the TV."
            } catch { message = "Could not send. Try a new code." }
        }
    }

    private func restore(_ result: Result<URL, Error>) {
        do {
            let r = try Backup.read(result.get(), passphrase)
            for s in r.sources where !store.sources.contains(where: { $0.sameAccount(s) }) { store.sources.append(s) }
            for key in r.favourites where !store.favourites.contains(key) { store.addFavourite(key) }
            for link in r.links where !store.links.contains(where: { $0.id == link.id }) { store.links.append(link) }
            message = "Restored \(r.sources.count) connections. Find them under Connections."
            // On a new install, open the first one straight away.
            if store.source == nil, let first = r.sources.first { Task { await store.use(first) } }
        } catch { message = "Wrong passphrase, or not a TVMate backup." }
    }
}
#endif
