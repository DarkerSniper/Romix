import type { FontId } from "./insertDesign";

/** The booklet's dedication page: what it says, how it's set, and the looks to start from. */
export type DedicationLookId = "plain" | "classic" | "letter" | "initial" | "quote" | "card" | "modern";
export type DedicationFont = FontId | "book" | "elegant" | "script" | "hand";
export type DedicationPlace = "insideLeft" | "bookletBack";

export interface DedicationPage {
  /** The look it started from; "plain" is the simple centred italic text. */
  look: DedicationLookId;
  place: DedicationPlace;
  heading?: string;
  sign?: string;
  headingFont: DedicationFont;
  font: DedicationFont;
  signFont: DedicationFont;
  /** 1 = normal; long messages shrink from here to fit the page. */
  size: number;
  headingSize: number;
  /** Line height, in text sizes. */
  line: number;
  align: "left" | "center" | "right";
  /** "split" puts the heading at the top and the message at the bottom. */
  position: "top" | "center" | "bottom" | "split";
  italic: boolean;
  signRight: boolean;
  frame: "none" | "thin" | "double" | "corners";
  ornament: "none" | "rule" | "diamond" | "heart" | "stars" | "quote";
  /** A large first letter. */
  initial: boolean;
  lined: boolean;
  card: boolean;
  /** "auto" or #rrggbb. */
  ink: string;
  accent: string;
  cardColor: string;
}

export const DEDICATION_LIMITS = { message: 1500, heading: 80, sign: 120, short: 160 } as const;
/** Below this many mm, text is hard to read on paper. */
export const SMALL_TEXT = 2.3;

export const DEDICATION_LOOK_LABEL: Record<DedicationLookId, string> = { classic: "Classic", letter: "Letter", initial: "Big first letter", quote: "Quote", card: "Card", modern: "Modern", plain: "Plain" };
export const DEDICATION_FONT_LABEL: Record<DedicationFont, string> = { serif: "Serif", book: "Book", elegant: "Elegant", script: "Handwriting", hand: "Casual handwriting", sans: "Sans", condensed: "Condensed", mono: "Mono" };
export const FRAME_LABEL: Record<DedicationPage["frame"], string> = { none: "None", thin: "Thin line", double: "Double line", corners: "Corners" };
export const ORNAMENT_LABEL: Record<DedicationPage["ornament"], string> = { none: "None", rule: "Line", diamond: "Line with a diamond", heart: "Heart", stars: "Stars", quote: "Quote mark" };

const base: DedicationPage = {
  look: "classic",
  place: "insideLeft",
  headingFont: "serif",
  font: "serif",
  signFont: "serif",
  size: 1,
  headingSize: 1,
  line: 1.5,
  align: "center",
  position: "center",
  italic: false,
  signRight: false,
  frame: "none",
  ornament: "none",
  initial: false,
  lined: false,
  card: false,
  ink: "auto",
  accent: "auto",
  cardColor: "auto",
};

/** Each look's settings, and the paper colour it goes with. */
const LOOKS: Record<DedicationLookId, { set: Partial<DedicationPage>; paper?: string }> = {
  plain: { set: { italic: true } },
  classic: { set: { italic: true, frame: "double", ornament: "diamond", accent: "#9a5b2e" }, paper: "#f3ede1" },
  letter: { set: { headingFont: "script", font: "script", signFont: "script", headingSize: 0.7, line: 1.9, align: "left", position: "top", signRight: true, lined: true, ink: "#23345c", accent: "#a9b8d0" }, paper: "#fbfaf5" },
  initial: { set: { headingFont: "book", font: "book", signFont: "book", align: "left", initial: true, accent: "#a33b2a" }, paper: "#ffffff" },
  quote: { set: { headingFont: "book", font: "book", signFont: "book", size: 1.7, headingSize: 0.7, line: 1.35, ornament: "quote", ink: "#f1e9d6", accent: "#d9a441" }, paper: "#22362f" },
  card: { set: { headingFont: "book", font: "book", signFont: "script", card: true, frame: "thin", accent: "#8a5a3c" } },
  modern: { set: { headingFont: "sans", font: "sans", signFont: "sans", headingSize: 1.7, align: "left", position: "split", ornament: "rule", ink: "#ffffff", accent: "#e0563f" }, paper: "#111111" },
};

/** A look's settings; the words and the place stay as they were. */
export function dedicationLook(look: DedicationLookId, keep: Partial<Pick<DedicationPage, "place" | "heading" | "sign">> = {}): DedicationPage {
  return { ...base, ...LOOKS[look].set, look, place: keep.place ?? base.place, heading: keep.heading, sign: keep.sign };
}
export const lookPaper = (look: DedicationLookId) => LOOKS[look].paper;

/** Whether there's anything to print on the dedication page. */
export const hasDedication = (p: DedicationPage, message?: string) => Boolean(message?.trim() || (p.look !== "plain" && (p.heading?.trim() || p.sign?.trim())));

const oneOf = <T extends string>(v: unknown, allowed: Record<T, unknown> | readonly T[], fallback: T): T =>
  (typeof v === "string" && (Array.isArray(allowed) ? allowed.includes(v as T) : Object.prototype.hasOwnProperty.call(allowed, v)) ? (v as T) : fallback);
const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback);
const words = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.slice(0, max) : undefined);
const colour = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : "auto");

/** Checks stored or shared settings field by field. A dedication written before looks existed stays plain. */
export function readDedication(raw: unknown, message: unknown): DedicationPage {
  if (!raw || typeof raw !== "object") return dedicationLook(typeof message === "string" && message.trim() ? "plain" : "classic");
  const r = raw as Record<string, unknown>;
  const look = oneOf(r.look, LOOKS, "classic");
  const d = dedicationLook(look);
  const flag = (k: keyof DedicationPage) => (typeof r[k] === "boolean" ? (r[k] as boolean) : (d[k] as boolean));
  return {
    look,
    place: oneOf(r.place, ["insideLeft", "bookletBack"] as const, d.place),
    heading: words(r.heading, DEDICATION_LIMITS.heading),
    sign: words(r.sign, DEDICATION_LIMITS.sign),
    headingFont: oneOf(r.headingFont, DEDICATION_FONT_LABEL, d.headingFont),
    font: oneOf(r.font, DEDICATION_FONT_LABEL, d.font),
    signFont: oneOf(r.signFont, DEDICATION_FONT_LABEL, d.signFont),
    size: num(r.size, 0.6, 2.5, d.size),
    headingSize: num(r.headingSize, 0.4, 2.5, d.headingSize),
    line: num(r.line, 1.1, 2.2, d.line),
    align: oneOf(r.align, ["left", "center", "right"] as const, d.align),
    position: oneOf(r.position, ["top", "center", "bottom", "split"] as const, d.position),
    italic: flag("italic"),
    signRight: flag("signRight"),
    frame: oneOf(r.frame, FRAME_LABEL, d.frame),
    ornament: oneOf(r.ornament, ORNAMENT_LABEL, d.ornament),
    initial: flag("initial"),
    lined: flag("lined"),
    card: flag("card"),
    ink: colour(r.ink),
    accent: colour(r.accent),
    cardColor: colour(r.cardColor),
  };
}
