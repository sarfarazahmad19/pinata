{
  lib,
  stdenvNoCC,
  pi-permissions-src,
  pi-permissions-patch,
}:

stdenvNoCC.mkDerivation {
  pname = "pi-permissions";
  version = "1.1.0";

  src = pi-permissions-src;
  patches = [ pi-permissions-patch ];
  dontBuild = true;

  installPhase = ''
    runHook preInstall
    mkdir -p "$out"
    cp -r . "$out/"
    runHook postInstall
  '';

  meta = {
    description = "Permission modes for Pi with local Shift+Tab support";
    homepage = "https://github.com/rHedBull/pi-permissions";
    license = lib.licenses.mit;
  };
}
