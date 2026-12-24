{
  description = "antisocial-network prototype on the antisocial core";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
    # Neither repository is published yet, so both are local. A build on another machine (CI, a VPS
    # importing this flake) needs them published and these URLs pointed there.
    core = {
      url = "git+file:///home/me/git/exoplace/antisocial?ref=storage&rev=6d151de7a350f73b3b59950267a1480cce8af326";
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
        # Everything a node is, for one host platform; cross-compiled when it isn't this one.
        forHost = host: rec {
          # nixpkgs' bun runs itself after install to make shell completions, which a cross build can't.
          bun = if host.stdenv.buildPlatform.canExecute host.stdenv.hostPlatform then host.bun else host.bun.overrideAttrs (_: { postPhases = [ ]; });
          coreBuilt = import ./nix/core.nix { pkgs = host; buildPkgs = pkgs; src = core; };
          release = import ./nix/release.nix { inherit pkgs version self interact; core = coreBuilt; };
          server = host.stdenvNoCC.mkDerivation {
            pname = "antisocial-network";
            inherit version;
            src = release;
            nativeBuildInputs = [ pkgs.makeWrapper ];
            installPhase = ''
              mkdir -p $out/lib/antisocial-network $out/bin
              cp -r . $out/lib/antisocial-network
              makeWrapper ${bun}/bin/bun $out/bin/antisocial-network \
                --add-flags $out/lib/antisocial-network/server.js
            '';
          };
          image = host.dockerTools.buildLayeredImage {
            name = "antisocial-network";
            tag = "${version}-${host.go.GOARCH}";
            contents = [ server host.dockerTools.caCertificates ];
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
        };
        native = forHost pkgs;
        hosts = {
          x86_64-linux = pkgs.pkgsCross.gnu64;
          aarch64-linux = pkgs.pkgsCross.aarch64-multiplatform;
        };
        launcher = pkgs.stdenvNoCC.mkDerivation {
          pname = "antisocial-launcher";
          inherit version;
          src = native.release.src;
          nativeBuildInputs = [ pkgs.bun ];
          dontConfigure = true;
          dontStrip = true;
          buildPhase = ''
            export HOME=$TMPDIR
            bun build --compile src/launcher/cli.ts --outfile antisocial-launcher
          '';
          installPhase = "install -Dm755 antisocial-launcher $out/bin/antisocial-launcher";
        };
      in
      {
        devShells.default = pkgs.mkShell {
          # postgresql through rustfmt are for db/ and the server built on it.
          # dex and mailpit are the local OIDC provider and mail sink the account tests run against;
          # openssl makes the certificates the SMTP TLS tests use.
          buildInputs = [ pkgs.bun pkgs.chromium pkgs.minisign pkgs.dex-oidc pkgs.mailpit pkgs.openssl
            pkgs.postgresql_18 pkgs.sqlx-cli pkgs.cargo pkgs.rustc pkgs.clippy pkgs.rustfmt ];
          CHROMIUM_PATH = "${pkgs.chromium}/bin/chromium";
          # deps/ holds the core (with its backends built) and interact, from this flake's inputs.
          # The core is a link, made a GC root so it outlives the shell. Interact is copied: its
          # packages import CodeMirror and each other by bare name, which resolve from where a file
          # really is, so they must sit under this project's node_modules.
          shellHook = ''
            if [ -f flake.nix ] && [ -f package.json ]; then
              mkdir -p deps
              if [ "$(readlink deps/antisocial 2>/dev/null)" != "${native.coreBuilt}" ]; then
                rm -f deps/antisocial
                nix-store --add-root deps/antisocial --indirect --realise ${native.coreBuilt} >/dev/null 2>&1 \
                  || ln -sfn ${native.coreBuilt} deps/antisocial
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

        checks = pkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          module = import ./nix/module-test.nix { inherit pkgs self; };
        };

        packages = {
          default = native.server;
          inherit (native) release;
          core = native.coreBuilt;
          inherit launcher;
          oci = native.image;
        } // pkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux (pkgs.lib.concatMapAttrs (name: host: {
          "server-${name}" = (forHost host).server;
          "oci-${name}" = (forHost host).image;
          "native-${name}" = (forHost host).coreBuilt.native;
        }) (pkgs.lib.filterAttrs (name: _: name != system) hosts));
      });
}
