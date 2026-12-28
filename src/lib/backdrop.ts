import { layoutRects, lookOf, sectionBox, tileShape, tileSource, type InsertDesign, type PictureTrack, type TitlePart } from "./insertDesign";

const N = 48;

/** Loads a picture so its pixels can be read (Romix's own cover files allow that). */
export function loadReadable(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const i = new Image();
    if (!src.startsWith("data:")) i.crossOrigin = "anonymous";
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("That picture couldn't be read"));
    i.src = src;
  });
}

/**
 * How bright (0 black – 1 white) the pictures are behind a part's title, so automatic
 * colours can suit them. Undefined when there are no pictures there or they can't be read.
 */
export async function titleBackdrop(design: InsertDesign, part: TitlePart, tracks: Array<PictureTrack & { color?: string }>): Promise<number | undefined> {
  if (part === "front" && design.front === "ring") return undefined;
  const look = lookOf(design, part, tracks);
  const rects = layoutRects(look.layout, look.count);
  if (!rects.length) return undefined;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return undefined;
  ctx.fillStyle = look.bg;
  ctx.fillRect(0, 0, N, N);
  const box = sectionBox(part);
  let drawn = 0;
  await Promise.all(
    rects.map(async (r, i) => {
      const { src } = tileSource(look.tiles[i], design, tracks, i, tileShape(part, look, i).aspect);
      const img = src ? await loadReadable(src).catch(() => null) : null;
      if (!img) return;
      // The same "fill the tile" crop the print uses.
      const w = r.w * box.w, h = r.h * box.h;
      const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      const sw = w / k, sh = h / k;
      ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, r.x * N, r.y * N, r.w * N, r.h * N);
      drawn++;
    }),
  );
  if (!drawn) return undefined;
  if (look.wash) {
    ctx.fillStyle = look.wash > 0 ? `rgba(0,0,0,${look.wash * 0.8})` : `rgba(255,255,255,${-look.wash * 0.85})`;
    ctx.fillRect(0, 0, N, N);
  }
  const at = part === "label" ? [0.1, 0.32] : design.titlePos === "top" ? [0, 0.35] : design.titlePos === "center" ? [0.33, 0.67] : [0.65, 1];
  const y = Math.round(at[0] * N), h = Math.round((at[1] - at[0]) * N);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, y, N, h).data;
  } catch {
    return undefined;
  }
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  return Math.round((sum / (data.length / 4) / 255) * 100) / 100;
}
