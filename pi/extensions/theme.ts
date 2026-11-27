/**
 * Theme selection.
 *
 * /theme [name] Select and apply a theme immediately.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

type ThemeInfo = { name: string; path?: string };

let availableThemeNames: string[] = [];

function themeNames(ctx: ExtensionContext): string[] {
  const themes = ctx.ui.getAllThemes() as ThemeInfo[] | undefined;
  return (themes ?? [])
    .map((theme) => theme?.name)
    .filter((name): name is string => typeof name === "string" && name.length > 0);
}

function currentThemeName(ctx: ExtensionContext): string | undefined {
  const name = ctx.ui.theme?.name;
  return typeof name === "string" ? name : undefined;
}

function applyTheme(ctx: ExtensionContext, name: string): boolean {
  const result = ctx.ui.setTheme(name);
  if (!result?.success) {
    ctx.ui.notify(`Could not apply theme "${name}": ${result?.error ?? "unknown error"}`, "error");
    return false;
  }
  return true;
}

function registerThemeCommand(pi: ExtensionAPI): void {
  pi.registerCommand("theme", {
    description: "Select and apply a Pi theme",
    getArgumentCompletions(prefix: string) {
      const matches = availableThemeNames
        .filter((name) => name.startsWith(prefix))
        .map((name) => ({
          value: name,
          label: name,
          description: `Apply ${name}`,
        }));
      return matches.length > 0 ? matches : null;
    },
    async handler(args: string, ctx: ExtensionContext) {
      if (!ctx.hasUI) {
        ctx.ui.notify("/theme requires an interactive UI", "error");
        return;
      }

      const names = themeNames(ctx);
      availableThemeNames = names;
      if (names.length === 0) {
        ctx.ui.notify("No themes found", "error");
        return;
      }

      const requested = args.trim();
      let selected = requested;
      if (!selected) {
        const current = currentThemeName(ctx);
        const choices = names.map((name) => `${name}${name === current ? " (current)" : ""}`);
        const choice = await ctx.ui.select("Select a theme", choices);
        if (!choice) return;
        selected = choice.replace(/ \(current\)$/, "");
      }

      if (!names.includes(selected)) {
        ctx.ui.notify(`Theme "${selected}" not found. Use /theme to choose an installed theme.`, "error");
        return;
      }

      if (!applyTheme(ctx, selected)) return;

      ctx.ui.notify(`Theme: ${selected}`, "success");
    },
  });
}

export default function (pi: ExtensionAPI) {
  pi.on("session_start", (_event, ctx) => {
    availableThemeNames = themeNames(ctx);
  });
  registerThemeCommand(pi);
}
