/**
 * Theme Preview Extension
 *
 * Browse, preview, and apply themes with live preview in the TUI.
 *
 * Usage: /theme-preview [name]
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.registerCommand("theme-preview", {
    description: "Preview and apply themes",

    handler: async (args: string, ctx: ExtensionContext) => {
      try {
        const themes = ctx.ui.getAllThemes();

        if (!themes || themes.length === 0) {
          ctx.ui.notify("No themes found", "error");
          return;
        }

        const themeNames = themes.map((t) => t.name);

        // Determine which theme to preview
        let selected: string | undefined;
        const trimmed = args.trim();

        if (trimmed) {
          selected = themeNames.find((n) => n === trimmed);
          if (!selected) {
            ctx.ui.notify(`Theme "${trimmed}" not found`, "error");
            return;
          }
        } else {
          selected = await ctx.ui.select("🎨 Select a theme:", themeNames);
          if (!selected) return;
        }

        // Apply it
        ctx.ui.notify(`🎨 Previewing: ${selected}`, "info");
        const result = ctx.ui.setTheme(selected);

        if (!result || !result.success) {
          ctx.ui.notify(`Failed: ${result?.error ?? "unknown error"}`, "error");
          return;
        }

        // Ask to keep
        const keep = await ctx.ui.confirm(`Theme: ${selected}`, "Keep it?");
        if (!keep) {
          ctx.ui.setTheme("dark");
          ctx.ui.notify("Reverted to dark", "info");
        } else {
          ctx.ui.notify(`✅ Theme saved: ${selected}`, "success");
        }
      } catch (err) {
        ctx.ui.notify(`Error: ${err}`, "error");
      }
    },
  });
}
