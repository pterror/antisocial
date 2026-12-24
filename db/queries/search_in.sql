-- As search.sql, in these places: a channel, all of a server's, someone's page, a saved list. Plan it for its values too.
-- $1 me, $2 words, $3 places, $4 by (null: anyone), $5 before this thing (null: from the newest), $6 how many
with mine as materialized (select array(select x from allowed($1, 'see', $3, true) x) as places),
found as materialized (
  select x.thing from (
    -- What's shared in these places, and then what they only point at, which `words` doesn't know.
    (select w.thing from words w where w.tsv @@ websearch_to_tsquery('simple', $2) and w.places && $3::bigint[] and ($5::bigint is null or w.thing < $5)
      and ($4::bigint is null or exists (select 1 from thing t where t.id = w.thing and t.author = $4))
      -- Having it elsewhere as well doesn't tell anyone that it's waiting to be let in here, or was here once. Not `exists`, which
      -- Postgres may turn round, and read everything in the places.
      and (select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) limit 1)
      order by w.thing desc limit $6 * 4)
    union all
    (select w.thing from words w where w.tsv @@ websearch_to_tsquery('simple', $2) and not w.places && $3::bigint[] and ($5::bigint is null or w.thing < $5)
      and w.thing in (select p.thing from placed p where p.place = any ($3) and not p.shares)
      and ($4::bigint is null or exists (select 1 from thing t where t.id = w.thing and t.author = $4))
      and (select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) limit 1)
      order by w.thing desc limit $6 * 4)
  ) x order by x.thing desc limit $6 * 4),
-- Only read when too few of those may be seen.
rest as materialized (
  select x.thing from (
    (select w.thing from words w where w.tsv @@ websearch_to_tsquery('simple', $2) and w.places && $3::bigint[] and w.thing < (select min(thing) from found) and (select count(*) from found) = $6 * 4
      and ($4::bigint is null or exists (select 1 from thing t where t.id = w.thing and t.author = $4))
      and (select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) limit 1)
      order by w.thing desc)
    union all
    (select w.thing from words w where w.tsv @@ websearch_to_tsquery('simple', $2) and not w.places && $3::bigint[] and w.thing < (select min(thing) from found) and (select count(*) from found) = $6 * 4
      and w.thing in (select p.thing from placed p where p.place = any ($3) and not p.shares)
      and ($4::bigint is null or exists (select 1 from thing t where t.id = w.thing and t.author = $4))
      and (select true from placed p where p.thing = w.thing and p.place = any ((select places from mine)::bigint[])
        and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) limit 1)
      order by w.thing desc)
  ) x order by x.thing desc),
hits as (
  (select a.thing from allowed($1, 'see', array(select thing from found)) a(thing) order by a.thing desc limit $6)
  union all
  select thing from rest where can($1, 'see', thing)
  limit $6)
select h.thing, c.* from hits h, lateral card($1, h.thing, null) c order by h.thing desc
