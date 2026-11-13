{
  description = "antisocial-network prototype on the antisocial core";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
    # Neither repository is published yet, so both are local. A build on another machine (CI, a VPS
    # importing this flake) needs them published and these URLs pointed there.
    core = {
      url = "git+file:///home/me/git/exoplace/antisocial?ref=master";
      flake = false;
    };
    interact = {
      url = "git+file:///home/me/git/interact?ref=list-gaps";
      flake = false;
    };
  };

  outputs = { self, nixpkgs, flake-utils, core, interact, ... }:
    {
      nixosModules.relay = import ./nix/relay-module.nix self;
    }
    // flake-utils.lib.eachDefaultSystem (system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
        version = (builtins.fromJSON (builtins.readFile ./package.json)).version;
        coreBuilt = import ./nix/core.nix { inherit pkgs; src = core; };
        release = import ./nix/release.nix { inherit pkgs version self; core = coreBuilt; inherit interact; };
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
        image = tag: pkgs.dockerTools.buildLayeredImage {
          name = "antisocial-network";
          inherit tag;
          contents = [ server pkgs.dockerTools.caCertificates ];
          extraCommands = "mkdir -p data tmp && chmod 1777 tmp";
          config = {
            Entrypoint = [ "/bin/antisocial-network" ];
            Cmd = [ "relay" "--data" "/data/relay.log" ];
            ExposedPorts = { "8788/tcp" = { }; };
            Volumes = { "/data" = { }; };
            Labels = {
              "org.opencontainers.image.version" = version;
              # Podman auto-update compares the digest under the tag the container runs; a release
              # moves the channel tag (see README, Updates), so containers run by that tag.
              "io.containers.autoupdate" = "registry";
            };
          };
        };
      in
      {
        devShells.default = pkgs.mkShell {
          buildInputs = [ pkgs.bun pkgs.chromium pkgs.minisign ];
          CHROMIUM_PATH = "${pkgs.chromium}/bin/chromium";
          # deps/ holds the core (with its backends built) and interact, from this flake's inputs.
          # The core is a link, made a GC root so it outlives the shell. Interact is copied: its
          # packages import CodeMirror and each other by bare name, which resolve from where a file
          # really is, so they must sit under this project's node_modules.
          shellHook = ''
            if [ -f flake.nix ] && [ -f package.json ]; then
              mkdir -p deps
              if [ "$(readlink deps/antisocial 2>/dev/null)" != "${coreBuilt}" ]; then
                rm -f deps/antisocial
                nix-store --add-root deps/antisocial --indirect --realise ${coreBuilt} >/dev/null 2>&1 \
                  || ln -sfn ${coreBuilt} deps/antisocial
              fi
              if [ "$(cat deps/interact/.source 2>/dev/null)" != "${interact}" ]; then
                rm -rf deps/interact
                cp -r ${interact} deps/interact
                chmod -R u+w deps/interact
                echo ${interact} > deps/interact/.source
              fi
            fi
          '';
        };

        checks = pkgs.lib.optionalAttrs pkgs.stdenv.isLinux {
          module = import ./nix/module-test.nix { inherit pkgs self; };
        };

        packages = {
          default = server;
          inherit release;
          core = coreBuilt;
          oci = image version;
        };
      });
}
