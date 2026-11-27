import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { rgbColor, truncateToWidth } from "@earendil-works/pi-tui";

const PALETTE = {
	purple: rgbColor(154, 120, 219),
	yellow: rgbColor(247, 198, 74),
	turquoise: rgbColor(126, 211, 222),
	pink: rgbColor(247, 125, 155),
	coral: rgbColor(247, 126, 106),
	white: rgbColor(245, 245, 250),
	ink: rgbColor(40, 40, 48),
} as const;

type Ink = keyof typeof PALETTE;
type Piece = readonly [text: string, ink?: Ink];

// Pi's classic block character wearing a festive piñata crown.
const PINATA_MASCOT: readonly (readonly Piece[])[] = [
	[
		["       "],
		["▄", "yellow"],
		["   "],
		["▄", "pink"],
		["   "],
		["▄", "turquoise"],
	],
	[
		["      "],
		["███", "yellow"],
		["▄", "purple"],
		["███", "pink"],
		["▄", "purple"],
		["███", "turquoise"],
	],
	[
		["     "],
		["█", "white"],
		["▌", "ink"],
		["  "],
		["█", "white"],
		["▌", "ink"],
	],
	[["  ██████████████"]],
	[
		["     "],
		["██", "purple"],
		["    "],
		["██", "turquoise"],
	],
	[
		["     "],
		["██", "pink"],
		["    "],
		["██", "yellow"],
	],
	[
		["     "],
		["██", "coral"],
		["    "],
		["██", "purple"],
	],
];

function renderMascot(theme: Theme): string[] {
	return PINATA_MASCOT.map((pieces) =>
		pieces
			.map(([text, ink]) => (ink ? theme.style(text, { fg: PALETTE[ink] }) : theme.fg("accent", text)))
			.join(""),
	);
}

export default function (pi: ExtensionAPI) {
	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;

		ctx.ui.setHeader((_tui, theme) => {
			let cachedWidth = -1;
			let cachedLines: string[] = [];

			return {
				render(width: number): string[] {
					if (cachedWidth === width) return cachedLines;

					const title = `${theme.style("Piñata", { fg: "accent", bold: true })}${theme.fg("dim", " · Opinionated Pi. Claude Code feel.")}`;
					const lines =
						width < 24
							? ["🪅 Piñata", "Opinionated Pi. Claude Code feel."]
							: [...renderMascot(theme), title];

					cachedLines = lines.map((line) => truncateToWidth(line, width));
					cachedWidth = width;
					return cachedLines;
				},
				invalidate(): void {
					cachedWidth = -1;
					cachedLines = [];
				},
			};
		});
	});
}
