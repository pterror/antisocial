-- The places in a place at any depth, by when they were made: a notebook's pages and those in them, a server's channels
-- and their threads. What each is directly in is `place`, which for a thread can be what it's about.
-- $1 me, $2 place, $3 only of these styles (null or none: any), $4 after this one (null: from the first), $5 how many,
-- $6 also those from elsewhere that something in here only points at, whose `place` is null; `pointed` has where from
with inside as materialized (select w.thing from within(array[$2::bigint]) w(thing) where (select can($1, 'see', $2, true))),
pointing as materialized (
  select p.thing, p.place, p.rank, p.pos, p.actor from inside i join placed p on p.place = i.thing
  where $6 and not p.shares and p.plain and is_holding(p.thing) and can($1, 'see', p.place)),
there as materialized (
  select a.thing from allowed($1, 'see', array(select i.thing from (select thing from inside union select thing from pointing) i left join channel c on c.thing = i.thing
    where i.thing <> $2 and ($4::bigint is null or i.thing > $4) and (coalesce(cardinality($3::text[]), 0) = 0 or c.style = any ($3)))) a(thing) order by a.thing limit $5)
select t.thing, p.place, p.rank, p.pos, p.actor,
  case when $6 then array(select jsonb_build_object('place', q.place, 'rank', q.rank, 'pos', q.pos, 'actor', q.actor) from pointing q where q.thing = t.thing order by q.pos) end as pointed
from there t
  left join lateral (select x.place, x.rank, x.pos, x.actor from placed x where x.thing = t.thing and x.shares and x.plain and can($1, 'see', x.place)
    order by x.place in (select thing from inside) desc, x.pos limit 1) p on t.thing in (select thing from inside)
where p.place is not null or $6 and t.thing in (select thing from pointing)
order by t.thing
