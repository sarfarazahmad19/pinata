/**
 * Theme selection and preview.
 *
 * /theme [name]         Select and apply a theme immediately.
 * /theme-preview [name] Preview a theme, then keep it or restore the previous one.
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

function registerThemeCommand(pi: ExtensionAPI, command: "theme" | "theme-preview", preview: boolean): void {
  pi.registerCommand(command, {
    description: preview ? "Preview a theme and choose whether to keep it" : "Select and apply a Pi theme",
    getArgumentCompletions(prefix: string) {
      return availableThemeNames
        .filter((name) => name.startsWith(prefix))
        .map((name) => ({
          value: name,
          label: name,
          description: preview ? `Preview ${name}` : `Apply ${name}`,
        }));
    },
    async handler(args: string, ctx: ExtensionContext) {
      if (!ctx.hasUI) {
        ctx.ui.notify(`/${command} requires an interactive UI`, "error");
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
        ctx.ui.notify(`Theme "${selected}" not found. Available: ${names.join(", ")}`, "error");
        return;
      }

      const previous = currentThemeName(ctx);
      if (!applyTheme(ctx, selected)) return;

      if (!preview) {
        ctx.ui.notify(`Theme: ${selected}`, "success");
        return;
      }

      ctx.ui.notify(`Previewing: ${selected}`, "info");
      const keep = await ctx.ui.confirm(`Theme: ${selected}`, "Keep it?");
      if (keep) {
        ctx.ui.notify(`Theme saved: ${selected}`, "success");
        return;
      }

      if (previous && previous !== selected) applyTheme(ctx, previous);
      ctx.ui.notify(previous ? `Reverted to ${previous}` : "Theme preview closed", "info");
    },
  });
}

export default function (pi: ExtensionAPI) {
  pi.on("session_start", (_event, ctx) => {
    availableThemeNames = themeNames(ctx);
  });
  registerThemeCommand(pi, "theme", false);
  registerThemeCommand(pi, "theme-preview", true);
}
