# Changelog

## Unreleased

- The phone player is landscape only; the full screen button on iPhone now fills the screen.
- TV: side rail instead of bottom tabs, and search for the section you are in.
- TV: more space between buttons; rows fade out at the edge.
- New, less crowded player controls on web, Android, iPhone, iPad and Apple TV, with a full screen button that stays put.
- Picture-in-picture for HLS and MP4 streams on iPhone and iPad, and enabled on Apple TV.
- iPhone and iPad: new player (seek bar, retries, speed, screen fit, subtitle size, stream headers), recording of direct streams, and sync through iCloud Drive or Google Drive.
- iPhone and iPad: Save backup now opens the share sheet.
- Releases now attach the unsigned Apple `.ipa` files. Apple TV builds get the subtitle key and provider address.
- A Screenshots workflow replaces the Android/iPhone comparison.

## Unreleased

- Apple app: FairPlay streams, WebRTC (WHEP) cameras on iPhone and iPad, and Stalker portal search.
- Apple app: open invitations from tvmate:// links, and view, disconnect or request deletion of provider services.
- Apple app: Android-style Home, Movies and Series rows, with Search and Settings at the top right.
- Apple app: restore a backup or use an invitation on a new install; backups now include saved links.
- Apple app: record live streams on iPhone and iPad while the app is open, then play, share or delete them.
- Apple app: Stalker movies and series; playback retries with a fresh link, then a Try again button.
- Apple app: guide grid, appearance, subtitle size and Home section settings.
- Apple app: picture-in-picture and AirPlay through the system player for HLS and MP4 streams.
- Apple app: Stalker guide and film details, Favourites-first Home, YouTube/Twitch/Vimeo (iPhone and iPad), snapshot cameras, subtitle search (set OPENSUBTITLES_API_KEY when building).
- Apple app: provider invitations (set TVMATE_API_URL when building).
- Apple app: send a connection from iPhone or iPad to a TV, and encrypted backup and restore.
- Apple app: movie and series details pages (plot, cast, rating, poster), episodes by season, resume, favourite and retry. Details text needs an Xtream source.

## Unreleased

- Fixed: a badly spaced subtitle file showed the whole film's text at once and then nothing.
- Fixed: a remembered built-in track no longer replaces a subtitle you just loaded.
- Online subtitles: short list by language, retried without the year, and an OpenSubtitles key can be typed in Settings, Playback.
- New "Audio and subtitles" panel (web and Android): two lists, with size, timing and file loading behind "Subtitle options".
- New Settings page "Parental lock". Adult categories, 18+ titles and R / TV-MA ratings ask for the PIN, or the device password (Android app; supporting browsers once switched on).
- Changing or removing the lock, and wiping data, need an unlock first.
- Fixed: provider passwords were forgotten on closing the app. They are now kept encrypted on the device. Re-enter them once.
- Large libraries: search keeps loading as you scroll and asks Stalker portals directly; "See all" on every category; Stalker page limit raised from 1,000 to 5,000; movies appear while a big first load runs.
- Android: libVLC 3.6.5 (16 KB page-size support for Google Play).
- Privacy policy page published on the site at /privacy.html.

## 0.7.2 beta

- Films and episodes without subtitles: "Find subtitles online" (needs an OpenSubtitles key at build time).
- Android player: next episode, subtitle timing and size, and remembered audio and subtitle language.
- Android: the watch position is saved when the native player closes, and its error messages are no longer lost.

- Subtitles: DASH tracks and broadcast captions are listed in the web player.
- Android: movies and episodes play in the native player, which reads embedded subtitles and can load a file.
- Subtitle files may be ASS/SSA, and Arabic or Western files that are not UTF-8 read correctly.
- Android: opening a file picker no longer shrinks the player into a small window.
- A loaded subtitle file no longer carries over to the next title.
- Home has a History row and a For you row picked from the categories you watch.
- Movies with no categories show as a grid, as series do.
- Android: changing channel now swaps the stream in the open player instead of restarting it.
- Android: live channels start with a shorter buffer.
- Android: leaving the app keeps the video playing in a small window (phones and tablets).
- Stalker portals: the session is reused longer, so channel changes need fewer requests.
- Stalker portals: movies are listed by category when the portal returns nothing for "all".
- Stalker portals: series kept inside the movie catalog now show their episodes.
- Stalker portals: movies and episodes that returned no stream address are retried by file id.
- Stalker portals: movies listed without a command are no longer dropped.

## 0.7.0 beta

- Log a TV in with your phone by QR code; the connection moves to the TV and is removed from the phone. Goes through ntfy.sh for now; the relay in `relay/` is optional.
- Full screen covers the whole screen (web, Android, Android VLC player, LG). Fit brings the bars back.
- Channel keys and number entry work in the Android VLC player.
- A failure with no stated cause now asks the server and says what it answered.
- Android app: the camera works for QR scanning.
- A failed live channel now says why: refused, gone, unreachable, wrong format or stalled.
- Live TV: Page Up/Down change channel, typing a number jumps to it, L or Backspace returns to the last one.
  In TV mode Up/Down change channel while no control is selected.
- Guide time correction per connection, for guides that run hours early or late.
- Large playlists are read in the background so the screen stays responsive.
- Encrypted backup and restore in Settings, under About and storage.
- Sleep timer, subtitle size, and next/previous on media keys.
- Editing a connection no longer drops its extra settings.

- Playback errors no longer print the stream address, which could include a password.
- "1 Season" reads correctly, and the player settings menu fits a sideways phone.
- Phone home banner shows the whole poster when a title has no wide artwork.
- Search only looks in the page you opened it from; films and series show as posters.
- Series with few or no categories show as a grid; categories with three or more titles slide.
- Connections is a plain list with actions under each row. Picture-in-picture hides the controls.
- Updated a build-tool dependency (minimatch) that had a security warning.
- Stalker portals load series, keep going when a movie page fails, show posters with relative addresses, and show channels before the library finishes.
- Full screen hides the Android system bars; the button shows on phones. Picture-in-picture on Android.
- Movies and Series are rows by category, ordered by what you watch. Home has a different featured film each visit.
- Search is its own page. Connections moved into Settings; the phone navigation slides.
- Android sends the set-top box identity when opening Stalker streams; the native player has a back button and title.
- A screen that crashes offers to reload.
- "Try again" asks the portal for a fresh address after a failed start.
- Movie sort sits in the category row, and the category buttons are shorter.
- Audio and subtitle choices are remembered. Poster rows have arrows on desktop; swipe down closes a preview.
- The player says so when you are offline.
- Main buttons are white (black in the light theme) instead of blue.
- Touch: press feedback, double-tap a side to skip, no pull bounce. Rows snap, pages fade in,
  each page remembers its scroll position, and "reduce motion" turns animation off.
- Titles without artwork show their name on the card.
- A stream that freezes for 15 seconds is reconnected.
- The app is now just called TVMate everywhere you see a name.
- Search is rebuilt for phones: a full-screen sheet that follows the keyboard, a Cancel button, larger rows, more results, and no lag on big libraries.
  The search boxes on Movies and Series no longer have a misplaced icon.
- The Add link button is gone from the header. Sources is now Connections: add a link or a source there and see every connection you have.
- Fixed: the phone channel preview was a silent black box while connecting or retrying.
- Fixed: a movie with no artwork showed an empty banner, a second placeholder and its name three times.
- Plainer screens: fewer boxes, borders and backgrounds on the header, filters and preview buttons.
- New player layout: play and skip in the middle, timeline and time below, one settings menu for the rest.
- Live streams show a red timeline pinned at the end, with a LIVE button that jumps back to the newest picture.
- Controls now fade on their own once playback starts.
- Settings no longer repeats its title under the header.
- Movies and episodes now try again up to 3 times and resume where they stopped, not only live channels.
- Android player: play/pause, seek bar, -10s/+10s, audio and subtitles, speed and screen fit, usable by touch or remote.
  It also retries before reporting an error.
- Provider requests are retried after a dropped connection or a busy server. Refused sign-ins are not repeated.
- Add link is simpler: name sits under the address, provider sign-in (username or MAC address) happens on the same screen,
  and the explanatory paragraphs are gone.
- Stalker: new sources no longer send a device ID or serial made up from the MAC. Enter the ones your provider gave you,
  if any. Sources synced before keep sending what they sent.
- Stalker: portals that ask for a username and password are signed in to, and a refused device shows the portal's reason.
- Stalker: `/c/portal.php` is tried as well.
- Fixed: the installables build failed when GitHub had no Apple silicon runner free. The macOS app is now built on the
  Intel image, which produces both the Intel and Apple silicon `.dmg`.
- Fixed: the Android App Bundle (TWA) workflow no longer depends on `setup-android@v3`, which fails on current runners.
- Updated the GitHub Actions versions to ones that run on Node 24.
- Added `scripts/android-sim`, a check of the app as the APK sees it, against fake providers.
- Full screen holds landscape (web and Android). On touch screens the player opens straight into full screen.
- Narrow screens keep rewind, forward and picture-in-picture in the player, and player menus scroll on short screens.
- Stalker portals now load movies as well as live channels.
- Fixed: a failed movie or series request was silently saved as an empty list. It is retried, then reported.
- A refresh that returns nothing for a section keeps what was saved, and says so.
- Empty get.php playlists are retried and then loaded through the Xtream API. A playlist with no movies asks the API for them.
- Playlists up to 80 MB are accepted (was 25 MB), and `/movie/` addresses count as movies.
- Sources refresh on their own after 2 hours while the app is open and nothing is playing, and after 15 minutes when a
  section did not load.
- Provider replies with a PHP warning ahead of the data are read. Errors say what came back instead of data.
- A playlist or portal-page address entered as an Xtream server is corrected.
- A bare server address such as `http://provider.example` is recognised as a provider and opens the sign-in form.
- Android and desktop identify unrecognised links from the first bytes the server sends.
- Fixed: links with output=mpegts were given HLS addresses; accounts without HLS now get .ts.
- Stalker sends the X-User-Agent and Referer headers in native apps, and reports what each portal address returned.
- Removed the Token Adapter card from Sources.
- Phones: Live TV opens first with a pinned player that resumes the last channel. Full screen: swipe up or down to change channel, and plain error messages.
- The native apps no longer ask for a gateway for RTSP, RTP, UDP, RTMP or SRT links.
- A refused get.php playlist is first retried with the other common type and output options.
- Android preview says to open full screen for streams it cannot preview; RTSP is allowed on Samsung.
- A refused get.php playlist is loaded through the Xtream API with the same login.
- Stalker sources try the other common portal paths when the first one is not the API.
- Native apps identify as VLC when fetching sources, for panels that reject other clients.
- Fixed: the Android app refused every http:// source and stream as mixed content.
- New installs open on a welcome screen: paste a link, sign in to a provider, open a playlist file or set up a camera.
- The demo channels, films, series, cameras and artwork are gone. Demo data left by older builds is removed on the
  next start; anything you added or repointed is kept.
- Pages follow your content. An IPTV list no longer offers Cameras or Recordings. Recordings appears once you have a
  camera or a recording; Settings can always open it, and can add a camera.
- Native Android app (`native/android`) with libVLC playback and CORS-free source fetching, for phones and TVs.
- TV mode with remote navigation.
- `#EXTVLCOPT` user agent and referrer are honoured inside native wrappers.
- Desktop installers, LG and Samsung TV packages, and Android signing script.
- Faster native fetch decoding; no blur or transitions in TV mode.
- Installer scripts that add only the missing parts, and per-CPU Android APKs.
- TV Guide grid, M3U catch-up, scheduled recording, and Stalker cookies in the Android and desktop apps.
- See `docs/NATIVE.md`.

## 0.2.0

### Added
- **Add link** screen: one place for any link, with detection, requirements, recording ability, share-page
  rewriting, connection check, QR scan, and Android share target.
- **Link platform** (`src/links`): camera presets for 17 address shapes, honest handling of cloud-only camera apps,
  YouTube / Twitch / Vimeo embeds, PLS / XSPF / ASX playlists, GitHub / Gist / Pastebin / Dropbox / Drive rewriting.
- **Camera setup** screen with brand guides, preview, check, snapshot cameras and MPEG-TS cameras.
- **Recording** from the player or a camera card, in separate pieces; **Recordings** screen (list, uploads, activity
  log with CSV/JSON export, backup settings).
- **Google Drive backup** in batches: resumable uploads, retry with backoff, pause and resume for sign-in, offline and
  full Drive, recovery after the app closes, narrow `drive.file` scope, no third-party script.
- **Playback**: MPEG-TS / FLV (mpegts.js, on demand, with HLS fallback for Xtream `.ts`), snapshot cameras, RTMP / SRT
  flagged as gateway protocols, Opus / FLAC / MKV.
- **Catch-up** for Xtream archives.
- **Light and Match-device appearance**.
- Mixed-content and CORS **diagnosis** with an HTTPS-twin suggestion.
- PR CI workflow, Content-Security-Policy, end-to-end harness, 207 unit tests.

### Changed
- Channel, Movie and Series lists are **windowed**; catalogues are ordered by number / natural title on load.
- Stalker adapter follows the real portal flow, with `create_link` at play time (needs a gateway for portals that
  require the Cookie header; see docs/STALKER.md).
- PBKDF2 raised to 600,000 iterations, versioned, with automatic upgrade.
- Provider API parsing no longer uses `any`; TypeScript strict mode is on.
- `PlaybackEngine` split: HLS, DASH, MPEG-TS and WebRTC live in `src/player/engines/`; parental PIN and vault state
  moved out of `AppContext` into `src/context/security.ts`.
- `Open Link` modal replaced by the Add link screen; the camera form modal replaced by Camera setup.
- Dependency audit: `minimatch` and `glob` pinned to patched versions (0 known vulnerabilities).
- Cross-Origin-Opener-Policy is `same-origin-allow-popups` so Google sign-in works.
- Xtream archive length is read as days (or hours when the number is too large to be days).

### Fixed
- Stalker genre lists (bare arrays) were discarded.
- A recording's segment count could be overwritten with a stale value when it was stopped.
