{
  lib,
  stdenvNoCC,
  nodejs,
  makeWrapper,
  pi-core,
  sessions-src,
}:

stdenvNoCC.mkDerivation {
  pname = "pinata-sessions";
  version = "1.0.0";

  dontUnpack = true;
  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall
    mkdir -p "$out/bin" "$out/lib/sessions"
    cp ${sessions-src}/cli.ts ${sessions-src}/core.ts "$out/lib/sessions/"
    ln -s ${pi-core}/lib/node_modules/@earendil-works/pi-coding-agent-install/node_modules "$out/lib/node_modules"
    makeWrapper ${nodejs}/bin/node "$out/bin/pinata-sessions" \
      --add-flags "--experimental-strip-types" \
      --add-flags "$out/lib/sessions/cli.ts"
    runHook postInstall
  '';

  meta = {
    description = "Piñata sessions listing CLI (pinata sessions ls/last/open)";
    license = lib.licenses.mit;
    mainProgram = "pinata-sessions";
  };
}
