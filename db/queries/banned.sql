-- Who is kept out of a place, or quiet in it for a while.
-- $1 me, $2 place
select m.who as person, n.name, bool_or(m.act = 'enter') as banned, max(m.until) as until,
  (select jsonb_build_object('who', d.who, 'at', d.at, 'why', d.why) from deed d where d.thing = m.who and d.place = $2 and d.did in ('banned', 'quieted') order by d.id desc limit 1) as deed
from may m left join named n on n.thing = m.who
where m.thing = $2 and m.stand = 'self' and not m.yes and m.act in ('enter', 'add') and (m.until is null or m.until > now()) and (select can($1, 'expel', $2))
group by m.who, n.name order by n.name, m.who
