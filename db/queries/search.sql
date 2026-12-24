-- Things by their words, newest first, whatever kind they are.
-- $1 me, $2 words as people type them ("in quotes", -not, or), $3 in this place or what it holds (null: anywhere), $4 by (null: anyone),
-- $5 kind (null: any), $6 before this thing (null: from the newest), $7 how many
with hits as (
  select h.thing from (
    select w.thing from words w where w.tsv @@ websearch_to_tsquery('simple', $2) and w.thing < coalesce($6, 9223372036854775807)
    order by w.thing desc offset 0) h
  where ($4::bigint is null or exists (select 1 from thing t where t.id = h.thing and t.author = $4))
    and ($5::int is null or exists (select 1 from is_a i where i.thing = h.thing and i.kind = $5))
    and ($3::bigint is null or exists (select 1 from placed p where p.thing = h.thing
      and (p.place = $3 or exists (select 1 from placed q where q.thing = p.place and q.place = $3))))
    and can($1, 'see', h.thing)
  limit $7)
select h.thing, c.*, (select array_agg(p.place) from placed p where p.thing = h.thing and p.shares) as places
from hits h, lateral card($1, h.thing, $3) c order by h.thing desc
