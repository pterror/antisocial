-- The labels a place offers, in its order, how many things have each, and how many one thing may have.
-- $1 me, $2 place
select l.thing as label, n.name, l.emoji, l.background, l.color, p.rank, (select x.most from label_limit x where x.place = $2) as most,
  coalesce((select sum(y.n) from tally y where y.thing = l.thing and y.what = 'labeled'), 0) as things
from placed p join label l on l.thing = p.thing left join named n on n.thing = l.thing
where p.place = $2 and p.shares and p.plain and (select can($1, 'see', $2, true)) order by p.rank nulls last, p.pos
