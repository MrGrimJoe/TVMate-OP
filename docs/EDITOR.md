# Gallery and video editor

## Pieces

| File | What it does |
| --- | --- |
| `src/editor/timeline.ts` | The edit as plain data: trim, split, order, frame size |
| `src/editor/draw.ts` | Draws one frame. The preview and the export share it |
| `src/editor/media.ts` | Length, size and thumbnail of a file |
| `src/editor/render.ts` | Export: decode, draw, encode (Mediabunny over WebCodecs) |
| `src/gallery/` | Storage (`gallery_items`, `gallery_blobs`), the draft, saving files |
| `src/components/gallery/` | The two screens |

There is no server and no separate native engine: the browser, the Android app (WebView) and the desktop app run the
same code.

## Limits

- **Formats** depend on the device's decoders. MP4, WebM, MKV and MPEG-TS containers are read; the codec inside must
  be one the device can decode. A file that plays in export may still not preview.
- **Output** is MP4 (H.264 and AAC) when the device can encode both, otherwise WebM (VP9 or VP8, Opus). 30 frames
  per second, at most 1920 on the long side, size taken from the first clip.
- **Memory**: the finished file is built in memory, so very long exports can fail on small phones.
- **Speed** changes pitch with it.
- **Background**: a hidden tab or a locked phone can slow or stop an export.
- **TV remotes** can browse the gallery; the editor is made for touch and mouse and has not been tried with a D-pad.
- The gallery is the app's own store. It does not scan the phone's photo library.
- Gallery files are not part of the encrypted backup.
