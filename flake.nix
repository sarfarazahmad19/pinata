{
  description = "Piñata — reproducible and composable Pi coding environment";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

    pi-claude-code-ui = {
      url = "github:FammasMaz/pi-cc-tools/c3062946d10a36a090be4c9afbd574dd8090a285";
      flake = false;
    };

    pi-permissions = {
      url = "github:rHedBull/pi-permissions/9bb9563623132abfbec559296aae88ec40102491";
      flake = false;
    };

  };

  outputs =
    {
      self,
      nixpkgs,
      pi-claude-code-ui,
      pi-permissions,
      ...
    }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
      pkgsFor = system: import nixpkgs { inherit system; };
      piPermissionsSource = pi-permissions;

      mkPiPackages = pkgs: rec {
        pi-core = pkgs.callPackage ./nix/packages/pi.nix {
          pi-install-src = ./nix/npm/pi;
        };
        pi-extension-deps = pkgs.callPackage ./nix/packages/pi-packages.nix {
          extensions-npm-src = ./nix/npm/extensions;
        };
        pi-ui =
          let
            package = pkgs.callPackage ./nix/packages/pi-claude-code-ui.nix {
              pi-ui-src = pi-claude-code-ui;
              pi-ui-patches = [
                ./patches/pi-claude-code-ui-privacy-controls.patch
                ./patches/pi-claude-code-ui-lock-integrity.patch
                ./patches/pi-claude-code-ui-claude-parity.patch
              ];
            };
          in
          package;
        pi-permissions = pkgs.callPackage ./nix/packages/pi-permissions.nix {
          pi-permissions-src = piPermissionsSource;
          pi-permissions-patches = [
            ./patches/pi-permissions-shift-tab.patch
            ./patches/pi-permissions-agent-dir.patch
            ./patches/pi-permissions-status-arrows.patch
            ./patches/pi-permissions-safe-tmp.patch
            ./patches/pi-permissions-persist-mode.patch
          ];
        };
        mnemopi = pkgs.callPackage ./nix/packages/mnemopi.nix {
          bun = pkgs.bun;
          mnemopi-npm-src = ./nix/npm/mnemopi;
          bridge-src = ./nix/mnemopi-bridge.ts;
        };
        sessions = pkgs.callPackage ./nix/packages/sessions.nix {
          pi-core = pi-core;
          sessions-src = ./pi/extensions/sessions;
        };
        pinata = pkgs.callPackage ./nix/packages/pinata.nix {
          pi = pi-core;
          pi-packages = pi-extension-deps;
          pi-ui = pi-ui;
          pi-permissions = pi-permissions;
          mnemopi = mnemopi;
          sessions = sessions;
          wrapper-src = ./nix/pi-wrapper.sh;
          config-dir = ./pi;
          extensions-dir = ./pi/extensions;
          peers-dir = ./pi/peers;
          themes-dir = ./themes;
        };
      };
    in
    {
      packages = forAllSystems (
        system:
        let
          pkgs = pkgsFor system;
          piPackages = mkPiPackages pkgs;
        in
        piPackages
        // {
          default = piPackages.pinata;
          pi-wdir = piPackages.pinata;
        }
      );

      apps = forAllSystems (
        system:
        let
          app = {
            type = "app";
            program = "${self.packages.${system}.pinata}/bin/pinata";
            meta = {
              description = "Launch the reproducible Piñata environment";
              mainProgram = "pinata";
            };
          };
        in
        {
          default = app;
          pinata = app;
        }
      );

      overlays.default =
        final: prev:
        let
          piPackages = mkPiPackages final;
        in
        {
          pinata = piPackages.pinata;
          pinata-core = piPackages.pi-core;
          pinata-extension-deps = piPackages.pi-extension-deps;
          pinata-ui = piPackages.pi-ui;
          pinata-permissions = piPackages.pi-permissions;
          pi-wdir = piPackages.pinata;
          pi-wdir-core = piPackages.pi-core;
          pi-wdir-extension-deps = piPackages.pi-extension-deps;
          pi-wdir-ui = piPackages.pi-ui;
          pi-wdir-permissions = piPackages.pi-permissions;
        };

      devShells = forAllSystems (
        system:
        let
          pkgs = pkgsFor system;
        in
        {
          default = pkgs.mkShell {
            packages = [
              self.packages.${system}.pinata
              pkgs.nodejs_24
              pkgs.git
              pkgs.jq
              pkgs.go
            ];
          };
        }
      );

      checks = forAllSystems (
        system:
        let
          pkgs = pkgsFor system;
          piPackages = mkPiPackages pkgs;
        in
        {
          pinata = piPackages.pinata;
          pi-wdir = piPackages.pinata;

          theme-json = pkgs.runCommand "pinata-theme-json" { nativeBuildInputs = [ pkgs.jq ]; } ''
            jq empty ${./themes/claude-code-dark.json}
            jq empty ${./themes/tomorrow-night.json}
            touch "$out"
          '';

          claude-code-theme = pkgs.runCommand "pinata-claude-code-theme" { nativeBuildInputs = [ pkgs.jq ]; } ''
            jq -e '
              .vars.permission == "#B1B9F9" and
              .vars.monokaiText == "#F8F8F2" and
              .vars.monokaiComment == "#75715E" and
              .vars.monokaiKeyword == "#F92672" and
              .vars.monokaiFunction == "#A6E22E" and
              .vars.monokaiString == "#E6DB74" and
              .vars.monokaiNumber == "#BE84FF" and
              .vars.diffGreenBg == "#225C2B" and
              .vars.diffGreen == "#38A660" and
              .vars.diffRedBg == "#7A2936" and
              .vars.diffRed == "#B3596B" and
              .colors.mdCode == "permission" and
              .colors.customMessageLabel == "permission" and
              .colors.mdHeading == "text" and
              .colors.mdCodeBlock == "monokaiText" and
              .colors.mdListBullet == "text" and
              .colors.searchMatchBg == "selected" and
              .colors.syntaxComment == "monokaiComment" and
              .colors.syntaxKeyword == "monokaiKeyword" and
              .colors.syntaxFunction == "monokaiFunction" and
              .colors.syntaxVariable == "monokaiText" and
              .colors.syntaxString == "monokaiString" and
              .colors.syntaxNumber == "monokaiNumber" and
              .colors.syntaxType == "monokaiFunction" and
              .colors.syntaxOperator == "monokaiKeyword" and
              .colors.syntaxPunctuation == "monokaiText"
            ' ${./themes/claude-code-dark.json} > /dev/null
            touch "$out"
          '';

          tomorrow-night-theme = pkgs.runCommand "pinata-tomorrow-night-theme" { nativeBuildInputs = [ pkgs.jq ]; } ''
            jq -e '
              .name == "tomorrow-night" and
              .appearance == "dark" and
              .vars.background == "#1D1F21" and
              .vars.foreground == "#C5C8C6" and
              .vars.accent == "#7AA6DA" and
              .vars.success == "#B9CA4A" and
              .vars.error == "#D54E53" and
              .vars.warning == "#E7C547" and
              .vars.searchBg == "#FFFFFF" and
              .vars.searchFg == "#000000" and
              .colors.mdCode == "cyan" and
              .colors.mdHeading == "foregroundBright" and
              .colors.syntaxComment == "comment" and
              .colors.syntaxKeyword == "magenta" and
              .colors.syntaxFunction == "blue" and
              .colors.syntaxString == "green" and
              .colors.syntaxNumber == "yellow" and
              .colors.syntaxType == "normalCyan" and
              .colors.syntaxOperator == "red"
            ' ${./themes/tomorrow-night.json} > /dev/null
            touch "$out"
          '';

          portable-config = pkgs.runCommand "pinata-portable-config" { } ''
            if grep -R -n -E '/(home|datadrive)/user|@[A-Z_]+@.*(unresolved)' ${./pi}; then
              echo "Machine-specific path or unresolved template found" >&2
              exit 1
            fi
            touch "$out"
          '';

          startup-message = pkgs.runCommand "pinata-startup-message"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
              env.STARTUP_MESSAGE_EXTENSION = "${./pi/extensions/startup-message.ts}";
            }
            ''
              node --experimental-strip-types --test ${./checks/startup-message.test.mts}
              touch "$out"
            '';

          mnemopi-core = pkgs.runCommand "pinata-mnemopi-core"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
              env.MNEMOPI_CORE = "${./pi/extensions/mnemopi/core.ts}";
            }
            ''
              node --experimental-strip-types --test ${./checks/mnemopi-core.test.mts}
              touch "$out"
            '';

          theme = pkgs.runCommand "pinata-theme"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
              env.THEME_EXTENSION = "${./pi/extensions/theme.ts}";
            }
            ''
              node --experimental-strip-types --test ${./checks/theme.test.mts}
              touch "$out"
            '';

          sessions-core = pkgs.runCommand "pinata-sessions-core"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
              env.SESSIONS_CORE = "${./pi/extensions/sessions/core.ts}";
            }
            ''
              node --experimental-strip-types --test ${./checks/sessions-core.test.mts}
              touch "$out"
            '';

          sessions = pkgs.runCommand "pinata-sessions"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
            }
            ''
              mkdir -p "$TMPDIR/test"
              cp ${./pi/extensions/sessions.ts} "$TMPDIR/test/sessions.ts"
              cp -r ${./pi/extensions/sessions} "$TMPDIR/test/sessions"
              test -f "$TMPDIR/test/sessions/core.ts"
              test -f "$TMPDIR/test/sessions/cli.ts"
              ln -s ${piPackages.pi-core}/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules "$TMPDIR/test/node_modules"
              SESSIONS_EXTENSION="$TMPDIR/test/sessions.ts" \
                node --experimental-strip-types --test ${./checks/sessions.test.mts}
              touch "$out"
            '';

          peer-messaging = pkgs.runCommand "pinata-peer-messaging"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
            }
            ''
              mkdir -p "$TMPDIR/test"
              cp ${./pi/extensions/peer-messaging.ts} "$TMPDIR/test/peer-messaging.ts"
              ln -s ${piPackages.pi-core}/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules "$TMPDIR/test/node_modules"
              PEER_EXTENSION="$TMPDIR/test/peer-messaging.ts" \
                PINATA_PEERS_BROKER=${./pi/peers/broker.mjs} \
                node --experimental-strip-types --test ${./checks/peer-messaging.test.mts}
              touch "$out"
            '';

          peer-broker = pkgs.runCommand "pinata-peer-broker"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
              env.PINATA_PEERS_BROKER = "${./pi/peers/broker.mjs}";
            }
            ''
              node --experimental-strip-types --test ${./checks/peer-broker.test.mts}
              touch "$out"
            '';

          composer-border = pkgs.runCommand "pinata-composer-border"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
            }
            ''
              mkdir -p "$TMPDIR/test"
              cp ${./pi/extensions/composer-border.ts} "$TMPDIR/test/composer-border.ts"
              cp ${./checks/composer-border.test.mts} "$TMPDIR/test/composer-border.test.mts"
              ln -s ${piPackages.pi-core}/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules "$TMPDIR/test/node_modules"
              COMPOSER_BORDER_EXTENSION="$TMPDIR/test/composer-border.ts" \
                node --experimental-strip-types --test "$TMPDIR/test/composer-border.test.mts"
              touch "$out"
            '';

          memory-protocol = pkgs.runCommand "pinata-memory-protocol"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
            }
            ''
              mkdir -p "$TMPDIR/test"
              cp ${./pi/extensions/memory-protocol.ts} "$TMPDIR/test/memory-protocol.ts"
              cp ${./checks/memory-protocol.test.mts} "$TMPDIR/test/memory-protocol.test.mts"
              ln -s ${piPackages.pi-core}/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules "$TMPDIR/test/node_modules"
              MEMORY_PROTOCOL_EXTENSION="$TMPDIR/test/memory-protocol.ts" \
                node --experimental-strip-types --test "$TMPDIR/test/memory-protocol.test.mts"
              touch "$out"
            '';

          compact-footer = pkgs.runCommand "pinata-compact-footer"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
              env.COMPACT_FOOTER_EXTENSION = "${./pi/extensions/compact-footer.ts}";
            }
            ''
              mkdir -p "$TMPDIR/test"
              cp ${./pi/extensions/compact-footer.ts} "$TMPDIR/test/compact-footer.ts"
              cp ${./checks/compact-footer.test.mts} "$TMPDIR/test/compact-footer.test.mts"
              ln -s ${piPackages.pi-core}/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules "$TMPDIR/test/node_modules"
              COMPACT_FOOTER_EXTENSION="$TMPDIR/test/compact-footer.ts" \
                node --experimental-strip-types --test "$TMPDIR/test/compact-footer.test.mts"
              touch "$out"
            '';

          session-title = pkgs.runCommand "pinata-session-title"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
              env = {
                PI_CORE_NODE_MODULES = "${piPackages.pi-core}/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules";
                SESSION_TITLE_PACKAGE = "${piPackages.pi-extension-deps}/lib/node_modules/pinata-extensions/node_modules/@oipsanthony/pi-session-title";
              };
            }
            ''
              node --experimental-strip-types --test ${./checks/session-title.test.mts}
              touch "$out"
            '';

          persist-model-default = pkgs.runCommand "pinata-persist-model-default"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
            }
            ''
              mkdir -p "$TMPDIR/test"
              cp ${./pi/extensions/persist-model-default.ts} "$TMPDIR/test/persist-model-default.ts"
              ln -s ${piPackages.pi-core}/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules "$TMPDIR/test/node_modules"
              MODEL_DEFAULT_EXTENSION="$TMPDIR/test/persist-model-default.ts" \
                node --experimental-strip-types --test ${./checks/persist-model-default.test.mts}
              touch "$out"
            '';

          safe-tmp-delete = pkgs.runCommand "pinata-safe-tmp-delete"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
              env.GUARDRAILS_CONFIG = "${./pi/extensions/guardrails.json}";
            }
            ''
              node --experimental-strip-types --test ${./checks/safe-tmp-delete.test.mts}
              touch "$out"
            '';

          permissions-tmp = pkgs.runCommand "pinata-permissions-tmp"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
              env.PERMISSIONS_EXTENSION = "${piPackages.pi-permissions}/extensions/index.ts";
            }
            ''
              node --experimental-strip-types --test ${./checks/permissions-tmp.test.mts}
              touch "$out"
            '';

          permissions-persist = pkgs.runCommand "pinata-permissions-persist"
            {
              nativeBuildInputs = [ pkgs.nodejs_24 ];
              env.PERMISSIONS_EXTENSION = "${piPackages.pi-permissions}/extensions/index.ts";
            }
            ''
              node --experimental-strip-types --test ${./checks/permissions-persist.test.mts}
              touch "$out"
            '';

          smoke =
            let
              pi = piPackages.pinata;
            in
            pkgs.runCommand "pinata-smoke"
              {
                nativeBuildInputs = [ pkgs.jq ];
                env = {
                  HOME = "$TMPDIR/home";
                  PI_WDIR_STATE_DIR = "$TMPDIR/state";
                  PI_WDIR_LEGACY_AGENT_DIR = "$TMPDIR/legacy";
                  PI_OFFLINE = "1";
                };
              }
              ''
                mkdir -p "$HOME"
                test ! -e ${pi}/bin/pi
                ${pi}/bin/pinata --version | grep -F '1.9.0'
                test ! -L "$PI_WDIR_STATE_DIR/agent/sessions"
                test ! -L "$PI_WDIR_STATE_DIR/agent/auth.json"
                test ! -L "$PI_WDIR_STATE_DIR/agent/trust.json"
                mkdir -p "$PI_WDIR_LEGACY_AGENT_DIR/sessions"
                ln -s "$TMPDIR/missing-sessions" "$PI_WDIR_STATE_DIR/agent/sessions"
                ${pi}/bin/pinata --version > /dev/null
                test "$(readlink "$PI_WDIR_STATE_DIR/agent/sessions")" = "$PI_WDIR_LEGACY_AGENT_DIR/sessions"
                ${pi}/bin/pinata list > "$TMPDIR/pi-list.txt"
                cat "$TMPDIR/pi-list.txt"
                grep -F '@tsubus/pi-superpowers' "$TMPDIR/pi-list.txt" > /dev/null
                ${pi}/bin/pinata --help > "$TMPDIR/pi-help.txt"
                grep -F -- '--permission-mode' "$TMPDIR/pi-help.txt" > /dev/null
                ${pi}/bin/pinata -p --no-session "/memory stats" > /dev/null
                ${pi}/bin/pinata -p --no-session "/mnemopi" > /dev/null
                ${pi}/bin/pinata -p --no-session "/session-title status" > /dev/null
                ${pi}/bin/pinata sessions --help > "$TMPDIR/pinata-sessions-help.txt"
                grep -F 'pinata sessions ls' "$TMPDIR/pinata-sessions-help.txt" > /dev/null
                ${pi}/bin/pinata sessions ls --json > "$TMPDIR/pinata-sessions.json"
                grep -F '"count": 0' "$TMPDIR/pinata-sessions.json" > /dev/null
                ${pi}/bin/pinata -p --no-session "/sessions last" > /dev/null || true
                rm -rf "$PI_WDIR_STATE_DIR/agent/extensions"
                ln -s "$TMPDIR/old-extensions" "$PI_WDIR_STATE_DIR/agent/extensions"
                ${pi}/bin/pinata --version > /dev/null
                test -d "$PI_WDIR_STATE_DIR/agent/extensions"
                test ! -L "$PI_WDIR_STATE_DIR/agent/extensions"
                test -f "$PI_WDIR_STATE_DIR/agent/extensions/startup-message.ts"
                test -L "$PI_WDIR_STATE_DIR/agent/extensions/startup-message.ts"
                test -f "$PI_WDIR_STATE_DIR/agent/extensions/mnemopi.ts"
                test -f "$PI_WDIR_STATE_DIR/agent/extensions/mnemopi/core.ts"
                test -f "$PI_WDIR_STATE_DIR/agent/extensions/peer-messaging.ts"
                test -f "$PI_WDIR_STATE_DIR/agent/peers/broker.mjs"
                test -f "$PI_WDIR_STATE_DIR/agent/extensions/guardrails.json"
                test ! -L "$PI_WDIR_STATE_DIR/agent/extensions/guardrails.json"
                test -w "$PI_WDIR_STATE_DIR/agent/extensions/guardrails.json"
                test -f "$PI_WDIR_STATE_DIR/agent/extensions/permissions.json"
                test ! -L "$PI_WDIR_STATE_DIR/agent/extensions/permissions.json"
                test -w "$PI_WDIR_STATE_DIR/agent/extensions/permissions.json"
                jq -e '.mode == "bypassPermissions"' "$PI_WDIR_STATE_DIR/agent/extensions/permissions.json" > /dev/null
                jq -e '.theme == "tomorrow-night"' "$PI_WDIR_STATE_DIR/agent/settings.json" > /dev/null
                jq -e '.pinataFooter.sessionTitlePosition == "left"' "$PI_WDIR_STATE_DIR/agent/settings.json" > /dev/null
                jq -e '.packages | any(endswith("/pi-session-title"))' "$PI_WDIR_STATE_DIR/agent/settings.json" > /dev/null
                jq -e '.maxTokens >= 512 and .thinkingLevel == "minimal"' "$PI_WDIR_STATE_DIR/agent/pi-session-title.json" > /dev/null
                jq -e '.pinataMnemopi.enabled == true and .pinataMnemopi.scope == "project" and .pinataMnemopi.extract == true' "$PI_WDIR_STATE_DIR/agent/settings.json" > /dev/null
                # Model picks live in a writable extension config; settings.json stays
                # template-owned on every launch.
                test -L "$PI_WDIR_STATE_DIR/agent/extensions/persist-model-default.ts"
                test -f "$PI_WDIR_STATE_DIR/agent/extensions/model-default.json"
                test ! -L "$PI_WDIR_STATE_DIR/agent/extensions/model-default.json"
                test -w "$PI_WDIR_STATE_DIR/agent/extensions/model-default.json"
                jq -e '.enabled == true and .provider == null and .model == null' "$PI_WDIR_STATE_DIR/agent/extensions/model-default.json" > /dev/null
                jq -e '.defaultProvider == "opencode-free" and .defaultModel == "big-pickle"' "$PI_WDIR_STATE_DIR/agent/settings.json" > /dev/null
                jq -e '.mcpServers | length == 0' \
                  "$PI_WDIR_STATE_DIR/agent/mcp.json" > /dev/null
                export PINATA_MNEMOPI_DIR="$TMPDIR/mnemopi"
                printf '%s' '{"command":"remember","cwd":"/work/project","content":"Piñata uses Mnemopi","extract":false}' | ${piPackages.mnemopi}/bin/pinata-mnemopi > "$TMPDIR/remember.json"
                jq -e '.ok == true and (.id | length > 0)' "$TMPDIR/remember.json" > /dev/null
                printf '%s' '{"command":"recall","cwd":"/work/project","query":"Mnemopi","limit":3}' | ${piPackages.mnemopi}/bin/pinata-mnemopi > "$TMPDIR/recall.json"
                jq -e '.ok == true and (.results | length > 0)' "$TMPDIR/recall.json" > /dev/null
                memory_id=$(jq -r '.id' "$TMPDIR/remember.json")
                printf '%s' "{\"command\":\"get\",\"cwd\":\"/work/project\",\"id\":\"$memory_id\"}" | ${piPackages.mnemopi}/bin/pinata-mnemopi > "$TMPDIR/get.json"
                jq -e '.ok == true and (.memory.content == "Piñata uses Mnemopi")' "$TMPDIR/get.json" > /dev/null
                printf '%s' '{"command":"remember","cwd":"/work/project","content":"Global preference","scope":"global","extract":false}' | ${piPackages.mnemopi}/bin/pinata-mnemopi > "$TMPDIR/global.json"
                printf '%s' '{"command":"recall","cwd":"/work/project","query":"preference","scope":"tagged","limit":8}' | ${piPackages.mnemopi}/bin/pinata-mnemopi > "$TMPDIR/tagged.json"
                jq -e '.ok == true and (.results | length == 1)' "$TMPDIR/tagged.json" > /dev/null
                printf '%s' '{"command":"clear","cwd":"/work/project","clearTarget":"project"}' | ${piPackages.mnemopi}/bin/pinata-mnemopi > "$TMPDIR/clear.json"
                jq -e '.ok == true and .target == "project" and (.banks | length == 1)' "$TMPDIR/clear.json" > /dev/null
                printf '%s' '{"command":"recall","cwd":"/work/project","query":"preference","scope":"tagged","limit":8}' | ${piPackages.mnemopi}/bin/pinata-mnemopi > "$TMPDIR/tagged-after.json"
                jq -e '.ok == true and (.results | length == 1)' "$TMPDIR/tagged-after.json" > /dev/null
                printf '%s' '{"command":"diagnose","cwd":"/work/project"}' | ${piPackages.mnemopi}/bin/pinata-mnemopi > "$TMPDIR/diagnose.json"
                jq -e '.ok == true and (.stats.database | contains("mnemopi.db"))' "$TMPDIR/diagnose.json" > /dev/null
                jq -e '.packages | any(endswith("/@tsubus/pi-superpowers"))' \
                  "$PI_WDIR_STATE_DIR/agent/settings.json" > /dev/null
                printf '%s\n' '{"id":"1","type":"get_commands"}' \
                  | ${pi}/bin/pinata --mode rpc --no-session > "$TMPDIR/commands.jsonl"
                jq -s -e '[.[] | .data?.commands? // empty | .[] | .name] | index("skill:using-superpowers") != null' \
                  "$TMPDIR/commands.jsonl" > /dev/null
                jq -s -e '[.[] | .data?.commands? // empty | .[] | select(.name | startswith("skill:"))] | length >= 15' \
                  "$TMPDIR/commands.jsonl" > /dev/null
                touch "$out"
              '';
        }
      );
    };
}
