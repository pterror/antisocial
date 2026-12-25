//! How often somebody may try something. One count for all servers of a world, so more servers don't mean more tries.

use crate::World;
use std::net::IpAddr;
use std::time::Duration;

/// `burst` tries at once, and one more each `every` after that.
pub struct Limit {
    pub what: &'static str,
    pub burst: u32,
    pub every: Duration,
}

/// Whether they may try now. If so, it counts.
pub async fn take(world: &World, limit: &Limit, who: &str) -> sqlx::Result<bool> {
    // The generic cell rate algorithm: what's kept is only when they'd have every try again.
    let took: Option<bool> = sqlx::query_scalar(
        "insert into server.tried as t values ($1, $2, now() + make_interval(secs => $3))
         on conflict (what, who) do update set whole_at = greatest(t.whole_at, now()) + make_interval(secs => $3)
         where greatest(t.whole_at, now()) + make_interval(secs => $3) <= now() + make_interval(secs => $3 * $4) returning true",
    )
    .bind(limit.what)
    .bind(who)
    .bind(limit.every.as_secs_f64())
    .bind(f64::from(limit.burst))
    .fetch_optional(&world.reads)
    .await?;
    Ok(took.is_some())
}

/// Whom to count an address as: with IPv6 one customer has at least a /64 to themselves (RFC 6177).
pub fn client(ip: IpAddr) -> String {
    match ip.to_canonical() {
        IpAddr::V4(ip) => ip.to_string(),
        IpAddr::V6(ip) => {
            let s = ip.segments();
            format!("{:x}:{:x}:{:x}:{:x}::/64", s[0], s[1], s[2], s[3])
        }
    }
}

#[test]
fn a_client_is_counted_once_however_many_addresses_it_has() {
    let of = |s: &str| client(s.parse().unwrap());
    assert_eq!(of("2001:db8:1:2::1"), of("2001:db8:1:2:ffff::9"));
    assert_ne!(of("2001:db8:1:2::1"), of("2001:db8:1:3::1"));
    assert_eq!(of("::ffff:192.0.2.1"), of("192.0.2.1"));
}
