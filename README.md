# TVmate OP

Universal media player and organiser for the browser (installable PWA). It plays IPTV provider catalogs,
M3U playlists, direct HLS / MPEG-DASH / MP4 / audio links, WebRTC and MJPEG camera feeds, and protected (DRM)
streams that you are entitled to watch.

The full product specification is in [`docs/SPEC.md`](docs/SPEC.md).

## Run it

```bash
bun install        # or: npm install
bun run dev        # http://localhost:3000
bun run test       # unit tests (vitest)
bun run lint       # type check
bun run build      # production build to dist/
```

## What is inside

| Area | Where | Notes |
| --- | --- | --- |
| Playback engine | `src/player/PlaybackEngine.ts` | HLS (hls.js / native), MPEG-DASH (dash.js), HTML5, WebRTC (WHEP), MJPEG. Streaming libraries load on demand. |
| DRM (EME) | `src/player/drm.ts` | Widevine, PlayReady, FairPlay, ClearKey. See [`docs/DRM.md`](docs/DRM.md). |
| Sources | `src/adapters/` | Xtream, M3U, XMLTV, direct links, token adapter extension point. |
| State | `src/context/AppContext.tsx` | One provider; catalog, history, favourites, profiles, settings, vault. |
| Storage | `src/db/indexedDb.ts` | IndexedDB. Large catalogs never touch localStorage. |
| Security | `src/security/cryptoVault.ts` | URL sanitising, redaction, AES-GCM credential vault, salted PIN hash. |
| Design system | `src/index.css` | Semantic colour tokens. See [`docs/DESIGN.md`](docs/DESIGN.md). |

## Security model in one paragraph

Provider passwords are never written into catalog data, history or URLs that are stored. Xtream stream URLs
hold placeholders that are filled in memory at the moment of playback. Passwords live in an optional
encrypted vault (AES-GCM, PBKDF2) or, without the vault, in memory for the current session only. History
never stores stream URLs for catalog items. DRM license headers are used for one playback and are not
persisted in history. The app makes no network requests to third parties (no web fonts, no analytics).

## Project docs

- [`docs/SPEC.md`](docs/SPEC.md): product specification
- [`docs/DRM.md`](docs/DRM.md): protected-content playback
- [`docs/DESIGN.md`](docs/DESIGN.md): colour tokens, contrast, touch targets, safe areas
- [`docs/AUDIT.md`](docs/AUDIT.md): what was found broken and what changed


## Provider invitations, PWA and Android

- **Optional provider invitations.** Providers can send an invitation link (`/i/<token>`); the app shows a confirmation sheet and only contacts the backend after the user taps Accept. The player works fully without any of it. Set `VITE_TVMATE_API_URL` to enable it. The backend/site contract is in [`docs/PROVIDER_PLATFORM.md`](docs/PROVIDER_PLATFORM.md), with a reference D1 schema in `docs/backend/schema.sql`.
- **PWA.** Installable, offline shell, about 0.56 MB precache. Engines (hls.js, dash.js) and images are cached on first use.
- **Google Play.** Trusted Web Activity packaging and Digital Asset Links are described in [`docs/ANDROID.md`](docs/ANDROID.md).

### Deploying

Pushing to `main` runs `.github/workflows/deploy.yml` (lint, tests, build, Cloudflare Pages deploy). Add these under the repo's Settings > Secrets and variables > Actions: secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; variable `CF_PAGES_PROJECT`; optional variables `TVMATE_API_URL`, `ANDROID_PACKAGE_NAME`, `ANDROID_SHA256_CERT_FINGERPRINTS`. To deploy from your own machine instead: `CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... CF_PAGES_PROJECT=... bun run deploy`.
