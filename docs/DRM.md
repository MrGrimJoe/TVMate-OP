# Protected content (DRM)

TVmate OP plays encrypted streams through the browser's Encrypted Media Extensions (EME). The browser's own
content decryption module (CDM) does the decrypting. The app only passes along the license details that
**you or your provider supply**. It ships no keys and no license servers, and it does not extract, record or
bypass protection.

## Support matrix

| System | Streams | Needs | Notes |
| --- | --- | --- | --- |
| Widevine (`com.widevine.alpha`) | DASH, HLS (fMP4/CMAF) | License server URL | Chrome, Edge, Firefox, Android, Chromium-based TV browsers |
| PlayReady (`com.microsoft.playready`) | DASH, HLS (fMP4/CMAF) | License server URL | Edge on Windows |
| FairPlay (`com.apple.fps`) | HLS | License server URL + application certificate URL | Safari with Media Source Extensions; best effort |
| ClearKey (`org.w3.clearkey`) | DASH | Key ID : key pairs (32 hex chars each) or a license server URL | Any EME browser |

Not supported, and reported to the user instead of failing silently: progressive MP4/WebM files, WebRTC and
MJPEG with DRM; ClearKey over HLS; FairPlay over DASH; protected HLS in browsers that only have native HLS
(no MSE); license requests that need a custom body or response transform; DRM over `http://` license servers
(except `localhost`); headers browsers forbid scripts to set (`Cookie`, `User-Agent`, `Origin`, ...).

## How it works

1. `probeDrmSupport()` asks the browser (`requestMediaKeySystemAccess`) which key systems it can really open.
   The result is cached and shown in the Open Link dialog before the user enters anything. Requires HTTPS.
2. `selectDrmConfig()` picks the first configured system the browser supports. Several can be listed.
3. The engine hands the config to the player:
   - **dash.js**: `setProtectionData` (`serverURL`, `httpRequestHeaders`, `clearkeys`, `certUrls`)
   - **hls.js**: `emeEnabled`, `drmSystems`, and `licenseXhrSetup` for headers
4. License and key-system failures are **not** retried. They are translated into an actionable message
   (expired token, CORS/network, no CDM, bad certificate) and shown in the player.
5. The player shows the active key system (header badge and Playback Diagnostics).

## Where DRM settings come from

- **Open Link dialog** (HLS/DASH): "Protected content (DRM)" section.
- **M3U playlists**: Kodi-style lines are parsed per channel:

  ```
  #KODIPROP:inputstream.adaptive.license_type=com.widevine.alpha
  #KODIPROP:inputstream.adaptive.license_key=https://license.example.com/wv|X-Token=abc|R{SSM}|
  ```

  ClearKey is read as `license_key=<kid>:<key>`. Entries that need unsupported behaviour are skipped with a
  warning rather than guessed.
- **Token adapters**: `TokenPlaybackConfig.drm`.

## Storage rules

DRM config is stored with catalog items from a playlist (it came from the playlist). For a one-off direct link
it exists only in memory for that playback: history never stores the URL or DRM settings of a protected
direct link, and marks the entry `hasDrm` so it is not offered for one-click replay.

## Tests

`tests/drm.test.ts` covers validation (https only, forbidden headers, ClearKey formats, FairPlay certificate),
hex to base64url conversion, header parsing and Kodi licence parsing. `tests/m3u.test.ts` covers DRM
attachment and isolation between playlist entries.
