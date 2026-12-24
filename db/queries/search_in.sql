-- As search.sql, for one place or one person: starts from what they have and not from the word, for words so common that most of the world has them.
-- $1 me, $2 words, $3 places, $4 by (null: anyone), $5 before this position (null: from the newest), $6 how many
with hits as materialized (
  select x.* from unnest($3::bigint[]) w(place), lateral (
    select c.thing, c.pos from contents($1, w.place) c join words o on o.thing = c.thing
    where o.tsv @@ websearch_to_tsquery('simple', $2) and c.pos < coalesce($5, 9223372036854775807)
      and ($4::bigint is null or exists (select 1 from thing t where t.id = c.thing and t.author = $4))
    order by c.pos desc limit $6) x order by x.pos desc limit $6)
select h.thing, h.pos, c.* from hits h, lateral card($1, h.thing, null) c order by h.pos desc
