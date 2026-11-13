{
  description = "antisocial-network prototype on the antisocial core";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = { self, nixpkgs, flake-utils, ... }:
    {
      # A NixOS module for a relay node: `services.antisocial-relay.enable = true;`.
      nixosModules.relay = import ./nix/relay-module.nix self;
    }
    // flake-utils.lib.eachDefaultSystem (system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
        version = (builtins.fromJSON (builtins.readFile ./package.json)).version;
        # The release directory from `bun run package`. It is untracked, so build with a path
        # flake reference that sees it: `nix build path:.#default`.
        release = ./dist/antisocial-network;
        server = pkgs.stdenvNoCC.mkDerivation {
          pname = "antisocial-network";
          inherit version;
          src = release;
          nativeBuildInputs = [ pkgs.makeWrapper ];
          installPhase = ''
            mkdir -p $out/lib/antisocial-network $out/bin
            cp -r . $out/lib/antisocial-network
            makeWrapper ${pkgs.bun}/bin/bun $out/bin/antisocial-network \
              --add-flags $out/lib/antisocial-network/server.js
          '';
        };
      in
      {
        devShells.default = pkgs.mkShell {
          buildInputs = [ pkgs.bun pkgs.chromium ];
          CHROMIUM_PATH = "${pkgs.chromium}/bin/chromium";
        };

        packages = {
          default = server;
          oci = pkgs.dockerTools.buildLayeredImage {
            name = "antisocial-network";
            tag = version;
            contents = [ server pkgs.dockerTools.caCertificates ];
            extraCommands = "mkdir -p data tmp && chmod 1777 tmp";
            config = {
              Entrypoint = [ "/bin/antisocial-network" ];
              Cmd = [ "relay" "--data" "/data/relay.log" ];
              ExposedPorts = { "8788/tcp" = { }; };
              Volumes = { "/data" = { }; };
              Labels = {
                "org.opencontainers.image.version" = version;
                # podman auto-update pulls a newer image under the same tag and restarts the container.
                "io.containers.autoupdate" = "registry";
              };
            };
          };
        };
      });
}
