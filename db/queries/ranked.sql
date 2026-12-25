-- What's in a place by any ranking there is: top, hot, or one somebody added. By the scores that are kept for it (`ranks_by`),
-- and until there are any, by those of the newest, worked out now. Whoever asks says so to `rank_asked`, so that they're kept.
-- $1 me, $2 place, $3 ranking, $4 $5 after this score and thing (null: from the best), $6 how many, $7 no older than (null: any age),
-- $8 how many of the newest are looked at if no scores are kept
with kept as materialized (select exists (select 1 from ranks_by b where b.place = $2 and b.ranking = $3 and b.below is null) as yes),
best as materialized (
  select x.thing, x.score from (
    select r.thing, r.score from ranked r
    where (select yes from kept) and r.place = $2 and r.ranking = $3 and (r.score, r.thing) < (coalesce($4, 'infinity'::float8), coalesce($5, 9223372036854775807))
    order by r.score desc, r.thing desc offset 0) x
  where (select can($1, 'see', $2, true))
    and exists (select 1 from placed p where p.thing = x.thing and p.place = $2 and p.plain
      and p.pos >= coalesce((extract(epoch from $7::timestamptz) * 1000000)::bigint, 0))
  union all
  (select s.thing, s.score from (
      select n.thing, score_by($3, n.thing) as score from (
        select p.thing from placed p where p.place = $2 and p.plain and p.pos >= coalesce((extract(epoch from $7::timestamptz) * 1000000)::bigint, 0)
          and not (select yes from kept) and (select can($1, 'see', $2, true))
        order by p.pos desc limit $8) n offset 0) s
    where s.score is not null and (s.score, s.thing) < (coalesce($4, 'infinity'::float8), coalesce($5, 9223372036854775807))
    order by s.score desc, s.thing desc)),
-- Twice as many as are wanted are checked together, and one at a time after those.
page as materialized (
  (select b.thing, b.score from (select * from best limit $6 * 2) b
    where b.thing in (select x from allowed($1, 'see', array(select thing from best limit $6 * 2)) x) order by b.score desc, b.thing desc limit $6)
  union all
  select thing, score from (select * from best offset $6 * 2) more where can($1, 'see', thing)
  limit $6)
select p.thing, p.score, c.* from page p, lateral card($1, p.thing, $2) c order by p.score desc, p.thing desc
