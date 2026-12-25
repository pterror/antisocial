-- Who is waiting for an answer from someone: to follow a private page, to be friends, to join, to be let into a place.
-- $1 me
select 'follow' as what, f.person, null::bigint as place, null as words, f.since as at from follow f
  where f.place = $1 and not can(f.person, 'see', $1, true) and not exists (select 1 from ignored i where i.person = $1 and i.who = f.person)
union all select 'friend', a.person, null, null, a.since from approved a where a.who = $1 and a.friend and not exists (select 1 from approved b where b.person = $1 and b.who = a.person and b.friend)
    and not exists (select 1 from ignored i where i.person = $1 and i.who = a.person)
union all select 'invited', i.actor, i."to", null, i.at from invited i where i.person = $1
union all select 'asked', a.person, a."to", a.words, a.at from asked a where a."to" in (select m.of from member m where m.person = $1) and can($1, 'invite', a."to")
order by at desc
