# Audit log

What was broken or did not make sense, and what changed. Each item is covered by the type check and build; the
ones marked **(test)** also have an automated test in `tests/`.

## Playback

| Problem | Fix |
| --- | --- |
| No DRM support at all (only an unused `drmSystem` string) | Full EME support, see [`DRM.md`](DRM.md) **(test)** |
| Live auto-reconnect never gave up: `load()` reset the attempt counter, so the 3-attempt cap never applied | Counter is preserved across reconnects |
| Bursts of error events stacked several reconnect timers | One timer at a time |
| Closing the player never stopped the engine, so hls.js / dash.js kept downloading and the decryption module stayed open | Engine is stopped and the CDM released on close |
| Engine was destroyed and recreated when a setting changed and nothing reloaded the stream (black screen) | One engine for the overlay's lifetime; settings applied in place |
| Fast channel switching could start an old stream after the new one (no cancellation of async loads) | Load tokens discard stale work |
| DASH resume called `seek()` before the stream existed | Start time passed to `attachSource` |
| HLS fatal media errors retried forever | Capped at 3, then a clear failure |
| HLS movies opened via a direct link were treated as live: no seeking, no resume | VOD detected from the manifest / `isDynamic()` |
| `play` event reported "playing" before data arrived and reset the reconnect counter | Only `playing` does |
| Watch progress was never saved while playing: the 5 s timer depended on a value that changes several times a second, so it never fired | Timer reads a ref; also saves on tab hide / page close |
| hls.js (578 kB) and dash.js (818 kB) were in the first bundle | Loaded on first play; initial JS 1.8 MB to 461 kB |

## Data and sources

| Problem | Fix |
| --- | --- |
| Xtream passwords were baked into every channel / movie URL in IndexedDB, even with the vault on | Placeholders in storage, filled in memory at playback **(test)** |
| History stored stream URLs, including Xtream credentials in the path (the redactor only checked query strings) | Catalog URLs are never stored; replay resolves by item id; old entries are scrubbed on load; redactor covers Xtream paths **(test)** |
| "Continue watching" and history rows replayed an empty URL (or silently did nothing) | `resolveHistoryTarget` rebuilds the target from the catalog |
| Starting playback overwrote the saved duration with 0, which broke resume if closed early | Existing position and duration are kept |
| Xtream series episodes were fetched into component state only, so they could never be resumed | Cached in the database |
| Xtream sources had no EPG at all | Provider guide (`xmltv.php`) fetched with a size limit |
| Wrong message ("unlock your vault") for users who never enabled the vault | Accurate guidance, and a warning when a password is session-only |
| M3U: a comma in a title or in `group-title="News, Sports"` cut the channel name **(test)** | Quote-aware parsing |
| M3U: `#KODIPROP` license lines ignored | Parsed into DRM config **(test)** |
| Fetches had no timeout; the M3U connection test downloaded the whole playlist | 45 s timeout; test reads only the status |
| Sample data came back after the user deleted every source; sample cameras ignored the toggle | Seeded on first run only; toggle handles cameras |
| Deleting a source left its stored password, favourites and history behind | All removed |
| Reordering cameras in a filtered view dropped the others | Remaining cameras keep their order |
| Settings updates could overwrite each other (stale closure) | Updates read from a ref |
| IndexedDB transactions never settled on abort (quota exceeded hung the UI); a failed open was cached forever | `onabort` handled; failed open retried; version change handled |
| Every toggle, camera or profile edit reloaded the entire catalog | Targeted reloads |
| The context value was rebuilt every render, so playback ticks re-rendered the whole app | Memoised |

## Security

| Problem | Fix |
| --- | --- |
| A wrong vault passphrase left the vault reporting "unlocked" with the wrong key **(test)** | Key activates only after a successful decrypt |
| Parental PIN was a single unsalted SHA-256 (any 4-digit PIN cracked instantly) | Per-install salt + PBKDF2 (150k); old hashes still verify **(test)** |
| Parental lock was enforced only on the Live TV screen; Home, Search, Favourites, history and next/previous bypassed it | Enforced in `playMedia` |
| The kid-safe profile flag did nothing | Kid-safe profiles never see locked or hidden channels |
| The product spec shipped to every visitor from `public/` | Moved to `docs/SPEC.md` |
| Unused Gemini key / Cloud Run URL scaffolding and server dependencies | Removed |
| Web fonts loaded from Google (IP leak, broken offline) | System fonts |

## Build

| Problem | Fix |
| --- | --- |
| `npm install` failed on a clean checkout: `esbuild ^0.25` conflicts with Vite 8 | Unused dev dependencies removed |
| Unused runtime dependencies (`express`, `dotenv`, `@google/genai`, `tsx`) and a `clean` script for a server that does not exist | Removed |
| No tests | 20 tests (DRM, M3U, vault, PIN, credentials, redaction) |
| Vite config used `__dirname` (warning) and an `AI Studio`-only `DISABLE_HMR` switch | Cleaned |

## Design (see [`DESIGN.md`](DESIGN.md))

Muted text at 3.1 to 3.9:1, white on the primary button at 3.68:1 (both below 4.5:1); 14 hard-coded hex values
in about 700 places replaced by semantic tokens; `placeholder-*` classes that Tailwind 4 no longer
generates (placeholders were unstyled); no safe-area handling despite `viewport-fit=cover` (content under the
notch on iPhone); `100vh` layout hidden behind mobile browser toolbars; icon buttons below 44 px on touch;
only one dialog with dialog semantics.

## Known gaps (not changed)

- **Catch-up / timeshift**: the provider's catch-up URL template is stored but no screen uses it yet.
- **Light appearance**: not included, see [`DESIGN.md`](DESIGN.md).
- **Large catalogs**: all channels are loaded into memory at start. Fine for typical lists; a 50,000-channel
  provider will be slow and needs virtualised, paged loading.
- **Xtream live `.ts` output** cannot play in a browser; use the HLS output option.
- **Not verified in a real browser**: this environment has no browser. Logic is covered by the type check,
  the build, the tests, and contrast maths; a manual pass on a real device (especially iPhone safe areas and
  a real Widevine stream) is still needed.
