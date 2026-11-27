# Piñata 🥧📦

**All your Pi goodies in one immutable crate.**

Piñata brings the Claude Code experience to Pi: the familiar visual language and interaction model, paired with comparable workflows for planning, permissions, tool use, memory, and session continuity. It delivers that experience as a polished, reproducible Nix package—without giving up Pi’s openness or extensibility.

No manual installs. No drifting extension versions. No machine-specific paths.

<p align="center">
  <img src="docs/images/pinata-demo.png" alt="Piñata running Pi with startup help, tool cards, and compact footer" width="1000">
</p>

## Why Piñata?

- **Ready to run** — Pi, extensions, theme, keybindings, and configuration are wired together.
- **Reproducible** — exact versions and locked dependencies produce the same environment everywhere.
- **Portable** — works on Linux and macOS, standalone or inside a larger Nix flake.
- **Local-first memory** — SQLite-backed persistent memory without a daemon or native database addon.
- **Your setup stays yours** — credentials, sessions, and memory remain in writable user state, outside the Nix store.

## Quick start

```bash
nix develop
nix run .
```

Check the bundled Pi version:

```bash
nix run . -- --version
```

Launch a specific package explicitly:

```bash
nix run .#pinata
```

## What’s inside

### A cleaner coding interface

- Claude-style dark theme with warm orange and neutral tones
- Grouped tool cards, syntax-highlighted output, and diff rendering
- Compact one-line footer with permission mode, location, model, context, and token usage
- Thinking and spinner privacy controls
- Custom keybindings, theme preview, and ping utilities

![Piñata compact footer](docs/images/pinata-footer.png)

![Piñata live thinking and tool progress](docs/images/pinata-thinking.png)

### Safer automation

- Shell AST-based guardrails for dangerous commands
- Permission modes for interactive approval, accepted edits, full auto, or bypass
- Protected sensitive paths and catastrophic-command blocking
- Shift+Tab permission-mode switching

### Planning and control

- Plan mode for read-only exploration before implementation
- Session status and lightweight diagnostics
- MCP adapter support for additional tool servers

### Local persistent memory

Piñata includes `pi-memoria`, a local SQLite memory layer with FTS5 search.

- Remembers durable facts, preferences, decisions, and project conventions
- Searches previous Pi sessions with file and line citations
- Supports capped hot-memory rules that apply from the first prompt
- Uses Node’s built-in SQLite support
- Requires no daemon, cloud service, embedding model, or native SQLite addon

### Flexible model access

- Bundled model/provider routing through `pi-free`
- OpenAI-compatible and local provider support
- MCP integration through `pi-mcp-adapter`

## Your data

Piñata keeps mutable state separate from the immutable package:

```text
${XDG_STATE_HOME:-$HOME/.local/state}/pinata/agent/
```

Choose another location when needed:

```bash
PINATA_STATE_DIR=/path/to/state nix run . --
```

On first launch, Piñata can link existing credentials, sessions, and trust data from `~/.pi/agent`. Credentials are never copied into the repository or Nix store, and memory persists across launches and updates.

## Use Piñata in your own flake

```nix
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

    pinata = {
      url = "github:YOUR_ORG/pinata";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = { nixpkgs, pinata, ... }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs {
        inherit system;
        overlays = [ pinata.overlays.default ];
      };
    in
    {
      devShells.${system}.default = pkgs.mkShell {
        packages = [ pkgs.pinata ];
      };
    };
}
```

The overlay provides `pkgs.pinata` plus individual package outputs. Direct access is also available:

```nix
pinata.packages.${system}.pinata
pinata.apps.${system}.default
```

## Requirements

- Nix with the `nix-command` and `flakes` experimental features enabled
- One of:
  - `x86_64-linux`
  - `aarch64-linux`
  - `aarch64-darwin`

Node, Pi, extensions, ripgrep, and runtime dependencies are supplied by the flake.

## Development

```bash
nix flake check
nix develop
```

The smoke test launches Pi with an isolated home and verifies package resolution, generated configuration, and extension loading.
