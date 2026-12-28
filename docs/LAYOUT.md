# Layout: show only what the source provides

The interface is built from what the user's sources actually contain (`src/media/capabilities.ts`). A screen,
control or widget exists only when there is something behind it.

| Rule | Where |
| --- | --- |
| Sections appear only when they have content (Movies, Series, Cameras, Favorites, Recordings) | `planNavigation` |
| One kind of content means no sidebar or tab bar; utilities move to a menu | `AppShell` |
| The first source to finish syncing takes you to what it brought | `AppContext` |
| Channel numbers are shown only when the provider gave one (`tvg-chno`); the playlist's own order is kept | `m3uAdapter`, `orderChannels` |
| Logos, programme lines and guide panels appear only if the source has them | `ChannelRow`, `ChannelDetail` |
| Phones and upright tablets: the picture stays on top, tap previews, second tap goes full screen; Live TV opens first | `LiveTvView` |
| Wide screens: channels in columns; the detail pane opens only after a selection | `LiveTvView` |
| Lists are windowed (20,000 channels = about 100 rows in the page) | `computeWindow` |
| Home is optional widgets that exist only with data; the person can hide and reorder them | `HomeView`, `homeLayout.ts` |
| The source and profile pickers appear only with two or more of them | `AppShell` |

Also fixed: channels appeared as `1, 10, 100, 101 ... 11` (text order from IndexedDB); locking a channel could be
undone without the PIN; tapping a channel on a phone started a preview that was off screen.

Tests: `tests/layout.test.ts`.
