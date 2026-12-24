-- What's in a place by a ranking it keeps (`ranks_by`): top, hot, or one somebody added.
-- $1 me, $2 place, $3 ranking, $4 $5 after this score and thing (null: from the best), $6 how many, $7 no older than (null: any age)
with best as materialized (
  select x.thing, x.score from (
    select r.thing, r.score from ranked r
    where r.place = $2 and r.ranking = $3 and (r.score, r.thing) < (coalesce($4, 'infinity'::float8), coalesce($5, 9223372036854775807))
    order by r.score desc, r.thing desc offset 0) x
  where (select can($1, 'see', $2, true))
    and exists (select 1 from placed p where p.thing = x.thing and p.place = $2 and p.plain
      and p.pos >= coalesce((extract(epoch from $7::timestamptz) * 1000000)::bigint, 0))),
-- Twice as many as are wanted are checked together, and one at a time after those.
page as materialized (
  (select b.thing, b.score from (select * from best limit $6 * 2) b
    where b.thing in (select x from allowed($1, 'see', array(select thing from best limit $6 * 2)) x) order by b.score desc, b.thing desc limit $6)
  union all
  select thing, score from (select * from best offset $6 * 2) more where can($1, 'see', thing)
  limit $6)
select p.thing, p.score, c.* from page p, lateral card($1, p.thing, $2) c order by p.score desc, p.thing desc
