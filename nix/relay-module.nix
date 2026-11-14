# A relay node as a NixOS service. Updates come with the system's: when the flake input that
# provides this module moves (by hand, or system.autoUpgrade with --update-input), the next switch
# restarts the relay on the new version, which replays its log.
#
# TLS either way: set `domain` and nginx serves it with a certificate from ACME (the operator sets
# security.acme.acceptTerms and an email), or leave it null and put your own proxy in front.
self:
{ config, lib, pkgs, ... }:
let
  cfg = config.services.antisocial-relay;
in
{
  options.services.antisocial-relay = {
    enable = lib.mkEnableOption "an antisocial relay node";
    port = lib.mkOption { type = lib.types.port; default = 8788; };
    openFirewall = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Open the relay's own port. With `domain`, nginx's 80 and 443 are opened instead.";
    };
    package = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
    };
    domain = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      example = "relay.example.org";
      description = "Serve the relay at https://DOMAIN (and wss://DOMAIN) through nginx, with an ACME certificate.";
    };
    acmeEmail = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      description = "Sets security.acme.defaults.email when `domain` is set.";
    };
    memoryMax = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      example = "2G";
      description = ''
        systemd MemoryMax for the relay. Its ops are on disk; what it holds in memory grows with what
        it serves (DECISIONS-PROVISIONAL Round 17 has the measurements).
      '';
    };
    startTimeout = lib.mkOption {
      type = lib.types.str;
      default = "15min";
      description = "How long opening the data (and upgrading an older format) may take before systemd gives up on the start.";
    };
  };

  config = lib.mkIf cfg.enable {
    systemd.services.antisocial-relay = {
      description = "antisocial relay";
      wantedBy = [ "multi-user.target" ];
      wants = [ "network-online.target" ];
      after = [ "network-online.target" ];
      # systemd-notify, for readiness after the log is replayed.
      path = [ config.systemd.package ];
      serviceConfig = {
        Type = "notify";
        NotifyAccess = "all";
        TimeoutStartSec = cfg.startTimeout;
        ExecStart = "${cfg.package}/bin/antisocial-network relay --port ${toString cfg.port} --data /var/lib/antisocial-relay/relay.log";
        DynamicUser = true;
        StateDirectory = "antisocial-relay";
        Restart = "on-failure";
        # 78: the data is in a format this version can't open; restarting can't help.
        RestartPreventExitStatus = 78;
        NoNewPrivileges = true;
        ProtectSystem = "strict";
        ProtectHome = true;
      } // lib.optionalAttrs (cfg.memoryMax != null) { MemoryMax = cfg.memoryMax; };
    };

    services.nginx = lib.mkIf (cfg.domain != null) {
      enable = true;
      recommendedProxySettings = true;
      virtualHosts.${cfg.domain} = {
        enableACME = true;
        forceSSL = true;
        locations."/" = {
          proxyPass = "http://127.0.0.1:${toString cfg.port}";
          proxyWebsockets = true;
          extraConfig = "proxy_read_timeout 1h;";
        };
      };
    };
    security.acme.defaults.email = lib.mkIf (cfg.domain != null && cfg.acmeEmail != null) cfg.acmeEmail;

    networking.firewall.allowedTCPPorts =
      lib.optionals cfg.openFirewall [ cfg.port ]
      ++ lib.optionals (cfg.domain != null) [ 80 443 ];
  };
}
