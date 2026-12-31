# End-to-end check: camera, recording, Google Drive

Drives the real app in headless Chromium against test doubles, so the whole path is exercised without a real
camera or a Google account:

- a pretend IP Webcam on `localhost:8080` (MJPEG with CORS headers),
- a pretend Google (`accounts.google.com`, `www.googleapis.com`, `oauth2.googleapis.com`) over TLS, which serves the
  sign-in redirect and the Drive folder and resumable-upload endpoints and records what it receives.

It signs in through the real pop-up, adds the camera through Add link and Camera setup, records three pieces, and
checks that valid WebM files arrived in "Drive" with the right folders and names, that the Activity log tells the
story, that disconnecting revokes the token, and that the page logged no Content-Security-Policy violation.

## Gallery and editor

`editor.mjs` needs `ffmpeg` and `ffprobe` on the path. With the server below running:
`APP=https://localhost:4443 node editor.mjs`.

## Run

```bash
cd scripts/e2e
npm i --no-save puppeteer-core @sparticuz/chromium        # not project dependencies
mkdir -p certs && openssl req -x509 -newkey rsa:2048 -nodes -keyout certs/key.pem -out certs/cert.pem -days 2 \
  -subj "/CN=mock-google" -addext "subjectAltName=DNS:accounts.google.com,DNS:www.googleapis.com,DNS:oauth2.googleapis.com"
cd ../.. && bun run build && cd scripts/e2e
node serve-https.mjs &                       # serves dist/ on https://localhost:4443 with the real _headers (CSP)
APP=https://localhost:4443 node e2e.mjs      # prints PASS/FAIL per check; screenshots go to ./out
```

Running over HTTPS with the shipped headers is the point: it proves the Content-Security-Policy does not break
sign-in, recording or uploads, and that a camera on `http://localhost` is exempt from mixed-content blocking.
