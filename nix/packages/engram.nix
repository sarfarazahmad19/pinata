{
  buildGoModule,
  fetchFromGitHub,
  git,
  lib,
}:

buildGoModule {
  pname = "engram";
  version = "1.16.1";

  src = fetchFromGitHub {
    owner = "Gentleman-Programming";
    repo = "engram";
    rev = "v1.16.1";
    hash = "sha256-q5X6W/6qkD0zisM1yo6MpU3PgbotRhygLsi/pc2ZeuE=";
  };

  vendorHash = "sha256-O+pC4x4DKNUWr7Sx9iZOjK6a64wrQA4/lnjvkNLBX64=";
  subPackages = [ "cmd/engram" ];
  nativeBuildInputs = [ git ];

  ldflags = [
    "-s"
    "-w"
  ];

  meta = {
    description = "Persistent memory and MCP server for coding agents";
    homepage = "https://github.com/Gentleman-Programming/engram";
    license = lib.licenses.mit;
    mainProgram = "engram";
  };
}
