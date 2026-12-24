-- Who is in a place, by their highest role shown apart, and whether they're here now as far as they let the asker know.
-- $1 me, $2 place, $3 after this name, $4 and person (null: from the start), $5 how many
select m.person, coalesce(k.name, kn.name, w.name, wn.name, n.name, '') as name, coalesce(k.profile, w.profile) as profile, m.since, r.role, r.rank, r.color,
  case when can($1, 'notice', m.person) then (select c.doing from connection c where c.person = m.person order by c.doing <> 'here', c.since desc limit 1) end as doing
from member m left join named n on n.thing = m.person
  left join known_as k on k.person = m.person and k.place = $2 left join named kn on kn.thing = k.profile
  left join known_as w on w.person = m.person and w.place = 1 left join named wn on wn.thing = w.profile
  left join lateral (select g.of as role, x.rank, x.color from member g join role x on x.thing = g.of join placed p on p.thing = g.of and p.place = $2
    where g.person = m.person and (g.until is null or g.until > now()) order by not x.apart, x.rank limit 1) r on true
where m.of = $2 and (m.until is null or m.until > now()) and (select can($1, 'members', $2))
  and ($3::text is null or (coalesce(k.name, kn.name, w.name, wn.name, n.name, ''), m.person) > ($3, $4))
order by 2, 1 limit $5
