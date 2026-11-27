import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { rgbColor, truncateToWidth } from "@earendil-works/pi-tui";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const ICON_NAMES = ["pinata", "pie", "present", "pi", "off"] as const;
type IconName = (typeof ICON_NAMES)[number];
type Shape = Exclude<IconName, "off">;

const ICON_LABELS: Record<IconName, string> = {
	pinata: "Piñata mascot",
	pie: "Pie mascot",
	present: "Present mascot",
	pi: "Pi mark",
	off: "Use Pi's default header",
};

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
type Art = readonly (readonly Piece[])[];

const plain = (lines: string[]): Art => lines.map((line) => [[line] as const]);

const ART: Record<Shape, Art> = {
	// Pi's classic block character wearing a festive piñata crown.
	pinata: [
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
	],
	pie: plain([
		"       ▄▄▄▄▄▄▄▄▄▄▄",
		"     ▄████████████▄",
		"    ███  █    █  ███",
		"   ███   █    █   ███",
		"   ███    ▀▀▀▀    ███",
		"    ▀████████████▀",
		"     ▀██████████▀",
		"       ▀▀▀▀▀▀▀▀",
	]),
	present: plain([
		"         ▄▄▄▄▄▄▄",
		"       ▄████████▄",
		"      ████████████",
		"       ██  █  ██",
		"      ████████████",
		"      ████████████",
		"       ███   ███",
	]),
	pi: plain([
		"     █▌  █▌",
		"  ██████████████",
		"     ██    ██",
		"     ██    ██",
		"     ██    ██",
		"     ██    ██",
	]),
};

function isIconName(value: string): value is IconName {
	return ICON_NAMES.includes(value as IconName);
}

function iconStatePath(): string | undefined {
	const agentDir = process.env.PI_CODING_AGENT_DIR;
	return agentDir ? join(agentDir, "pinata-icon") : undefined;
}

async function loadIcon(): Promise<IconName> {
	const path = iconStatePath();
	if (!path) return "pinata";
	try {
		const saved = (await readFile(path, "utf8")).trim();
		if (saved === "horse" || saved === "star" || saved === "starfish") return "pinata";
		return isIconName(saved) ? saved : "pinata";
	} catch {
		return "pinata";
	}
}

async function saveIcon(icon: IconName): Promise<void> {
	const path = iconStatePath();
	if (!path) return;
	await writeFile(path, `${icon}\n`, { mode: 0o600 });
}

function renderArt(theme: Theme, shape: Shape): string[] {
	return ART[shape].map((pieces) =>
		pieces
			.map(([text, ink]) => (ink ? theme.style(text, { fg: PALETTE[ink] }) : theme.fg("accent", text)))
			.join(""),
	);
}

function fallbackGlyph(shape: Shape): string {
	switch (shape) {
		case "pinata":
			return "🪅";
		case "pie":
			return "🥧";
		case "present":
			return "📦";
		case "pi":
			return "π";
	}
}

export default async function (pi: ExtensionAPI) {
	let mode = await loadIcon();

	function install(ctx: ExtensionContext): void {
		if (ctx.mode !== "tui" || mode === "off") {
			ctx.ui.setHeader(undefined);
			return;
		}

		const shape: Shape = mode;
		ctx.ui.setHeader((_tui, theme) => {
			let cachedWidth = -1;
			let cachedLines: string[] = [];

			return {
				render(width: number): string[] {
					if (cachedWidth === width) return cachedLines;

					const title = `${theme.style("Piñata", { fg: "accent", bold: true })}${theme.fg("dim", " · Claude-style Pi")}`;
					const hint = theme.fg("muted", "/pinata-icon to choose");
					const lines =
						width < 24
							? [`${fallbackGlyph(shape)} Piñata`, "Claude-style Pi"]
							: [...renderArt(theme, shape), title, hint];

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
	}

	async function choose(next: IconName, ctx: ExtensionContext): Promise<void> {
		mode = next;
		try {
			await saveIcon(mode);
		} catch {
			ctx.ui.notify("Could not save the Piñata icon choice", "warning");
		}
		install(ctx);
		ctx.ui.notify(`Piñata icon: ${ICON_LABELS[mode]}`, "info");
	}

	pi.on("session_start", (_event, ctx) => {
		install(ctx);
	});

	pi.registerCommand("pinata-icon", {
		description: "Choose a Piñata header icon",
		getArgumentCompletions(prefix: string) {
			return ICON_NAMES.filter((name) => name.startsWith(prefix)).map((value) => ({
				value,
				label: ICON_LABELS[value],
			}));
		},
		handler: async (args, ctx) => {
			const next = args.trim().toLowerCase();
			if (next) {
				if (!isIconName(next)) {
					ctx.ui.notify("Usage: /pinata-icon pinata|pie|present|pi|off", "error");
					return;
				}
				await choose(next, ctx);
				return;
			}

			if (ctx.mode !== "tui" || !ctx.hasUI) {
				ctx.ui.notify("Usage: /pinata-icon pinata|pie|present|pi|off", "info");
				return;
			}

			const choice = await ctx.ui.select(
				"Choose a Piñata icon",
				ICON_NAMES.map((name) => `${name} — ${ICON_LABELS[name]}`),
			);
			if (!choice) return;
			const selected = choice.split(" — ")[0];
			if (selected && isIconName(selected)) await choose(selected, ctx);
		},
	});
}
