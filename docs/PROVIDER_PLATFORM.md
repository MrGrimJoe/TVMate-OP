# TVmate OP provider platform: contract between the app and the site/backend

This is the hand-off document for building the provider site (portal, admin and Cloudflare backend). The app side is already implemented in this repository; everything the app needs from the backend is specified in sections 3 to 6. Sections 7 onward are the backend/site design that the original specification asks for, with the decisions that matter for security.

Reference SQL: [`docs/backend/schema.sql`](backend/schema.sql).

> **Implementation status.** The backend described below now exists in the site repository (`MrGrimJoe/Site-`: `functions/`, `migrations/`, `docs/BACKEND.md`). Set `VITE_TVMATE_API_URL` to the site's origin. Notes where the implementation is more specific than this document: unknown or retired installs and bad signatures answer `401 invitation_invalid`; a changed consent disclosure answers `409 disclosure_changed` (the app re-reads the invitation); the quota is enforced by D1 triggers, so revoked and expired unused tokens free their slot automatically.

## 1. Principles that shape the app

- TVmate OP is a universal media player first. Every provider feature is optional and lazy-loaded. With no backend configured, the app behaves as before and the provider UI says the feature is not enabled.
- **The backend is the only authority on a token.** The app never decides validity locally. It only checks the token's shape (20 to 128 URL-safe characters) so obvious junk is not sent.
- **Opening a link never consumes a token.** The app extracts the token from the URL, scrubs the address bar, and does nothing network-side until the user presses Accept. `preview` is read-only.
- The app never invents IPTV credentials. A source only appears after the provider (through your backend) returns real service configuration.
- No TVmate OP password or account exists in this app. Providers receive a random per-install reference plus, only with explicit consent, an email or phone number.

## 2. Where things live

| Piece | Location |
|---|---|
| Link capture and token parsing | `src/provider/invite.ts` |
| Device key, request signing | `src/provider/installIdentity.ts` |
| HTTP client and response validation | `src/provider/api.ts` |
| State machine (preview, redeem, poll, disconnect) | `src/provider/ProviderContext.tsx` |
| Confirmation bottom sheet | `src/components/provider/InvitationSheet.tsx` |
| Settings > Provider connections | `src/components/provider/ProvidersPanel.tsx` |
| Tests (parsing, signing, validation) | `tests/provider.test.ts` |

Build-time setting: `VITE_TVMATE_API_URL=https://api.yourdomain.com` (no trailing slash). Unset means provider features stay off.

## 3. Invitation links

Format: `https://<app-host>/i/<token>`

- `<app-host>` must be the **same origin that serves the PWA and is verified for the Android app** (see `docs/ANDROID.md`). Because the PWA is the web fallback, one URL covers every case:
  1. Android with the app installed: the verified App Link opens the app, which reads `/i/<token>` and shows the sheet.
  2. Browser, not installed: the same URL loads the PWA, which shows the sheet in the browser, with the normal install prompt available.
  3. iOS: the URL opens in Safari as the PWA (no native app).
- The path is served by the SPA fallback (`index.html`). The worker or Pages config must **not** treat `/i/*` as an API route, and `GET /i/<token>` must **never** touch the database. If you add a server-rendered landing page for link previews, render it without validating or consuming anything.
- Tokens: at least 128 bits from `crypto.getRandomValues`, base64url, shown to the provider once. Store only a hash (SHA-256, or HMAC-SHA-256 with a server-side pepper). Constant-time compare on lookup by hash.
- The app also accepts a pasted link or bare token (Settings > Provider connections, and the universal link box).
- The `Referrer-Policy: no-referrer` header is already set in `public/_headers` so the path token never leaks via Referer.

### Pending invitation across install
The app stores the captured token in `localStorage` for 24 hours and re-opens the sheet on next start. On Android a Trusted Web Activity cannot read the Play install referrer, so after installing from the landing page the user taps the original link again (it now opens the app). Say this on the landing page ("Install, then open this link again"). Do not try to smuggle the token through the Play `referrer` parameter.

## 4. App-facing API (called by the app)

Base URL: `VITE_TVMATE_API_URL`. JSON in and out. All error bodies: `{ "error": { "code": "<code>", "reference"?: "<support ref>", "retryAfterSeconds"?: n } }`.

Error codes the app understands: `invitation_expired`, `invitation_used`, `invitation_revoked`, `invitation_invalid`, `provider_unavailable`, `provisioning_in_progress`, `provisioning_failed`, `rate_limited`, `disclosure_changed`, `unsupported_request`. Any other 4xx is shown as `invitation_invalid`; 5xx as `provider_unavailable`; 429 as `rate_limited`. Never put database detail in a message.

### 4.1 Request authentication

There is no shared secret in the app. Each install generates a non-extractable **ECDSA P-256** key in WebCrypto and registers its public key once. Every other request is signed.

Headers on signed requests:

```
X-TVmate-Install:   ins_...
X-TVmate-Timestamp: <epoch ms>
X-TVmate-Nonce:     <16 random bytes, base64url>
X-TVmate-Signature: <base64url, raw IEEE P1363 r||s, SHA-256>
```

Signed message (join with `\n`):

```
METHOD            e.g. POST
path-with-query   e.g. /v1/invitations/redeem
timestamp         same value as the header
nonce             same value as the header
base64url(sha256(raw request body bytes))   // body is "" for GET
```

Verify with `crypto.subtle.verify({name:'ECDSA', hash:'SHA-256'}, publicKey, signature, message)` using the JWK stored for `X-TVmate-Install`. Reject if the timestamp is more than 5 minutes off, or if the nonce was seen already (KV key `nonce:<install>:<nonce>` with TTL 10 minutes). The signature binds method, path and body, so a captured request cannot be altered or replayed.

This proves "the same install as before", not "a legitimate user". Authority still comes from the invitation token plus rate limits.

### 4.2 `POST /v1/installs` (unsigned, strict rate limit)

Request: `{ "publicKey": <JWK>, "appVersion": "0.1.0" }`. Validate it is an EC P-256 public JWK. Response `200`: `{ "installId": "ins_..." }`. Rate-limit per IP and globally; consider Turnstile if abused.

If the backend ever loses an install, the app has no automatic re-registration: it would send a signed request with an unknown install id. Return `401` with code `invitation_invalid`. (If you want self-healing, add a code to `api.ts` that clears the stored `installId` and registers again.)

### 4.3 `POST /v1/invitations/preview` (signed, read-only)

POST so the token stays out of URLs and logs. It must not change any state.

Request: `{ "token": "..." }`. Response `200`:

```json
{
  "invitation": {
    "provider": { "id": "prv_1", "name": "Acme TV", "logoUrl": "https://cdn.acme.example/logo.png", "websiteUrl": "https://acme.example" },
    "title": "Connect to Acme TV",
    "description": "Your 12 month subscription is ready.",
    "entitlement": { "type": "provider_subscription", "label": "12 month subscription", "summary": "Live TV, movies and series", "durationDays": 365 },
    "expiresAt": 1798000000000,
    "dataSharing": {
      "version": "3",
      "purpose": "Acme uses this to create and manage your account.",
      "privacyPolicyUrl": "https://acme.example/privacy",
      "fields": [
        { "field": "install_reference", "label": "Anonymous app reference", "description": "A random ID for this installation.", "required": true },
        { "field": "email", "label": "Email address", "description": "So Acme can send account notices.", "required": false }
      ]
    }
  }
}
```

- `field` must be one of `install_reference`, `email`, `phone`. Anything else makes the app refuse with `unsupported_request` (the app will not guess what to send). `required: true` fields cannot be unticked by the user.
- Logo and policy URLs must be `https`; the app drops anything else. Logos should be square PNG or SVG and served with CORS-agnostic `<img>` access.
- `dataSharing.version` is stored with the consent record. Bump it whenever the disclosure text changes.
- Errors: `invitation_invalid`, `invitation_expired`, `invitation_used`, `invitation_revoked`, `provider_unavailable` (provider suspended).
- Rate limit per install and per IP, and count failed lookups to detect token guessing.

### 4.4 `POST /v1/invitations/redeem` (signed, `Idempotency-Key` header, consumes the token)

Request:

```json
{ "token": "...", "sharedFields": ["install_reference", "email"], "disclosureVersion": "3", "contact": { "email": "a@b.com" } }
```

Redemption must be atomic. With D1, run everything in one `db.batch([...])` (a transaction):

```sql
-- 1. consume the token, only if still redeemable
UPDATE invitations SET status='provisioning', redeemed_at=:now
 WHERE token_hash=:h AND status='active' AND expires_at>:now AND revoked_at IS NULL;
-- 2. take one activation; the CHECK (used <= total) constraint rejects over-allocation
UPDATE license_allocations SET used=used+1
 WHERE id=:alloc AND (valid_until IS NULL OR valid_until>:now);
-- 3. record redemption, connection and entitlement (redemptions.invitation_id is UNIQUE)
INSERT INTO redemptions ...; INSERT INTO connections ...; INSERT INTO entitlements ...;
-- 4. enqueue the provisioning job (or insert an outbox row and enqueue after commit)
```

Check `meta.changes === 1` on statement 1. If 0, load the row and return the precise error (`invitation_used`, `invitation_expired`, `invitation_revoked`, `invitation_invalid`). Two simultaneous requests cannot both succeed because only one `UPDATE ... WHERE status='active'` matches and `redemptions.invitation_id` is unique. Never implement this as read-then-write in application code, and do not use KV for the lock (it is not atomic).

Idempotency: store `(install_id, idempotency_key)` uniquely. A retry with the same key and token returns the original response instead of an error. The app reuses one key per opened invitation, so a dropped connection followed by Try again is safe. If the key matches but the body differs, return `422`.

Response `200`/`202`: `{ "redemptionId": "red_...", "connectionId": "con_...", "status": "provisioning" | "active" }`.

Validate that `sharedFields` equals what the preview declared as required plus the user's optional choices, and that required fields were supplied (`contact.email` for `email`, and so on). Reject extras. Never forward data the user did not agree to share.

### 4.5 `GET /v1/connections/{id}` (signed)

Only for the install that owns the connection. Response:

```json
{
  "connection": {
    "id": "con_1", "providerId": "prv_1", "providerName": "Acme TV", "providerLogoUrl": "https://...",
    "status": "provisioning|active|suspended|revoked|expired|failed",
    "entitlement": { "id": "ent_1", "type": "provider_subscription", "label": "12 month subscription", "startsAt": 1790000000000, "expiresAt": 1821536000000 },
    "reference": "support-ref-for-failures",
    "connectedAt": 1790000000000, "updatedAt": 1790000005000
  },
  "source": { "type": "xtream", "url": "https://tv.acme.example", "username": "u123", "password": "..." }
}
```

- `source` is present only when `status` is `active`. Shapes the app accepts:
  - `{ "type": "xtream", "url", "username", "password", "name"? }`
  - `{ "type": "m3u", "url", "xmltvUrl"?, "name"? }` (put any credentials in the URL the provider issues)
  - `{ "type": "stalker", "url", "macAddress" }` (MAC like `00:1A:79:00:00:01`)
- Deliver credentials over TLS, never log them, and store the provider-returned config encrypted at rest (for example AES-GCM with a key from a Workers secret). The app puts the password into its encrypted vault (or session memory) and creates the source with deterministic id `src_prov_<connectionId>`, so repeated polls are idempotent.
- For `suspended`, `revoked`, `expired` the app disables the linked source and keeps the connection visible. Return `source` omitted.
- The app polls this endpoint while the sheet is open (1.2 s growing to 5 s, up to 2 minutes) and again quietly on later launches.

### 4.6 `POST /v1/connections/{id}/disconnect` (signed)

Ends the connection from the user's side. Mark the connection and entitlement revoked, emit `connection.revoked` (see 6), and optionally notify the provider so it can close the account. The app removes the source locally regardless of the result and tells the user if the provider could not be notified. Do not refund or restore the allocation unless your commercial terms say so.

### 4.7 `POST /v1/installs/me/data-deletion` (signed)

Records a deletion request for everything tied to this install, ends its connections, notifies providers (they delete their own copy under their own policy), and returns `{ "requestId": "..." }`. Delete or anonymise within your stated retention period but keep minimal audit records that contain no personal data.

## 5. Consent, privacy and store policy

- The confirmation sheet shows the provider logo, name, description, entitlement, expiry, and every field to be shared with a plain-language purpose, then Accept and Decline. Decline makes no network call and leaves the token unused. The sheet states that the media player works without a provider. Do not change that copy to imply otherwise.
- Keep entitlement `type` values and `policy_tags` configurable (`entitlement_packages`). Provider-service access (the provider's own subscription) is separate from any TVmate OP premium feature. Do not grant TVmate OP premium via a provider token in builds distributed through Google Play without confirming Google Play's payments policy for digital goods. A B2B contract does not automatically exempt in-app digital functionality. Default `tvmate_premium` packages to disabled until you have decided this.
- Do not log tokens, passwords, access tokens, or full private stream URLs anywhere (Workers logs included). Log token id (`inv_...`), never the token.

## 6. Provider-facing interfaces (portal and server-to-server)

Not used by the app, but they define what the app's flow depends on.

### 6.1 Provider API (server-to-server, API key)

Authentication: `Authorization: Bearer <key id>.<secret>`, HMAC or bearer-with-hash lookup; separate **development** and **production** keys; rotation creates a new key and gives a grace window for the old one; revocation is immediate (cache invalidation via KV with short TTL). Scope every query by `provider_id` taken from the authenticated key, never from the request body or path.

| Endpoint | Purpose |
|---|---|
| `POST /provider/v1/invitations` | Create a token. Body: `packageId`, `expiresInSeconds`, optional `customerRef`. Atomically checks the allocation is not exhausted. Returns the invitation URL once; only the hash is stored. |
| `GET /provider/v1/invitations` / `GET .../{id}` | Status, created, expiry, entitlement, redeemed time, `customerRef`. |
| `POST /provider/v1/invitations/{id}/revoke` | Allowed only while `created`/`active`. A revoked or redeemed token never becomes active again. |
| `GET /provider/v1/connections` | Their customers' connections (install reference only, never emails unless consented). |
| `POST /provider/v1/connections/{id}/provision` | The provider's callback after it creates the account: `{ "status": "active", "accountRef": "...", "source": {...} }` or `{ "status": "failed", "reason": "..." }`. |
| `POST /provider/v1/connections/{id}/suspend` `/renew` `/revoke` | Lifecycle changes. |

Token statuses: `created` (generated, not yet released), `active` (redeemable), `redeemed`, `expired`, `revoked`, `provisioning`, `provisioning_failed`. Expiry is computed from `expires_at` at read time and also by a Cron Trigger that flips old rows.

### 6.2 Webhooks to the provider (outbound, Queue-driven)

Events: `invitation.redeemed`, `account.provisioned`, `account.provisioning_failed`, `account.suspended`, `account.renewed`, `account.revoked`.

```
POST <provider webhook_url>
X-TVmate-Event-Id:  evt_... (unique, idempotency key for the provider)
X-TVmate-Timestamp: <epoch s>
X-TVmate-Signature: v1=<hex HMAC-SHA256(signing_secret, timestamp + "." + rawBody)>
```

Provider must reject timestamps older than 5 minutes and duplicate `event_id`. Deliver through a Cloudflare Queue with exponential backoff and a dead-letter queue. Record every attempt in `webhook_events`. The payload carries the install reference, connection id, entitlement, and only the consented fields. No TVmate OP password (none exists), no unrelated personal data. Inbound callbacks from the provider (6.1 `provision`) use the same signature scheme in reverse, with their own timestamp and event id checked for replay.

### 6.3 Provider adapter interface (TypeScript, in the Worker)

```ts
interface ProviderAdapter {
  id: string;
  validateIntegration(cfg: IntegrationConfig): Promise<{ ok: boolean; problems: string[] }>;
  onRedemption(evt: RedemptionEvent): Promise<void>;            // send the authenticated server-to-server notification
  provisionAccount(req: ProvisionRequest): Promise<ProvisionResult>; // may be async: result arrives via the callback
  getAccountConfig(accountRef: string): Promise<ProvisionedSource>;
  getProvisioningStatus(accountRef: string): Promise<'provisioning'|'active'|'failed'>;
  suspend(accountRef: string): Promise<void>;
  revoke(accountRef: string): Promise<void>;
  mapError(err: unknown): { retryable: boolean; code: string; reference?: string };
}
```

Ship one real adapter first (`webhook-v1`, which is the signed webhook plus callback above). Do not ship simulated adapters in production, and mark any test adapter `environment: 'development'` so it can never be selected for a production provider.

## 7. Backend architecture (Cloudflare)

- **Workers** for APIs, one router per audience, separated by route and by authentication middleware: `/v1/*` (app), `/provider/v1/*` (provider API), `/portal/*` (portal session), `/admin/*` (admin, behind Cloudflare Access plus app-level roles; never reachable with provider or install credentials).
- **D1** for all relational data (see `schema.sql`). Use prepared statements only. Enforce tenant isolation in every query with `provider_id = ?` from the authenticated principal. Write an isolation test that tries cross-tenant reads for every endpoint.
- **KV** for nonce/replay caches, short-lived rate-limit counters, and key-revocation cache. Not for anything that must be atomic or authoritative.
- **Durable Objects or the Workers rate-limit binding** for strict per-install and per-IP limits on `/v1/installs`, `preview` and `redeem` (KV counters are eventually consistent).
- **Queues** for provisioning and webhooks, with retry and dead-letter queues. Use an outbox row written in the same D1 batch as the redemption so a crash between commit and enqueue cannot lose a job.
- **Secrets**: webhook signing secrets, token pepper, encryption key, session keys. Never in D1 plaintext, never in the frontend. Separate dev and prod environments (separate D1/KV/Queues, separate secrets).
- **Cron Triggers**: expire invitations, retry stuck provisioning, purge nonces, report allocation low-water marks.
- **Turnstile** on provider registration and login.
- Security checklist for the portal: role-based access (`owner`, `admin`, `billing`, `developer`, `support`), MFA for owners, audit entry for every state-changing action, CSRF protection on cookie sessions, strict CSP, no plaintext secrets after creation (show an API secret once).

## 8. Site map (what to build, in the order from the spec)

1. **Stage 1**: provider registration and approval, provider authentication, D1 schema, Worker foundation, audit log.
2. **Stage 2**: package and allocation management, token generation and storage, expiry, atomic redemption endpoint (4.4).
3. **Stage 3**: branded invitation landing page content (install button, "open this link again after installing" copy, Play badge). The PWA at `/i/<token>` is already the web fallback.
4. **Stage 4**: adapter interface, webhook infrastructure, provisioning, entitlement lifecycle.
5. **Stage 5**: provider dashboard (profile, verification, integration, API keys, generate invitation, token history, active entitlements, redemption stats, customer provisioning status, webhook config, API docs, billing, support), internal admin (approve/suspend providers, allocations, token stats, failed provisioning, revoke credentials, security events, support), billing records.
6. **Stage 6**: tests (below).

## 9. Test plan the backend must pass

- Concurrent redemption: fire N parallel redeem calls for one token with different idempotency keys; exactly one succeeds, others get `invitation_used`.
- Same idempotency key retried: identical response, one provision job, allocation used once.
- GET `/i/<token>`, preview, and scanner-style repeat requests never change token status.
- Expired, revoked, redeemed tokens never become active; allocation exhaustion is rejected without consuming the token.
- Replay: reused nonce, stale timestamp, altered body or path all fail signature checks.
- Tenant isolation: provider A cannot list, read, revoke, or provision anything of provider B (including via guessed ids).
- Webhooks: bad signature, stale timestamp, duplicate event id rejected; retries do not double-provision.
- Logs and audit records contain no tokens, passwords, or full stream URLs.
- End to end with a real test provider integration in the development environment, clearly labelled as non-production.

## 10. What the app does not do (by design)

- It does not validate tokens locally or cache validity.
- It does not auto-redeem on link open, on install, or on startup.
- It does not send anything but the consented fields and the install reference.
- It does not store provider credentials outside its source store and encrypted vault.
- It does not grant TVmate OP premium features; entitlement types it does not understand are only displayed.
