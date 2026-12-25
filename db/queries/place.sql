-- What's in a place, newest first: a channel, a thread, a person's page, a tag, a saved list.
-- $1 me, $2 place, $3 before this position (null: from the newest), $4 how many, $5 what it has (see `has_all`; null: anything),
-- $6 whether with what was removed and keeps its place, since something hangs from it
with page as materialized (
  select * from (
    (select * from contents($1, $2) where nullif($5::text[], '{}') is null and pos < coalesce($3, 9223372036854775807) order by pos desc limit $4)
    union all
    select h.* from those_with($1, $2, $5, $3, 0, $4::int) h where nullif($5::text[], '{}') is not null and (select can($1, 'see', $2, true))
    union all
    (select e.* from empty_in($1, $2) e where $6 and e.pos < coalesce($3, 9223372036854775807) order by e.pos desc limit $4)) x
  order by x.pos desc limit $4)
select p.thing, p.pos, p.actor, p.shares, (p.shares or can($1, 'see', p.thing)) as open, c.*,
  -- Null as well when it answers something the asker may not see.
  (select r.target from refers r where r.thing = p.thing and r.how = 'reply' and r.target in (select t from allowed($1, 'see', array(select a.target from page b join refers a on a.thing = b.thing and a.how = 'reply')) t) limit 1) as reply_to
from page p left join lateral card($1, p.thing, $2) c on p.shares or can($1, 'see', p.thing)
order by p.pos desc
