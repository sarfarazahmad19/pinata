/**
 * Composer border.
 *
 * Draws the rule above and below the input at a softer contrast than its theme
 * asks for, in every theme. Deliberately not a setting and not a theme token:
 * the composer border is house style.
 *
 * The color is computed from the active theme's own `borderMuted` and blended
 * toward white, so the rule keeps its hue but reads lighter. A real 24-bit
 * color is emitted rather than the SGR 2 faint attribute, which several
 * terminals (alacritty among them) ignore.
 *
 * The paint happens inside renderTopBorder/renderBottomBorder rather than by
 * assigning `borderColor`: pi copies the default editor's borderColor onto the
 * custom editor *after* the factory runs, which would overwrite it. Swapping the
 * color only for the duration of the super call also keeps the working-line
 * spinner that CustomEditor draws into the top border.
 */

import { CustomEditor } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

/** How far the rules move toward white: 0 = theme color, 1 = white. */
const DIM_STRENGTH = 0.30;

type Rgb = { r: number; g: number; b: number };

/** The subset of a resolved pi theme color this file understands. */
type ThemeColor = {
	kind?: string;
	r?: number;
	g?: number;
	b?: number;
	l?: number;
	c?: number;
	h?: number;
};

type ThemeLike = {
	colors?: Record<string, ThemeColor | undefined>;
	appearance?: string;
};

const clampChannel = (value: number): number => Math.min(255, Math.max(0, Math.round(value)));

/** Linear-light sRGB to display sRGB, per the CSS color 4 transfer function. */
function encodeSrgb(value: number): number {
	const encoded = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
	return clampChannel(encoded * 255);
}

/** oklch to sRGB, via oklab and the linear sRGB matrix from CSS color 4. */
function oklchToRgb(l: number, c: number, h: number): Rgb {
	const hue = (h * Math.PI) / 180;
	const a = c * Math.cos(hue);
	const b = c * Math.sin(hue);
	const lPrime = l + 0.3963377774 * a + 0.2158037573 * b;
	const mPrime = l - 0.1055613458 * a - 0.0638541728 * b;
	const sPrime = l - 0.0894841775 * a - 1.291485548 * b;
	const lms = [lPrime ** 3, mPrime ** 3, sPrime ** 3] as const;
	return {
		r: encodeSrgb(4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2]),
		g: encodeSrgb(-1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2]),
		b: encodeSrgb(-0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2]),
	};
}

function toRgb(color: ThemeColor | undefined): Rgb | undefined {
	if (!color) return undefined;
	if (color.kind === "rgb" && color.r !== undefined && color.g !== undefined && color.b !== undefined) {
		return { r: clampChannel(color.r), g: clampChannel(color.g), b: clampChannel(color.b) };
	}
	if (color.kind === "oklch" && color.l !== undefined) {
		return oklchToRgb(color.l, color.c ?? 0, color.h ?? 0);
	}
	return undefined;
}

/**
 * Blend a theme color toward white for a brighter, softer border.
 * Returns undefined for color shapes this file does not understand, so callers
 * can fall back to the theme's own value.
 */
export function dimColor(color: ThemeColor | undefined, _appearance: string | undefined, strength = DIM_STRENGTH): Rgb | undefined {
	const rgb = toRgb(color);
	if (!rgb) return undefined;
	const amount = Math.min(1, Math.max(0, strength));
	const mix = (channel: number): number => channel + (255 - channel) * amount;
	return { r: clampChannel(mix(rgb.r)), g: clampChannel(mix(rgb.g)), b: clampChannel(mix(rgb.b)) };
}

/** The composer's border color for one theme, as a 24-bit foreground escape. */
export function dimBorderColor(theme: ThemeLike | undefined): (text: string) => string {
	const dimmed = dimColor(theme?.colors?.borderMuted, theme?.appearance);
	if (!dimmed) return (text: string) => text;
	const prefix = `\x1b[38;2;${dimmed.r};${dimmed.g};${dimmed.b}m`;
	return (text: string) => `${prefix}${text}\x1b[39m`;
}

/** Editor that paints its two border rules with the faint composer color. */
export class FaintComposerEditor extends CustomEditor {
	private readonly currentTheme: () => ThemeLike | undefined;

	constructor(tui: any, theme: any, keybindings: any, currentTheme: () => ThemeLike | undefined) {
		// Keep the working row as its own line; embedding it in the top border
		// makes the status text fight with the dimmed rule.
		super(tui, theme, keybindings, { embedWorkingStatus: false });
		this.currentTheme = currentTheme;
	}

	private paintFaintly(render: () => string): string {
		const saved = this.borderColor;
		const paint = dimBorderColor(this.currentTheme());
		this.borderColor = (text: string) => paint(text);
		try {
			return render();
		} finally {
			this.borderColor = saved;
		}
	}

	protected override renderTopBorder(width: number, hiddenLineCount: number): string {
		return this.paintFaintly(() => super.renderTopBorder(width, hiddenLineCount));
	}

	protected override renderBottomBorder(width: number, hiddenLineCount: number): string {
		return this.paintFaintly(() => super.renderBottomBorder(width, hiddenLineCount));
	}
}

export default function (pi: ExtensionAPI): void {
	pi.on("session_start", (_event, ctx: ExtensionContext) => {
		if (!ctx.hasUI) return;
		// ctx.ui.theme is a live getter, so the border follows theme switches
		// without re-registering the editor.
		const currentTheme = () => ctx.ui.theme as unknown as ThemeLike;
		ctx.ui.setEditorComponent((tui, theme, keybindings) => new FaintComposerEditor(tui, theme, keybindings, currentTheme));
	});
}
