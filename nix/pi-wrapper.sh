#!@BASH@
set -euo pipefail

packages_dir="@PI_PACKAGES_DIR@"
ui_dir="@PI_UI_DIR@"
permissions_dir="@PI_PERMISSIONS_DIR@"
extensions_dir="@PI_EXTENSIONS_DIR@"
peers_dir="@PEERS_DIR@"
themes_dir="@PI_THEMES_DIR@"
config_dir="@PI_CONFIG_DIR@"

state_dir="${PINATA_STATE_DIR:-${PI_WDIR_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/pinata}}"
agent_dir="$state_dir/agent"
legacy_agent_dir="${PINATA_LEGACY_AGENT_DIR:-${PI_WDIR_LEGACY_AGENT_DIR:-$HOME/.pi/agent}}"

mkdir -p "$agent_dir"

if [[ -z "${PINATA_MNEMOPI_DIR:-}" ]]; then
  mnemopi_dir="$agent_dir/mnemopi"
  mkdir -p -m 700 "$mnemopi_dir"
  PINATA_MNEMOPI_DIR="$(cd "$mnemopi_dir" && pwd -P)"
fi
export PINATA_MNEMOPI_DIR

link_resource() {
  local source="$1"
  local target="$2"
  local current

  if [[ -L "$target" ]]; then
    current="$(readlink "$target")"
    if [[ "$current" != "$source" ]]; then
      ln -sfn "$source" "$target"
    fi
  elif [[ ! -e "$target" ]]; then
    ln -s "$source" "$target"
  fi
}

link_if_missing() {
  local source="$1"
  local target="$2"
  if [[ -e "$source" && ! -e "$target" ]]; then
    ln -sfn "$source" "$target"
  fi
}

render_template() {
  local source="$1"
  local target="$2"
  local tmp
  tmp="$(mktemp "$target.tmp.XXXXXX")"
  sed \
    -e "s|@PI_PACKAGES_DIR[@]|$packages_dir|g" \
    -e "s|@PI_UI_DIR[@]|$ui_dir|g" \
    -e "s|@PI_PERMISSIONS_DIR[@]|$permissions_dir|g" \
    -e "s|@PI_THEMES_DIR[@]|$themes_dir|g" \
    "$source" > "$tmp"
  chmod 600 "$tmp"
  mv -f "$tmp" "$target"
}

copy_config() {
  local source="$1"
  local target="$2"
  local tmp
  tmp="$(mktemp "$target.tmp.XXXXXX")"
  cat "$source" > "$tmp"
  chmod 600 "$tmp"
  mv -f "$tmp" "$target"
}

# Immutable resources are linked into the writable runtime directory. Refresh
# managed symlinks so package updates also reach existing Piñata state.
link_resource "$extensions_dir" "$agent_dir/extensions"
link_resource "$peers_dir" "$agent_dir/peers"
link_resource "$themes_dir" "$agent_dir/themes"

# Preserve existing credentials, sessions, and trust without copying secrets.
link_if_missing "$legacy_agent_dir/auth.json" "$agent_dir/auth.json"
link_if_missing "$legacy_agent_dir/sessions" "$agent_dir/sessions"
link_if_missing "$legacy_agent_dir/trust.json" "$agent_dir/trust.json"

render_template "$config_dir/settings.json.template" "$agent_dir/settings.json"
render_template "$config_dir/mcp.json.template" "$agent_dir/mcp.json"

copy_config "$config_dir/keybindings.json" "$agent_dir/keybindings.json"
copy_config "$config_dir/pi-session-title.json" "$agent_dir/pi-session-title.json"
copy_config "$config_dir/models.json" "$agent_dir/models.json"
copy_config "$config_dir/mcp-adapter.json" "$agent_dir/mcp-adapter.json"

export PI_CODING_AGENT_DIR="$agent_dir"
export PINATA_PEERS_DIR="$peers_dir"
export PINATA_PEERS_BROKER="$peers_dir/broker.mjs"
export PINATA_PEERS_DB="$agent_dir/peers.sqlite"
export PI_SKIP_VERSION_CHECK=1
export PI_TELEMETRY=0
export MNEMOPI_NO_EMBEDDINGS=1

exec "@PI_BIN@" "$@"
