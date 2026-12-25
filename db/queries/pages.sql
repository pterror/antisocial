-- The places in a place at any depth, by when they were made: a notebook's pages and those in them, a server's channels
-- and their threads. What each is directly in is `place`, which for a thread can be what it's about.
-- $1 me, $2 place, $3 only of these styles (null or none: any), $4 after this one (null: from the first), $5 how many
with inside as materialized (select w.thing from within(array[$2]) w(thing) where (select can($1, 'see', $2, true))),
there as materialized (
  select a.thing from allowed($1, 'see', array(select i.thing from inside i left join channel c on c.thing = i.thing
    where i.thing <> $2 and ($4::bigint is null or i.thing > $4) and (coalesce(cardinality($3::text[]), 0) = 0 or c.style = any ($3)))) a(thing) order by a.thing limit $5)
select t.thing, p.place, p.rank, p.pos, p.actor from there t,
  lateral (select x.place, x.rank, x.pos, x.actor from placed x where x.thing = t.thing and x.shares and x.plain and can($1, 'see', x.place)
    order by x.place in (select thing from inside) desc, x.pos limit 1) p
order by t.thing
