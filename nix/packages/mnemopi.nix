{
  lib,
  stdenvNoCC,
  buildNpmPackage,
  bun,
  makeWrapper,
  mnemopi-npm-src,
  bridge-src,
}:

let
  package = buildNpmPackage {
    pname = "pinata-mnemopi";
    version = "19.2.1";

    src = mnemopi-npm-src;
    npmDepsHash = "sha256-jBJxflePFaeSVgFql3x+gWp1j43ysA6BgSdozncJm1g=";
    npmFlags = [ "--legacy-peer-deps" ];
    dontNpmBuild = true;
    dontNpmPrune = true;

    meta = {
      description = "Pinned Mnemopi memory engine for Piñata";
      license = lib.licenses.mit;
    };
  };
in
stdenvNoCC.mkDerivation {
  pname = "pinata-mnemopi";
  version = "19.2.1";

  dontUnpack = true;
  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall
    mkdir -p "$out/bin" "$out/lib"
    cp ${bridge-src} "$out/lib/mnemopi-bridge.ts"
    ln -s ${package}/lib/node_modules/pinata-mnemopi/node_modules "$out/lib/node_modules"
    makeWrapper ${bun}/bin/bun "$out/bin/pinata-mnemopi" \
      --add-flags "$out/lib/mnemopi-bridge.ts"
    runHook postInstall
  '';

  meta = {
    description = "Bun sidecar bridge for Mnemopi memory";
    license = lib.licenses.mit;
    mainProgram = "pinata-mnemopi";
  };
}
