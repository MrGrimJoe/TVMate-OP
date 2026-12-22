# Android: Trusted Web Activity and Google Play

TVmate OP ships to Google Play as an Android App Bundle (`.aab`) that wraps the deployed PWA in a Trusted Web Activity (TWA), built with [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap). The TWA has no web content of its own: it opens the PWA full screen in Chrome with no address bar once Digital Asset Links verify.

The files in `android/` and the workflow `.github/workflows/android-aab.yml` are provided but **have not been run end to end** (they need your domain and signing key). Treat the first build as a dry run.

## 1. Prerequisites

1. Deploy the PWA over HTTPS on a domain you control (Cloudflare Pages works; `public/_headers` is already tuned for it). `https://<host>/manifest.webmanifest` must load and the service worker must register.
2. Pick a permanent package id, e.g. `com.yourcompany.tvmateop`. It cannot change after publishing.
3. Create an upload keystore once and back it up securely (losing it complicates updates):
   ```
   keytool -genkeypair -v -keystore android.keystore -alias tvmateop -keyalg RSA -keysize 2048 -validity 10000
   ```
4. Create the app in Play Console and enrol in **Play App Signing** (recommended; default for new apps). Google then re-signs your bundle with its own key.

## 2. Digital Asset Links (this is what removes the browser bar and makes invitation links open the app)

The domain must serve `https://<host>/.well-known/assetlinks.json` listing your package id and **every** signing certificate fingerprint that can sign the app: the Play App Signing key (Play Console > Setup > App integrity) and, if you test sideloaded builds, your upload key.

The build generates it for you. Set these when building the web app:

```
ANDROID_PACKAGE_NAME=com.yourcompany.tvmateop
ANDROID_SHA256_CERT_FINGERPRINTS=AA:BB:...,CC:DD:...   # comma separated SHA-256 fingerprints
bun run build        # emits dist/.well-known/assetlinks.json
```

Without both variables the file is not emitted (a wrong file silently breaks verification). `public/_headers` serves it as `application/json`. Verify with Google's Statement List tester or:
`https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://<host>&relation=delegate_permission/common.handle_all_urls`.

Because the invitation URL (`https://<host>/i/<token>`) lives on the same verified origin, Android opens the installed app for it automatically: that is the verified App Link flow the spec asks for. No custom URI scheme is needed.

## 3. Building the .aab

### In CI (recommended)

Repository settings:

- Variables: `TWA_HOST` (e.g. `app.yourdomain.com`), `ANDROID_PACKAGE_NAME`
- Secrets: `ANDROID_KEYSTORE_BASE64` (`base64 -w0 android.keystore`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`

Run **Actions > Build Android App Bundle (TWA)**, giving a `version_code` higher than the last upload. Download `android/app-release-bundle.aab` from the run artifacts. The job summary prints the upload key fingerprint.

### Locally

```
HOST=app.yourdomain.com PACKAGE_ID=com.yourcompany.tvmateop VERSION_CODE=1 node android/generate-twa-manifest.mjs
cd android
npx @bubblewrap/cli update --skipVersionUpgrade     # generates the Gradle project
npx @bubblewrap/cli build                           # needs JDK 17 and the Android SDK; produces app-release-bundle.aab
```

Bubblewrap asks for the JDK and SDK paths on first run and offers to install them.

## 4. Play Console

- Upload the `.aab` to an internal testing track first and install from the Play link. Confirm there is **no URL bar** (if there is, verification failed: re-check fingerprints) and that opening an invitation link launches the app.
- Fill in the Data safety form honestly: the app stores sources and credentials on-device (encrypted vault optional) and, only when a provider invitation is accepted, sends a random install reference plus any contact details the user consents to.
- Account deletion: the app exposes "Request deletion" in Settings > Provider connections. Play also requires a deletion-request URL in the listing if the app has accounts; link your site's page for it.
- Payments policy: do not grant TVmate OP's own premium features through provider tokens in the Play build without confirming Google Play's policy (see `docs/PROVIDER_PLATFORM.md` section 5). Provider subscriptions the user buys from the provider are the provider's service.
- Target API level and 64-bit requirements are handled by current Bubblewrap releases; re-check Play's target API deadline each year and rebuild with a newer Bubblewrap if needed.

## 5. PWA quality checklist (what Lighthouse and Play review look at)

- Installable manifest with 192/512 and maskable icons, `display: standalone`, shortcuts: done in `vite.config.ts`.
- Offline app shell via Workbox, precache about 0.56 MB, HLS/DASH engines and images fetched on demand.
- Add real screenshots and a feature graphic for the Play listing yourself; they are not generated here.


## Share target

The web manifest registers TVmate as a share target (`GET /share?url=&text=&title=`). On Android, with the PWA or the Trusted Web Activity installed, sharing a link from any app offers TVmate; it opens **Add link** with the address filled in. The `/share` path must be inside the TWA's verified origin (it is, being on the same site).
