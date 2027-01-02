import SwiftUI
import CryptoKit

/// Provider invitations: same protocol as src/provider (signed install, preview, redeem).
enum ProviderAPI {
    static var base: String { (Bundle.main.object(forInfoDictionaryKey: "TVMateAPIURL") as? String ?? "") }

    private static func b64(_ d: Data) -> String {
        d.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    private static func secret(_ name: String, _ value: Data? = nil) -> Data? {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                kSecAttrService as String: "tvmate.install", kSecAttrAccount as String: name]
        if let value {
            q[kSecValueData as String] = value
            q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            SecItemAdd(q as CFDictionary, nil)
            return value
        }
        q[kSecReturnData as String] = true
        var out: CFTypeRef?
        return SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess ? out as? Data : nil
    }

    private static func key() throws -> P256.Signing.PrivateKey {
        if let raw = secret("key") { return try P256.Signing.PrivateKey(rawRepresentation: raw) }
        let k = P256.Signing.PrivateKey()
        _ = secret("key", k.rawRepresentation)
        return k
    }

    static func call(_ method: String, _ path: String, _ body: [String: Any]? = nil,
                     idempotency: String? = nil, signed: Bool = true) async throws -> [String: Any] {
        guard base.hasPrefix("https://"), let url = URL(string: base + path) else { throw URLError(.badURL) }
        let data = try body.map { try JSONSerialization.data(withJSONObject: $0) } ?? Data()
        var r = URLRequest(url: url)
        r.httpMethod = method
        if body != nil { r.httpBody = data; r.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        if let idempotency { r.setValue(idempotency, forHTTPHeaderField: "Idempotency-Key") }
        if signed {
            let id = try await installID()
            let time = String(Int(Date().timeIntervalSince1970 * 1000))
            let nonce = b64(Data((0..<16).map { _ in UInt8.random(in: 0...255) }))
            let message = [method, path, time, nonce, b64(Data(SHA256.hash(data: data)))].joined(separator: "\n")
            let signature = try key().signature(for: Data(message.utf8))
            r.setValue(id, forHTTPHeaderField: "X-TVMate-Install")
            r.setValue(time, forHTTPHeaderField: "X-TVMate-Timestamp")
            r.setValue(nonce, forHTTPHeaderField: "X-TVMate-Nonce")
            r.setValue(b64(signature.rawRepresentation), forHTTPHeaderField: "X-TVMate-Signature")
        }
        let (reply, response) = try await URLSession.shared.data(for: r)
        guard let code = (response as? HTTPURLResponse)?.statusCode, code < 300,
              let json = try JSONSerialization.jsonObject(with: reply) as? [String: Any] else {
            throw URLError(.badServerResponse)
        }
        return json
    }

    private static func installID() async throws -> String {
        if let d = secret("id") { return String(decoding: d, as: UTF8.self) }
        let point = try key().publicKey.x963Representation.dropFirst()
        let jwk = ["kty": "EC", "crv": "P-256", "x": b64(Data(point.prefix(32))), "y": b64(Data(point.suffix(32)))]
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        let reply = try await call("POST", "/v1/installs", ["publicKey": jwk, "appVersion": version], signed: false)
        guard let id = reply["installId"] as? String else { throw URLError(.badServerResponse) }
        _ = secret("id", Data(id.utf8))
        return id
    }

    static func token(_ text: String) -> String? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let last = t.components(separatedBy: CharacterSet(charactersIn: "/=")).last { !$0.isEmpty } ?? ""
        return last.range(of: "^[A-Za-z0-9_-]{20,128}$", options: .regularExpression) == nil ? nil : last
    }
}

struct InvitationView: View {
    init(link: String = "") { _link = State(initialValue: link) }
    @EnvironmentObject var store: Store
    @State private var link: String
    @State private var invite: [String: Any]?
    @State private var shared: Set<String> = []
    @State private var email = ""
    @State private var phone = ""
    @State private var message = ""
    @State private var busy = false
    @State private var attempt = UUID().uuidString

    private var sharing: [String: Any] { invite?["dataSharing"] as? [String: Any] ?? [:] }
    private var fields: [[String: Any]] { sharing["fields"] as? [[String: Any]] ?? [] }
    private var ready: Bool {
        fields.allSatisfy { f in
            let name = f["field"] as? String ?? ""
            if f["required"] as? Bool == true && !shared.contains(name) { return false }
            if name == "email" && shared.contains(name) { return !email.isEmpty }
            if name == "phone" && shared.contains(name) { return !phone.isEmpty }
            return true
        }
    }

    var body: some View {
        Form {
            TextField("Invitation link or code", text: $link).autocorrectionDisabled()
                .onChange(of: link) { _ in invite = nil; shared = []; attempt = UUID().uuidString }
            Button("Check invitation") { run(preview) }.disabled(ProviderAPI.token(link) == nil || busy)
            if let invite {
                Section((invite["provider"] as? [String: Any])?["name"] as? String ?? "Provider") {
                    Text(invite["title"] as? String ?? "")
                    Text(invite["description"] as? String ?? "").font(.caption)
                }
                Section("Information shared with this provider") {
                    Text(sharing["purpose"] as? String ?? "").font(.caption)
                    ForEach(fields.compactMap { $0["field"] as? String }, id: \.self) { name in
                        let f = fields.first { $0["field"] as? String == name }
                        Toggle((f?["label"] as? String ?? name) + (f?["required"] as? Bool == true ? " (required)" : ""),
                               isOn: Binding(get: { shared.contains(name) },
                                             set: { if $0 { shared.insert(name) } else { shared.remove(name) } }))
                    }
                    if shared.contains("email") { TextField("Email", text: $email) }
                    if shared.contains("phone") { TextField("Phone", text: $phone) }
                    if let p = sharing["privacyPolicyUrl"] as? String { Text("Privacy policy: " + p).font(.caption) }
                }
                Button("Agree and connect") { run(redeem) }.disabled(!ready || busy)
            }
            if !message.isEmpty { Text(message) }
        }
        .navigationTitle("Provider invitation")
        .task { if invite == nil && ProviderAPI.token(link) != nil { run(preview) } }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        busy = true; message = ""
        Task {
            do { try await work() } catch { message = "That did not work. Check the link and try again." }
            busy = false
        }
    }

    private func preview() async throws {
        let reply = try await ProviderAPI.call("POST", "/v1/invitations/preview", ["token": ProviderAPI.token(link) ?? ""])
        let found = reply["invitation"] as? [String: Any] ?? reply
        let asked = (found["dataSharing"] as? [String: Any])?["fields"] as? [[String: Any]] ?? []
        // Never guess at data a newer server asks for.
        guard asked.allSatisfy({ ["install_reference", "email", "phone"].contains($0["field"] as? String ?? "") }) else {
            message = "Update TVMate to use this invitation."
            return
        }
        invite = found
    }

    private func redeem() async throws {
        var contact: [String: String] = [:]
        let name = (invite?["provider"] as? [String: Any])?["name"] as? String ?? "Provider"
        if shared.contains("email") { contact["email"] = email }
        if shared.contains("phone") { contact["phone"] = phone }
        var body: [String: Any] = ["token": ProviderAPI.token(link) ?? "", "sharedFields": Array(shared),
                                   "disclosureVersion": sharing["version"] as? String ?? "1"]
        if !contact.isEmpty { body["contact"] = contact }
        let reply = try await ProviderAPI.call("POST", "/v1/invitations/redeem", body, idempotency: attempt)
        guard let id = reply["connectionId"] as? String else { throw URLError(.badServerResponse) }
        // Saved at once: the invitation is now used, so a dropped network must not lose the service.
        Providers.put(ProviderLink(id: id, name: name))
        invite = nil
        message = "Setting up your service…"
        for _ in 0..<15 {
            if let found = try? await Providers.check(id) {
                if let source = found.source {
                    await store.load(source)
                    message = store.error ?? "Connected."
                    return
                }
                if !["active", "provisioning"].contains(found.status) {
                    message = "The provider could not set this up (\(found.status))."
                    return
                }
            }
            try await Task.sleep(nanoseconds: 2_000_000_000)
        }
        message = "Still being set up. It is saved under Providers and will finish later."
    }
}
