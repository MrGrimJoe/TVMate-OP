# Design system

The interface follows Apple's Human Interface Guidelines foundations (accessibility, colour, typography,
layout) translated for a web PWA. Apple's platform components (tab bars, sheets) are matched where they
already exist: a bottom tab bar on narrow screens, a sidebar on wide screens, sheets with a way out.

## Appearance

Dark by default, because this is a video app and content (artwork, the player) carries the colour. **Light** and
**Match device** are available in Settings. Setting `color-scheme` makes native controls and scrollbars match, and
`public/theme-init.js` applies the saved choice before first paint so there is no flash.

The light palette is `html[data-theme='light']` overriding the same tokens. The roughly 200 white-alpha utility
classes (`bg-white/10`, `border-white/[0.07]`, …) are not tokens, so `scripts/gen-light-theme.mjs` reads the source
and writes `src/theme-light.css` with a considered dark-on-light equivalent for each, plus readable versions of the
pale status colours (`text-red-300` and so on). A test regenerates it and fails if it is out of date or if a class
has no light counterpart. The player is marked `data-force-dark` and stays dark in both appearances.

## Tokens (`src/index.css`, `@theme`)

Use the semantic class, never a hex value.

| Token | Value | Use |
| --- | --- | --- |
| `canvas` / `inset` / `surface` / `elevated` / `hover` | `#0b0d10` / `#0e1015` / `#12151b` / `#181c24` / `#1f242f` | Backgrounds, darkest to lightest |
| `label` | `#f3f5f8` | Primary text |
| `label-2` | `#9aa3b2` | Secondary text |
| `label-3` | `#8892a3` | Tertiary text and placeholders |
| `accent` / `accent-pressed` | `#2563eb` / `#1d4ed8` | Primary buttons (white text) |
| `accent-text` | `#5b9dff` | Blue text, icons, focus ring on dark surfaces |

### Measured contrast (WCAG, all text must reach 4.5:1)

| Pair | canvas | surface | elevated | hover |
| --- | --- | --- | --- | --- |
| `label-2` on | 7.65 | 7.19 | 6.71 | 6.11 |
| `label-3` on | 6.20 | 5.82 | 5.43 | 4.95 |
| `accent-text` on | 7.15 | 6.71 | 6.27 | 5.71 |

White on `accent` is 5.17:1.

### Light palette (`html[data-theme='light']`)

`canvas #f5f6f8`, `surface #ffffff`, `elevated #f0f2f5`, `hover #e6e9ee`; `label #14171c`, `label-2 #4a5363`, `label-3 #5c6677`, `accent-text #1d4ed8`.

| Pair | canvas | surface | elevated | hover |
| --- | --- | --- | --- | --- |
| `label` on | 16.61 | 17.96 | 16.02 | 14.76 |
| `label-2` on | 7.17 | 7.75 | 6.91 | 6.37 |
| `label-3` on | 5.36 | 5.80 | 5.17 | 4.76 |
| `accent-text` on | 6.20 | 6.70 | 5.98 | 5.51 |

Status text on white: red 6.47, amber 5.02, green 5.48. A test asserts every pair stays at 4.5:1 or better. Before this change `#657083` text was 3.1 to 3.9:1 and white on `#3b82f6` was 3.68:1.

## Rules

- **Fonts**: system stack only (`-apple-system`, SF Pro, Segoe UI, Roboto). No web fonts, so no third-party
  requests and full offline support.
- **Type**: nothing below 11 px. Secondary text is 12 px or larger.
- **Hit regions**: icon-only buttons (anything with an `aria-label`), selects and checkboxes are at least
  44 x 44 px on touch devices (`pointer: coarse`).
- **Safe areas**: the header, mobile tab bar, mobile sheet and the full-screen player add
  `env(safe-area-inset-*)`. The shell uses `dvh`, not `vh`, so mobile browser toolbars do not cover content.
- **Motion**: transitions are removed under `prefers-reduced-motion`.
- **Focus**: a visible 2 px ring on every focusable element (`accent-text`).
- **Dialogs**: every modal has `role="dialog"`, `aria-modal` and a label.
- **Names**: every icon-only button has an accessible name.

## Recede (experimental appearance)

An opt-in look, **Settings > Appearance > Recede**. The default stays Standard.

The idea: the interface is not boxes on a background, it is the background. Panels, cards, outlines and button
fills disappear; what is left is your content, text, icons, and the one thing you are touching.

| Part | Standard | Recede |
| --- | --- | --- |
| Panels and cards | Filled, outlined | Same colour as the canvas, no outline |
| Buttons | Filled or outlined | Plain label; the primary action is tinted text; a faint fill appears only on hover or focus |
| Header | Bar with a border | A veil that dissolves; the featured banner runs underneath it |
| Navigation (wide screens) | Full sidebar | Icons only; expands over the content on hover or focus |
| Navigation (phones) | Bar with a border | Fades into the content |
| Current page | Filled tile | Brighter label and accent-coloured icon |
| Form fields | Boxed | One underline |
| Dialogs and sheets | Outlined | Keep their outer hairline so they stay distinct from the page |
| Sync | n/a | An ambient 1 px line at the very top, only while syncing (also in Standard) |

Limits it keeps: text stays at 4.5:1 or better (header and tab-bar labels use `label-2` / `label-3` on a veil
that is opaque where the text sits), the focus ring is unchanged, hit areas are unchanged, and reduced motion
removes the rail animation and the sync animation.

Known limits: header text over very bright artwork has only been checked against bright test artwork; screens other
than Home, Live TV and Settings have had no individual review; the player is untouched.

Implementation: `src/recede.css`, keyed on `data-appearance="recede"` on `<html>`, plus `data-chrome`, `data-hero`
and `data-card` hooks in the shell and Home. The theme redefines the surface tokens, so components keep using
the same semantic classes.

## Controls and motion

Primary buttons use the label colour on the canvas colour. Red marks progress and LIVE; blue marks selection and focus.
Touch targets are at least 44pt, motion lasts 200 ms or less and follows "reduce motion".
