import SwiftUI
import UniformTypeIdentifiers
import AuthenticationServices
import CryptoKit

/// A folder the person picks in iCloud Drive (or any Files location). Needs no iCloud entitlement,
/// so it also works in builds signed with a free Apple ID.
@MainActor final class CloudFolder: NSObject, UIDocumentPickerDelegate {
    static let shared = CloudFolder()
    private var picked: ((String?) -> Void)?

    func pick(from view: UIView?, then: @escaping (String?) -> Void) {
        picked?(nil)
        picked = then
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
        picker.delegate = self
        view?.window?.rootViewController?.present(picker, animated: true)
    }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let url = urls.first, url.startAccessingSecurityScopedResource() else { return finish(nil) }
        defer { url.stopAccessingSecurityScopedResource() }
        UserDefaults.standard.set(try? url.bookmarkData(), forKey: "syncFolder")
        finish(url.lastPathComponent)
    }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { finish(nil) }
    private func finish(_ name: String?) { picked?(name); picked = nil }

    private func withFile<T>(_ work: (URL) throws -> T) throws -> T {
        var stale = false
        guard let mark = UserDefaults.standard.data(forKey: "syncFolder"),
              let folder = try? URL(resolvingBookmarkData: mark, bookmarkDataIsStale: &stale),
              folder.startAccessingSecurityScopedResource() else {
            throw NSError(domain: "tvmate", code: 1, userInfo: [NSLocalizedDescriptionKey: "Choose a folder first."])
        }
        defer { folder.stopAccessingSecurityScopedResource() }
        return try work(folder.appendingPathComponent("tvmate-sync.json"))
    }

    /// nil when no file has been written yet. A file still downloading from iCloud is fetched by the coordinator.
    func read() throws -> String? {
        try withFile { file in
            let placeholder = file.deletingLastPathComponent().appendingPathComponent(".\(file.lastPathComponent).icloud")
            let files = FileManager.default
            if !files.fileExists(atPath: file.path) && !files.fileExists(atPath: placeholder.path) { return nil }
            var failure: NSError?
            var result: Result<String, Error> = .failure(CocoaError(.fileReadUnknown))
            NSFileCoordinator().coordinate(readingItemAt: file, options: [], error: &failure) { url in
                result = Result { try String(contentsOf: url, encoding: .utf8) }
            }
            if let failure { throw failure }
            return try result.get()
        }
    }

    func write(_ text: String) throws {
        try withFile { file in
            var failure: NSError?
            var thrown: Error?
            NSFileCoordinator().coordinate(writingItemAt: file, options: .forReplacing, error: &failure) { url in
                do { try text.write(to: url, atomically: true, encoding: .utf8) } catch { thrown = error }
            }
            if let error = failure ?? thrown { throw error }
        }
    }
}

/// Google sign-in with PKCE, for an OAuth client of type "iOS".
@MainActor final class GoogleSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = GoogleSignIn()
    private var anchor: UIWindow?
    private var session: ASWebAuthenticationSession?
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { anchor ?? ASPresentationAnchor() }

    func token(clientId: String, window: UIWindow?) async throws -> [String: Any] {
        anchor = window
        let scheme = clientId.split(separator: ".").reversed().joined(separator: ".")
        let redirect = scheme + ":/oauth"
        let verifier = (UUID().uuidString + UUID().uuidString).replacingOccurrences(of: "-", with: "")
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        var page = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        page.queryItems = ["client_id": clientId, "redirect_uri": redirect, "response_type": "code",
                           "scope": "https://www.googleapis.com/auth/drive.file",
                           "code_challenge": challenge, "code_challenge_method": "S256"].map { URLQueryItem(name: $0.key, value: $0.value) }
        let back: URL = try await withCheckedThrowingContinuation { done in
            let s = ASWebAuthenticationSession(url: page.url!, callbackURLScheme: scheme) { url, error in
                if let url { done.resume(returning: url) } else { done.resume(throwing: error ?? URLError(.cancelled)) }
            }
            s.presentationContextProvider = self
            session = s
            if !s.start() { done.resume(throwing: URLError(.cancelled)) }
        }
        guard let code = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "code" })?.value
        else { throw URLError(.userAuthenticationRequired) }
        var form = URLComponents()
        form.queryItems = ["client_id": clientId, "redirect_uri": redirect, "code": code, "code_verifier": verifier,
                           "grant_type": "authorization_code"].map { URLQueryItem(name: $0.key, value: $0.value) }
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data((form.percentEncodedQuery ?? "").utf8)
        let (data, _) = try await URLSession.shared.data(for: request)
        guard let reply = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let access = reply["access_token"] as? String else { throw URLError(.userAuthenticationRequired) }
        return ["accessToken": access, "expiresIn": reply["expires_in"] as? Int ?? 3600]
    }
}

enum Share {
    @MainActor static func text(_ text: String, name: String, from view: UIView?) {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent((name as NSString).lastPathComponent)
        guard (try? text.write(to: file, atomically: true, encoding: .utf8)) != nil,
              let view, let top = view.window?.rootViewController else { return }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        top.present(sheet, animated: true)
    }
}
