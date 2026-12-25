-- The places in a place, as its arrangement has them: a server's channels, a notebook's folders.
-- $1 me, $2 place
select p.thing, p.rank, n.name, k.name as kind, c.topic, c.style
from placed p join is_a i on i.thing = p.thing join kind k on k.id = i.kind and k.holds
  left join named n on n.thing = p.thing left join channel c on c.thing = p.thing
where p.place = $2 and p.plain and (select can($1, 'see', $2, true)) and p.thing in (select x from allowed($1, 'see', array(select q.thing from placed q where q.place = $2)) x)
order by p.rank nulls last, p.pos
