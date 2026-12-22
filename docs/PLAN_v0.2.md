# Plan for 0.2: more links, recording and Drive backup, and the review fixes

## Goals

1. Accept any link a person might have (camera apps, playlists, video sites, share pages) and say clearly what it is
   and what will happen.
2. Show a camera's live feed from its app or device, record it, and back it up to Google Drive in batches with a log.
3. Fix what the review found: large catalogues, CSP, mixed content, thin tests, PR gating, Stalker, `any`, giant
   files, dependency audit, light appearance, PBKDF2, Xtream `.ts`, catch-up.
4. A screen per feature, in the existing design language, without gimmicks.

## Constraints (and what they decided)

| Constraint | Consequence |
| --- | --- |
| Browsers block `http://` from an HTTPS page | Detect before requesting; offer the HTTPS twin; say "gateway" instead of failing generically. No open proxy (the spec forbids it). |
| Browsers cannot set `Cookie` | Stalker needs a gateway; implement the real protocol and say so. |
| A page cannot record in the background | Record only while open; wake lock; warn on close; document a companion recorder for 24/7. |
| Cross-origin images cannot be captured without CORS | Detect the tainted canvas and explain; viewing still works. |
| A browser app cannot keep a Google client secret | Implicit pop-up flow, one-hour token, one-click reconnect; user brings their own client ID; `drive.file` scope only. |
| Strict CSP | No inline scripts anywhere; theme and OAuth helpers are separate files; no Google script. |
| Cloud camera apps publish no stream | Say so; point to a bridge. Never scrape logins. |
| DRM and embeds | Never recorded. |

## Architecture

```
src/links/        detect.ts (pipeline) · cameraPresets · embeds · rewrites · playlists
src/net/          diagnose.ts  mixed content, error classes, step-by-step probe
src/recording/    segmenter · capture · store (IndexedDB + memory) · queue · driveClient · driveAuth · RecordingContext
src/player/engines/  hls · dash · mpegts · webrtc · host (what a loader may ask of the engine)
src/catchup/      Xtream timeshift
src/components/   links/AddLinkView · cameras/CameraSetupView · recording/{RecordButton,RecordingsView} · ui/{primitives,virtual,QrScanner}
```

Every module that touches the network, the clock or a browser API takes it as a parameter, so it is tested without a
browser. The upload queue never sets timers itself: the provider pokes it on events and a 5-second heartbeat.

## Order of work and verification

| Stage | Work | Verified by |
| --- | --- | --- |
| 1 | KDF, diagnosis, Stalker, typed parsing, CSP, strict TS, CI, audit | unit tests, header tests, build, audit |
| 2 | Link detector and presets, new engines | 61 link tests, engine tests |
| 3 | Recording core, Drive client/auth/queue, IndexedDB v2 | 27 core + 7 store tests |
| 4 | Screens, record button, windowed lists, share target | type check, screenshots, 50k-item stress run |
| 5 | Light appearance, catch-up, engine and context split | contrast tests, generated-CSS test, mutation checks |
| 6 | End-to-end under HTTPS with the shipped CSP | 18 checks, screenshots |

## What the verification found

- The 50,000-channel run showed 20 rows in the page (about 1,000 elements) and 1.2 s to ready, and also that lists
  appeared in key order (`10, 100, 1000…`), now sorted.
- The first end-to-end run showed a recording's summary saying 2 segments while 3 had uploaded: a stale-write bug in
  `stopRecording`, fixed.
- Unit tests found Stalker genre lists (bare arrays) being discarded.
- A mobile screenshot showed recording rows squeezed to a few characters; restructured.
- Reviewing headers found `camera=()` would have blocked the QR scanner and `same-origin` COOP would have broken the
  Google pop-up; both changed.

## Left for later

- Splitting the rest of `AppContext` (catalogue, history, favourites) into slices.
- A cloud-free unattended recorder as a companion project.
- M3U `catchup-source` templates (Xtream archive only for now).
- Real-device checks: Safari/iOS, screen lock while recording, a real Widevine stream.
