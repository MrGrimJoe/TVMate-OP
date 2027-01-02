import SwiftUI

/// A provider service added by invitation. Holds no passwords.
struct ProviderLink: Codable, Identifiable {
    var id: String
    var name: String
    var label = ""
    var status = "provisioning"
    var expires: Double? = nil
}

enum Providers {
    static func load() -> [ProviderLink] {
        (UserDefaults.standard.data(forKey: "providers")).flatMap { try? JSONDecoder().decode([ProviderLink].self, from: $0) } ?? []
    }
    static func put(_ link: ProviderLink) {
        var all = load()
        if let i = all.firstIndex(where: { $0.id == link.id }) { all[i] = link } else { all.insert(link, at: 0) }
        UserDefaults.standard.set(try? JSONEncoder().encode(all), forKey: "providers")
    }
    static func forget(_ id: String) {
        UserDefaults.standard.set(try? JSONEncoder().encode(load().filter { $0.id != id }), forKey: "providers")
    }
    static func path(_ id: String) -> String {
        "/v1/connections/" + (id.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_"))) ?? "")
    }

    /// Asks the server for the latest state. The source is only returned for an active service.
    static func check(_ id: String) async throws -> (status: String, source: Source?) {
        let reply = try await ProviderAPI.call("GET", path(id))
        let c = reply["connection"] as? [String: Any] ?? reply
        guard let status = c["status"] as? String else { throw URLError(.badServerResponse) }
        var link = load().first { $0.id == id } ?? ProviderLink(id: id, name: "Provider")
        link.status = status
        link.name = c["providerName"] as? String ?? link.name
        let entitlement = c["entitlement"] as? [String: Any]
        link.label = entitlement?["label"] as? String ?? link.label
        link.expires = (entitlement?["expiresAt"] as? NSNumber)?.doubleValue
        put(link)
        guard status == "active", let s = reply["source"] as? [String: Any], let address = s["url"] as? String else {
            return (status, nil)
        }
        var source = Source(address: address)
        source.user = s["username"] as? String ?? ""
        source.pass = s["password"] as? String ?? ""
        source.mac = s["macAddress"] as? String
        source.connection = id
        return (status, source)
    }

    /// Finishes services still being set up, and stops using suspended, revoked or expired ones.
    @MainActor static func refresh(_ store: Store) async {
        guard !ProviderAPI.base.isEmpty else { return }
        for link in load() {
            guard let found = try? await check(link.id) else { continue }
            if let s = found.source {
                if !store.sources.contains(where: { $0.connection == link.id }) {
                    if store.source == nil { await store.use(s) } else { store.sources.append(s) }
                }
            } else if !["active", "provisioning"].contains(found.status) {
                for s in store.sources where s.connection == link.id { await store.remove(s) }
            }
        }
    }
}

struct ProvidersView: View {
    @EnvironmentObject var store: Store
    @State private var links = Providers.load()
    @State private var leaving: ProviderLink?
    @State private var deleting = false
    @State private var message = ""

    var body: some View {
        Form {
            ForEach(links) { link in
                Button { leaving = link } label: {
                    VStack(alignment: .leading) {
                        Text(link.name)
                        Text(summary(link)).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            if ProviderAPI.base.isEmpty {
                Text("Provider invitations are not enabled in this build.")
            } else {
                NavigationLink("Add from an invitation") { InvitationView() }
                if !links.isEmpty { Button("Request deletion of my provider data", role: .destructive) { deleting = true } }
            }
            if !message.isEmpty { Text(message) }
        }
        .navigationTitle("Providers")
        .task { await Providers.refresh(store); links = Providers.load() }
        .confirmationDialog("Disconnect \(leaving?.name ?? "")?", isPresented: Binding(get: { leaving != nil }, set: { if !$0 { leaving = nil } }),
                            titleVisibility: .visible) {
            Button("Disconnect", role: .destructive) { if let link = leaving { disconnect(link) } }
        }
        .confirmationDialog("Ask TVMate to delete the data held about this device?", isPresented: $deleting, titleVisibility: .visible) {
            Button("Send request", role: .destructive) {
                Task {
                    do {
                        let reply = try await ProviderAPI.call("POST", "/v1/installs/me/data-deletion", [:])
                        message = "Deletion requested. \(reply["requestId"] as? String ?? "")"
                    } catch { message = "Could not send the request. Try again later." }
                }
            }
        }
    }

    private func summary(_ link: ProviderLink) -> String {
        var parts: [String] = [link.status.capitalized]
        if !link.label.isEmpty { parts.append(link.label) }
        if let ms = link.expires {
            parts.append("until " + Date(timeIntervalSince1970: ms / 1000).formatted(date: .abbreviated, time: .omitted))
        }
        return parts.joined(separator: " · ")
    }

    private func disconnect(_ link: ProviderLink) {
        Task {
            let told = (try? await ProviderAPI.call("POST", Providers.path(link.id) + "/disconnect", [:])) != nil
            // The source is removed from this device even if the server can't be reached.
            for s in store.sources where s.connection == link.id { await store.remove(s) }
            Providers.forget(link.id)
            links = Providers.load()
            message = told ? "Disconnected." : "Removed here, but the provider could not be told."
        }
    }
}
