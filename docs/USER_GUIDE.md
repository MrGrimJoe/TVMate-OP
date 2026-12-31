# TVMate user guide

## First start and which pages you see

A new install asks for a link. After that you only see pages that have something in them: Live TV, TV Guide (when
there is guide data), Movies, Series and Cameras. Home appears when there is more than one of these, or you have
history or favourites. Recordings appears once you have a camera or a recording. To set up Google Drive backup or add
a camera before then, open Settings.

## Open or add anything from one place

Open **Connections** (under **More** on a phone), press **Add link** and paste an address. Before anything happens TVMate shows what it is, how it will
open, what it needs, and whether it can be recorded.

- **A stream or a file**: press **Play**.
- **A camera app or IP camera**: press **Save as camera** to keep it in your Cameras grid, or **Just watch it once**.
- **A playlist (M3U, PLS, XSPF, ASX) or a guide (XMLTV)**: press **Import**; it becomes a source.
- **A YouTube, Twitch or Vimeo link**: plays in that site's own player (it cannot be recorded).
- **A provider address (Xtream or Stalker)**: sign in right there with a username and password, or a MAC address. What was in the pasted text is filled in.
- **Not sure it will work?** Press **Check connection**. It tells you whether the server is down, whether it blocks
  browsers (CORS), whether the address is blocked as `http://` on a secure page, and if the `https://` twin answers.

Shortcuts: **Paste** reads the clipboard, **Scan** reads a QR code with the camera, and on Android you can share a
link to TVMate from any app's share menu (install TVMate first).

If TVMate cannot tell what a link is, open *Not right? Choose the format yourself*. If a link is on `http://`, an
`https://` address, or a gateway, is needed (the screen says which).

## Gallery and video editor

On a new install choose **Edit videos and photos on this device**. Otherwise open **Add link**, then **Open videos
and photos from this device**. Once the gallery holds a file it has its own tab.

- **Add** videos or photos. TVMate keeps its own copy on the device; your originals are not changed.
- **View**: tap one. Use the arrows to move between them, save a copy, or delete it.
- **Edit**: tap **Edit** in the viewer, or **Select** several and edit them together in the order you tapped.
- In the editor, **Split** cuts at the playhead; the arrows reorder; **Trim**, **Frame**, **Colour**, **Text** and
  **Speed & sound** change the result. Frame shape, colour and caption apply to the whole video.
- **Export video**, then **Save file** or **Add to gallery**. Keep TVMate open while it exports.

The gallery lives in this browser. Clearing site data, or **Reset** in TVMate, removes it, so save what you want to
keep. Encrypted backup does not include gallery files.

## Add a camera

**Cameras → Add Camera** (or *Save as camera* from Add link). The page has three parts: the address, the details,
and an optional check.

1. Paste the address. Known apps and brands are recognised and the connection type is filled in. The *Camera guides*
   column beside the form shows the usual address and where to find it for each brand.
2. Give it a name. Add a username and password if the camera wants them and they are not in the address.
3. Press **Show preview** for MJPEG and snapshot cameras to see the picture, and **Check connection** for the rest.
4. **Save camera**. In the grid, press the power button to connect it.

RTSP cameras (Reolink, Tapo, Hikvision, Dahua, Foscam, UniFi) cannot play in a browser. Run a gateway such as go2rtc
or MediaMTX and paste the HLS or WebRTC address it gives you as the **gateway address**. Ring, Nest, Arlo, Blink and
Wyze links are cloud pages, not streams; see [LINKS.md](LINKS.md) for what to do instead.

## Record a camera or stream

While a feed is playing, press **Record** (in the player's top bar, or in a camera card). Choose:

- **Back up to Google Drive**: each piece is uploaded in batches (needs Drive connected, see below).
- **Save on this device**: pieces stay here until you download or delete them.

The button turns into a red timer; press it to stop. Recording works while TVMate stays open and the screen is on.
It cannot record protected (DRM) video or embedded YouTube/Twitch/Vimeo players. Safari and iPhone cannot record a
playing video; Chrome, Edge and Firefox can.

### Connect Google Drive once

**Recordings → Backup**: paste your own OAuth client ID and press **Connect Google Drive** (the page lists the exact
steps and the two addresses to copy; more detail in [RECORDING.md](RECORDING.md)). TVMate only sees files it creates.
Access lasts about an hour; when it ends, **Reconnect Drive** is one click and nothing recorded is lost.

### The Recordings screen

| Tab | What it shows |
| --- | --- |
| Recordings | Every recording with length, size and Drive progress. Open one to see its pieces; **Save** downloads a piece; the bin removes it from TVMate (files already in Drive stay). |
| Uploads | What the queue is doing and why ("Waiting for the next batch: 3 of 5, goes in 2:14"), what is waiting or failed, space used on this device, **Upload now**, **Retry**, **Reconnect Drive**. |
| Activity | The log, with filters and **Export CSV / JSON**. |
| Backup | Drive connection, piece length, quality, batch size and wait, Drive folder name, device space limit, keep local copies. |

## Live TV, Movies and Series with very large lists

Lists are windowed, so a provider with tens of thousands of channels or titles opens as quickly as a small one.
Channels are ordered by channel number and titles alphabetically with numbers in natural order.

## Catch-up

For Xtream providers that keep an archive, a channel with archive support shows a **Catch-up** list under the
programme guide. **Watch** replays a finished programme from the start. Times are sent in your device's time zone; a
provider that expects its own server time will be off by the difference.

## Appearance

**Settings → Appearance**: Dark (default), Light, or Match device. Video players stay dark in every appearance.

## When something does not work

| You see | It means | Do this |
| --- | --- | --- |
| "…uses http://, and browsers block that from a secure page" | The address is plain HTTP and TVMate is on HTTPS | Use the provider's `https://` address, or an HTTPS gateway. A camera on `localhost` is exempt. |
| "…does not allow requests from a browser (CORS)" | The server is up but forbids web pages | Put a gateway in front that adds CORS headers (go2rtc, nginx). |
| "This camera does not allow its picture to be recorded" | MJPEG or snapshot camera without CORS | Same: a gateway such as go2rtc adds the headers. Viewing still works. |
| "Browsers cannot play RTSP" | RTSP, RTMP, SRT, UDP | Use a gateway that republishes HLS or WebRTC. |
| "Waiting for Google Drive access" | The hour is up, or Drive was never connected | **Reconnect Drive**. Pieces are safe on the device. |
| "Google Drive is full" | Drive has no space | Free space, then **Retry now**. |
| Stalker portal refuses | Needs a Cookie header browsers cannot send | See [STALKER.md](STALKER.md). |

## Keeping content up to date

Sources with a web address refresh themselves once their saved copy is 2 hours old, while TVMate is open and nothing is
playing. If part of it did not load, they try again after 15 minutes. You can refresh at any time from **Connections**. If a provider suddenly sends no channels, movies or series, the
saved ones are kept and a warning says so. An encrypted vault must be unlocked for its sources to refresh.

## Log a TV in with your phone

1. On the TV, press **Log in with phone** (on the welcome screen, or under Connections). A QR code appears.
2. On your phone, open TVMate, go to Settings, **Connections**, **Forward connection**, and point the camera at it.
3. Choose the connection. The TV signs in, and only then is it **removed from the phone**, with its history there.

The code works once and expires after ten minutes. A playlist imported from a file cannot be sent. The TV keeps
the password on the device (or in its vault if that is unlocked); backups do not carry a device-kept password.

## Full screen

Full screen covers the whole screen, so a picture of a different shape loses some at the edges. To see all of it,
with black bars, open the player menu, **Screen fit**, **Fit**. Bars that are part of the video itself remain.

On a phone or tablet, full screen stays landscape. iPhone browsers do not allow a page to do this.

## When something does not load

TVMate tries again by itself: provider requests twice, playback three times (movies resume where they stopped).
A wrong password or a refused account is reported at once. In the Android player, tap the screen or press OK on the
remote to show the controls.

## Leaving the app while watching

On Android phones and tablets, pressing Home or switching apps keeps the video playing in a small window. Closing
the window stops it. Locking the screen pauses it, and TVs have no small window.

## Home

**History** appears once you watch something, newest first. **For you** shows up to 30 movies and series you have
not watched, mostly from the categories you watch most. Both can be moved or hidden in **Customize Home**.

## Subtitles

Pick a track under **Audio and subtitles** (Android player: **Audio / CC**), or load an `.srt`, `.vtt`, `.ass` or
`.ssa` file there. A browser cannot read subtitles stored inside an MKV or MP4 film (Safari reads some MP4); the
Android and desktop players can.

## Player controls

Play and skip 10 seconds are in the middle. Captions, settings (quality, speed, screen fit, stream info),
picture-in-picture and (on desktop) full screen are at the bottom right. On live streams, press LIVE to catch up.

## Getting around

Double-tap a side of a movie to skip 10 seconds. Swipe down on a preview to close it. On desktop, hover a row to page
through it. Your last audio and subtitle choice is picked again when a video offers it.

## Changing channel

While a live channel plays: **Page Up / Page Down** (or your remote's channel keys) for the next or previous
channel, type a **channel number** to jump to it, and **L** or **Backspace** to go back to the last one.
On a TV, **Up / Down** change channel while no button is selected; press Left or Right to reach the buttons.
Numbers work only when your playlist or provider supplies them. On touch screens, swipe up or down.

## Guide shows the wrong times

Settings > Connections, open the connection, and pick a **Guide time** correction. It appears once the
connection has guide data.

## Backup and restore

Settings > About and storage > Backup. Choose a passphrase of at least 8 characters and save the file; restore
it on another device with the same passphrase, then refresh each connection. The passphrase cannot be recovered.
Not included: the catalog itself, imported playlist files, recordings, and passwords kept only for one session.
A parental PIN already set on the device is kept.

## Sleep timer and subtitle size

Both are in the player: Settings > Sleep timer, and Audio and subtitles > Subtitle size (size appears with
the subtitle choices). The sleep timer is cancelled when you close the player.

## Why a channel failed

The player shows a short reason. "Refused access" usually means an expired account or too many devices at once.

## Subtitles from the internet

If a film or episode has none, open Audio and subtitles and choose Find subtitles online. Arabic, English, Hindi and Urdu results are listed when they exist. Without an account the service allows 5 downloads a day for each internet connection.
