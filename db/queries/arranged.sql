-- What's in a place in the order it was arranged in by hand: a page's blocks, a playlist, channels, a poll's answers.
-- $1 me, $2 place, $3 after this rank (null: from the start), $4 how many
with page as materialized (
  select p.thing, p.rank, p.actor, p.shares from placed p
  where p.place = $2 and p.rank is not null and p.rank > coalesce($3, '') and (select can($1, 'see', $2, true))
    and (p.plain or ((not p.held or p.actor = $1) and (p.until is null or p.until > now()))) and (not p.shares or can($1, 'see', p.thing))
  order by p.rank, p.thing limit $4)
select p.thing, p.rank, p.actor, p.shares, (p.shares or can($1, 'see', p.thing)) as open, c.*
from page p left join lateral card($1, p.thing, $2) c on p.shares or can($1, 'see', p.thing)
order by p.rank, p.thing
