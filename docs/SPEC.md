# TVmate OP — Master Development Specification

You are acting as a senior product designer, principal frontend engineer, media playback engineer, and software architect.

Your assignment is to design and build **TVmate OP**, a premium, professional, installable Progressive Web Application (PWA) for IPTV, streaming links, multimedia playback, and multiple camera sources.

This is not a generic streaming website.

This is not a SaaS dashboard.

This is not a basic IPTV playlist viewer.

This is intended to feel like a professionally engineered media application, combining the interface design and content organization of **MYTVOnline+** with the playback flexibility, source compatibility, and control philosophy of **VLC Media Player**.

The application must have its own identity: TVmate OP.

---

# 1. NON-NEGOTIABLE DESIGN DIRECTION

## Primary visual reference: MYTVOnline+

MYTVOnline+ is the exact primary UI/UX reference.

Study the following characteristics and reproduce their design philosophy as closely as possible:

- Dark, sophisticated interface.
- Content-first home screen.
- Carefully organized horizontal content sections.
- Consistent movie and series poster layouts.
- Clear separation between Live TV, VOD and Series.
- Organized channel groups and categories.
- Elegant navigation and information hierarchy.
- Properly designed playback screens.
- Compact, useful information presentation.
- Consistent icons, typography, spacing and alignment.
- A polished application feel rather than a website feel.

The home screen should feel immediately recognizable to someone familiar with MYTVOnline+.

Use its actual interface structure and interaction patterns as your reference, rather than producing a generic interpretation of an IPTV application.

Relevant reference:
https://play.google.com/store/apps/details?id=m.formuler.mol.plus

Additional reference:
https://mytvonlineplus.com/

## Absolutely prohibited design approaches

I do NOT want:

- Generic AI-generated dashboards.
- Generic SaaS layouts.
- Oversized rounded cards everywhere.
- Random gradients.
- Neon backgrounds.
- Excessive glassmorphism.
- Glowing buttons.
- Randomly placed icons.
- Emoji-based navigation.
- Excessive empty space.
- Giant headings that waste screen space.
- Generic sidebar-dashboard templates.
- Randomly changing border radiuses.
- Inconsistent spacing.
- Different-looking components throughout the application.
- Fake content used to disguise incomplete functionality.
- An unfinished-looking collection of disconnected pages.

Do not use a generic component library's default appearance as the finished design.

Build a deliberate design system.

Every component must appear to belong to the same professionally designed application.

## Design quality requirements

Use:

- A sophisticated black/charcoal foundation.
- Carefully controlled surface contrast.
- Clear typography hierarchy.
- Consistent spacing based on an intentional spacing scale.
- Subtle separators and carefully placed borders.
- Consistent iconography.
- Refined hover, focus, pressed and selected states.
- High-quality poster and thumbnail presentation.
- Proper image aspect ratios.
- Smooth, restrained transitions.

Do not overdecorate.

The design should look expensive because of its consistency, proportions, detail and usability.

**I would rather receive a smaller number of exceptionally designed screens than a large number of mediocre screens.**

However, the application must ultimately implement all the functionality described in this specification.

---

# 2. APPLICATION IDENTITY

Application name: TVmate OP

Application type: Progressive Web Application.

Primary purpose:

A universal media playback and organization application that can accept multiple IPTV providers, individual streaming links, playlists, camera connections and future specialized authentication/token systems.

It must not provide or sell streaming content.

Users provide their own content sources and authorized access credentials.

The architecture must be independent of any particular IPTV provider.

The application must support multiple independent content sources simultaneously.

One source must never interfere with another source's configuration, authentication or content organization.

---

# 3. MAIN APPLICATION STRUCTURE

Create the following main application sections:

1. Home
2. Live TV
3. Movies / VOD
4. Series
5. Cameras
6. Favorites
7. Source Manager
8. Settings

The navigation should adapt to the available screen size.

On mobile:
- Use an elegant bottom navigation system inspired by MYTVOnline+.
- Keep navigation compact and accessible.
- Avoid hiding important controls.

On desktop and larger displays:
- Use a refined navigation arrangement with enough space for content.
- Avoid unnecessarily large sidebars.
- Give the main content area appropriate width.

On tablets:
- Use a carefully designed split-panel layout where appropriate.
- Allow channel lists, categories and video previews to work together without overcrowding the screen.

On television-sized displays:
- Support keyboard and remote-style directional navigation.
- Make focus states visible.
- Allow navigation with arrows, Enter and Escape.
- Never require hover to discover essential functionality.

Keep the same visual identity across all screen sizes.

---

# 4. HOME SCREEN

This is one of the most important screens.

Take inspiration from the MYTVOnline+ home screen.

It should be content-driven rather than a dashboard full of statistics.

Include:

- Application header and identity.
- Search control.
- Settings access.
- Current source/profile selector.
- A prominent content banner or featured-content area.
- Recently watched content.
- Recent live channels.
- Recently added movies.
- Trending or featured movies when metadata is available.
- Recently watched series.
- Favorite content.
- Any other relevant content collections.

Use horizontally scrolling content rails with carefully sized thumbnails and posters.

The interface must intelligently hide empty sections rather than showing meaningless placeholder content.

Recently watched content must actually be derived from viewing history.

All sections must be interactive.

Clicking a movie opens its details.

Clicking a channel starts playback.

Clicking a series opens its seasons and episodes.

Never implement buttons that merely look functional.

---

# 5. LIVE TV

Build a proper IPTV live television experience.

Required functionality:

- Channel groups.
- Channel lists.
- Channel logos.
- Current channel information.
- Current program information.
- Electronic Program Guide (EPG).
- Upcoming programs.
- Channel favorites.
- Hidden categories.
- Search.
- Channel history.
- Recently watched channels.
- Fast channel switching.
- Channel locking and optional parental controls.
- Source-specific channel organization.

EPG support should include:
- Provider/API-based EPG data where available.
- XMLTV.
- Program start and end times.
- Current program indicators.
- Program descriptions.
- Upcoming schedules.

Catch-up television should be implemented when the provider exposes the necessary functionality.

Do not pretend catch-up is available when the source does not support it.

Build a polished channel browsing interface inspired by professional IPTV applications.

The player and channel list should work together naturally.

Where appropriate, support a compact playback preview while browsing channels.

---

# 6. MOVIES AND VOD

Build a dedicated VOD browsing experience.

Required functionality:

- Movie categories.
- Posters.
- Movie titles.
- Descriptions.
- Release years.
- Genres.
- Runtime.
- Ratings when supplied by metadata.
- Search.
- Favorites.
- Recently watched.
- Continue watching.
- Watch history.
- Related content where metadata exists.

Create a proper movie information screen.

Clicking a movie must open its information rather than immediately forcing playback.

Provide a clear Play action.

Support resume playback where possible.

Metadata must come from the provider or an explicitly configured metadata service.

Do not fabricate movie information.

---

# 7. SERIES

Create a dedicated series experience.

Required functionality:

- Series categories.
- Series posters.
- Descriptions.
- Seasons.
- Episodes.
- Episode titles.
- Episode descriptions.
- Episode thumbnails where available.
- Playback progress.
- Continue watching.
- Recently watched episodes.
- Favorites.

The series interface should feel consistent with the VOD interface without being an identical copy of it.

Make navigating between seasons and episodes straightforward.

---

# 8. MULTI-SOURCE MANAGER

This is a fundamental part of TVmate OP.

Do not build an IPTV application that only accepts one login.

The application must support multiple independent sources and source types.

Create a professional Source Manager.

Users should be able to:

- Add sources.
- Edit sources.
- Remove sources.
- Enable and disable sources.
- Test connections.
- Refresh source data.
- View connection status.
- Rename sources.
- Assign sources to profiles.
- Select a default source.
- Import playlists.
- Configure individual source settings.

## Initial supported source types

Implement separate source adapters for:

### A. Xtream Codes API
Support the normal portal URL, username and password configuration.

Retrieve supported live channels, VOD, series and associated metadata.

### B. Stalker / Ministra portals
Provide an independent adapter for supported Stalker-compatible portal connections.

Authentication requirements must be determined by the actual provider.

### C. M3U playlists
Support:
- Remote playlist URLs.
- Local playlist file imports.
- Playlist parsing.
- Channel names.
- Group information.
- Logo information.
- EPG identifiers.
- Relevant extended playlist metadata.

### D. XMLTV EPG
Allow independent EPG sources and mappings to channel identifiers.

### E. Direct media links
Allow users to enter a direct media URL without needing to create an IPTV provider account.

### F. Camera sources
Allow independent camera profiles and credentials.

### G. Future custom source types
The source architecture must allow additional adapters without rewriting the application.

Each source must have its own configuration and authentication lifecycle.

Do not mix data between providers.

---

# 9. UNIVERSAL LINK HANDLING

> **Status (0.2):** implemented as the Add link screen and `src/links/`. See [`LINKS.md`](LINKS.md) for what is recognised, what needs a gateway, and the limits. Camera management (section 11) gains a Camera setup screen, snapshot and MPEG-TS cameras, recording and Google Drive backup ([`RECORDING.md`](RECORDING.md)).

TVmate OP must be more flexible than a conventional IPTV player.

Create a universal Add Link / Open Media interface.

The user should be able to paste a link and let the application identify its likely media type.

Support these categories where the browser and available playback technology permit:

- Direct HTTP media links.
- HTTPS media links.
- HLS streams.
- M3U and M3U8 playlists.
- MPEG-DASH MPD streams.
- MP4.
- WebM.
- Supported WebM/MP4 audio and video formats.
- MP3.
- AAC.
- WAV.
- Other browser-supported media files.
- WebRTC streams.
- MJPEG camera feeds where supported.
- RTSP camera sources through an appropriate gateway or integration.
- Other future link types through registered adapters.

Do not assume every URL is a video stream.

Build a URL detection and classification layer.

It should identify:

1. Likely source type.
2. Expected media format.
3. Required authentication.
4. Browser playback compatibility.
5. Whether a gateway or external integration is required.

When a user enters an unknown URL, present a manual source-type selector.

Unknown formats must not crash the application.

Show understandable errors identifying the actual compatibility problem.

Do not silently classify every URL as an M3U playlist.

Distinguish an IPTV M3U playlist from an HLS M3U8 media manifest.

---

# 10. VLC-LIKE MEDIA PLAYER ENGINE

Playback flexibility is a defining requirement.

The player should offer the control philosophy and reliability expected from VLC.

Build a dedicated playback engine separated from the UI.

Required playback controls:

- Play.
- Pause.
- Resume.
- Seek.
- Volume.
- Mute.
- Fullscreen.
- Picture-in-Picture where supported.
- Playback speed.
- Aspect ratio selection.
- Audio-track selection where supported.
- Subtitle selection where supported.
- External subtitle loading where supported.
- Subtitle synchronization where technically possible.
- Quality selection where available.
- Automatic quality selection where supported.
- Buffering indicators.
- Connection status.
- Playback error recovery.
- Stream reconnection.
- Retry controls.
- Next/previous media where appropriate.

The interface must have custom-designed controls.

Do not expose the browser's ugly default video controls as the final product design.

Support keyboard shortcuts for playback.

Make touch controls appropriate for mobile.

Remember that live television often cannot be paused or seeked unless the actual provider supplies time-shifting functionality.

## Playback implementation

Investigate and select appropriate technologies, including:

- HTML5 Media APIs.
- Media Source Extensions.
- HLS.js for compatible HLS playback.
- Native HLS playback where appropriate.
- dash.js for MPEG-DASH.
- WebRTC for appropriate real-time streams.
- Browser-supported audio/video decoding.

Keep the playback engine modular.

Do not tie the entire application to one streaming library.

## Important technical requirement

This is a PWA.

Do not falsely promise native VLC protocol support merely because VLC supports a format.

Browser-native playback has real limitations.

For example, RTSP/RTP, raw UDP and other non-HTTP streaming protocols generally require an additional playback gateway, a compatible streaming service, or another integration.

For those situations:

- Detect the protocol.
- Explain the requirement.
- Provide an adapter interface.
- Allow future gateway integration.
- Do not pretend unsupported streams are playing.

If a protocol requires conversion to HLS, WebRTC or another browser-compatible format, design the application to support that integration.

Do not implement an insecure public proxy to solve CORS problems.

---

# 11. CAMERA MANAGEMENT

Cameras deserve their own proper section.

This must not be an afterthought.

TVmate OP should support multiple independently configured camera sources.

Allow users to create multiple named camera connections.

Each camera should have:

- Custom name.
- Camera address.
- Authentication settings.
- Connection type.
- Optional description.
- Connection status.
- Preview.
- Fullscreen playback.
- Favorite status.

Support compatible camera sources such as WebRTC, HLS and MJPEG.

For RTSP cameras, create the required integration layer for a compatible gateway.

Do not claim direct RTSP support in ordinary browser playback.

## Camera layouts

Create a dedicated camera viewing interface.

Support:
- Single camera.
- Two-camera layout.
- Four-camera layout.
- Nine-camera layout.
- Sixteen-camera layout where device performance allows it.

Users should be able to select a camera to enlarge it.

They should also be able to rearrange cameras.

Do not automatically launch every camera feed simultaneously.

Manage resource consumption intelligently.

Provide individual connection and loading indicators for each camera.

Camera authentication must be independent of IPTV authentication.

---

# 12. FUTURE SPECIALIZED TOKEN SYSTEM

IMPORTANT: I will provide the specialized token specification separately.

Do not invent a token syntax.

Do not assume what the tokens mean.

Do not create arbitrary token examples and treat them as a real authentication mechanism.

However, the software architecture must be prepared for them.

Create a clearly separated extension point for a future Token Adapter system.

The architecture should support:

- Custom token parsing.
- Token validation.
- Token-based authentication.
- Token-to-source resolution.
- Token-specific metadata.
- Token-specific playback configuration.
- Multiple token providers.
- Future token extensions without rewriting the playback engine.

Create a typed interface such as:

`TokenAdapter`

The exact interface and implementation will be finalized once the token specification is supplied.

Until then:

- Keep the feature modular.
- Do not invent its internal behavior.
- Do not break existing source adapters.
- Do not implement fake functionality.
- Keep unknown tokens intact until an appropriate adapter can process them.

The eventual system must be capable of integrating the specialized tokens with the universal link handler and source manager.

---

# 13. PLAYER INTERFACE DESIGN

The playback screen must receive the same design attention as the home screen.

Create a professional, immersive player.

Elements should include:

- Video area.
- Channel or media name.
- Playback status.
- Custom controls.
- Progress indicator where applicable.
- Quality selector.
- Audio and subtitle menus.
- Fullscreen control.
- Source information when useful.

Controls should be visible on interaction and disappear appropriately during uninterrupted playback.

On mobile, controls must be touch-friendly.

On desktop, keyboard controls should work.

On larger screens, use the available space intelligently.

The player must handle:
- Loading.
- Playing.
- Paused.
- Buffering.
- Reconnecting.
- Ended.
- Failed.
- Unsupported format.

Each state must have a deliberately designed interface.

Never leave users looking at an empty black rectangle without any indication of what's happening.

---

# 14. SEARCH AND FAVORITES

Build a universal search system.

Search across available:
- Live channels.
- Movies.
- Series.
- Episodes.
- Camera names.
- Saved sources, when appropriate.

Search should be fast and have meaningful results.

Support favorites across relevant content types.

Favorites should remain accessible independently of the source browsing interface.

Store user viewing history and resume positions where available.

Avoid recording sensitive authentication information in history or diagnostics.

---

# 15. PWA REQUIREMENTS

This must be a genuine PWA, not merely a website that looks like an application.

Requirements:

- Web app manifest.
- Application icons.
- Installable experience.
- Service worker.
- Offline application shell.
- Responsive layouts.
- Persistent local application data.
- IndexedDB for structured application data.
- Proper update handling.
- Sensible loading behavior.
- Error recovery.

The user must be able to install TVmate OP on compatible desktop and mobile devices.

The application interface should remain usable offline.

However, do not claim that live streams or remote media can play offline.

Cache application assets and appropriate metadata.

Do not cache large private video streams or credentials indiscriminately.

Use the Media Session API where supported.

Support picture-in-picture where the browser allows it.

Account for differences between mobile Safari, Android browsers and desktop browsers.

---

# 16. SECURITY AND PRIVACY

This application may contain provider credentials, camera logins and private source URLs.

Take security seriously.

Requirements:

- HTTPS deployment.
- Secure handling of credentials.
- No plaintext credential logging.
- No exposing passwords in visible URLs.
- Redact sensitive URLs from error reports.
- Avoid storing secrets in localStorage.
- Use IndexedDB appropriately.
- Design an optional encrypted credential vault.
- Use Web Crypto for encryption where a persistent encrypted vault is implemented.
- Validate URLs and reject dangerous schemes.
- Validate imported playlist files.
- Sanitize metadata and externally supplied text.
- Protect against XSS.
- Avoid leaking credentials to third-party analytics.
- Keep sources isolated.

Never create an arbitrary URL-fetching proxy.

Any future server-side gateway must have authentication, strict destination controls, TLS and protections against SSRF.

Do not claim that browser-side encryption makes a compromised device or application origin completely secure.

---

# 17. ARCHITECTURE AND CODE QUALITY

Recommended starting stack:

- React.
- TypeScript.
- Vite.
- Custom CSS design system or carefully controlled CSS modules.
- IndexedDB.
- Service worker / PWA tooling.
- HLS.js.
- dash.js.
- Modular playback adapters.

Keep dependencies reasonable.

Do not introduce unnecessary frameworks or libraries.

The architecture must separate:

1. Application UI.
2. Design system.
3. Navigation.
4. Source management.
5. Authentication.
6. Playlist parsing.
7. EPG processing.
8. Media classification.
9. Playback engine.
10. Camera management.
11. Token extension layer.
12. Local persistence.
13. PWA functionality.

Create independent modules for different provider types.

Use typed interfaces and clear boundaries.

Provide meaningful error handling.

Avoid giant components containing the entire application.

Avoid excessive duplicated code.

Avoid placeholder functions presented as finished implementations.

---

# 18. PERFORMANCE

TVmate OP should feel fast.

Requirements:

- Fast initial startup.
- Efficient playlist parsing.
- Lazy loading of images.
- Virtualized long channel lists when necessary.
- Efficient poster loading.
- Avoid unnecessary component rendering.
- Clean playback lifecycle management.
- Release media resources when leaving playback.
- Manage multiple camera streams carefully.
- Avoid unnecessary background processing.

Do not load every movie poster, channel and episode into memory simultaneously.

The application must remain responsive when handling large IPTV playlists.

---

# 19. RESPONSIVENESS AND DEVICE SUPPORT

The application must be designed for:

- Android phones.
- iPhones.
- Android tablets.
- iPads.
- Windows computers.
- macOS computers.
- Modern desktop browsers.

Do not design exclusively for mobile.

Do not simply stretch a mobile interface across a desktop screen.

Use deliberate responsive layouts.

Preserve visual hierarchy, navigation consistency and usability on every device.

---

# 20. DEVELOPMENT PROCESS

Follow this process.

Do not immediately generate a bunch of disconnected components and declare the project complete.

## Phase 1 — Product and architecture

Understand the entire specification.

Establish:
- Information architecture.
- Design system.
- Component architecture.
- Source adapter architecture.
- Playback architecture.
- Database structure.
- PWA architecture.

Resolve technical limitations honestly.

## Phase 2 — Design implementation

Build the main application shell and the primary UI.

Prioritize:

- Home.
- Live TV.
- VOD.
- Series.
- Cameras.
- Source Manager.
- Settings.
- Player.

Use realistic sample data only for development previews.

The preview content must be distinguishable from real user content.

## Phase 3 — Functional implementation

Implement the actual source management, playlist parsing, media detection, player lifecycle and persistence.

Do not leave the application as a UI prototype.

Connect every functional control to its real behavior.

## Phase 4 — Compatibility

Test representative:
- M3U playlists.
- M3U8 HLS streams.
- Xtream-compatible sources.
- XMLTV EPG.
- Direct HTTP media links.
- Supported audio/video formats.
- Supported camera sources.

Document browser-specific limitations.

## Phase 5 — Quality assurance

Test:
- Mobile navigation.
- Desktop navigation.
- Responsive layouts.
- Source switching.
- Failed authentication.
- Invalid playlists.
- Large playlists.
- Stream interruptions.
- Playback recovery.
- Missing metadata.
- Application installation.
- Offline application shell.
- Camera connection failures.

Resolve actual bugs rather than hiding them with error suppression.

---

# 21. ACCEPTANCE CRITERIA

The project must not be considered finished merely because it compiles.

It must satisfy these standards:

**Design**
- Strong visual resemblance to MYTVOnline+'s interface philosophy and layout.
- Consistent professional design.
- No generic AI-generated dashboard appearance.
- Complete, polished core screens.

**Functionality**
- Multiple independent sources.
- Working playlist import and parsing.
- Proper source management.
- Functional media playback for supported formats.
- Functional EPG when supplied.
- Working camera management for supported source types.
- Working favorites and history.
- Real playback controls.

**Engineering**
- Modular architecture.
- Type-safe implementation.
- Proper error handling.
- Persistent local data.
- Installable PWA.
- Browser compatibility awareness.
- Secure credential handling.

**Honesty**
- No fake protocol support.
- No fake buttons.
- No fake authentication.
- No imaginary playback capabilities.
- No claiming a feature works without testing it.

---

# 22. FINAL INSTRUCTIONS

I want TVmate OP to feel like a real, commercially polished media player.

The UI reference is MYTVOnline+.

The playback philosophy is VLC.

The flexibility should extend beyond traditional IPTV applications.

The architecture should be ready for additional source types, camera systems and my future specialized token specification.

Do not compromise the design to make implementation easier.

Do not compromise engineering to make the interface look impressive.

Do not substitute generic components for carefully designed screens.

**Design with precision. Build with discipline. Test what you claim works.**

Begin by analyzing this entire specification and establishing the application architecture and visual design direction.

Then implement the application in a structured manner, preserving all requirements throughout development.