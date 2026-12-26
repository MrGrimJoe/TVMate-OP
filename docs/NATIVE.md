# Native wrappers

The web app is the UI everywhere. A wrapper serves `dist/` and adds what a browser cannot do.

## Android (phones, tablets, Android TV, Fire TV)

`native/android`. The **Build native Android app** workflow produces `tvmate-op-installables`: release APK, debug APK, AAB and a
zip of the web build. Pushing a `v*` tag also attaches them to a GitHub Release. For stable signing, set the secrets
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Or build locally
(JDK 17, Android SDK, Gradle 8.10.2): `bun run build && gradle -p native/android assembleDebug`.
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

Replies are `{ id, ok, data?, error? }`. Send `{ "event": "back" }` for the remote's Back button.
