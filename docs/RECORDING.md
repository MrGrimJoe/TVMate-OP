# Recording and Google Drive backup

TVMate can record a camera or stream while it is open and send the recording to a folder in your own Google Drive,
in batches, with a log of everything that happened. Recordings can also stay on the device.

## How it works

1. **Capture.** A playing video is captured with `captureStream()`. MJPEG and snapshot cameras are redrawn on a
   canvas and that is captured. Protected (DRM) video is refused by design.
2. **Cut into pieces.** `MediaRecorder` records in separate files of 30, 60, 120 or 300 seconds. The next recorder
   starts *before* the current one stops, so pieces overlap by a few milliseconds instead of leaving a gap. Each piece
   plays on its own.
3. **Store.** Each piece is written to IndexedDB (details and video data in separate stores) before anything else
   happens, so a crash or a closed tab loses at most the piece being recorded.
4. **Upload in batches.** Pieces wait until *N* are ready (default 5) or the oldest has waited *T* (default 5 minutes),
   whichever is first; stopping a recording flushes what is left. Each piece goes by Drive's resumable upload in
   8 MiB chunks into `TVMate Recordings / <recording> / <YYYY-MM-DD>` as `HHmmss_NNNN.webm`.
5. **Retry.** Failures wait 5 s, 10 s, 20 s … up to 5 minutes, and a piece is set aside as *failed* after 8 tries
   (retry by hand). A network or server error stops the batch; an expired token or a full Drive pauses the queue with
   a plain explanation and nothing is lost. Uploads interrupted by closing the app are retried on the next start.
6. **Clean up.** After upload the local copy is deleted unless *Keep a copy on this device* is on.

Recording stops itself, and says why, if the source stops, the device runs low (waiting pieces exceed the limit you
set, 1 GB by default), or storage fails.

## Setting up Google Drive

TVMate has no server and no shared Google project: you use your own, so nothing about your Drive passes through anyone
else. It asks for one scope only, `drive.file`, which lets TVMate see **only files and folders it creates itself**.

1. In the Google Cloud console create a project and enable the **Google Drive API**.
2. Configure the OAuth consent screen. Add your Google account as a test user while it is in testing mode. (`drive.file`
   is not one of Google's sensitive scopes; check Google's current rules if you want to publish the screen.)
3. Credentials → Create credentials → **OAuth client ID** → type **Web application**.
4. Authorised JavaScript origin: your TVMate address (for example `https://tvmate.example`).
5. Authorised redirect URI: `<that address>/oauth/google.html`. The Backup tab shows the exact value with a Copy button.
6. Paste the client ID into **Recordings → Backup** and press **Connect Google Drive**.

Sign-in uses a pop-up and returns to a small page of ours (`public/oauth/google.html`) that hands the result back and
closes. No Google script is loaded into TVMate. The access token lives in memory only and lasts about an hour; when it
lapses uploads pause (pieces stay on the device) and **Reconnect Drive** brings them back. *Disconnect* revokes the token.

## The log

*Recordings → Activity* lists every event with time to the second, filterable by problems and by recording, and
exportable as CSV or JSON (`time, level, event, session, segment, message`). Event names are stable:
`recording_started`, `segment_saved`, `batch_started`, `segment_uploaded`, `batch_finished`, `segment_retry`,
`segment_failed`, `segment_missing`, `drive_connected`, `drive_auth_required`, `drive_full`, `drive_disconnected`,
`recording_stopped`, `recording_stopped_early`, `recording_interrupted`, `uploads_recovered`, `storage_failed`.
The log keeps the latest 2,000 entries. Addresses are redacted before they are stored.

## Honest limits

- **Only while TVMate is open.** A web page cannot record in the background. Phones pause pages that are not on screen;
  TVMate asks for a screen wake lock while recording and warns before the tab is closed.
- **Browser support.** Recording a playing video needs `captureStream()` on media elements: Chrome, Edge and Firefox
  (desktop and Android). Safari and iOS cannot. TVMate says so instead of failing quietly.
- **Cameras need CORS to be recorded.** A picture can be *shown* from any camera, but a browser will not let a page
  *record* an image from a site that does not send `Access-Control-Allow-Origin`. TVMate detects this and says so.
  go2rtc can add the headers.
- **Pieces are separate files.** WebM files from separate recorders cannot be joined by simply appending them. Use
  ffmpeg's concat demuxer (`ffmpeg -f concat -safe 0 -i list.txt -c copy out.webm`) if you want one file.
- **Token lifetime.** Google's browser sign-in gives an hour. A refresh token would need a client secret, which a
  pure web app cannot keep.

## For round-the-clock recording

Use a small always-on recorder instead of a browser tab. For example, on a Raspberry Pi or a PC:

```bash
ffmpeg -rtsp_transport tcp -i rtsp://user:pass@CAMERA/stream1 -c copy -f segment -segment_time 60 \
  -strftime 1 -reset_timestamps 1 /rec/%Y-%m-%d_%H%M%S.mp4
rclone move /rec gdrive:"TVMate Recordings/Front door" --min-age 2m   # run on a timer (cron or systemd)
```

These are standard ffmpeg and rclone options; check their documentation for your camera and for rclone's Drive setup.

## iPhone and iPad

The browser recorder does not work here; the native player records instead. See [NATIVE.md](NATIVE.md#iphone-and-ipad). These recordings are not uploaded to Google Drive. Apple TV has no recording.
