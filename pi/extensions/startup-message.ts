import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

function showWelcome(ctx: ExtensionContext): void {
	const model = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "no model";
	ctx.ui.notify(
		`Piñata 🥧📦 — opinionated Pi with a Claude Code feel\n${model} · ${ctx.cwd}\n/help for commands`,
		"info",
	);
}

export default function (pi: ExtensionAPI) {
	pi.on("session_start", (event, ctx) => {
		if (event.reason === "startup" && ctx.mode === "tui" && ctx.hasUI) {
			showWelcome(ctx);
		}
	});
}
