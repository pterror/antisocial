-- Things by their words, newest first, whatever kind they are, wherever they are. For some places, search_in.sql.
-- Plan it for its values each time, not once for all: how common the words are decides between reading what has them
-- and reading the newest until enough do.
-- $1 me, $2 words as people type them ("in quotes", -not, or), $3 by (null: anyone), $4 kind (null: any),
-- $5 before this thing (null: from the newest), $6 how many
with found as materialized (
  select w.thing from words w where w.tsv @@ websearch_to_tsquery('simple', $2) and ($5::bigint is null or w.thing < $5)
    and ($3::bigint is null or exists (select 1 from thing t where t.id = w.thing and t.author = $3))
    and ($4::int is null or exists (select 1 from is_a i where i.thing = w.thing and i.kind = $4))
  order by w.thing desc limit $6 * 4),
-- Only read when too few of those may be seen.
rest as materialized (
  select w.thing from words w where (select count(*) from found) = $6 * 4
    and w.tsv @@ websearch_to_tsquery('simple', $2) and w.thing < (select min(thing) from found)
    and ($3::bigint is null or exists (select 1 from thing t where t.id = w.thing and t.author = $3))
    and ($4::int is null or exists (select 1 from is_a i where i.thing = w.thing and i.kind = $4))
  order by w.thing desc),
hits as (
  (select a.thing from allowed($1, 'see', array(select thing from found)) a(thing) order by a.thing desc limit $6)
  union all
  select thing from rest where can($1, 'see', thing)
  limit $6)
select h.thing, c.*, (select array_agg(p.place) from placed p where p.thing = h.thing and p.shares and can($1, 'see', p.place)) as places
from hits h, lateral card($1, h.thing, null) c order by h.thing desc
