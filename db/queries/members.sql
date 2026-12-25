-- Who is in a place, by their highest role shown apart, and whether they're here now as far as they let the asker know.
-- `moderates`: whether they keep order there, by whatever rule.
-- $1 me, $2 place, $3 after this name, $4 and person (null: from the start), $5 how many
with m as (
  -- As in `card`, looked up and not joined.
  select m.person, m.since, coalesce(
      (select coalesce(k.name, (select x.name from named x where x.thing = k.profile)) from known_as k where k.person = m.person and k.place = known_at(m.person, $2)),
      (select coalesce(w.name, (select x.name from named x where x.thing = w.profile)) from known_as w where w.person = m.person and w.place = 1), n.name, '') as name
  from member m left join named n on n.thing = m.person
  where m.of = $2 and (m.until is null or m.until > now()) and (select can($1, 'members', $2)))
select m.person, m.name, k.profile, coalesce(k.picture, (select v.picture from pictured v where v.thing = m.person and v.use = 'avatar')) as picture,
  m.since, r.role, r.rank, r.color, can(m.person, 'moderate', $2) as moderates,
  (select h.name from handle h where h.thing = m.person and h.within = 1 and h.current) as handle, details_of(m.person, $2) as details,
  case when can($1, 'notice', m.person) then (select c.doing from connection c where c.person = m.person order by c.doing <> 'here', c.since desc limit 1) end as doing
from (select * from m where $3::text is null or (m.name, m.person) > ($3, $4) order by m.name, m.person limit $5) m
  left join lateral known(m.person, $2) k on true
  left join lateral (select g.of as role, x.rank, x.color from member g join role x on x.thing = g.of join placed p on p.thing = g.of and p.place = $2
    where g.person = m.person and (g.until is null or g.until > now()) order by not x.apart, x.rank limit 1) r on true
order by 2, 1
