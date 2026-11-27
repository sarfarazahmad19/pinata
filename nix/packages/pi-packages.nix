{
  lib,
  buildNpmPackage,
  extensions-npm-src,
}:

buildNpmPackage {
  pname = "pinata-extensions";
  version = "1.0.0";

  src = extensions-npm-src;
  npmDepsHash = "sha256-5h2+/vgvdRtbEMxW8H85psuZDTTH/dPpVCwopreAPJo=";
  npmFlags = [ "--legacy-peer-deps" ];
  npmInstallFlags = [ "--omit=dev" ];
  dontNpmBuild = true;
  dontNpmPrune = true;

  meta = {
    description = "Pinned npm dependencies for Pi extensions";
    license = lib.licenses.mit;
  };
}
