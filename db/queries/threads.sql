-- The side conversations of a place, in it or in something said there, the ones something last happened in first. `under` is
-- the place, `on` what a thread is about, if not the place itself, `said` how much was said in it, and `newest` the last of it.
-- $1 me, $2 place, $3 closed ones too, $4 how many
with t as materialized (
  select c.thing, c.under, last_in(c.thing) as last, is_closed(c.thing) as closed from channel c
  where c.thing in (select x from allowed($1, 'see', array(select u.thing from channel u where u.under = $2 and u.joins)) x))
select t.thing, n.name, t.last, t.closed, h.author as actor, t.under, (select p.place from placed p where p.thing = t.thing and p.shares and can($1, 'see', p.place) limit 1) as "on",
  coalesce((select sum(y.n) from tally y where y.thing = t.thing and y.what = 'member'), 0) as people,
  exists (select 1 from member m where m.of = t.thing and m.person = $1) as mine,
  (select count(*) from placed p where p.place = t.thing and p.shares and p.plain and not p.quiet) as said,
  l.thing as newest, l.author as newest_by, l.body as newest_body, l.made_at as newest_at
from (select * from t where $3 or not closed order by last desc limit $4) t join thing h on h.id = t.thing left join named n on n.thing = t.thing
  left join lateral (select s.thing, x.author, b.body, x.made_at from contents($1, t.thing) s join thing x on x.id = s.thing left join said b on b.thing = s.thing where s.shares and not s.quiet order by s.pos desc limit 1) l on true
order by t.last desc
