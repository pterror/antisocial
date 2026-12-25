-- What's in a place, newest first: a channel, a thread, a person's page, a tag, a saved list.
-- $1 me, $2 place, $3 before this position (null: from the newest), $4 how many
with page as materialized (
  select * from contents($1, $2) where pos < coalesce($3, 9223372036854775807) order by pos desc limit $4)
select p.thing, p.pos, p.actor, p.shares, (p.shares or can($1, 'see', p.thing)) as open, c.*,
  -- Null as well when it answers something the asker may not see.
  (select r.target from refers r where r.thing = p.thing and r.how = 'reply' and r.target in (select t from allowed($1, 'see', array(select a.target from page b join refers a on a.thing = b.thing and a.how = 'reply')) t) limit 1) as reply_to
from page p left join lateral card($1, p.thing, $2) c on p.shares or can($1, 'see', p.thing)
order by p.pos desc
