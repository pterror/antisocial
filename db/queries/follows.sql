-- Who follows someone, or whom they follow, newest first.
-- $1 me, $2 person, $3 true: whom they follow; false: who follows them, $4 before (null: from the newest), $5 how many
select x.person, n.name, x.since, exists (select 1 from follow f where f.person = $1 and f.place = x.person) as i_follow
from (
  (select f.place as person, f.since from follow f where $3 and f.person = $2 and f.since < coalesce($4, 'infinity'::timestamptz) order by f.since desc limit $5)
  union all
  (select f.person, f.since from follow f where not $3 and f.place = $2 and f.since < coalesce($4, 'infinity'::timestamptz) order by f.since desc limit $5)) x
  left join named n on n.thing = x.person
where (select can($1, 'see', $2, true)) and can($1, 'see', x.person) order by x.since desc
