-- Whom someone follows that has something up for a while, unseen first.
-- $1 me
select f.place as person, n.name, count(*) as n, count(*) filter (where v.person is null) as unseen, max(p.pos) as pos
from follow f join placed p on p.place = f.place and not p.plain and not p.held and p.until > now()
  left join viewed v on v.thing = p.thing and v.person = $1 left join named n on n.thing = f.place
where f.person = $1 and can($1, 'see', f.place, true) and can($1, 'see', p.thing)
group by f.place, n.name order by count(*) filter (where v.person is null) = 0, max(p.pos) desc
