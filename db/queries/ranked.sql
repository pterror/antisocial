-- What's in a place by a ranking it keeps (`ranks_by`): top, hot, or one somebody added.
-- $1 me, $2 place, $3 ranking, $4 $5 after this score and thing (null: from the best), $6 how many, $7 no older than (null: any age)
with page as materialized (
  select r.thing, r.score from ranked r
  where r.place = $2 and r.ranking = $3 and (r.score, r.thing) < (coalesce($4, 'infinity'::float8), coalesce($5, 9223372036854775807))
    and (select can($1, 'see', $2, true))
    and exists (select 1 from placed p where p.thing = r.thing and p.place = $2 and p.plain
      and p.pos >= coalesce((extract(epoch from $7::timestamptz) * 1000000)::bigint, 0))
    and can($1, 'see', r.thing)
  order by r.score desc, r.thing desc limit $6)
select p.thing, p.score, c.* from page p, lateral card($1, p.thing, $2) c order by p.score desc, p.thing desc
