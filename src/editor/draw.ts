import { filterString, placement, type Clip, type Project } from './timeline';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Draws one finished frame. The preview and the export both use this, so what you see is what you get. */
export function drawFrame(
  ctx: Ctx,
  source: CanvasImageSource | null,
  srcW: number,
  srcH: number,
  clip: Pick<Clip, 'rotate' | 'crop'>,
  project: Project,
  outW: number,
  outH: number
): void {
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, outW, outH);
  if (source && srcW > 0 && srcH > 0) {
    const { width, height } = placement(srcW * (clip.crop?.w ?? 1), srcH * (clip.crop?.h ?? 1), clip.rotate, outW, outH, project.fit);
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((clip.rotate * Math.PI) / 180);
    ctx.filter = filterString(project.look);
    const c = clip.crop;
    if (c) ctx.drawImage(source, c.x * srcW, c.y * srcH, c.w * srcW, c.h * srcH, -width / 2, -height / 2, width, height);
    else ctx.drawImage(source, -width / 2, -height / 2, width, height);
  }
  ctx.restore();
  drawCaption(ctx, project, outW, outH);
}

/** Breaks text into lines that fit, splitting a word only when it is wider than a whole line. */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= maxWidth) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const char of word) {
      if (measure(line + char) > maxWidth && line) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawCaption(ctx: Ctx, project: Project, w: number, h: number): void {
  const { text, position, y: dragged } = project.caption;
  if (!text.trim()) return;
  const size = Math.round(Math.min(w, h) * 0.06);
  ctx.save();
  ctx.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.18;
  ctx.strokeStyle = 'rgba(0,0,0,.75)';
  ctx.fillStyle = '#fff';
  const lines = wrapText(text, w * 0.9, (s) => ctx.measureText(s).width).slice(0, 4);
  const lineHeight = size * 1.25;
  const block = lineHeight * lines.length;
  const top = dragged !== undefined ? Math.min(h - block, Math.max(0, dragged * h - block / 2)) : position === 'top' ? h * 0.06 : position === 'middle' ? (h - block) / 2 : h * 0.94 - block;
  lines.forEach((line, i) => {
    const y = top + lineHeight * (i + 0.5);
    ctx.strokeText(line, w / 2, y);
    ctx.fillText(line, w / 2, y);
  });
  ctx.restore();
}
