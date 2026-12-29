# Links TVmate understands

Paste anything into **Add link**. The detector (`src/links/detect.ts`) says what it is, how it will open, what it
needs, and whether it can be recorded, before anything is saved or played. Nothing is sent anywhere to find out:
detection is a set of rules that run in the browser.

## Order of checks

1. TVmate provider invitation (`/i/<token>`) or a registered token adapter.
2. Typed addresses with no scheme (`192.168.1.20:8080/video`) get `http://`.
3. Share pages that are not the file (GitHub, Gist, Pastebin, Dropbox, Google Drive) are rewritten to the file.
4. Video sites with an official embed (YouTube, Twitch, Vimeo).
5. Cloud camera apps, which are web pages and not streams (told so plainly).
6. Cameras and camera apps with a known address shape.
7. Everything else by extension, query and scheme (`src/media/urlClassifier.ts`).

## What each kind does

| Kind | Examples | Opens as | Recordable |
| --- | --- | --- | --- |
| HLS, DASH | `.m3u8`, `.mpd` | hls.js / dash.js, with DRM where configured | Yes (not DRM) |
| Plain media | `.mp4`, `.webm`, `.mkv`, `.mp3`, `.aac`, `.wav`, `.opus`, `.flac` | Browser player | Yes |
| MPEG-TS, FLV | `.ts`, `.flv` | mpegts.js (loaded on demand). An Xtream `.ts` address that fails falls back once to the same channel as HLS | Yes |
| WebRTC | WHEP endpoints | WebRTC | Yes |
| MJPEG camera | `/video`, `video.cgi`, `?action=stream` | Live image | Only if the camera sends CORS headers |
| Snapshot camera | `shot.jpg`, `?action=snapshot`, `latest.jpg` | Picture refreshed every 1 to 60 s | Only if the camera sends CORS headers |
| RTSP, RTMP, SRT, UDP, RTP | `rtsp://…` | Needs a gateway (go2rtc, MediaMTX, ffmpeg) that republishes HLS or WebRTC | Via the gateway |
| Playlists | `.m3u`, `.pls`, `.xspf`, `.asx` | Imported as a source (PLS, XSPF, ASX are converted to M3U first) | No |
| Guides | XMLTV `.xml` | Imported as a guide source | No |
| Providers | Xtream `player_api.php` / `get.php`, Stalker `portal.php` | Opens the Sources form with what could be read filled in | n/a |
| Video sites | YouTube watch, `youtu.be`, `/live/`, `/shorts/`, channel `/live`; Twitch channel and `/videos/`; Vimeo | The site's own embedded player | No |
| Invitations | `/i/<token>` | Confirmation sheet | n/a |

Also accepted: a link shared from the Android share sheet (the PWA registers as a share target and opens Add link
with the address filled in), a pasted address, and a scanned QR code (the browser's detector where there is one,
a small decoder loaded on demand otherwise).

## Camera apps and brands

Recognised by address shape. Each has setup steps shown on the screen.

| Brand or app | Typical address | Route |
| --- | --- | --- |
| IP Webcam (Android) | `http://IP:8080/video`, `/shot.jpg` | Direct (MJPEG, snapshot) |
| DroidCam | `http://IP:4747/video` | Direct (MJPEG) |
| ESP32-CAM | `http://IP:81/stream` | Direct (MJPEG) |
| mjpg-streamer | `…/?action=stream`, `?action=snapshot` | Direct |
| Axis | `/axis-cgi/mjpg/video.cgi` | Direct (MJPEG); RTSP path via gateway |
| Reolink | `rtsp://…/h264Preview_01_main` | Gateway |
| Tapo / TP-Link | `rtsp://…/stream1`, `stream2` (camera account from the Tapo app) | Gateway |
| Hikvision / EZVIZ | `rtsp://…/Streaming/Channels/101` | Gateway |
| Dahua / Amcrest | `rtsp://…/cam/realmonitor?channel=1&subtype=0` | Gateway |
| Foscam | `rtsp://…/videoMain` | Gateway |
| UniFi Protect | `rtsps://IP:7441/…` | Gateway |
| go2rtc | `/api/stream.m3u8?src=…`, `/api/frame.jpeg?src=…` | Direct (HLS, snapshot) |
| MediaMTX | `:8888/<path>/index.m3u8`, `:8889/<path>/whep` | Direct (HLS, WebRTC) |
| Frigate | `/api/<camera>/latest.jpg` | Direct (snapshot) |
| Home Assistant | `/api/camera_proxy_stream/camera.x?token=…` | Direct (MJPEG, needs the entity token) |

### Cloud-only apps

Ring, Google Nest, Arlo, Blink, Wyze, Eufy, EZVIZ and Hik-Connect, Imou, Tapo cloud and SimpliSafe links are pages in
the vendor's cloud, not streams. TVmate says so and suggests a route (a local RTSP address if the camera has one, or
a bridge such as go2rtc or a Home Assistant integration). It does not pretend to open them, and it never scrapes a
login. Check the bridge's own documentation for your model: support differs per camera.

## Limits worth knowing

- **Mixed content.** TVmate is served over HTTPS, and browsers block `http://` requests from an HTTPS page. A camera
  or provider on `http://` therefore fails unless it is on `localhost`/`127.x` (exempt) or you put an HTTPS gateway in
  front of it. Add link flags this up front, offers the HTTPS twin of the address when there is one, and *Check
  connection* tells "server down" from "blocked by CORS" from "blocked as mixed content".
- **CORS.** Reading a playlist, a catalog or a camera picture for recording needs the server to allow it. Playing a
  plain video link or showing an MJPEG feed does not.
- **Google Drive share links** often refuse to stream to a web page (no CORS headers, a confirmation page for big
  files). TVmate converts the link and warns; if it fails, host the file somewhere that serves video.
- **Embeds** play in the other site's player. They cannot be recorded, queued, or shown in the camera grid.
- **Not every URL is a video.** Unknown addresses are never guessed to be M3U playlists: you are asked to pick a format.

## Bare provider addresses

A domain with no path, such as `http://provider.example` or `provider.example:8080`, is treated as a provider server:
You sign in on the same screen with a username and password (Xtream) or a MAC address (Stalker). The address alone cannot say which.
