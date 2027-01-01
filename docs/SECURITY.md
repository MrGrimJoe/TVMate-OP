# Security notes

## Saved passwords and the parental lock

Without the optional vault, a provider password is encrypted with a non-exportable AES-GCM key kept in IndexedDB.
This stops it being read from a copy of the data, not from code running as the app. The parental lock is a
household control, not a security boundary: anyone who can clear the browser or app data removes it.

## Content-Security-Policy (`public/_headers`)

| Directive | Value | Why |
| --- | --- | --- |
| `script-src` | `'self'` | No inline script, no eval, no third-party script. `index.html` has none; the theme and OAuth helpers are separate files. A test fails if an inline script appears. |
| `object-src` | `'none'` | No plugins. |
| `base-uri`, `form-action` | `'self'` | No base-tag or form hijacking. |
| `frame-ancestors` | `'none'` | The app cannot be framed (clickjacking). |
| `frame-src` | YouTube-nocookie, Twitch player, Vimeo player | The only embeds Add link produces. |
| `connect-src`, `media-src`, `img-src` | `*` (plus `data:`, `blob:`) | People point the app at their own streams, cameras and providers, so these cannot be a list. This is why script and object restrictions matter. |
| `style-src` | `'self' 'unsafe-inline'` | React style props. |
| `worker-src` | `'self' blob:` | Streaming libraries use blob workers. |

Other headers: `Cross-Origin-Opener-Policy: same-origin-allow-popups` (the Google sign-in pop-up must keep its link to
the page), `Permissions-Policy: camera=(self), microphone=()` (camera only for QR scanning), `Referrer-Policy`,
`X-Content-Type-Options`. `scripts/e2e` runs the whole recording flow under these exact headers.

## Keys and secrets

- **PBKDF2-SHA-256 at 600,000 iterations** for the credential vault and the parental PIN (it was 150,000). Old data
  keeps working: records carry their iteration count, and a vault or PIN written the old way is re-keyed
  automatically after the next correct unlock. A vault is only re-keyed when every record could be read, so a bad
  record cannot cause data loss. A PIN hash with an absurd iteration count is rejected rather than computed.
- **Google Drive**: scope `drive.file` only; the access token is memory-only; the client ID is not a secret and is
  stored in settings; *Disconnect* revokes the token.
- **Stored recordings** are plain files in the browser's IndexedDB on the device.
- Addresses that contain logins are redacted in logs, messages and the recording list.
- Video-site embeds are sandboxed iframes.

## Reporting a problem

Open an issue without including a real address, token or password.

## Phone login

The TV's QR code holds a random session id and a 256-bit key. The phone seals one connection with AES-GCM, so the
relay sees only the session id and ciphertext. By default the relay is the public ntfy.sh (temporary), which may
cache the ciphertext for about 12 hours. The Worker in `relay/` instead takes one offer and one answer per session
and wipes it after ten minutes. Anyone who photographs the code while it is on screen could send their own
connection to that TV, or read the login sent to it. The TV stores the password under a non-exportable key in
IndexedDB: this stops it leaking through backups, not someone who controls the device.
