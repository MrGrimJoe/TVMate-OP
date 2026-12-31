# Testing

```bash
bun run lint     # type check, strict mode
bun run test     # unit tests (vitest): see the runner's summary
bun run build    # production build and PWA precache
```

CI (`.github/workflows/ci.yml`) runs all three on every pull request and on every branch except `main`, plus
`npm audit --omit=dev --audit-level=moderate`. Make the `check` job a required status check (Settings → Branches) so a
failing change cannot be merged. The deploy workflow runs lint and tests again before it publishes.

## Browser check of player and settings features

`scripts/e2e/features.mjs` serves `dist/` with a mock playlist and guide and drives headless Chromium: zapping,
number entry, TV-mode arrows, failure reasons, sleep timer, guide correction, worker parsing and backup.

```bash
bun run build && cd scripts/e2e
npm i --no-save puppeteer-core @sparticuz/chromium
node features.mjs     # needs ffmpeg for the test video
```

## What the unit tests cover

| File | Covers |
| --- | --- |
| `kdf.test.ts`, `security.test.ts` | PBKDF2 600k, legacy 150k hashes and vaults still unlock and are upgraded, no data loss when a record is unreadable, absurd iteration counts rejected, URL redaction |
| `diagnose.test.ts` | Mixed-content rules (incl. loopback), HTTPS twin, error classification, the step-by-step connection probe |
| `xtream.test.ts`, `stalker.test.ts` | Provider flows against a mock server: login, placeholders instead of credentials, HLS preference, handshake → profile → genres → channels → `create_link`, session reuse |
| `links.test.ts` | About 60 link shapes: formats, 17 camera shapes, cloud brands, embeds, share-page rewrites, PLS/XSPF/ASX parsing |
| `recording-core.test.ts` | Segmenter overlap and ordering, OAuth request/response checks, Drive folder and resumable-upload protocol, failure classification, batching rules, backoff, retry limits, pause for sign-in/offline/full Drive, recovery after close |
| `recording-store.test.ts` | The real IndexedDB schema (via fake-indexeddb): sessions, segments, blobs, log, reset, CSV/JSON export |
| `engine.test.ts` | Playback engine under jsdom: reconnect cap (3) and growing waits, no timer stacking, VOD/DRM never reconnect, stale-load guard, `.ts` → HLS fallback, gateway protocols |
| `virtual.test.ts` | Window maths for list and grid (bounded rows for any size), column breakpoints, catalogue ordering |
| `catchup.test.ts` | Timeshift address building, archive length units, eligibility |
| `theme.test.ts` | Light stylesheet is generated and up to date, covers every white-alpha utility used, contrast ≥ 4.5:1 |
| `legacy-demo.test.ts` | Demo data from older builds is removed; your own sources and repointed cameras stay |
| `failureReason`, `zap`, `guideOffset`, `parseM3uAsync`, `backup` | Failure wording never leaks addresses, remote keys, guide shifting, worker fallback, encrypted backup and PIN retention |
| `headers.test.ts` | CSP directives, no inline scripts or handlers in `index.html` |

The engine tests were mutation-checked: raising the reconnect cap, ignoring the stale-load token, and never resetting
the HLS-fallback flag each make a test fail.

## End-to-end

`scripts/e2e` runs the camera → record → Google Drive path in headless Chromium against a pretend camera and a pretend
Google, over HTTPS with the shipped CSP (18 checks). See its README.

## Gallery and editor

`tests/editor.test.ts` and `tests/gallery.test.ts` cover the timeline rules, storage, and the Android save messages.
`scripts/e2e/editor.mjs` drives the real app in headless Chromium, exports videos and checks the result with ffmpeg
(order of clips, length, shape, sound), including an edit of a real `MediaRecorder` recording. That Chromium has no
H.264 or AAC encoder, so the MP4 branch is not exercised, and nothing runs on an Android device.

## Not covered

Real DRM licence servers, real Google accounts, real cameras and Safari/iOS were not tested here. A pass on a real
phone is still advisable, especially for recording while the screen locks.

## Android simulation

`bun run build && python3 scripts/android-sim/run.py` (needs Python Playwright, Chromium and ffmpeg) runs the built
app with a stand-in for the APK's bridge against fake providers: an empty `get.php`, a movie request that is busy once,
and a Stalker portal that insists on its cookie and prints a PHP warning before its data. It checks what is loaded and that the address handed to the native
player opens.

It does not test the Kotlin code, libVLC, the Android WebView or rotation. Those need the APK on a device.
