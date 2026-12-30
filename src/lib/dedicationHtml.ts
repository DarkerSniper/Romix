import { SMALL_TEXT, type DedicationFont, type DedicationPage } from "./dedication";
import { FONT_STACK, readableOn } from "./insertDesign";

/** Handwriting and book faces that come with Windows, with close stand-ins. */
const STACK: Record<DedicationFont, string> = {
  ...FONT_STACK,
  book: `"Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif`,
  elegant: `Gabriola, "Palatino Linotype", Georgia, serif`,
  script: `"Segoe Script", "Bradley Hand", "Comic Sans MS", cursive`,
  hand: `"Ink Free", "Segoe Print", "Comic Sans MS", cursive`,
};
/** How wide each face runs (measured, plus a little), and how large it must be set to look the same size. */
const WIDE: Record<DedicationFont, number> = { sans: 0.92, serif: 0.94, mono: 1.11, condensed: 0.8, book: 0.93, elegant: 0.65, script: 1.14, hand: 0.88 };
const LOOKS_LIKE: Record<DedicationFont, number> = { sans: 1, serif: 1, mono: 0.95, condensed: 1.05, book: 1.05, elegant: 1.4, script: 0.92, hand: 1.12 };

/** Width of some text in em, by kind of letter. */
function widthOf(s: string): number {
  let w = 0;
  for (const c of s) w += /[\s.,;:!'’|ijl()[\]]/.test(c) ? 0.29 : /[mwMW@%—]/.test(c) ? 0.93 : c > "\u2e7f" ? 1.15 : /[A-Z0-9]/.test(c) || /\p{Lu}/u.test(c) ? 0.67 : 0.56;
  return w;
}
/** How many lines text takes in a column `w` em wide, keeping its own line breaks. */
export function countLines(text: string, w: number): number {
  let lines = 0;
  for (const para of text.split("\n")) {
    let x = 0, n = 1;
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const len = widthOf(word);
      if (x > 0 && x + 0.29 + len > w) (n++, (x = 0));
      if (len > w) (n += Math.ceil(len / w) - 1, (x = len % w));
      else x += (x > 0 ? 0.29 : 0) + len;
    }
    lines += n;
  }
  return lines;
}

const BASE = { head: 9, text: 4.2, sign: 4.8 };
/** Space between paragraphs, in lines (lined paper keeps whole lines). */
const PARA = 0.55;
const paragraphs = (p: DedicationPage, message: string) => (p.lined ? [message] : message.split(/\n\s*\n/)).filter(Boolean);
const mm = (v: number) => +v.toFixed(2);

export interface DedicationArea {
  /** The page inside its cut edges, in mm; `left` and `top` leave room for a strip of colour or pictures. */
  w: number;
  h: number;
  left: number;
  top: number;
}

/** The text column, and the sizes at which everything fits in it. */
function layout(p: DedicationPage, message: string, area: DedicationArea) {
  const paras = paragraphs(p, message);
  const edge = p.card ? 11 : 6;
  const pad = p.card ? 8 : p.frame === "none" ? 5 : 7;
  const inset = edge + pad;
  const w = area.w - area.left - inset * 2, h = area.h - area.top - inset * 2;
  const heading = p.heading?.trim() ?? "", sign = p.sign?.trim() ?? "";
  const face = (f: DedicationFont) => LOOKS_LIKE[f];
  const at = (k: number) => {
    const text = BASE.text * p.size * k * face(p.font);
    // Heading and signature give way a little less, so they still stand out on a full page.
    const ease = k < 0.4 ? k * 1.344 : Math.max(k, Math.sqrt(k) * 0.85);
    const head = Math.min(BASE.head * p.headingSize * ease * face(p.headingFont), 40);
    const signed = BASE.sign * Math.min(1.5, Math.max(0.8, p.size)) * ease * face(p.signFont);
    // A full page also closes up its line spacing a little.
    const tight = Math.min(p.line, 1.32);
    const row = text * (p.line - (p.line - tight) * Math.min(1, Math.max(0, (0.9 - k) / 0.25)));
    const lines = (s: string, f: DedicationFont, size: number) => (s ? countLines(s, w / size / WIDE[f]) : 0);
    const headLines = lines(heading, p.headingFont, head * 1.04);
    const each = paras.map((x) => lines(x, p.font, text));
    if (p.initial && each.length) each[0] = Math.max(3, each[0] + 1);
    const textLines = each.reduce((n, x) => n + x, 0) + Math.max(0, each.length - 1) * PARA;
    const signLines = lines(sign, p.signFont, signed);
    const orn = p.ornament === "none" || p.lined ? 0 : (p.ornament === "quote" ? 9 : 3.4) * Math.min(1.4, Math.max(0.7, ease));
    const gap = text * 1.1;
    const height = p.lined
      ? row * (headLines * 2 + textLines + (signLines ? signLines + 1 : 0))
      : (heading ? headLines * head * 1.12 + gap : 0) + (orn ? orn + gap : 0) + textLines * row + (sign ? signLines * signed * 1.25 + (message ? gap * 1.2 : 0) : 0);
    const longest = Math.max(0, ...heading.split(/\s+/).map(widthOf)) * head * WIDE[p.headingFont];
    const linedFits = !p.lined || (head <= row * 1.5 && signed <= row * 1.1);
    return { text, head, signed, row, orn, gap, fits: height <= h * 0.96 && longest <= w && linedFits, longest };
  };
  let k = 1, s = at(1);
  while (!s.fits && k > 0.02) s = at((k *= 0.97));
  return { ...s, edge, pad, inset, w, h, heading, sign };
}

/** The message's printed size in mm, and whether that's too small to read comfortably. */
export function dedicationFit(p: DedicationPage, message: string, area: DedicationArea): { mm: number; small: boolean } {
  const s = layout(p, message, area);
  const size = s.text / LOOKS_LIKE[p.font];
  return { mm: mm(size), small: Boolean(message) && size < SMALL_TEXT };
}

const ornament = (kind: DedicationPage["ornament"], h: number): string => {
  const svg = (w: number, body: string) => `<svg viewBox="0 0 ${w} 10" style="height:${mm(h)}mm;width:${mm((h * w) / 10)}mm" fill="currentColor">${body}</svg>`;
  const heart = (x: number) => `<path transform="translate(${x} 0)" d="M5 9.2C2 6.8.4 5.2.4 3.2.4 1.7 1.5.7 2.8.7c.9 0 1.7.5 2.2 1.3C5.500 1.200 6.300.7 7.200.7c1.300 0 2.400 1 2.400 2.500 0 2-1.600 3.600-4.600 6z"/>`;
  const star = (x: number, r: number) => `<path d="${Array.from({ length: 10 }, (_, i) => { const a = (i * Math.PI) / 5, q = i % 2 ? r * 0.42 : r; return `${i ? "L" : "M"}${(x + q * Math.sin(a)).toFixed(2)} ${(5 - q * Math.cos(a)).toFixed(2)}`; }).join("")}Z"/>`;
  const side = `<rect x="0" y="4.700" width="34" height="0.600"/><rect x="50" y="4.700" width="34" height="0.600"/>`;
  if (kind === "diamond") return svg(84, `${side}<path d="M42 1.500L45.500 5 42 8.500 38.500 5Z"/>`);
  if (kind === "heart") return svg(84, `${side}${heart(37)}`);
  if (kind === "stars") return svg(44, star(6, 3.4) + star(22, 5) + star(38, 3.4));
  // Two solid quote marks, drawn so they look the same in every font.
  if (kind === "quote") return svg(12, [0, 6.4].map((x) => `<path transform="translate(${x} 0)" d="M5.200 1.200C2.300 2.100.4 4.300.4 6.700c0 1.500 1 2.500 2.300 2.500 1.200 0 2.200-.9 2.200-2.200 0-1.200-.8-2-1.900-2.100C3.300 3.700 4.200 2.700 5.600 2.100z"/>`).join(""));
  return "";
};

/** The message's lettering, for the short dedication on a single cover's back card. */
export const dedicationFontCss = (p: DedicationPage) => `font-family:${STACK[p.font].replace(/"/g, "'")};font-size:${mm(2.9 * LOOKS_LIKE[p.font])}mm;font-style:${p.italic ? "italic" : "normal"};`;

/** The dedication page's text and decoration, over the page's own background and pictures. */
export function dedicationHtml(p: DedicationPage, message: string, area: DedicationArea, esc: (s: string) => string): string {
  const s = layout(p, message, area);
  const cardColor = p.cardColor !== "auto" ? p.cardColor : "#fffdf7";
  const ink = p.ink !== "auto" ? p.ink : p.card ? readableOn(cardColor) : "var(--ink)";
  const accent = p.accent !== "auto" ? p.accent : p.card ? ink : "var(--accent)";
  const font = (f: DedicationFont) => `font-family:${STACK[f].replace(/"/g, "'")};font-stretch:${f === "condensed" ? "condensed" : "normal"};`;
  const box = (inset: number) => `left:${mm(area.left + inset)}mm;top:${mm(area.top + inset)}mm;right:${mm(inset)}mm;bottom:${mm(inset)}mm`;

  const frameAt = p.card ? s.edge + 2.5 : s.edge;
  const frame =
    p.frame === "thin"
      ? `<div class="dd-abs" style="${box(frameAt)};border:0.25mm solid ${accent}"></div>`
      : p.frame === "double"
        ? `<div class="dd-abs" style="${box(frameAt)};border:0.4mm solid ${accent}"></div><div class="dd-abs" style="${box(frameAt + 1.1)};border:0.15mm solid ${accent}"></div>`
        : p.frame === "corners"
          ? `<div class="dd-abs" style="${box(frameAt)}">${["left:0;top:0;border-width:0.35mm 0 0 0.35mm", "right:0;top:0;border-width:0.35mm 0.35mm 0 0", "left:0;bottom:0;border-width:0 0 0.35mm 0.35mm", "right:0;bottom:0;border-width:0 0.35mm 0.35mm 0"].map((c) => `<i class="dd-corner" style="${c};border-color:${accent}"></i>`).join("")}</div>`
          : "";
  const card = p.card ? `<div class="dd-abs" style="${box(s.edge)};background:${cardColor}"></div>` : "";

  // On lined paper every line of text sits on a rule, whatever its size.
  const count = p.lined ? Math.floor(s.h / s.row + 0.01) : 0;
  const rules = p.lined
    ? `<svg class="dd-rules" viewBox="0 0 ${mm(s.w)} ${mm(s.h)}">${Array.from({ length: count }, (_, i) => `<rect x="0" y="${mm((i + 0.5) * s.row + 0.46 * s.text)}" width="${mm(s.w)}" height="0.150" fill="${accent}"/>`).join("")}</svg>`
    : "";
  const drop = (size: number) => (p.lined ? `position:relative;top:${mm(s.row / 2 - 0.35 * (size - s.text))}mm;line-height:${mm(s.row * 2)}mm;` : "");
  const lone = (size: number) => (p.lined ? `position:relative;top:${mm(-0.35 * (size - s.text))}mm;line-height:${mm(s.row)}mm;margin-top:${mm(s.row)}mm;` : "");

  const head = s.heading ? `<div class="dd-head" style="${font(p.headingFont)}font-size:${mm(s.head)}mm;${p.lined ? drop(s.head) : p.position === "split" ? "" : `margin-bottom:${mm(s.gap)}mm`}">${esc(s.heading)}</div>` : "";
  const orn = s.orn
    ? p.ornament === "rule"
      ? `<div class="dd-rule" style="background:${accent};width:${p.position === "split" ? "100%" : "18mm"};height:0.300mm;margin:${mm(s.orn / 2)}mm ${p.align === "center" ? "auto" : p.align === "right" ? "0" : "auto"} ${mm(s.orn / 2 + s.gap)}mm ${p.align === "left" ? "0" : "auto"}"></div>`
      : `<div style="color:${accent};line-height:0;margin-bottom:${mm(s.gap)}mm">${ornament(p.ornament, s.orn)}</div>`
    : "";
  const text = paragraphs(p, message)
    .map((x, i) => `<div class="dd-text${p.initial && !i ? " initial" : ""}" style="${font(p.font)}font-size:${mm(s.text)}mm;line-height:${mm(s.row)}mm;${p.italic ? "font-style:italic;" : ""}${i ? `margin-top:${mm(s.row * PARA)}mm;` : ""}${p.initial && !i ? `--dd-accent:${accent};min-height:${mm(s.row * 3)}mm;` : ""}">${esc(x)}</div>`)
    .join("");
  const sign = s.sign ? `<div class="dd-sign" style="${font(p.signFont)}font-size:${mm(s.signed)}mm;${p.lined ? lone(s.signed) : message ? `margin-top:${mm(s.gap * 1.2)}mm;` : ""}${p.signRight ? "text-align:right" : ""}">${esc(s.sign)}</div>` : "";
  const place = { top: "flex-start", center: "center", bottom: "flex-end", split: s.heading ? "space-between" : "flex-end" }[p.lined ? "top" : p.position];
  const first = p.ornament === "quote" ? orn : "";
  return `${card}${frame}<div class="dd" style="${box(s.inset)};justify-content:${place};text-align:${p.align};color:${ink}">${rules}<div class="dd-top">${first}${head}</div><div class="dd-body">${first ? "" : orn}${text}${sign}</div></div>`;
}

export const DEDICATION_CSS = `
.dd-abs { position: absolute }
.dd-corner { position: absolute; width: 9mm; height: 9mm; border-style: solid }
.dd { position: absolute; display: flex; flex-direction: column; overflow-wrap: anywhere }
.dd-top, .dd-body { position: relative }
.dd-rules { position: absolute; left: 0; top: 0; width: 100%; height: 100% }
.dd-head { line-height: 1.12; font-weight: 400 }
.dd-text { white-space: pre-line }
.dd-text.initial::first-letter { initial-letter: 3; -webkit-initial-letter: 3; color: var(--dd-accent); font-weight: 700; margin-right: 1.6mm }
.dd-sign { line-height: 1.25 }
`;
