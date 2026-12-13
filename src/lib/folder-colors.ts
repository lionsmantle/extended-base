/**
 * Folder colors: a plugin-wide folder path → palette color map (so a folder
 * looks the same in every Base), plus the tint each folder-grouped row gets.
 *
 * A folder with no color of its own inherits a *variant* of its parent's:
 * siblings fan out across a hue range around the parent's hue and alternate
 * lighter/darker, so sibling subfolders stay easy to tell apart while still
 * reading as "the same family". Variants are
 * computed in oklch, so the palette's light/dark pairs keep working per theme.
 */
import { NotionColor, colorByName } from './colors';

export interface FolderColorEntry {
	/** Palette color name (e.g. "blue") or a custom "#rrggbb". */
	color: string;
	/** Tint strength, 10-100. */
	opacity: number;
}

export type FolderColorStore = Record<string, FolderColorEntry>;

let store: FolderColorStore = {};
let persist: (s: FolderColorStore) => Promise<void> = async () => {};

/** Wire the store to its backing data and the function that saves it. */
export function initFolderColors(s: FolderColorStore, save: (s: FolderColorStore) => Promise<void>): void {
	store = s;
	persist = save;
}

export function currentFolderColors(): FolderColorStore {
	return store;
}

/**
 * Well-formed entries from untrusted data (a synced or hand-edited note's
 * frontmatter); undefined when `raw` isn't a color map at all.
 */
export function parseFolderColors(raw: unknown): FolderColorStore | undefined {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
	const out: FolderColorStore = {};
	for (const [path, v] of Object.entries(raw as Record<string, Partial<FolderColorEntry> | null>)) {
		if (typeof v?.color !== 'string') continue;
		const opacity = Number(v.opacity);
		out[path] = { color: v.color, opacity: opacity >= 10 && opacity <= 100 ? opacity : 100 };
	}
	return out;
}

export function getFolderColor(path: string): FolderColorEntry | undefined {
	return store[path];
}

/**
 * Set (or with "default", clear) a folder's color, keeping its opacity.
 * `save: false` updates memory only — for live preview while dragging in
 * the color picker, so each tick doesn't write to disk.
 */
export async function setFolderColor(path: string, color: string, save = true): Promise<void> {
	if (color === 'default') delete store[path];
	else store[path] = { color, opacity: store[path]?.opacity ?? 100 };
	if (save) await persist(store);
}

/** A stored color (palette name or "#rrggbb") as a palette-shaped color. */
function toColor(color: string): NotionColor | undefined {
	if (!/^#[0-9a-f]{6}$/i.test(color)) return colorByName(color);
	return { name: 'custom', lightBg: color, lightFg: color, darkBg: color, darkFg: color };
}

/** The "#rrggbb" to preset the custom picker to for a folder's current color. */
export function folderColorHex(path: string): string {
	const c = store[path] && toColor(store[path].color);
	return (c?.lightFg ?? '#787774').slice(0, 7).toLowerCase();
}

export async function setFolderOpacity(path: string, opacity: number): Promise<void> {
	const entry = store[path];
	if (!entry) return;
	entry.opacity = opacity;
	await persist(store);
}

/** A resolved folder tint: base color plus the variant shift applied to it. */
export interface FolderTint {
	color: NotionColor;
	opacity: number;
	/** Hue shift in degrees (oklch). */
	hue: number;
	/** Lightness shift (oklch, 0-1 scale). */
	light: number;
	/** Hue range this folder's own children fan out across. */
	spread: number;
}

/** Hue range a colored folder's direct children fan out across. */
const ROOT_SPREAD = 30;
/** Lighter/darker alternation between neighboring siblings. */
const LIGHT_STEP = 0.08;

/**
 * Tint for a folder: its own color if set, else a variant of `parent`'s.
 * `index`/`count` are the folder's position among its siblings — callers
 * pass a stable (alphabetical) index so colors don't shuffle when groups
 * get re-sorted.
 */
export function resolveFolderTint(
	path: string,
	parent: FolderTint | undefined,
	index: number,
	count: number,
): FolderTint | undefined {
	const own = store[path];
	const c = own && toColor(own.color);
	if (c) return { color: c, opacity: own.opacity, hue: 0, light: 0, spread: ROOT_SPREAD };
	if (!parent) return undefined;

	// Evenly spaced offsets across the parent's spread, centered on its hue
	// (n=2 → ±spread/4, n=4 → -3/8, -1/8, +1/8, +3/8 of the spread). A lone
	// child still shifts off-center so it differs from its parent.
	const offset = count <= 1
		? parent.spread / 4
		: -parent.spread / 2 + (parent.spread * (index + 0.5)) / count;
	return {
		color: parent.color,
		opacity: parent.opacity,
		hue: parent.hue + offset,
		light: parent.light + (index % 2 ? -LIGHT_STEP : LIGHT_STEP),
		// Narrower fan per level, so grandchildren stay near their parent.
		spread: parent.spread / 2,
	};
}

/**
 * Strength (% of the base color) a header / a row gets at 100% opacity:
 * [normal, bright]. "Bright" applies in dark theme to very light colors
 * (yellow), which a faint wash over a dark page turns olive; ramping from
 * normal to bright as oklch lightness goes BRIGHT_FROM → BRIGHT_TO.
 * Everything else, and everything in light theme, stays at normal.
 */
const HEADER_STRENGTH: [number, number] = [32, 60];
const ROW_STRENGTH: [number, number] = [18, 35];
const BRIGHT_FROM = 0.8;
const BRIGHT_TO = 0.9;

/**
 * sRGB hex (#RRGGBB, optional alpha ignored) → oklch [L, C, H°]. Done in JS
 * because CSS relative color syntax (`oklch(from …)`) needs Chromium 119+,
 * and Obsidian 1.4's Electron ships Chromium 114 (plain oklch() is fine).
 */
export function hexToOklch(hex: string): [number, number, number] {
	const lin = (i: number) => {
		const v = parseInt(hex.slice(i, i + 2), 16) / 255;
		return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	};
	const [r, g, b] = [lin(1), lin(3), lin(5)];
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
	const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
	const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
	return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

type RGB = [number, number, number];

/** oklch → gamma-encoded sRGB, each channel clipped to 0-1. */
export function oklchToRgb(L: number, C: number, H: number): RGB {
	const a = C * Math.cos((H * Math.PI) / 180);
	const b = C * Math.sin((H * Math.PI) / 180);
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
	const enc = (v: number) => {
		const x = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
		return Math.max(0, Math.min(1, x));
	};
	return [
		enc(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		enc(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		enc(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
	];
}

/** WCAG relative luminance of a gamma-encoded sRGB color. */
function luminance([r, g, b]: RGB): number {
	const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(x: RGB, y: RGB): number {
	const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
	return (hi + 0.05) / (lo + 0.05);
}

const hex = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');

/**
 * Per theme: the page background and default text the wash is judged
 * against (Obsidian's default theme values — custom themes differ a
 * little, close enough for picking a readable text color), the lightness
 * band the base color is held to, and the text colors to switch to.
 */
const THEMES = {
	light: { bg: [1, 1, 1] as RGB, text: [0.13, 0.13, 0.13] as RGB, muted: [0.36, 0.36, 0.36] as RGB, band: [0.35, 0.82] as [number, number] },
	dark: { bg: [0.118, 0.118, 0.118] as RGB, text: [0.855, 0.855, 0.855] as RGB, muted: [0.7, 0.7, 0.7] as RGB, band: [0.6, 0.92] as [number, number] },
};
const DARK_TEXT: RGB = [0.1, 0.1, 0.1];
const LIGHT_TEXT: RGB = [0.96, 0.96, 0.96];

/**
 * Set the tint CSS variables (consumed by styles.css) on a row element: a
 * see-through wash of the folder's color, plus a text-color override when
 * the theme's own text wouldn't be readable on it (e.g. light text on a
 * strong yellow wash in dark mode).
 */
export function applyFolderTint(el: HTMLElement, t: FolderTint, header: boolean): void {
	const [normal, bright] = header ? HEADER_STRENGTH : ROW_STRENGTH;
	const props: Record<string, string> = {};
	for (const [theme, { bg, text, muted, band }] of Object.entries(THEMES)) {
		// Lightness is held to the theme's band before the variant shift,
		// so a custom near-white (light theme) or near-black (dark theme)
		// pick still shows. Palette colors already sit inside both bands.
		const [L0, C, H] = hexToOklch(theme === 'light' ? t.color.lightFg : t.color.darkFg);
		const base = Math.max(band[0], Math.min(band[1], L0));
		const L = Math.max(0, Math.min(1, base + t.light));
		const rgb = oklchToRgb(L, C, (((H + t.hue) % 360) + 360) % 360);
		// Boost from the family's base lightness, not this variant's, so a
		// darker sibling of a yellow folder isn't dimmed back toward olive.
		const boost = theme === 'dark' ? Math.max(0, Math.min(1, (base - BRIGHT_FROM) / (BRIGHT_TO - BRIGHT_FROM))) : 0;
		const alpha = ((normal + (bright - normal) * boost) * t.opacity) / 10000;
		props[`--ntn-folder-bg-${theme}`] = `rgba(${rgb.map((v) => Math.round(v * 255)).join(', ')}, ${alpha.toFixed(2)})`;

		// What the row actually looks like: the wash composited over the page.
		const seen = rgb.map((v, i) => v * alpha + bg[i] * (1 - alpha)) as RGB;
		// Main text needs 4.5:1; secondary (muted) text gets 3:1 — it's
		// labels and counts, and the theme's gray fails first on mid tones.
		const fg = contrast(DARK_TEXT, seen) >= contrast(LIGHT_TEXT, seen) ? DARK_TEXT : LIGHT_TEXT;
		if (contrast(text, seen) < 4.5) props[`--ntn-folder-fg-${theme}`] = `#${fg.map(hex).join('')}`;
		if (contrast(muted, seen) < 3) props[`--ntn-folder-muted-${theme}`] = `#${fg.map(hex).join('')}c0`;
	}
	el.addClass('ntn-folder-tint');
	el.setCssProps(props);
}
