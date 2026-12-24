-- What's new in everything someone follows, newest first. Reposts are here because a repost is a placement.
-- $1 me, $2 $3 before this position and thing (null: from the newest), $4 how many
--
-- The newest n things are in the n places whose newest thing is newest, so only those are read into.
with source as (select place from follow where person = $1 union select $1),
newest as materialized (
  select s.place, n.pos from source s, lateral (
    select p.pos from placed p where p.place = s.place and (p.pos, p.thing) < (coalesce($2, 9223372036854775807), coalesce($3, 9223372036854775807))
    order by p.pos desc, p.thing desc limit 1) n
  order by n.pos desc),
-- Read in order and stopped at n, so the check is made for about n places however many are followed.
best as materialized (select place from newest where can($1, 'see', place, true) limit $4),
page as materialized (
  select b.place, i.* from best b, lateral (
    select * from shown($1, b.place) x where (x.pos, x.thing) < (coalesce($2, 9223372036854775807), coalesce($3, 9223372036854775807))
      and not exists (select 1 from mute m where m.person = $1 and m.who = x.actor and (m.until is null or m.until > now()))
    order by x.pos desc, x.thing desc limit $4) i
  order by i.pos desc, i.thing desc limit $4)
select p.place, p.thing, p.pos, p.actor, p.shares, (p.shares or can($1, 'see', p.thing)) as open, c.*
from page p left join lateral card($1, p.thing, p.place) c on p.shares or can($1, 'see', p.thing)
order by p.pos desc, p.thing desc
