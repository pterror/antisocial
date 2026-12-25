-- What's in a place from a position on, oldest first: from the first unread, from a link, from a date
-- (a position is the time in microseconds since 1970).
-- $1 me, $2 place, $3 from this position, $4 how many, $5 whether with what was removed and keeps its place
with page as materialized (
  select * from (
    (select * from contents($1, $2) where pos >= $3 order by pos limit $4)
    union all
    (select e.* from empty_in($1, $2) e where $5 and e.pos >= $3 order by e.pos limit $4)) x
  order by x.pos limit $4)
select p.thing, p.pos, p.actor, p.shares, (p.shares or can($1, 'see', p.thing)) as open, c.*,
  -- Null as well when it answers something the asker may not see.
  (select r.target from refers r where r.thing = p.thing and r.how = 'reply' and r.target in (select t from allowed($1, 'see', array(select a.target from page b join refers a on a.thing = b.thing and a.how = 'reply')) t) limit 1) as reply_to
from page p left join lateral card($1, p.thing, $2) c on p.shares or can($1, 'see', p.thing)
order by p.pos
