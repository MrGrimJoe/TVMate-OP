# Native wrappers

The web app is the UI everywhere. A wrapper serves `dist/` and adds what a browser cannot do.

## Android (phones, tablets, Android TV, Fire TV)

`native/android`. The **Build installables** workflow produces `tvmate-op-installables`: release APK, debug APK, AAB and a
zip of the web build. Pushing a `v*` tag also attaches them to a GitHub Release. For stable signing, set the secrets
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Or build locally
(JDK 17, Android SDK, Gradle 8.11.1): `bun run build && gradle -p native/android assembleDebug`.
Sideload with `adb install -r app-debug.apk`.

| Limit in a browser | In the Android app |
| --- | --- |
| CORS and plain-HTTP playlists, APIs and streams | Native fetch, native player |
| RTSP, RTP, UDP multicast, RTMP, raw MPEG-TS, MKV, AVI | libVLC |
| Custom User-Agent / Referer (`#EXTVLCOPT` or `url\|User-Agent=...`) | libVLC (streams only) |
| DRM | Unchanged: plays in the WebView |

The main player tries the web engines first (except for the transports above) and falls back to libVLC on failure.
Live previews and camera tiles stay web only.

Not covered yet: dead or geo-blocked links, headers on playlist downloads, DRM with custom headers,
watch progress from the native player, SRT (untested), Google Drive sign-in (Google blocks WebViews),
and release signing. Re-import M3U sources inside the app so their headers are kept.

The TWA build in [ANDROID.md](ANDROID.md) is still there for Play; it has none of the above.
libVLC is LGPL-2.1: ship its licence notice with any release.

## TV mode

On automatically for TVs, or with `?tv=1`. Arrows move focus, OK selects, Back closes the top layer,
then goes home; twice on home exits. In the player, left/right seek until a control is selected.

## Desktop (Windows, macOS, Linux)

`native/desktop` (Electron). Installers: `.exe`, `.dmg`, AppImage and `.deb`. Streams the web player cannot open
go to an installed **mpv or VLC**, which must be installed separately. `--tv` starts full screen in TV mode.
CI builds both macOS architectures on the `macos-15-intel` runner, because Apple silicon runners are often unavailable.
The builds are not code signed, so Windows and macOS will warn on first launch.

## Device password

`hello` may answer `deviceLock: true`; the app then sends `deviceAuth` and expects `{ ok }`. Only the Android app does.

## TVs

| Brand | Package | Notes |
| --- | --- | --- |
| Android TV, Google TV, Fire TV | the Android APK | libVLC |
| LG (webOS) | `.ipk` | Install with Developer Mode and `ares-install`. TV's own player as fallback |
| Samsung (Tizen) | unsigned `.wgt` | Must be signed with your Samsung certificate (Tizen Studio, Certificate Manager). AVPlay as fallback |
| Hisense (Vidaa), Philips (Titan OS) | none | Hosted web app only; use `?tv=1` |
| iPhone, iPad | `native/ios/Shell` | The web app in a `WKWebView` with a VLC player |
| Apple TV | `native/ios/App` | Separate SwiftUI app; no recording or sync |
| Roku | none | Cannot run this web app; needs a separate native rewrite |

The webOS and Tizen builds are untested on hardware. The styling (Tailwind 4) expects Chromium 111 or newer,
so expect broken layout on many TVs made before 2025.

## Guide, catch-up, Stalker and scheduled recording

- **TV Guide** shows programmes for channels with EPG data: play, replay, or schedule a recording.
- **M3U catch-up** supports `default`, `append`, `shift`, `flussonic` and `xc`.
- **Stalker** cookies and the MAG user agent are sent by the Android and desktop apps. Re-add is not needed; sync again.
- **Scheduled recording** works only while the app is open, one at a time, and only for streams the web player
  can play (not ones handed to a native player). Locked and DRM channels are skipped.

## Source requests

The Android and desktop apps send a VLC user agent unless the source sets its own.

If a server refuses a `get.php` playlist, the same login is tried on the Xtream API (live and movies, no series).

## Unrecognised links

When an address does not say what it is, the Android and desktop apps read its first 64 KB and pick the format.
Anything that is not a playlist, guide, known file or web page goes to the native player.

## Installer

Until the app is in the stores, install from GitHub Releases (push a `v*` tag first). The installer detects the
target, lists what it needs, installs only missing parts and verifies downloads against `SHA256SUMS`.
(The checksum file comes from the same release, so it catches damaged downloads, not a compromised repository.)

```
# macOS / Linux (add --plan to preview)
curl -fsSLO https://github.com/MrGrimJoe/TVMate-OP/releases/latest/download/install.sh && bash install.sh
bash install.sh android 192.168.1.20
bash install.sh lg my-tv
bash install.sh samsung 192.168.1.30 my-profile
# Windows, after downloading install.ps1 from the release
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

TV installs run from a macOS or Linux computer (or WSL).

## Signing

`node scripts/signing.mjs temp` installs a throwaway Android key in your repo secrets.
`node scripts/signing.mjs replace` swaps in your permanent key before the first Play upload;
`remove` deletes the secrets. Needs a JDK and `gh auth login`. Back up `.signing/` and never commit it.
An app installed with the temporary key must be uninstalled before the permanent one will install.

## Adding a wrapper (Tizen, webOS, desktop)

Before the page's scripts run, inject `window.tvmateNative` with `postMessage(string)` and a settable
`onmessage({ data })`. Expose it to the app's own page only, never to embedded frames. The types are in
`src/platform/host.ts`.

| Request `type` | Fields | Reply `data` |
| --- | --- | --- |
| `hello` | | `{ isTv }` |
| `fetch` | `url, method, headers, body?` | `{ status, headers, url, body (base64) }` |
| `play` | `url, title, isLive, startSeconds?` | sent when the player closes |
| `exit` | | none |
| `playerError` | `text` | none; shown over the open native player |

A native player may stay open on a channel key and send `{ "event": "zap", "to": "next" }` (or `prev`, `last`, or a
channel number). The app answers with a new `play`, which should swap the stream in the open player.

Replies are `{ id, ok, data?, error? }`. Send `{ "event": "back" }` for the remote's Back button.

## iPhone and iPad

- **Player:** seek bar, double-tap skip, three retries, speed, Fit/Fill/Zoom, subtitle size, and `url|User-Agent=…&Referer=…` headers. Picture-in-picture works for HLS, MP4, M4V and MOV (Xtream live channels are switched to their HLS address). MKV, other raw TS and RTSP have none, because MobileVLCKit 3 cannot do it. Streams needing a Referer have none either.
- **Recording:** the record button saves direct streams (TS, MP4, MKV) while the app is open. HLS (`.m3u8`) cannot be saved. Files are under Settings → Recordings → "Recordings on this device" and in the Files app. A recording uses its own connection to the provider.
- **Sync:** Settings → Sync merges an encrypted `tvmate-sync.json` into a folder you pick in iCloud Drive, or into Google Drive. Sync runs when you press the button. Deletions do not propagate. Google Drive needs an OAuth client of type **iOS** with bundle ID `com.mrmib.tvmate`.

## Releases and screenshots

Tagged releases include `TVMate-unsigned.ipa` and `TVMateTV-unsigned.ipa`; sign them before installing. The **Screenshots** workflow uploads `screens-web` and `screens-apple-native`, filled with made-up data.

## Apple TV player

Controls hide after six seconds; any remote press brings them back, and Menu hides them. On live TV with the controls hidden, Up and Down change channel. The picture-in-picture button opens Apple’s player for HLS and MP4 streams.
