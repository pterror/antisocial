-- How much is in each of these places for the asker, and of what: see `counted_in`. Exact, unless `about`.
-- $1 me, $2 places, $3 how many of a place's that not everybody sees are asked about, one by one
select t.x as place, c.n, c.about, c.of from unnest($2::bigint[]) with ordinality t(x, i), lateral counted_in($1, t.x, $3) c
where t.x in (select a from allowed($1, 'see', $2, true) a) order by t.i
