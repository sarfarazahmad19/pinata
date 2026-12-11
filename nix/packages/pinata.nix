{
  lib,
  stdenvNoCC,
  replaceVarsWith,
  makeWrapper,
  ripgrep,
  bash,
  pi,
  pi-packages,
  pi-ui,
  pi-permissions,
  mnemopi,
  sessions,
  wrapper-src,
  config-dir,
  extensions-dir,
  peers-dir,
  themes-dir,
}:

let
  packagesDir = "${pi-packages}/lib/node_modules/pinata-extensions/node_modules";
  uiDir = "${pi-ui}/lib/node_modules/pi-claude-code-ui";
  wrapper = replaceVarsWith {
    src = wrapper-src;
    isExecutable = true;
    replacements = {
      BASH = "${bash}/bin/bash";
      PI_BIN = "${pi}/bin/pi";
      SESSIONS_BIN = "${sessions}/bin/pinata-sessions";
      PI_PACKAGES_DIR = packagesDir;
      PI_UI_DIR = uiDir;
      PI_PERMISSIONS_DIR = pi-permissions;
      PI_EXTENSIONS_DIR = extensions-dir;
      PEERS_DIR = peers-dir;
      PI_THEMES_DIR = themes-dir;
      PI_CONFIG_DIR = config-dir;
    };
  };
in
stdenvNoCC.mkDerivation {
  pname = "pinata";
  version = "1.0.0";

  dontUnpack = true;
  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall
    mkdir -p "$out/bin"
    makeWrapper ${wrapper} "$out/bin/pinata" \
      --prefix PATH : ${lib.makeBinPath [ ripgrep mnemopi ]}
    runHook postInstall
  '';

  meta = {
    description = "Piñata — reproducible, composable Pi environment";
    license = lib.licenses.mit;
    mainProgram = "pinata";
  };
}
