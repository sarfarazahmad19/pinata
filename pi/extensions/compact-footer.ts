/**
 * Compact one-line footer for Pi.
 *
 * Keeps the useful status information without Pi's default three-row footer:
 * git branch, session name, extension statuses (except MCP), model, context
 * usage, and token totals. Working directory, thinking level, and reasoning text
 * are intentionally omitted.
 */

import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { rgbColor, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

type UsageLike = {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: { total: number };
};

type Totals = {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	cost: number;
};

function emptyTotals(): Totals {
	return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
}

function addUsage(totals: Totals, usage: UsageLike): void {
	totals.input += usage.input;
	totals.output += usage.output;
	totals.cacheRead += usage.cacheRead;
	totals.cacheWrite += usage.cacheWrite;
	totals.cost += usage.cost.total;
}

function formatTokens(count: number): string {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1_000_000) return `${Math.round(count / 1000)}k`;
	if (count < 10_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
	return `${Math.round(count / 1_000_000)}M`;
}

function sanitize(text: string): string {
	return text.replace(/[\r\n\t]+/g, " ").replace(/ +/g, " ").trim();
}

function joinLeftAndRight(left: string, right: string, width: number): string {
	const gap = " · ";
	const rightWidth = visibleWidth(right);

	if (rightWidth >= width) return truncateToWidth(right, width, "…");

	const availableForLeft = width - rightWidth - visibleWidth(gap);
	if (availableForLeft <= 0) return right;

	const fittedLeft = truncateToWidth(left, availableForLeft, "…");
	if (!fittedLeft) return right;

	const padding = " ".repeat(
		Math.max(0, width - visibleWidth(fittedLeft) - visibleWidth(gap) - rightWidth),
	);
	return fittedLeft + gap + padding + right;
}

export default function (pi: ExtensionAPI) {
	let enabled = true;

	const install = (ctx: ExtensionContext) => {
		let cachedKey: string | undefined;
		let cachedTotals: Totals = emptyTotals();
		let cachedContext: ReturnType<ExtensionContext["getContextUsage"]> = undefined;

		const getStats = () => {
			const sm = ctx.sessionManager;
			const model = ctx.model;
			const key = [
				sm.getSessionId(),
				sm.getLeafId(),
				sm.getEntryCount(),
				model?.id ?? "",
				model?.contextWindow ?? "",
			].join(":");

			if (cachedKey === key) return { totals: cachedTotals, context: cachedContext };

			const totals = emptyTotals();
			for (const entry of sm.getEntries()) {
				if (entry.type === "usage") {
					addUsage(totals, entry.usage);
				} else if (entry.type === "message" && entry.message.role === "assistant") {
					addUsage(totals, (entry.message as AssistantMessage).usage);
				} else if (entry.type === "message" && entry.message.role === "toolResult" && entry.message.usage) {
					addUsage(totals, entry.message.usage);
				} else if ((entry.type === "branch_summary" || entry.type === "compaction") && entry.usage) {
					addUsage(totals, entry.usage);
				}
			}

			cachedKey = key;
			cachedTotals = totals;
			cachedContext = ctx.getContextUsage();
			return { totals, context: cachedContext };
		};

		ctx.ui.setFooter((tui, theme, footerData) => {
			const unsubscribe = footerData.onBranchChange(() => tui.requestRender());

			return {
				dispose: unsubscribe,
				invalidate() {},
				render(width: number): string[] {
					const { totals, context } = getStats();
					const sm = ctx.sessionManager;
					const branch = footerData.getGitBranch();
					const sessionName = sanitize(sm.getSessionName() ?? "");

					const locationParts: string[] = [];
					if (branch) locationParts.push(`(${sanitize(branch)})`);
					if (sessionName) locationParts.push(sessionName);
					const location = locationParts.join(" • ");

					const statuses = Array.from(footerData.getExtensionStatuses().entries())
						.filter(([key]) => key !== "mcp")
						.sort(([a], [b]) => a.localeCompare(b))
						.map(([key, text]) => {
							const value = sanitize(text);
							if (!value) return "";
							if (key === "permissions") {
								if (value.includes("Bypass Permissions")) return theme.fg("error", value);
								if (value.includes("Full Auto")) return theme.fg("warning", value);
								if (value.includes("Accept Edits")) return theme.style(value, { fg: rgbColor(71, 130, 200) });
								return theme.fg("muted", value);
							}
							return theme.fg("muted", value);
						})
						.filter(Boolean);

					const leftSeparator = theme.fg("dim", " • ");
					const leftParts = [...statuses];
					if (location) leftParts.push(theme.fg("muted", location));
					const left = leftParts.join(leftSeparator);
					const modelName = ctx.model?.id || "no-model";
					const percent = context?.percent ?? null;
					const percentText = percent === null ? "?" : `${percent.toFixed(percent >= 10 ? 0 : 1)}%`;
					const contextText = `ctx ${percentText}`;
					const contextColor = percent !== null && percent > 90
						? "error"
						: percent !== null && percent > 70
							? "warning"
							: "dim";
					const separator = theme.fg("dim", " · ");
					const rightCore = `${theme.fg("muted", modelName)}${separator}${theme.fg(contextColor, contextText)}`;

					const tokenParts: string[] = [];
					if (totals.input) tokenParts.push(`↑${formatTokens(totals.input)}`);
					if (totals.output) tokenParts.push(`↓${formatTokens(totals.output)}`);
					const usageSuffix = tokenParts.length > 0
						? `${separator}${theme.fg("dim", tokenParts.join(" "))}`
						: "";
					const rightWithUsage = rightCore + usageSuffix;

					if (visibleWidth(left) + visibleWidth(separator) + visibleWidth(rightWithUsage) <= width) {
						return [joinLeftAndRight(left, rightWithUsage, width)];
					}

					if (visibleWidth(left) + visibleWidth(separator) + visibleWidth(rightCore) <= width) {
						return [joinLeftAndRight(left, rightCore, width)];
					}

					// On very narrow terminals, preserve context usage before the model name.
					if (visibleWidth(rightCore) > width) {
						const compactRight = `${theme.fg(contextColor, contextText)}${separator}${theme.fg("muted", modelName)}`;
						return [truncateToWidth(compactRight, width, "…")];
					}

					return [joinLeftAndRight(left, rightCore, width)];
				},
			};
		});
	};

	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode === "tui" && enabled) install(ctx);
	});

	pi.registerCommand("compact-footer", {
		description: "Toggle the compact one-line footer",
		handler: async (_args, ctx) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("compact-footer requires interactive mode", "error");
				return;
			}

			enabled = !enabled;
			if (enabled) {
				install(ctx);
				ctx.ui.notify("Compact footer enabled", "info");
			} else {
				ctx.ui.setFooter(undefined);
				ctx.ui.notify("Default footer restored", "info");
			}
		},
	});
}
