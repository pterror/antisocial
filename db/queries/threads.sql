-- The side conversations of a place, in it or in something said there, the ones something last happened in first.
-- $1 me, $2 place, $3 closed ones too, $4 how many
with t as materialized (
  select c.thing, last_in(c.thing) as last, is_closed(c.thing) as closed from channel c
  where c.thing in (select x from allowed($1, 'see', array(select u.thing from channel u where u.under = $2
    union all select p.thing from placed p join channel u on u.thing = p.thing where p.place = $2 and u.joins)) x))
select t.thing, n.name, t.last, t.closed, h.author as actor, (select p.place from placed p where p.thing = t.thing and p.shares and can($1, 'see', p.place) limit 1) as "on",
  coalesce((select sum(y.n) from tally y where y.thing = t.thing and y.what = 'member'), 0) as people,
  exists (select 1 from member m where m.of = t.thing and m.person = $1) as mine
from t join thing h on h.id = t.thing left join named n on n.thing = t.thing
where $3 or not t.closed order by t.last desc limit $4
