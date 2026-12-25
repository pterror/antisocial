{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
    interact = {
      url = "github:pterror/interact/antisocial-2026-11";
      flake = false;
    };
  };

  outputs = { nixpkgs, flake-utils, interact, ... }:
    flake-utils.lib.eachDefaultSystem (system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
      in
      {
        devShells.default = pkgs.mkShell {
          # nats-server, dex, mailpit and openssl are for the server's tests.
          buildInputs = with pkgs; [
            bun postgresql_18 sqlx-cli cargo rustc clippy rustfmt
            nats-server dex-oidc mailpit openssl
          ] ++ lib.optional stdenv.hostPlatform.isLinux chromium;
          BROWSER_PATH = pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isLinux "${pkgs.chromium}/bin/chromium";
          # Copied and not linked: interact's packages import CodeMirror and each other by bare name, which
          # resolves from where a file really is, so they have to be under this project's node_modules.
          shellHook = ''
            if [ -f flake.nix ] && [ -f package.json ] && [ "$(cat deps/interact/.source 2>/dev/null)" != "${interact}" ]; then
              mkdir -p deps
              rm -rf deps/interact
              cp -r ${interact} deps/interact
              chmod -R u+w deps/interact
              echo ${interact} > deps/interact/.source
            fi
          '';
        };
      });
}
