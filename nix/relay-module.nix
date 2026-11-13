# A relay node as a NixOS service. Updates come with the system's: when the flake input that
# provides this module moves (by hand, or system.autoUpgrade with --update-input), the next switch
# restarts the relay on the new version, which replays its log (upgrading it first if its format
# is older, keeping a copy of the old file beside it).
self:
{ config, lib, pkgs, ... }:
let
  cfg = config.services.antisocial-relay;
in
{
  options.services.antisocial-relay = {
    enable = lib.mkEnableOption "an antisocial relay node";
    port = lib.mkOption { type = lib.types.port; default = 8788; };
    openFirewall = lib.mkOption { type = lib.types.bool; default = false; };
    package = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
    };
  };

  config = lib.mkIf cfg.enable {
    systemd.services.antisocial-relay = {
      description = "antisocial relay";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];
      serviceConfig = {
        ExecStart = "${cfg.package}/bin/antisocial-network relay --port ${toString cfg.port} --data /var/lib/antisocial-relay/relay.log";
        DynamicUser = true;
        StateDirectory = "antisocial-relay";
        Restart = "on-failure";
        NoNewPrivileges = true;
        ProtectSystem = "strict";
        ProtectHome = true;
      };
    };
    networking.firewall.allowedTCPPorts = lib.mkIf cfg.openFirewall [ cfg.port ];
  };
}
