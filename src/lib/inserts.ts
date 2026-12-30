import qrcode from "qrcode-generator";
import { formatDiscTime, formatTime } from "./cd";
import { DEDICATION_LIMITS, SMALL_TEXT, hasDedication, type DedicationPlace } from "./dedication";
import { DEDICATION_CSS, dedicationFit, dedicationFontCss, dedicationHtml, type DedicationArea } from "./dedicationHtml";
import {
  AUTO,
  FONT_STACK,
  PART,
  STRIP_SHARE,
  accentFor,
  inkFor,
  layoutRects,
  lookOf,
  luminance,
  readableOn,
  sectionBox,
  tileShape,
  tileSource,
  washColor,
  type InsertDesign,
  type SectionId,
  type SectionLook,
  type TitlePart,
} from "./insertDesign";

/**
 * Printable jewel-case inserts at real sizes, as one self-contained HTML page.
 *   Front cover 120 × 120 mm (or a 240 × 120 mm fold-out booklet)
 *   Back tray card 151 × 118 mm with two 6.5 mm spines
 *   Disc label Ø 118 mm: 41 mm hole (label sheets) or 22 mm hub (printable discs)
 * Artwork extends 3 mm past the cut lines (bleed); crop marks sit outside the bleed.
 * How each piece looks (pictures, colours, type) comes from the disc's InsertDesign.
 */
export const SIZES = {
  front: { w: 120, h: 120 },
  booklet: { w: 240, h: 120 },
  back: { w: 151, h: 118, spine: 6.5 },
  label: { d: 118, hole: { sheet: 41, printable: 22 } },
  bleed: 3,
  safe: 5,
} as const;

export const PAPER = {
  A4: { w: 210, h: 297 },
  Letter: { w: 215.9, h: 279.4 },
} as const;

export type Paper = keyof typeof PAPER;

export interface InsertTrack {
  title: string;
  artist: string;
  durationSec: number;
  cover: string;
  /** Print-resolution cover, preferred when present. */
  coverHi?: string;
  color?: string;
  videoId?: string;
  filePath?: string;
}

export interface InsertInput {
  title: string;
  /** Line under the title; defaults to the main artist. */
  subtitle?: string;
  /** Spine text; defaults to "title · subtitle". */
  spineText?: string;
  dedication?: string;
  volume?: number | null;
  tracks: InsertTrack[];
  design: InsertDesign;
  paper: Paper;
  dateLabel?: string;
  /** Whole-disc loudness envelope (0–1) for the waveform style. */
  waveform?: number[];
  /** How bright the pictures are behind each title (0 black – 1 white), for automatic colours. */
  backdrop?: Partial<Record<TitlePart, number>>;
  /** Outlines one section (on-screen preview only). */
  highlight?: SectionId;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const attr = (s: string) => esc(s);
const art = (t?: InsertTrack) => t?.coverHi || t?.cover || "";

/** Most common artist, or "Various artists". */
export function mainArtist(tracks: { artist: string }[]): string {
  const counts = new Map<string, number>();
  for (const t of tracks) counts.set(t.artist, (counts.get(t.artist) ?? 0) + 1);
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return top && top[1] / Math.max(1, tracks.length) >= 0.6 ? top[0] : "Various artists";
}

export const volumeLabel = (v?: number | null) => (v && v > 0 ? `Vol. ${String(v).padStart(2, "0")}` : "");

/** A YouTube link that plays the disc's YouTube songs in order (up to 50). */
export function listenUrl(tracks: InsertTrack[]): string | null {
  const ids = tracks.map((t) => t.videoId).filter((v): v is string => Boolean(v && /^[\w-]{11}$/.test(v)));
  return ids.length ? `https://www.youtube.com/watch_videos?video_ids=${ids.slice(0, 50).join(",")}` : null;
}

/** QR code as an SVG at the given size (mm), black modules on white with a quiet zone. */
export function qrSvg(text: string, sizeMm: number): string {
  const q = qrcode(0, "L");
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const quiet = 2;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  const box = n + quiet * 2;
  return `<svg class="qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" width="${sizeMm}mm" height="${sizeMm}mm" shape-rendering="crispEdges"><rect width="${box}" height="${box}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/** Corner crop marks for a w×h piece at (x, y), outside the 3 mm bleed. */
function cropMarks(x: number, y: number, w: number, h: number): string {
  const len = 5, gap = SIZES.bleed + 1;
  const out: string[] = [];
  for (const [cx, sx] of [[x, -1], [x + w, 1]] as const)
    for (const [cy, sy] of [[y, -1], [y + h, 1]] as const) {
      out.push(`<div class="crop h" style="left:${sx < 0 ? cx - gap - len : cx + gap}mm;top:${cy}mm;width:${len}mm"></div>`);
      out.push(`<div class="crop v" style="left:${cx}mm;top:${sy < 0 ? cy - gap - len : cy + gap}mm;height:${len}mm"></div>`);
    }
  return out.join("");
}

/** Fold mark at x between y-top and y-bottom pieces (short dashed ticks outside the piece). */
const foldMarks = (x: number, y: number, h: number) =>
  `<div class="fold" style="left:${x}mm;top:${y - SIZES.bleed - 7}mm"></div><div class="fold" style="left:${x}mm;top:${y + h + SIZES.bleed + 2}mm"></div>`;

/** Flat colour blocks, one per song, sized by length. */
function strip(tracks: InsertTrack[], vertical: boolean): string {
  const total = tracks.reduce((n, t) => n + t.durationSec, 0) || 1;
  const blocks = tracks.map((t) => `<i style="flex:${t.durationSec / total};background:${attr(t.color || "#888")}"></i>`).join("");
  return `<div class="strip ${vertical ? "v" : "h"}">${blocks}</div>`;
}

/* ---------- section backgrounds ---------- */

const B = SIZES.bleed;
/** Bleed on each side of a section: [top, right, bottom, left] in mm. */
type Sides = [number, number, number, number];
const ALL: Sides = [B, B, B, B];
const inset = (s: Sides) => s.map((v) => (v ? `-${v}mm` : "0")).join(" ");
const pc = (v: number) => `${(v * 100).toFixed(3)}%`;

/** Colour variables for a section's text. */
const vars = (look: SectionLook) => `--ink:${inkFor(look)};--accent:${accentFor(look)}`;

/** A section's background: its colour, its pictures in their layout, and the wash over them. */
function layer(id: SectionId, input: InsertInput, sides: Sides): string {
  const d = input.design;
  const look = lookOf(d, id, input.tracks);
  const rects = layoutRects(look.layout, look.count);
  let body = "";
  if (rects.length) {
    const x0 = Math.min(...rects.map((r) => r.x)), y0 = Math.min(...rects.map((r) => r.y));
    const x1 = Math.max(...rects.map((r) => r.x + r.w)), y1 = Math.max(...rects.map((r) => r.y + r.h));
    const box = `left:${pc(x0)};top:${pc(y0)};width:${pc(x1 - x0)};height:${pc(y1 - y0)}`;
    if (look.gap > 0) body += `<div class="tiles" style="${box};background:${look.gapColor}"></div>`;
    const g = look.gap / 2;
    rects.forEach((r, i) => {
      const { src } = tileSource(look.tiles[i], d, input.tracks, i, tileShape(id, look, i).aspect);
      body += `<div class="tile" style="left:calc(${pc(r.x)} + ${g}mm);top:calc(${pc(r.y)} + ${g}mm);width:calc(${pc(r.w)} - ${look.gap}mm);height:calc(${pc(r.h)} - ${look.gap}mm)">${src ? `<img src="${attr(src)}" alt="">` : ""}</div>`;
    });
    const wash = washColor(look.wash);
    if (wash) body += `<div class="wash" style="${box};background:${wash}"></div>`;
  }
  return `<div class="layer" style="inset:${inset(sides)};background:${look.bg}">${body}</div>`;
}

/** Room to leave at the top of a section's text when its pictures are a strip along the top. */
function stripPad(id: SectionId, input: InsertInput, topBleed: number): string {
  const look = lookOf(input.design, id, input.tracks);
  return look.layout === "strip" ? `padding-top:${(STRIP_SHARE * sectionBox(id).h - topBleed + 4).toFixed(1)}mm;` : "";
}

const hl = (input: InsertInput, ...ids: SectionId[]) => (input.highlight && ids.includes(input.highlight) ? " hl" : "");

/* ---------- titles ---------- */

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${+a.toFixed(3)})`;
};
const mm = (v: number) => +v.toFixed(2);

/** The largest size up to `fs` (mm) at which the text stays inside w × h mm. */
function fitText(text: string, fs: number, w: number, h: number, em: number): number {
  const longest = Math.max(1, ...text.split(/\s+/).map((x) => x.length));
  const fits = (s: number) => longest * em * s <= w && Math.ceil((text.length * em * s) / w) * s * 1.1 <= h;
  let s = fs;
  while (s > 2.5 && !fits(s)) s *= 0.96;
  return s;
}

/** Everything a part's title look decides: colours, sizes, and what sits behind the text. */
function titleLook(part: TitlePart, input: InsertInput, base: { title: number; sub: number; tight: number; w: number; h: number }) {
  const d = input.design;
  const t = d.titles[part];
  const look = lookOf(d, part, input.tracks);
  const ring = part === "front" && d.front === "ring";
  const onPictures = ring || (look.layout !== "none" && (look.layout !== "strip" || d.titlePos === "top"));
  const light = onPictures ? input.backdrop?.[part] : luminance(look.bg);
  // On a plain background nothing is needed behind the text unless you chose a colour for it.
  const style = !onPictures && t.backing === AUTO && (t.style === "fade" || t.style === "shadow" || t.style === "outline") ? "plain" : t.style;
  const back = t.backing !== AUTO ? t.backing : (light ?? 0) > 0.72 ? "#ffffff" : "#000000";
  const ink = t.color === PART ? "var(--ink)" : t.color !== AUTO ? t.color : style !== "plain" ? readableOn(back) : onPictures && light !== undefined ? (light > 0.6 ? "#111111" : "#ffffff") : "var(--ink)";
  const s = t.strength;
  const font = t.font === "same" ? d.font : t.font;
  const em = { sans: 0.54, serif: 0.52, mono: 0.55, condensed: 0.42 }[font] + (t.weight === "black" ? 0.06 : 0) + (t.caps ? 0.12 : 0) + t.spacing;
  let size = base.title * t.size;
  const text = input.title;
  // The label's title is one line: it gives up extra size first, then ends in "…".
  size = part === "label" ? Math.min(size, Math.max(base.title, base.w / Math.max(1, text.length * em))) : fitText(text, size, base.w, base.h, em);
  const fx =
    style === "shadow"
      ? `text-shadow:0 0 0.5mm ${rgba(back, s)},0 0 1.2mm ${rgba(back, s)},0 0.3mm 2.5mm ${rgba(back, s)},0 0 5mm ${rgba(back, s)};`
      : style === "outline"
        ? `-webkit-text-stroke:${(0.08 + 0.2 * s).toFixed(3)}em ${back};paint-order:stroke fill;stroke-linejoin:round;`
        : "";
  const fill = style === "band" || style === "box" ? `background:${rgba(back, s)};` : "";
  const fade = (dir: string, stops: Array<[number, number]>) => `linear-gradient(${dir},${stops.map(([a, at]) => `${rgba(back, s * a)} ${at}%`).join(",")})`;
  const type = `font-family:${FONT_STACK[font].replace(/"/g, "'")};font-stretch:${font === "condensed" ? "condensed" : "normal"};`;
  const weight = { regular: 400, bold: 700, black: 900 }[t.weight];
  return {
    t,
    style,
    fill,
    fade,
    /** For the element holding the title and subtitle. */
    text: `color:${ink};${type}${fx}`,
    title: `font-size:${mm(size)}mm;font-weight:${weight};letter-spacing:${(base.tight + t.spacing).toFixed(3)}em;${t.caps ? "text-transform:uppercase;" : ""}`,
    sub: `font-size:${mm(Math.min(base.sub * t.subSize, base.w / 8))}mm;${fx ? "opacity:1;" : ""}`,
  };
}

const FADE_IN: Array<[number, number]> = [[1, 0], [0.88, 38], [0.52, 66], [0.16, 88], [0, 100]];
const FADE_BOTH: Array<[number, number]> = [[0, 0], [0.2, 10], [0.75, 28], [1, 45], [1, 55], [0.75, 72], [0.2, 90], [0, 100]];

const showsTitle = (d: InsertDesign, id: SectionId) => !d.noTitle.includes(id);

/* ---------- front designs (120 × 120 trim; art fills the bleed) ---------- */

const R = 56, RI = 17, C = 60;
const pt = (r: number, a: number) => `${(C + r * Math.sin(a)).toFixed(3)} ${(C - r * Math.cos(a)).toFixed(3)}`;
function sector(a0: number, a1: number, ro: number, ri: number): string {
  const span = Math.min(a1 - a0, Math.PI * 2 - 1e-4);
  const large = span > Math.PI ? 1 : 0;
  return `M${pt(ro, a0)} A${ro} ${ro} 0 ${large} 1 ${pt(ro, a0 + span)} L${pt(ri, a0 + span)} A${ri} ${ri} 0 ${large} 0 ${pt(ri, a0)}Z`;
}

/** Romix's disc visual: each song a slice of its cover, sized by length. An image of yours becomes the centre label. */
function ringArt(tracks: InsertTrack[], centre?: string): string {
  const total = tracks.reduce((n, t) => n + t.durationSec, 0) || 1;
  const pad = tracks.length > 1 ? 0.012 : 0;
  const ri = centre ? 25 : RI; // a bigger hub, like a record's label, when it carries an image
  let acc = 0;
  const defs: string[] = [];
  const slices: string[] = [];
  tracks.forEach((t, i) => {
    const a0 = (acc / total) * Math.PI * 2 + pad / 2;
    acc += t.durationSec;
    const a1 = (acc / total) * Math.PI * 2 - pad / 2;
    const mid = (a0 + a1) / 2, span = a1 - a0;
    const size = Math.min(R * 2.4, R * (0.95 + span / Math.PI));
    const [cx, cy] = pt((R + ri) / 2, mid).split(" ").map(Number);
    defs.push(`<clipPath id="s${i}"><path d="${sector(a0, a1, R, ri)}"/></clipPath>`);
    slices.push(
      `<g clip-path="url(#s${i})"><rect width="120" height="120" fill="${attr(t.color || "#444")}"/>${art(t) ? `<image href="${attr(art(t))}" x="${(cx - size / 2).toFixed(2)}" y="${(cy - size / 2).toFixed(2)}" width="${size.toFixed(2)}" height="${size.toFixed(2)}" preserveAspectRatio="xMidYMid slice"/>` : ""}</g>`,
    );
  });
  const hub = centre
    ? `<clipPath id="hub"><circle cx="60" cy="60" r="${ri - 0.8}"/></clipPath><circle cx="60" cy="60" r="${ri - 0.2}" fill="#111"/><image clip-path="url(#hub)" href="${attr(centre)}" x="${60 - ri}" y="${60 - ri}" width="${ri * 2}" height="${ri * 2}" preserveAspectRatio="xMidYMid slice"/>`
    : `<circle cx="60" cy="60" r="${ri - 0.6}" fill="#111"/>`;
  return `<svg class="ring" viewBox="0 0 120 120" preserveAspectRatio="xMidYMid meet"><defs>${defs.join("")}</defs><circle cx="60" cy="60" r="${R + 1.2}" fill="#2a2a2c"/>${slices.join("")}${hub}<circle cx="60" cy="60" r="4.5" fill="#000" stroke="#333" stroke-width="0.3"/></svg>`;
}

function waveArt(levels: number[]): string {
  const n = levels.length;
  const w = 110 / n;
  const bars = levels.map((v, i) => {
    const h = Math.max(0.4, Math.min(1, v) * 34);
    return `<rect x="${(5 + i * w).toFixed(3)}" y="${(60 - h / 2).toFixed(3)}" width="${(w * 0.62).toFixed(3)}" height="${h.toFixed(3)}" rx="${(w * 0.3).toFixed(3)}"/>`;
  });
  return `<svg class="wave" viewBox="0 0 120 120" fill="currentColor">${bars.join("")}</svg>`;
}

/** The front cover's art; `sides` is where it bleeds (a booklet's front doesn't bleed into the back panel). */
function frontArt(input: InsertInput, sides: Sides): string {
  const d = input.design;
  const title = esc(input.title);
  const sub = esc(input.subtitle?.trim() || mainArtist(input.tracks));
  const vol = esc(volumeLabel(input.volume));
  const bg = layer("front", input, sides);
  const pos = d.titlePos;
  const plainFront = d.front === "type" || d.front === "wave";
  const wave = d.front === "wave" && Boolean(input.waveform?.length);
  const look = titleLook("front", input, plainFront ? { title: wave ? 8 : 13, sub: 4.2, tight: -0.03, w: wave ? 104 : 100, h: wave ? 24 : 70 } : { title: 10, sub: 4.2, tight: -0.02, w: 110, h: 70 });
  /** The title block; `edge` is how far it sits from the cover's cut edges [top, right, bottom, left]. */
  const block = (extra: string, edge: Sides) => {
    const subs = [look.t.subtitle ? sub : "", extra].filter(Boolean).join(" · ");
    const reach = 24;
    const [up, right, down, left] = edge.map((v, i) => v + sides[i]);
    const at = pos === "top" ? `${-up}mm ${-right}mm -${reach}mm ${-left}mm` : pos === "center" ? `-${reach}mm ${-right}mm -${reach}mm ${-left}mm` : `-${reach}mm ${-right}mm ${-down}mm ${-left}mm`;
    const shade = look.style === "fade" ? `<i class="shade" style="inset:${at};background:${pos === "center" ? look.fade("to bottom", FADE_BOTH) : look.fade(pos === "top" ? "to bottom" : "to top", FADE_IN)}"></i>` : "";
    const strip = look.style === "band" && plainFront ? `<i class="shade" style="inset:-4mm ${-right}mm -4mm ${-left}mm;${look.fill}"></i>` : "";
    return `${shade}${strip}<div class="tt${look.style === "box" ? " box" : ""}" style="${look.text}${look.style === "box" ? look.fill : ""}"><div class="tt-title" style="${look.title}">${title}</div>${subs ? `<div class="tt-sub" style="${look.sub}">${subs}</div>` : ""}</div>`;
  };

  if (d.front === "type" || (d.front === "wave" && !input.waveform?.length)) {
    const place = pos === "top" ? "flex-start" : pos === "center" ? "center" : "flex-end";
    const top = pos === "top" && vol ? "padding-top:17mm;" : "";
    return `${bg}<div class="type" style="justify-content:${place};${top}${stripPad("front", input, B)}">${vol ? `<div class="type-vol">${vol}</div>` : ""}${pos === "hidden" ? "" : `<div class="tb" style="text-align:${look.t.align}">${block("", [pos === "top" && vol ? 17 : 10, 10, 10, 10])}</div>`}</div>`;
  }
  if (d.front === "wave") {
    const text = pos === "hidden" ? "" : `<div class="wave-text${pos === "top" ? " top" : ""}" style="text-align:${look.t.align}">${block("", [8, 8, 8, 8])}</div>`;
    return `${bg}${waveArt(input.waveform!)}${text}${vol ? `<div class="corner-vol">${vol}</div>` : ""}`;
  }

  const band =
    pos === "hidden"
      ? ""
      : `<div class="band ${pos}" style="left:-${sides[3]}mm;right:-${sides[1]}mm;padding-left:${SIZES.safe + sides[3]}mm;padding-right:${SIZES.safe + sides[1]}mm;text-align:${look.t.align};${look.style === "band" ? look.fill : ""}">${block(vol, [-sides[0], -sides[1], -sides[2], -sides[3]])}</div>`;

  if (d.front === "ring") {
    const c = d.ringCentre;
    const centre = c && (c.ref || c.framed) ? tileSource(c, d, input.tracks, 0, 1).src : "";
    return `${bg}<div class="ring-wrap">${ringArt(input.tracks, centre || undefined)}</div>${band}`;
  }
  return `${bg}${band}`;
}

/* ---------- other pieces ---------- */

function trackRows(tracks: InsertTrack[]): string {
  return tracks
    .map((t, i) => `<li><span class="n">${i + 1}</span><span class="t">${esc(t.title)}<span class="a"> · ${esc(t.artist)}</span></span><span class="d">${formatTime(t.durationSec)}</span></li>`)
    .join("");
}

function backCard(input: InsertInput): string {
  const d = input.design;
  const title = esc(input.title);
  const sub = esc(input.subtitle?.trim() || mainArtist(input.tracks));
  const total = input.tracks.reduce((n, t) => n + t.durationSec, 0);
  const vol = esc(volumeLabel(input.volume));
  const spine = esc(input.spineText?.trim() || `${input.title} · ${input.subtitle?.trim() || mainArtist(input.tracks)}`);
  const url = d.qr ? listenUrl(input.tracks) : null;
  const words = d.format === "single" ? (input.dedication?.trim() ?? "") : "";
  const short = words.length > DEDICATION_LIMITS.short ? `${words.slice(0, DEDICATION_LIMITS.short - 1).trimEnd()}…` : words;
  const dp = d.dedicationPage;
  // The look's colour belongs to its own paper, so here only a colour that reads on the back card is used.
  const dedication = short ? `<p class="dedication"${dp.look === "plain" ? "" : ` style="${dedicationFontCss(dp)}${dp.ink !== AUTO ? `color:${dp.ink}` : ""}"`}>${esc(short)}</p>` : "";
  const spineLook = lookOf(d, "spine", input.tracks);
  const backLook = lookOf(d, "back", input.tracks);
  const spineHtml = (left: boolean) =>
    `<div class="spine inked${left ? " left" : ""}${hl(input, "spine")}" style="${vars(spineLook)}">${layer("spine", input, left ? [B, 0, B, B] : [B, B, B, 0])}<span>${spine}${vol ? ` · ${vol}` : ""}</span></div>`;
  return `
    ${spineHtml(true)}
    <div class="back-main inked${hl(input, "back")}" style="${vars(backLook)};${stripPad("back", input, B)}">
      ${layer("back", input, [B, 0, B, 0])}
      ${d.colorStrip ? strip(input.tracks, false) : ""}
      ${showsTitle(d, "back") ? `<div class="back-title">${title}</div><div class="back-sub">${sub}</div>` : ""}
      <ol>${trackRows(input.tracks)}</ol>
      ${dedication}
      <div class="back-foot">
        <span>${input.tracks.length} tracks · ${formatDiscTime(total)}${vol ? ` · ${vol}` : ""}${input.dateLabel ? ` · ${esc(input.dateLabel)}` : ""}</span>
        ${url ? `<span class="qr-box">${qrSvg(url, 15)}<span class="qr-cap">Scan to listen</span></span>` : ""}
      </div>
    </div>
    ${spineHtml(false)}`.replace(/\n\s*/g, "");
}

function labelPiece(input: InsertInput): string {
  const d = input.design;
  const dia = SIZES.label.d;
  const hole = SIZES.label.hole[d.labelKind];
  const title = esc(input.title);
  const sub = esc(input.subtitle?.trim() || mainArtist(input.tracks));
  const total = input.tracks.reduce((n, t) => n + t.durationSec, 0);
  const vol = esc(volumeLabel(input.volume));
  let ring = "";
  if (d.labelRing && input.tracks.length) {
    const text = esc(input.tracks.map((t, i) => `${i + 1} ${t.title}`).join("  ·  "));
    const r = dia / 2 - 4.2;
    const circumference = 2 * Math.PI * r;
    // Natural spacing, centred at the top; only long tracklists are shrunk and fitted to the whole ring.
    const natural = 2.4 * 0.55 * text.length;
    const fits = natural <= circumference * 0.92;
    const fs = fits ? 2.4 : Math.max(1.4, (circumference * 0.95) / (text.length * 0.55));
    const fit = fits ? "" : ` textLength="${(circumference * 0.97).toFixed(1)}" lengthAdjust="spacing"`;
    // Path starts at the bottom and runs clockwise, so 50 % along it is the top of the disc.
    ring = `<svg class="label-ring" viewBox="0 0 ${dia} ${dia}"><circle cx="${dia / 2}" cy="${dia / 2}" r="${r + 0.6}" fill="none" stroke="rgba(0,0,0,.62)" stroke-width="${fs + 2}"/><path id="ringpath" d="M ${dia / 2} ${dia / 2 + r} a ${r} ${r} 0 1 1 0 -${2 * r} a ${r} ${r} 0 1 1 0 ${2 * r}" fill="none"/><text font-size="${fs.toFixed(2)}" fill="#fff" letter-spacing="0.1"><textPath href="#ringpath" startOffset="50%" text-anchor="middle"${fit}>${text}</textPath></text></svg>`;
  }
  const look = titleLook("label", input, { title: 5, sub: 2.8, tight: -0.02, w: 74, h: 12 });
  const titled = showsTitle(d, "label");
  const band = look.style === "band" ? look.fill : "";
  const box = look.style === "box" ? look.fill : "";
  const shade = look.style === "fade" ? `${titled ? `<i class="shade" style="inset:0 0 auto;height:44mm;background:${look.fade("to bottom", FADE_IN)}"></i>` : ""}<i class="shade" style="inset:auto 0 0;height:36mm;background:${look.fade("to top", FADE_IN)}"></i>` : "";
  return `
    ${layer("label", input, [0, 0, 0, 0])}
    ${shade}
    ${ring}
    ${titled ? `<div class="lt" style="${band}"><div class="tt${box ? " box" : ""}" style="${look.text}${box}"><b style="${look.title}">${title}</b>${look.t.subtitle ? `<span style="${look.sub}">${sub}</span>` : ""}</div></div>` : ""}
    <div class="hole" style="width:${hole}mm;height:${hole}mm;margin:-${hole / 2}mm 0 0 -${hole / 2}mm"></div>
    <div class="lb" style="${band}"><div class="tt${box ? " box" : ""}" style="${look.text}${box}">${input.tracks.length} tracks · ${formatDiscTime(total)}${vol ? ` · ${vol}` : ""}${input.dateLabel ? ` · ${esc(input.dateLabel)}` : ""}</div></div>`.replace(/\n\s*/g, "");
}

/** Where a dedication can go on a booklet page, clear of a strip of colour or pictures. */
function dedicationArea(input: InsertInput, place: DedicationPlace): DedicationArea {
  const look = lookOf(input.design, place, input.tracks);
  return { w: 120, h: 120, left: place === "bookletBack" && input.design.colorStrip ? 8 : 0, top: look.layout === "strip" ? STRIP_SHARE * sectionBox(place).h - B : 0 };
}

/** The dedication in place of a booklet page's own text, or null when it isn't there. */
function dedicationOn(input: InsertInput, place: DedicationPlace): string | null {
  const p = input.design.dedicationPage;
  const message = input.dedication?.trim() ?? "";
  if (p.place !== place || !hasDedication(p, message)) return null;
  if (p.look === "plain") return `<div class="panel-inner center" style="${stripPad(place, input, B)}"><p class="dedication big" style="font-size:${plainSize(message)}mm">${esc(message)}</p></div>`;
  return dedicationHtml(p, message, dedicationArea(input, place), esc);
}
const plainSize = (message: string) => +fitText(message, 5.2, 98, 92, 0.52).toFixed(2);

/** How large the dedication's message prints in the booklet (mm), and whether that's hard to read. */
export function dedicationSize(input: InsertInput): { mm: number; small: boolean } {
  const p = input.design.dedicationPage;
  const message = input.dedication?.trim() ?? "";
  return p.look === "plain" ? { mm: plainSize(message), small: plainSize(message) < SMALL_TEXT } : dedicationFit(p, message, dedicationArea(input, p.place));
}

function bookletOutsideLeft(input: InsertInput): string {
  const dedication = dedicationOn(input, "bookletBack");
  if (dedication !== null) return `${input.design.colorStrip ? strip(input.tracks, true) : ""}${dedication}`;
  const total = input.tracks.reduce((n, t) => n + t.durationSec, 0);
  const url = input.design.qr ? listenUrl(input.tracks) : null;
  return `<div class="panel-inner" style="${stripPad("bookletBack", input, B)}">
    ${input.design.colorStrip ? strip(input.tracks, true) : ""}
    <div class="panel-center">
      ${showsTitle(input.design, "bookletBack") ? `<div class="back-title">${esc(input.title)}</div>` : ""}
      <div class="back-sub">${input.tracks.length} tracks · ${formatDiscTime(total)}${volumeLabel(input.volume) ? ` · ${esc(volumeLabel(input.volume))}` : ""}</div>
      ${url ? `<div class="qr-big">${qrSvg(url, 26)}<span class="qr-cap">Scan to listen</span></div>` : ""}
    </div></div>`.replace(/\n\s*/g, "");
}

function bookletInside(input: InsertInput): { left: string; right: string } {
  const sub = esc(input.subtitle?.trim() || mainArtist(input.tracks));
  const pad = stripPad("insideLeft", input, B);
  const left =
    dedicationOn(input, "insideLeft") ??
    (!showsTitle(input.design, "insideLeft")
      ? ""
      : `<div class="panel-inner center" style="${pad}"><div class="panel-title">${esc(input.title)}</div><div class="back-sub">${sub}</div></div>`);
  const right = `<div class="panel-inner" style="${stripPad("insideRight", input, B)}">${showsTitle(input.design, "insideRight") ? `<div class="back-title">Tracklist</div>` : ""}<ol class="roomy">${trackRows(input.tracks)}</ol></div>`;
  return { left, right };
}

function ruler(x: number, y: number): string {
  const ticks = Array.from({ length: 11 }, (_, i) => `<i style="left:${i * 10}mm;height:${i % 5 === 0 ? 3 : 1.8}mm"></i>`).join("");
  return `<div class="ruler" style="left:${x}mm;top:${y}mm">${ticks}<span>Size check: this line should measure exactly 10 cm. If it doesn't, print at 100 % ("actual size").</span></div>`;
}

/* ---------- pages ---------- */

export interface PageSize {
  w: number;
  h: number;
}

/** Page sizes in order (portrait, or landscape for the booklet spreads). */
export function insertPages(input: { format: InsertDesign["format"]; paper: Paper }): PageSize[] {
  const p = PAPER[input.paper];
  const portrait = { w: p.w, h: p.h };
  const landscape = { w: p.h, h: p.w };
  return input.format === "booklet" ? [landscape, landscape, portrait] : [portrait, portrait];
}

export function buildInsertsHtml(input: InsertInput): string {
  const d = input.design;
  const paper = PAPER[input.paper];
  const { front, booklet, back, label, bleed } = SIZES;
  const pages: string[] = [];
  const piece = (cls: string, x: number, y: number, w: number, h: number, body: string, style = "") =>
    `<div class="piece ${cls}" style="left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm;${style}">${body}</div>`;
  const caption = (x: number, y: number, text: string) => `<div class="caption" style="left:${x}mm;top:${y}mm">${text}</div>`;
  const look = (id: SectionId) => lookOf(d, id, input.tracks);
  const frontStyle = vars(look("front"));
  const labelHtml = (x: number, y: number) => piece(`label inked${hl(input, "label")}`, x, y, label.d, label.d, labelPiece(input), vars(look("label")));

  // Captions sit clear of the crop marks: page headings at the very top, or offset to the right of corner marks.
  const labelCaption = d.labelKind === "printable" ? "Disc label · for printable discs (print straight onto the disc)" : "Disc label · for round CD label sheets or cutting";
  if (d.format === "single") {
    const fx = (paper.w - front.w) / 2, fy = 15;
    const bx = (paper.w - back.w) / 2, by = fy + front.h + 15;
    pages.push(
      `<div class="page">${caption(fx, 3, "Front cover (top) and back tray card (bottom) · cut on the marks, fold the tray card along its spines")}` +
        `${piece(`front inked${hl(input, "front")}`, fx, fy, front.w, front.h, frontArt(input, ALL), frontStyle)}${cropMarks(fx, fy, front.w, front.h)}` +
        `${piece("back", bx, by, back.w, back.h, backCard(input))}${cropMarks(bx, by, back.w, back.h)}</div>`,
    );
    const lx = (paper.w - label.d) / 2, ly = 22;
    pages.push(`<div class="page">${caption(lx + 10, ly - 12, labelCaption)}${labelHtml(lx, ly)}${cropMarks(lx, ly, label.d, label.d)}${d.ruler ? ruler((paper.w - 100) / 2, ly + label.d + 20) : ""}</div>`);
  } else {
    const W = paper.h, H = paper.w; // landscape
    const sx = (W - booklet.w) / 2, sy = (H - booklet.h) / 2 - 8;
    const inside = bookletInside(input);
    const panel = (cls: string, id: SectionId, body: string, style = vars(look(id))) => `<div class="panel ${cls} inked${hl(input, id)}" style="${style}">${body}</div>`;
    const leftSides: Sides = [B, 0, B, B], rightSides: Sides = [B, B, B, 0];
    pages.push(
      `<div class="page land">${caption(sx, sy - bleed - 8, "Booklet, outside · cut on the marks, fold in the middle (front cover on the right)")}` +
        piece(
          "booklet",
          sx,
          sy,
          booklet.w,
          booklet.h,
          panel("left", "bookletBack", layer("bookletBack", input, leftSides) + bookletOutsideLeft(input)) + panel("right front", "front", frontArt(input, rightSides), frontStyle),
        ) +
        `${cropMarks(sx, sy, booklet.w, booklet.h)}${foldMarks(sx + booklet.w / 2, sy, booklet.h)}${d.ruler ? ruler((W - 100) / 2, sy + booklet.h + 16) : ""}</div>`,
    );
    pages.push(
      `<div class="page land">${caption(sx, sy - bleed - 8, "Booklet, inside · print this page on the back of the previous one (double-sided, flip on the short edge)")}` +
        piece(
          "booklet inside",
          sx,
          sy,
          booklet.w,
          booklet.h,
          panel("left", "insideLeft", layer("insideLeft", input, leftSides) + inside.left) + panel("right", "insideRight", layer("insideRight", input, rightSides) + inside.right),
        ) +
        `${cropMarks(sx, sy, booklet.w, booklet.h)}${foldMarks(sx + booklet.w / 2, sy, booklet.h)}</div>`,
    );
    const bx = (paper.w - back.w) / 2, by = 14;
    const lx = (paper.w - label.d) / 2, ly = by + back.h + 16;
    pages.push(
      `<div class="page">${caption(bx, by - bleed - 7, "Back tray card · fold along the spines")}${piece("back", bx, by, back.w, back.h, backCard(input))}${cropMarks(bx, by, back.w, back.h)}` +
        `${caption(lx + 10, ly - 10.5, labelCaption)}${labelHtml(lx, ly)}${cropMarks(lx, ly, label.d, label.d)}</div>`,
    );
  }

  const condensed = d.font === "condensed" ? "font-stretch: condensed;" : "";
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(input.title)} inserts</title><style>
@page { size: ${paper.w}mm ${paper.h}mm; margin: 0 }
@page land { size: ${paper.h}mm ${paper.w}mm; margin: 0 }
* { box-sizing: border-box; margin: 0; padding: 0 }
html, body { background: #fff; color: #111; font-family: ${FONT_STACK[d.font]}; ${condensed} -webkit-print-color-adjust: exact; print-color-adjust: exact }
.page { position: relative; width: ${paper.w}mm; height: ${paper.h}mm; overflow: hidden; break-after: page; background: #fff }
.page.land { page: land; width: ${paper.h}mm; height: ${paper.w}mm }
.page:last-child { break-after: auto }
.piece { position: absolute; isolation: isolate }
.inked { color: var(--ink); --muted: color-mix(in srgb, var(--ink) 62%, transparent); --faint: color-mix(in srgb, var(--ink) 45%, transparent); --line: color-mix(in srgb, var(--ink) 16%, transparent) }
.crop { position: absolute; background: #000 } .crop.h { height: 0.15mm } .crop.v { width: 0.15mm }
.fold { position: absolute; width: 0; height: 5mm; border-left: 0.2mm dashed #000 }
.caption { position: absolute; font-size: 2.4mm; color: #888; white-space: nowrap; font-family: "Segoe UI", system-ui, sans-serif; font-stretch: normal }
.layer { position: absolute; z-index: -1; overflow: hidden }
.layer .tiles, .layer .tile, .layer .wash { position: absolute }
.layer .tile { overflow: hidden; background: #2a2a2c }
.layer .tile img { width: 100%; height: 100%; object-fit: cover; display: block }
.hl { outline: 0.7mm solid #0a84ff; outline-offset: -0.35mm; z-index: 2 }
.shade { position: absolute; z-index: -1 }
.tt { position: relative; overflow-wrap: anywhere }
.tt-title { line-height: 1.1 } .tt-sub { opacity: .82; margin-top: 1mm }
.tt.box { display: inline-block; padding: 2.6mm 3.4mm 2.8mm; max-width: 100% }
.type .tt-title, .wave-text .tt-title { line-height: 1 } .type .tt-sub, .wave-text .tt-sub { opacity: .75; margin-top: 2.5mm }
.tb { position: relative; isolation: isolate }
.panel-title { font-size: 8mm; font-weight: 700; letter-spacing: -0.03em; line-height: 1 }
.band { position: absolute; isolation: isolate; padding-top: 5mm; padding-bottom: 5mm }
.band.bottom { bottom: -${bleed}mm; padding-bottom: ${5 + bleed}mm }
.band.top { top: -${bleed}mm; padding-top: ${5 + bleed}mm }
.band.center { top: 50%; transform: translateY(-50%) }
.type { position: absolute; inset: 0; padding: 10mm; display: flex; flex-direction: column; justify-content: flex-end }
.type-vol, .corner-vol { font-size: 3.2mm; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; opacity: .8 }
.type-vol { position: absolute; top: 10mm; left: 10mm } .corner-vol { position: absolute; right: ${SIZES.safe + 2}mm; top: ${SIZES.safe + 2}mm }
.wave { position: absolute; inset: 0; width: 100%; height: 100% }
.wave-text { position: absolute; isolation: isolate; left: ${SIZES.safe + 3}mm; right: ${SIZES.safe + 3}mm; bottom: ${SIZES.safe + 3}mm } .wave-text.top { bottom: auto; top: ${SIZES.safe + 3}mm }
.ring-wrap { position: absolute; inset: 0 } .ring { width: 100%; height: 100% }
.back { display: grid; grid-template-columns: ${back.spine}mm 1fr ${back.spine}mm }
.spine { position: relative; isolation: isolate; display: flex; align-items: center; justify-content: center; border-left: 0.1mm solid var(--line); border-right: 0.1mm solid var(--line) }
.spine span { writing-mode: vertical-rl; font-size: 2.8mm; font-weight: 600; white-space: nowrap; overflow: hidden; max-height: 112mm }
.spine.left span { transform: rotate(180deg) }
.back-main { position: relative; isolation: isolate; padding: 7mm 8mm 6mm; display: flex; flex-direction: column; min-width: 0 }
.strip { display: flex; overflow: hidden } .strip i { display: block }
.strip.h { position: absolute; left: 0; right: 0; top: 0; height: 2.6mm; flex-direction: row }
.strip.v { position: absolute; left: -${bleed}mm; top: -${bleed}mm; bottom: -${bleed}mm; width: ${8 + bleed}mm; flex-direction: column }
.back-title { font-size: 4.6mm; font-weight: 700; letter-spacing: -0.01em }
.back-sub { font-size: 2.8mm; color: var(--muted); margin: 0.6mm 0 3.2mm }
ol { list-style: none; flex: 1 }
li { display: grid; grid-template-columns: 5mm 1fr auto; gap: 1.5mm; font-size: ${input.tracks.length > 22 ? 2.3 : input.tracks.length > 16 ? 2.7 : 3.1}mm; line-height: 1.45 }
ol.roomy li { font-size: ${input.tracks.length > 18 ? 2.7 : 3.3}mm; line-height: 1.6 }
li .n { color: var(--accent); opacity: .7; text-align: right } li .a { color: var(--faint) } li .d { color: var(--muted); font-variant-numeric: tabular-nums }
li .t { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.dedication { font-size: 2.9mm; font-style: italic; color: var(--muted); margin: 2mm 0 0; line-height: 1.4 }
.dedication.big { font-size: 5.2mm; line-height: 1.35; color: var(--ink); text-align: center; white-space: pre-line; overflow-wrap: anywhere }${DEDICATION_CSS}.back-foot { display: flex; justify-content: space-between; align-items: flex-end; gap: 3mm; font-size: 2.4mm; color: var(--faint); border-top: 0.15mm solid var(--line); padding-top: 1.8mm; margin-top: 2mm }
.qr-box, .qr-big { display: flex; flex-direction: column; align-items: center; gap: 0.6mm; color: var(--muted) }
.qr-cap { font-size: 1.9mm } .qr-big { margin-top: 8mm } .qr-big .qr-cap { font-size: 2.6mm }
.label { border-radius: 50%; border: 0.15mm solid #ccc; overflow: hidden }
.label .label-ring { position: absolute; inset: 0; width: 100%; height: 100% }
.label .hole { position: absolute; left: 50%; top: 50%; border-radius: 50%; background: #fff; border: 0.15mm solid #ccc }
.label .lt { position: absolute; left: 0; right: 0; top: 13mm; padding: 2.6mm 22mm 2.8mm; text-align: center }
.label .lt b { display: block; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.label .lt span { display: block; opacity: .85; margin-top: 0.6mm }
.label .tt.box { padding: 1.2mm 3mm 1.4mm }
.label .lb { position: absolute; left: 0; right: 0; bottom: 15mm; padding: 1.8mm 24mm; text-align: center; font-size: 2.6mm }
.booklet { display: grid; grid-template-columns: 1fr 1fr }
.panel { position: relative; isolation: isolate }
.panel-inner { position: absolute; inset: 0; padding: ${SIZES.safe + 3}mm ${SIZES.safe + 4}mm; display: flex; flex-direction: column }
.panel-inner.center { justify-content: center; align-items: center; text-align: center }
.panel-center { margin: auto; text-align: center; display: flex; flex-direction: column; align-items: center }
.ruler { position: absolute; width: 100mm; height: 3mm; border-top: 0.2mm solid #000 }
.ruler i { position: absolute; top: 0; width: 0.2mm; background: #000 }
.ruler span { position: absolute; top: 4.5mm; left: 0; width: 160mm; font-size: 2.3mm; color: #666; font-family: "Segoe UI", system-ui, sans-serif; font-stretch: normal }
</style></head><body>${pages.join("")}</body></html>`;
}
