# The NixOS module in VMs: a relay alone that becomes active only once it says it's ready; the same
# behind nginx at a domain; and one whose memory limit is too small for its log, which must refuse
# to start and not be restarted. No ACME server runs in the test, so nginx serves the self-signed
# certificate the ACME module makes before its first issuance; issuance itself isn't tested.
{ pkgs, self }:
pkgs.testers.runNixOSTest {
  name = "antisocial-relay";
  nodes = {
    plain = {
      imports = [ self.nixosModules.relay ];
      services.antisocial-relay = { enable = true; openFirewall = true; memoryMax = "1G"; };
    };
    tls = {
      imports = [ self.nixosModules.relay ];
      services.antisocial-relay = { enable = true; domain = "relay.test"; acmeEmail = "ops@relay.test"; };
      security.acme.acceptTerms = true;
      networking.hosts."127.0.0.1" = [ "relay.test" ];
    };
    small = {
      imports = [ self.nixosModules.relay ];
      services.antisocial-relay = { enable = true; memoryMax = "300M"; };
    };
  };
  testScript = ''
    start_all()

    plain.wait_for_unit("antisocial-relay.service")
    plain.succeed("systemctl show -p Type --value antisocial-relay | grep -x notify")
    plain.succeed("curl -sf http://127.0.0.1:8788/healthz")
    plain.succeed("curl -sf http://127.0.0.1:8788/version | grep '\"writes\"'")
    plain.succeed("systemctl show -p MemoryMax --value antisocial-relay | grep -x 1073741824")

    tls.wait_for_unit("antisocial-relay.service")
    tls.wait_for_unit("nginx.service")
    tls.wait_until_succeeds("curl -skf https://relay.test/healthz")
    tls.succeed("curl -s -o /dev/null -w '%{http_code}' http://relay.test/healthz | grep -x 301")

    # A log too big for 300M: the relay refuses with exit 78, and systemd doesn't restart it.
    small.wait_for_unit("antisocial-relay.service")
    small.succeed("systemctl stop antisocial-relay")
    small.succeed("truncate -s 10G /var/lib/private/antisocial-relay/relay.log")
    small.fail("systemctl start antisocial-relay")
    small.succeed("journalctl -u antisocial-relay | grep 'not starting: the log'")
    small.succeed("systemctl show -p ExecMainStatus --value antisocial-relay | grep -x 78")
    small.sleep(3)
    small.succeed("systemctl show -p NRestarts --value antisocial-relay | grep -x 0")
  '';
}
