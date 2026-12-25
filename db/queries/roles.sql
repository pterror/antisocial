-- A place's roles from the top, how many have each by name, and whether the asker does.
-- $1 me, $2 place
select r.thing as role, n.name, r.rank, r.color, r.apart, r.mentionable, coalesce((select sum(y.n) from tally y where y.thing = r.thing and y.what = 'member'), 0) as people,
  exists (select 1 from member m where m.of = r.thing and m.person = $1 and (m.until is null or m.until > now())) as mine,
  array(select jsonb_build_object('stand', i.stand, 'who', i.who) from includes i where i.of = r.thing and can($1, 'see', i.who)) as includes,
  array(select m.act from may m where m.thing = $2 and m.stand = 'member' and m.who = r.thing and m.yes and (m.until is null or m.until > now()) order by m.act) as acts
from placed p join role r on r.thing = p.thing left join named n on n.thing = r.thing
where p.place = $2 and (select can($1, 'members', $2)) order by r.rank, n.name
